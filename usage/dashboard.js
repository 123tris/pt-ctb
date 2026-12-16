// GET /stats: the owner's usage dashboard, rendered on the server from the USAGE database (usage/store.js).
// Protected by HTTP Basic auth: any user name, the password is the STATS_PASSWORD secret of the Pages project.
// No JavaScript is needed to read it; one tiny inline script (allowed by nonce) runs the "don't count me" switch,
// which sets the same ptctb:notrack flag assets/js/core/track.js checks.
//
// Views (?view=): overview (this file: pages, ways in, buttons, features), people (who uses the site: players,
// visitors, funnels, retention), health (errors, timings, screens) and person (one player's or visitor's sessions and
// events); the last three are in usage/insights.js. The overview reads the anonymous daily rollup for finished days and
// the raw events only for the days not rolled up yet; the other views read the raw events, which are only kept
// RAW_KEEP_DAYS. ?export=json downloads the data behind the first three (and a person's, from their page) as one JSON
// file: the "Export as JSON" link on every view.
//
// Reads are what Cloudflare's free plan limits (store.js, DAILY_READ_BUDGET), so every page is kept for CACHE_SECONDS
// in Cloudflare's cache: opening it again, reloading or going back to a tab reads nothing. "Refresh" (?fresh=1) builds
// it again.

import { ensureSchema, dayOf, RAW_KEEP_DAYS, ROLLUP_KEEP_DAYS, DAILY_EVENT_CAP, DAILY_READ_BUDGET, usedToday, eventsSince, noteReads } from './store.js';
import { CSS, BAR, esc, num, pct, meter, table, td, duration } from './render.js';
import { peopleReport, renderPeople, healthReport, renderHealth, personReport, renderPerson } from './insights.js';
import { CONFIG } from '../assets/js/config.js';
import { hashedName } from '../assets/js/core/data-name.js';

const RANGES = [7, 30, 90, 365];
const DEFAULT_DAYS = 7;
// The longest range of the views that read raw events every time (people, health and person). Longer ones would read
// too much, and RAW_KEEP_DAYS ends them anyway.
const RAW_MAX = Math.min(90, RAW_KEEP_DAYS);
const VIEWS = { overview: 'Overview', people: 'People', health: 'Health' };
// Rows read per event of the range, so a view's cost is guessed from the quota table before it runs (DAILY_READ_BUDGET
// in store.js). Measured on a copy of the live data in December 2026 and rounded up: person 1.5, health 0.5 and people
// 0.03 (it reads the session rows, not the events); the overview 3.5 over raw events and 0.34 over rolled-up days.
const READS_PER_EVENT = 2;
const READS_PER_TAIL_EVENT = 4;
const READS_PER_ROLLED_EVENT = 1;
const CACHE_SECONDS = 3600;
const SITES = { prod: 'ptcatch.com', dev: 'dev.ptcatch.com', preview: 'previews' };
// The site's top-level pages (assets/js/app.js ROUTES), so a page nobody opened still shows up, with 0.
const SECTIONS = ['home', 'rankings', 'players', 'player', 'maps', 'map', 'activity', 'history', 'challenges', 'games', 'calculator',
  'compare', 'records', 'recap', 'commands', 'join', 'glossary', 'privacy', 'settings'];
const VIA = { nav: 'Top menu', 'more-menu': '"More" menu', search: 'Header search', page: 'A link on the page', footer: 'Footer', 'you-menu': 'Avatar menu', direct: 'Direct, shared link or Back' };
const FEATURES = { search: 'Search', filter: 'Filter, sort or tab', game: 'Game', auth: 'Sign-in' };

async function sameSecret(given, expected) {
  const enc = s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  const [a, b] = await Promise.all([enc(given), enc(expected)]).then(x => x.map(d => new Uint8Array(d)));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** True when the request carries Basic credentials whose password is STATS_PASSWORD. */
export async function authorised(request, password) {
  const header = request.headers.get('authorization') ?? '';
  if (!header.startsWith('Basic ')) return false;
  let decoded = '';
  try { decoded = atob(header.slice(6)); } catch { return false; }
  const given = decoded.slice(decoded.indexOf(':') + 1);
  return sameSecret(given, password);
}

/** D1 reports each query's rows read in meta; the sum goes into today's quota row (usage/store.js, noteReads). */
export function rowsRead(results) {
  const metered = results.map(x => x.meta?.rows_read);
  return metered.every(n => Number.isFinite(n)) ? metered.reduce((a, b) => a + b, 0) : null;
}

/** The first day the rollup doesn't cover yet: today, or yesterday until today's first event rolls it (store.js, maintain). */
export async function firstUnrolled(db, today) {
  const last = (await db.prepare('SELECT MAX(day) AS day FROM rollup WHERE day < ?').bind(today).first())?.day;
  return last ? dayOf(Date.parse(last) + 86400000) : null;
}

/** Rows that share `keys`, added up over `sums` (the rollup's days and the raw days give the same rows). */
function combine(lists, keys, sums) {
  const out = new Map();
  for (const row of lists.flat()) {
    const id = JSON.stringify(keys.map(k => row[k]));
    const was = out.get(id);
    if (!was) out.set(id, { ...row });
    else for (const k of sums) was[k] = (was[k] ?? 0) + (row[k] ?? 0);
  }
  return [...out.values()];
}
/** A sort order over several fields; '-field' is largest first. */
const by = (...keys) => (a, b) => {
  for (const k of keys) {
    const [key, desc] = k.startsWith('-') ? [k.slice(1), true] : [k, false];
    if (a[key] !== b[key]) return (a[key] < b[key] ? -1 : 1) * (desc ? -1 : 1);
  }
  return 0;
};

/** The overview's numbers from the raw events, for the days from `from` on (the ones the rollup has no totals for yet). */
async function rawPart(db, site, from) {
  const base = 'FROM events WHERE env = ?1 AND day >= ?2';
  const visit = 'COUNT(DISTINCT day || visitor)';
  const q = sql => db.prepare(sql).bind(site, from);
  const results = await db.batch([
    // One pass over every event for everything that isn't about one kind, split by day, screen, country, referrer and
    // "me" below. Each (day, visitor) pair is one visit.
    q(`SELECT day, visitor, device, country, ref, me, SUM(kind = 'view') AS views, SUM(ref != '') AS refs ${base} GROUP BY day, visitor, device, country, ref, me`),
    q(`SELECT name, COUNT(*) AS views, ${visit} AS visits ${base} AND kind = 'view' GROUP BY name`),
    q(`SELECT name, COUNT(*) AS n ${base} AND kind = 'use' GROUP BY name`),
    q(`SELECT detail, COUNT(*) AS n ${base} AND kind = 'view' GROUP BY detail`),
    q(`SELECT name, detail, COUNT(*) AS n, ${visit} AS visits ${base} AND kind = 'click' GROUP BY name, detail`),
    q(`SELECT name, detail, COUNT(*) AS n ${base} AND kind = 'out' GROUP BY name, detail`),
    q(`SELECT kind, name, detail, COUNT(*) AS n, ${visit} AS visits ${base} AND kind IN ('egg', 'pref') GROUP BY kind, name, detail`),
    q(`SELECT name, detail, ${visit} AS visits ${base} AND kind = 'seen' GROUP BY name, detail`),
    q(`SELECT kind, name, detail, COUNT(*) AS n, ${visit} AS visits ${base} AND kind IN ('search', 'filter', 'game', 'auth') GROUP BY kind, name, detail`),
    q(`SELECT obj, COUNT(*) AS n, ${visit} AS visits ${base} AND kind = 'view' AND obj != '' GROUP BY obj`),
    q(`SELECT name, SUM(val) AS total ${base} AND kind = 'dwell' GROUP BY name`),
    db.prepare('SELECT COUNT(*) AS n, SUM(returned) AS back FROM sessions WHERE env = ?1 AND day >= ?2').bind(site, from),
  ]);
  const [groups, pages, used, via, clicks, out, fun, seen, features, objects, dwell, sessions] = results.map(r => r.results);
  const visits = (rows, keyOf) => {
    const sets = new Map();
    for (const g of rows) {
      const k = keyOf(g);
      if (!sets.has(k)) sets.set(k, new Set());
      sets.get(k).add(`${g.day}|${g.visitor}`);
    }
    return [...sets].map(([name, s]) => ({ name, visits: s.size }));
  };
  const views = new Map();
  for (const g of groups) views.set(g.day, (views.get(g.day) ?? 0) + g.views);
  const refs = new Map();
  for (const g of groups) if (g.ref) refs.set(g.ref, (refs.get(g.ref) ?? 0) + g.refs);
  return {
    rowsRead: rowsRead(results),
    daily: visits(groups, g => g.day).map(d => ({ day: d.name, visits: d.visits, views: views.get(d.name) })),
    pages, used, via, clicks, out, fun, seen, features, objects, dwell,
    devices: visits(groups, g => g.device),
    countries: visits(groups, g => g.country),
    refs: [...refs].map(([name, n]) => ({ name, n })),
    me: visits(groups.filter(g => g.me), () => '')[0]?.visits ?? 0,
    sessions: sessions[0]?.n ?? 0, returning: sessions[0]?.back ?? 0,
  };
}

/** The same numbers from the anonymous daily rollup (usage/store.js, maintain), for the days from `from` to before `until`. */
async function rolledPart(db, site, from, until) {
  const base = 'FROM rollup WHERE env = ?1 AND day >= ?2 AND day < ?3';
  const q = sql => db.prepare(sql).bind(site, from, until);
  const results = await db.batch([
    q(`SELECT day, visits, n AS views ${base} AND kind = '_day'`),
    q(`SELECT name, SUM(n) AS views, SUM(visits) AS visits ${base} AND kind = '_page' GROUP BY name`),
    q(`SELECT name, SUM(n) AS n ${base} AND kind = 'use' GROUP BY name`),
    q(`SELECT detail, SUM(n) AS n ${base} AND kind = 'view' GROUP BY detail`),
    q(`SELECT name, detail, SUM(n) AS n, SUM(visits) AS visits ${base} AND kind = 'click' GROUP BY name, detail`),
    q(`SELECT name, detail, SUM(n) AS n ${base} AND kind = 'out' GROUP BY name, detail`),
    q(`SELECT kind, name, detail, SUM(n) AS n, SUM(visits) AS visits ${base} AND kind IN ('egg', 'pref') GROUP BY kind, name, detail`),
    q(`SELECT name, detail, SUM(visits) AS visits ${base} AND kind = 'seen' GROUP BY name, detail`),
    q(`SELECT kind, name, detail, SUM(n) AS n, SUM(visits) AS visits ${base} AND kind IN ('search', 'filter', 'game', 'auth') GROUP BY kind, name, detail`),
    q(`SELECT name AS obj, SUM(n) AS n, SUM(visits) AS visits ${base} AND kind = '_obj' GROUP BY name`),
    q(`SELECT name, SUM(total) AS total ${base} AND kind = 'dwell' GROUP BY name`),
    q(`SELECT name, SUM(visits) AS visits ${base} AND kind = '_device' GROUP BY name`),
    q(`SELECT name, SUM(visits) AS visits ${base} AND kind = '_country' GROUP BY name`),
    q(`SELECT name, SUM(n) AS n ${base} AND kind = '_ref' GROUP BY name`),
    q(`SELECT SUM(visits) AS visits ${base} AND kind = '_me'`),
    q(`SELECT SUM(n) AS n, SUM(CASE WHEN name = 'returning' THEN n ELSE 0 END) AS back ${base} AND kind = '_sessions'`),
  ]);
  const [daily, pages, used, via, clicks, out, fun, seen, features, objects, dwell, devices, countries, refs, me, sessions] = results.map(r => r.results);
  return {
    rowsRead: rowsRead(results),
    daily, pages, used, via, clicks, out, fun, seen, features, objects, dwell, devices, countries, refs,
    me: me[0]?.visits ?? 0, sessions: sessions[0]?.n ?? 0, returning: sessions[0]?.back ?? 0,
  };
}

/**
 * All the overview's numbers for one site and range. Finished days come from the anonymous daily rollup, which has far
 * fewer rows than the events it sums; only the days it doesn't cover yet (today, and yesterday until today's first
 * event) read the raw events. Visits add up across days (a visit is one visitor on one day), so the two parts combine
 * exactly. Visitors and players over the whole range come from the visitor rows, which keep each one's last day.
 * `until` (the first day not rolled up) is looked up when not given.
 */
export async function report(db, site, days, now = Date.now(), until) {
  await ensureSchema(db);
  const from = dayOf(now - (days - 1) * 86400000);
  const to = dayOf(now);
  const split = until === undefined ? await firstUnrolled(db, to) : until;
  const rawFrom = split && split > from ? split : from;
  const [rolled, raw, people] = await Promise.all([
    rawFrom > from ? rolledPart(db, site, from, rawFrom) : null,
    rawPart(db, site, rawFrom),
    db.prepare('SELECT COUNT(*) AS visitors, COUNT(DISTINCT player) AS players FROM visitors WHERE env = ?1 AND last_day >= ?2').bind(site, from).all(),
  ]);
  const parts = [rolled, raw].filter(Boolean);
  const all = key => parts.map(p => p[key]);
  const sum = key => parts.reduce((a, p) => a + p[key], 0);
  const daily = combine(all('daily'), ['day'], ['visits', 'views']).sort(by('day'));
  const reads = [...parts.map(p => p.rowsRead), people.meta?.rows_read];
  return {
    rowsRead: reads.every(n => Number.isFinite(n)) ? reads.reduce((a, b) => a + b, 0) : null,
    site, days, from, to, rolledTo: rolled ? dayOf(Date.parse(rawFrom) - 86400000) : null,
    daily,
    pages: combine(all('pages'), ['name'], ['views', 'visits']).sort(by('-views', 'name')),
    used: combine(all('used'), ['name'], ['n']),
    via: combine(all('via'), ['detail'], ['n']).sort(by('-n', 'detail')),
    clicks: combine(all('clicks'), ['name', 'detail'], ['n', 'visits']).sort(by('-n', 'name', 'detail')).slice(0, 60),
    out: combine(all('out'), ['name', 'detail'], ['n']).sort(by('-n', 'name', 'detail')).slice(0, 30),
    fun: combine(all('fun'), ['kind', 'name', 'detail'], ['n', 'visits']).sort(by('-n', 'kind', 'name', 'detail')),
    devices: combine(all('devices'), ['name'], ['visits']).sort(by('-visits', 'name')),
    countries: combine(all('countries'), ['name'], ['visits']).sort(by('-visits', 'name')).slice(0, 15),
    refs: combine(all('refs'), ['name'], ['n']).sort(by('-n', 'name')).slice(0, 15),
    // Most visits first: roughly the order down the page, as fewer people reach each section further down.
    seen: combine(all('seen'), ['name', 'detail'], ['visits']).sort(by('name', '-visits', 'detail')).slice(0, 200),
    features: combine(all('features'), ['kind', 'name', 'detail'], ['n', 'visits']).sort(by('-n', 'kind', 'name', 'detail')).slice(0, 80),
    objects: combine(all('objects'), ['obj'], ['n', 'visits']).sort(by('-n', 'obj')).slice(0, 30),
    dwell: combine(all('dwell'), ['name'], ['total']),
    me: sum('me'), visits: daily.reduce((a, d) => a + d.visits, 0), views: daily.reduce((a, d) => a + d.views, 0),
    visitors: people.results[0]?.visitors ?? 0, players: people.results[0]?.players ?? 0,
    sessions: sum('sessions'), returning: sum('returning'),
  };
}

/** Every day of the range, so days without visits show as gaps rather than disappearing. */
function fillDays(r) {
  const byDay = new Map(r.daily.map(d => [d.day, d]));
  const out = [];
  for (let t = Date.parse(r.from); dayOf(t) <= r.to; t += 86400000) out.push(byDay.get(dayOf(t)) ?? { day: dayOf(t), visits: 0, views: 0 });
  return out;
}

function dailyChart(r) {
  const days = fillDays(r);
  const W = 720, H = 160, top = 16, bottom = 22, left = 4;
  const max = Math.max(1, ...days.map(d => d.visits));
  const step = (W - left) / days.length;
  const bw = Math.max(1, step - 2);
  const y = v => top + (H - top - bottom) * (1 - v / max);
  const base = H - bottom;
  const bars = days.map((d, i) => {
    const x = left + i * step;
    const h = base - y(d.visits);
    const r4 = Math.min(4, bw / 2, h);
    const shape = h <= 0 ? '' : `<path d="M${x},${base} v${-(h - r4)} q0,${-r4} ${r4},${-r4} h${bw - 2 * r4} q${r4},0 ${r4},${r4} v${h - r4} z" fill="${BAR}"/>`;
    return `<g><rect x="${x}" y="${top}" width="${step}" height="${base - top}" fill="transparent"/>${shape}<title>${esc(d.day)}: ${num(d.visits)} visits, ${num(d.views)} page views</title></g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Visits per day, ${esc(r.from)} to ${esc(r.to)}; peak ${num(max)}">
    <line x1="0" x2="${W}" y1="${base}" y2="${base}" class="axis"/>
    <line x1="0" x2="${W}" y1="${top}" y2="${top}" class="grid"/>
    <text x="${W}" y="${top - 4}" text-anchor="end" class="tick">${num(max)} visits</text>
    ${bars}
    <text x="${left}" y="${H - 6}" class="tick">${esc(r.from)}</text>
    <text x="${W}" y="${H - 6}" text-anchor="end" class="tick">${esc(r.to)}</text>
  </svg>`;
}

/** A player's name (from the site's players.json, else what their browser sent), linked to their person view. */
export function playerLink(id, names, extra = '') {
  return `<a href="?view=person&amp;player=${esc(id)}${extra}">${esc(names.get(Number(id)) ?? `player ${id}`)}</a>`;
}

/** Links for a page's object (p123, m456, p1|p2): players to their person view, maps to the site. */
export function objectLink(obj, names, extra = '') {
  return String(obj).split('|').map(o => (o[0] === 'p' ? playerLink(o.slice(1), names, extra)
    : `<a href="${esc(CONFIG.production)}/#/map/${esc(o.slice(1))}">map ${esc(o.slice(1))}</a>`)).join(' vs ');
}

/** The page around every view: title, view tabs, range and site chips, and the notes at the bottom. */
export function shell(r, { view, title, body, nonce = '', query = '' }) {
  const ranges = view === 'overview' ? RANGES : RANGES.filter(d => d <= RAW_MAX);
  const link = (days, site, v = view) => `?view=${v}&amp;days=${days}&amp;site=${site}${v === view ? query : ''}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Usage · PT Catch</title>
<style>${CSS}</style></head><body><main>
<h1>${title}</h1>
<p class="muted">${esc(r.from)} to ${esc(r.to)} (UTC). A <b>visit</b> is one visitor on one day; a <b>session</b> ends after 30 minutes without activity.${r.rolledTo ? ` Up to ${esc(r.rolledTo)} from the anonymous daily totals.` : ''}</p>
${r.asOf ? `<p class="muted">Figures from ${esc(new Date(r.asOf).toISOString().slice(11, 16))} UTC, kept for ${CACHE_SECONDS / 60} minutes. <a href="${link(r.days, r.site)}&amp;fresh=1">Refresh</a></p>` : ''}
${r.capped ? `<p class="cap"><b>Counting is paused until midnight UTC:</b> today reached the cap of ${num(DAILY_EVENT_CAP)} events that keeps the database inside Cloudflare's free plan (usage/store.js).</p>` : ''}
<nav class="views" aria-label="Views">${Object.entries(VIEWS).map(([k, v]) => `<a href="${link(k === 'overview' ? r.days : Math.min(r.days, RAW_MAX), r.site, k)}"${k === view ? ' aria-current="page"' : ''}>${v}</a>`).join('')}</nav>
<div class="bar">
  <span class="chips">${ranges.map(d => `<a href="${link(d, r.site)}"${d === r.days ? ' aria-current="true"' : ''}>${d} days</a>`).join(' ')}</span>
  <span class="chips">${Object.entries(SITES).map(([k, v]) => `<a href="${link(r.days, k)}"${k === r.site ? ' aria-current="true"' : ''}>${esc(v)}</a>`).join(' ')}</span>
  <a class="button" href="?export=json&amp;days=${r.days}&amp;site=${r.site}${query}">Export as JSON</a>
</div>
${body}
<div class="note">
<p><b>What's recorded</b> is on the site's privacy page (#/privacy). Raw events, with visitor, session and player ids, are kept ${RAW_KEEP_DAYS} days; anonymous daily totals ${ROLLUP_KEEP_DAYS} days.
Browsers with Do Not Track or Global Privacy Control are never counted.</p>
<p><b>Export as JSON</b> downloads the data behind Overview, People and Health for this site and range as one file${view === 'person' ? ', with this person’s' : ''} (People and Health go back ${RAW_MAX} days at most).
It reads the database about three times as much as one view. The file holds visitor and player ids, which the site only keeps ${RAW_KEEP_DAYS} days: delete it once you're done with it.</p>
<p><b>Your own visits:</b> <span id="me-state">counted on this browser</span>. <button type="button" id="me-toggle">Don't count this browser</button></p>
</div>
</main>
<script nonce="${esc(nonce)}">
(() => {
  const state = document.getElementById('me-state'), button = document.getElementById('me-toggle');
  const off = () => { try { return localStorage.getItem('ptctb:notrack') === '1'; } catch { return false; } };
  const draw = () => { state.textContent = off() ? 'not counted on this browser' : 'counted on this browser'; button.textContent = off() ? 'Count this browser again' : "Don't count this browser"; };
  button.addEventListener('click', () => { try { off() ? localStorage.removeItem('ptctb:notrack') : localStorage.setItem('ptctb:notrack', '1'); } catch {} draw(); });
  draw();
})();
</script></body></html>`;
}

export function renderDashboard(r, { nonce = '', names = new Map() } = {}) {
  const usedBy = new Map(r.used.map(u => [u.name, u.n]));
  const dwellBy = new Map(r.dwell.map(d => [d.name, d.total]));
  const maxVisits = Math.max(0, ...r.pages.map(p => p.visits));
  const sectionVisits = new Map();
  for (const p of r.pages) sectionVisits.set(p.name.split('/')[0], (sectionVisits.get(p.name.split('/')[0]) ?? 0) + p.visits);
  const unused = SECTIONS.filter(s => !sectionVisits.has(s));
  const phone = r.devices.find(d => d.name === 'phone')?.visits ?? 0;
  const viaTotal = r.via.reduce((a, v) => a + v.n, 0);
  const query = `&amp;days=${Math.min(r.days, RAW_MAX)}&amp;site=${r.site}`;

  const pagesTable = table(
    ['Page', { label: 'Views', num: true }, { label: 'Visits', num: true }, 'Share of visits', { label: 'Time per view', num: true }, { label: 'Used a control', num: true }],
    r.pages.map(p => [td(esc(p.name)), td(num(p.views), 'num'), td(num(p.visits), 'num'), td(`${meter(p.visits, maxVisits)} ${pct(p.visits, r.visits)}`),
      td(dwellBy.get(p.name) ? duration(dwellBy.get(p.name) / 1000 / p.views) : '–', 'num'),
      td(usedBy.has(p.name) ? pct(usedBy.get(p.name), p.views) : '–', 'num')]),
    'No page views in this period.');

  const body = `
<div class="tiles">
  <div class="tile"><b>${num(r.visits)}</b><span>visits</span></div>
  ${r.visitors === null ? '' : `<div class="tile"><b>${num(r.visitors)}</b><span>visitors</span></div>`}
  <div class="tile"><b>${num(r.views)}</b><span>page views</span></div>
  <div class="tile"><b>${r.visits ? (r.views / r.visits).toFixed(1) : '–'}</b><span>pages per visit</span></div>
  <div class="tile"><b>${pct(r.returning, r.sessions)}</b><span>of sessions by a returning visitor</span></div>
  <div class="tile"><b>${pct(phone, r.visits)}</b><span>of visits on a phone</span></div>
  <div class="tile"><b>${pct(r.me, r.visits)}</b><span>of visits signed in (or, before, with "This is me" set)</span></div>
  ${r.players === null ? '' : `<div class="tile"><b>${num(r.players)}</b><span>known players</span></div>`}
</div>

<h2>Visits per day</h2>
<div class="card">${dailyChart(r)}</div>

<h2>Pages</h2>
<p class="muted">"Time per view": time with the page visible, per view. "Used a control": share of that page's views where the visitor typed in a field or changed a filter, toggle or select.</p>
${pagesTable}
${unused.length ? `<p class="warn">Not opened at all in this period: <b>${unused.map(esc).join(', ')}</b>.</p>` : ''}

<h2>Most-viewed profiles and maps</h2>
<p class="muted">Which players and maps people open (player pages, recaps, comparisons, map pages). Names link to what that player does on the site.</p>
${table(['Player or map', { label: 'Views', num: true }, { label: 'Visits', num: true }], r.objects.map(o => [td(objectLink(o.obj, names, query)), td(num(o.n), 'num'), td(num(o.visits), 'num')]), 'No profile or map views yet.')}

<h2>Features</h2>
<p class="muted">Searches (the shape of what was typed, never the text), filters, sorts and tabs that change the address, game results and sign-ins. Top 80.</p>
${table(['Feature', 'Page', 'What', { label: 'Times', num: true }, { label: 'Visits', num: true }],
  r.features.map(f => [td(esc(FEATURES[f.kind] ?? f.kind)), td(esc(f.name)), td(esc(f.detail)), td(num(f.n), 'num'), td(num(f.visits), 'num')]), 'No feature use recorded yet.')}

<h2>How far people read</h2>
<p class="muted">For each page, the share of its visits that scrolled each section heading into view, top of the page first. A section few people reach is a candidate to move up, shorten or cut.</p>
${table(['Page', 'Section', { label: 'Visits that saw it', num: true }, 'Share of the page’s visits'],
  r.seen.map(s => {
    const total = r.pages.filter(p => p.name === s.name).reduce((a, p) => a + p.visits, 0);
    return [td(esc(s.name)), td(esc(s.detail)), td(num(s.visits), 'num'), td(`${meter(s.visits, total)} ${pct(s.visits, total)}`)];
  }), 'No sections seen yet.')}

<div class="cols">
<div><h2>How people move around</h2>
<p class="muted">What the visitor clicked to open each page.</p>
${table(['Way in', { label: 'Page views', num: true }, 'Share'], r.via.map(v => [td(esc(VIA[v.detail] ?? v.detail)), td(num(v.n), 'num'), td(`${meter(v.n, viaTotal)} ${pct(v.n, viaTotal)}`)]))}</div>
<div><h2>Links out</h2>
${table(['Site', 'From page', { label: 'Clicks', num: true }], r.out.map(o => [td(esc(o.name)), td(esc(o.detail)), td(num(o.n), 'num')]))}</div>
</div>

<h2>Buttons pressed</h2>
<p class="muted">Every button, toggle and checkbox inside the pages, by label (digits shown as #). Top 60.</p>
${table(['Page', 'Button', { label: 'Presses', num: true }, { label: 'Visits', num: true }], r.clicks.map(c => [td(esc(c.name)), td(esc(c.detail)), td(num(c.n), 'num'), td(num(c.visits), 'num')]))}

<div class="cols">
<div><h2>Easter eggs and settings</h2>
${table(['What', '', { label: 'Times', num: true }, { label: 'Visits', num: true }], r.fun.map(f => [td(f.kind === 'egg' ? 'Easter egg' : 'Setting'), td(esc(`${f.name}${f.detail ? ` (${f.detail})` : ''}`)), td(num(f.n), 'num'), td(num(f.visits), 'num')]))}</div>
<div><h2>Screens</h2>
${table(['Screen', { label: 'Visits', num: true }], r.devices.map(d => [td(esc(d.name || 'unknown')), td(num(d.visits), 'num')]))}</div>
<div><h2>Countries</h2>
${table(['Country', { label: 'Visits', num: true }], r.countries.map(c => [td(esc(c.name || '??')), td(num(c.visits), 'num')]))}</div>
<div><h2>Came from</h2>
${table(['Site', { label: 'Visits started there', num: true }], r.refs.map(x => [td(esc(x.name)), td(num(x.n), 'num')]), 'No referring sites yet (Discord links often send none).')}</div>
</div>`;
  return shell(r, { view: 'overview', nonce, title: `Who uses what on ${esc(SITES[r.site] ?? r.site)}`, body });
}

/**
 * Player names from the site's own data (players.json on R2, the same file the site loads), so the dashboard can
 * name players who were only looked at. Empty when it can't be fetched: names then come from what browsers sent.
 */
export async function playerNames(dataUrl = CONFIG.data) {
  try {
    const get = url => fetch(url, { signal: AbortSignal.timeout(3000), cf: { cacheTtl: 3600 } }).then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    const meta = await get(`${dataUrl}meta.json`);
    const file = meta.files?.['players.json'] ? hashedName('players.json', meta.files['players.json']) : 'players.json';
    return new Map((await get(`${dataUrl}${file}`)).map(p => [p.id, p.name]));
  } catch {
    return new Map();
  }
}

/**
 * Everything behind the dashboard for one site and range, for the Export link (?export=json): the overview, people and
 * health reports, and one person's from their page, as they come out of the database. So the rows every tile and table
 * is worked out from, not the percentages. People, health and person read raw events, so they stop at RAW_MAX days.
 */
export async function exportData(db, site, days, who, now = Date.now(), names, until) {
  const rawDays = Math.min(days, RAW_MAX);
  const [overview, people, health, person] = await Promise.all([
    report(db, site, days, now, until),
    peopleReport(db, site, rawDays, now), healthReport(db, site, rawDays, now),
    who ? personReport(db, site, rawDays, who, now) : undefined,
  ]);
  const reads = [overview, people, health, person].filter(Boolean).map(r => r.rowsRead);
  // Names for the player ids in the file only, not the whole of players.json.
  const known = new Map([...people.names, ...(person?.names ?? []), ...(names ?? await playerNames())]);
  const ids = new Set([
    ...people.players.map(p => p.player), ...(who?.player ? [who.player] : []),
    ...[...overview.objects, ...[...people.playerObjs.values()].flat(), ...(person?.objects ?? []), ...(person?.latest ?? [])]
      .flatMap(o => String(o.obj ?? '').split('|').filter(x => x[0] === 'p').map(x => Number(x.slice(1)))),
  ]);
  const data = {
    exported: new Date(now).toISOString(), site, host: SITES[site] ?? site, days,
    names: Object.fromEntries([...ids].filter(id => known.has(id)).map(id => [id, known.get(id)])),
    overview, people, health, person,
  };
  return {
    rowsRead: reads.every(n => n !== null) ? reads.reduce((a, b) => a + b, 0) : null,
    file: `ptcatch-usage-${site}-${overview.from}-to-${overview.to}.json`,
    // The reports keep some lists as Maps (by session, by player); rowsRead is the dashboard's own bookkeeping.
    json: JSON.stringify(data, (key, value) => (key === 'rowsRead' ? undefined : value instanceof Map ? Object.fromEntries(value) : value)),
  };
}

const newNonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

function htmlPage(body, nonce) {
  return new Response(body, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
    },
  });
}

/**
 * Where a built page is kept in Cloudflare's cache: one key per view, range, site and person. The path holds a hash of
 * the password, so nobody without it can name the key, and a new password starts afresh.
 */
async function cacheKey(url, password, { view, days, site, who }) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`stats-cache|${password}`)));
  const tag = [...hash.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
  const person = who ? `&who=${who.player ?? who.visitor}` : '';
  return new Request(`${url.origin}/stats/cached/${tag}?view=${view}&days=${days}&site=${site}${person}`);
}

/**
 * Handles GET /stats. Options are for tests: `names` (player id → name) skips fetching players.json, and `cache`
 * stands in for Cloudflare's (caches.default; none in Node).
 */
export async function stats(request, env, now = Date.now(), { names, cache = globalThis.caches?.default } = {}) {
  const plain = (status, text, extra = {}) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...extra } });
  if (!env.STATS_PASSWORD) return plain(503, 'The dashboard is off: set the STATS_PASSWORD secret on the Pages project.');
  if (!(await authorised(request, env.STATS_PASSWORD))) return plain(401, 'Sign in to see the usage dashboard.', { 'www-authenticate': 'Basic realm="PT-CTB usage", charset="UTF-8"' });
  if (!env.USAGE) return plain(503, 'No database: bind a D1 database as USAGE on the Pages project.');
  const url = new URL(request.url);
  const player = Number(url.searchParams.get('player'));
  const visitor = url.searchParams.get('visitor') ?? '';
  const who = Number.isSafeInteger(player) && player > 0 ? { player } : /^[0-9a-f]{16}$/.test(visitor) ? { visitor } : null;
  const view = who ? 'person' : Object.hasOwn(VIEWS, url.searchParams.get('view') ?? '') ? url.searchParams.get('view') : 'overview';
  const asked = Number(url.searchParams.get('days'));
  const days = RANGES.includes(asked) && (view === 'overview' || asked <= RAW_MAX) ? asked : DEFAULT_DAYS;
  const site = Object.hasOwn(SITES, url.searchParams.get('site') ?? '') ? url.searchParams.get('site') : 'prod';
  const exporting = url.searchParams.get('export') === 'json';

  // The same page built less than CACHE_SECONDS ago: no database reads at all. Its script gets a new nonce.
  const key = !exporting && cache ? await cacheKey(url, env.STATS_PASSWORD, { view, days, site, who }) : null;
  if (key && url.searchParams.get('fresh') !== '1') {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) {
      const nonce = newNonce();
      return htmlPage((await hit.text()).replaceAll(hit.headers.get('x-stats-nonce'), nonce), nonce);
    }
  }

  // Free-plan guard: a long range over a busy year could read millions of rows (D1 Free: 5,000,000 a day, then every
  // query fails until midnight UTC), so a report that would take today's reads past DAILY_READ_BUDGET isn't run.
  const db = env.USAGE;
  await ensureSchema(db);
  const today = dayOf(now);
  const from = range => dayOf(now - (range - 1) * 86400000);
  const used = await usedToday(db, today);
  // The overview reads the rollup up to the first day it doesn't cover, and raw events from there.
  const until = view === 'overview' || exporting ? await firstUnrolled(db, today) : undefined;
  const rawFrom = until && until > from(days) ? until : from(days);
  const [inRange, inTail, inRaw] = await Promise.all([eventsSince(db, from(days)), eventsSince(db, rawFrom), eventsSince(db, from(Math.min(days, RAW_MAX)))]);
  const overviewCost = READS_PER_ROLLED_EVENT * (inRange - inTail) + READS_PER_TAIL_EVENT * inTail;
  // An export runs the people and health reports too (and the person's, from their page), all over the raw events.
  const estimate = exporting ? overviewCost + (who ? 3 : 2) * READS_PER_EVENT * inRaw
    : view === 'overview' ? overviewCost : READS_PER_EVENT * inRange;
  if (used.reads + estimate > DAILY_READ_BUDGET) {
    return plain(429, `Not run: the last ${days} days would read about ${estimate.toLocaleString('en-GB')} rows, and ${used.reads.toLocaleString('en-GB')} `
      + `of today's budget of ${DAILY_READ_BUDGET.toLocaleString('en-GB')} are used (Cloudflare D1's free plan allows 5,000,000 a day). `
      + 'Pick a shorter range, or come back after midnight UTC.', { 'retry-after': '3600' });
  }
  if (exporting) {
    const out = await exportData(db, site, days, who, now, names, until);
    await noteReads(db, today, out.rowsRead ?? estimate);
    return new Response(out.json, {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="${out.file}"`,
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex',
      },
    });
  }
  const r = view === 'people' ? await peopleReport(db, site, days, now)
    : view === 'health' ? await healthReport(db, site, days, now)
      : view === 'person' ? await personReport(db, site, days, who, now)
        : await report(db, site, days, now, until);
  await noteReads(db, today, r.rowsRead ?? estimate);
  r.capped = used.events >= DAILY_EVENT_CAP;
  r.asOf = now;
  const nonce = newNonce();
  // Names of the players in the report: the site's players.json first, then the names visitors' browsers sent.
  const known = new Map([...(r.names ?? []), ...(names ?? (view === 'health' ? new Map() : await playerNames()))]);
  const parts = { nonce, names: known, shell, playerLink, objectLink, site: SITES[r.site] ?? r.site };
  const body = view === 'people' ? renderPeople(r, parts)
    : view === 'health' ? renderHealth(r, parts)
      : view === 'person' ? renderPerson(r, parts)
        : renderDashboard(r, { nonce, names: known });
  if (key) {
    const kept = new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': `max-age=${CACHE_SECONDS}`, 'x-stats-nonce': nonce } });
    await cache.put(key, kept).catch(() => {}); // a page that isn't kept is just built again next time
  }
  return htmlPage(body, nonce);
}
