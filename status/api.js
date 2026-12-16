// GET /api/admin/status: what the owner's status page (/admin?tab=status) shows, for admins only. One answer with what
// keeps the site running and how close it is to the free plan's limits:
//
//   cloudflare  the account's own usage, from Cloudflare's API (status/cloudflare.js): Functions requests and D1 rows
//               today, R2 operations this month, D1 and R2 storage, Pages builds this month. Needs CF_ACCOUNT_ID and
//               CF_API_TOKEN (SETUP-HOSTING.md §10); null without them, and the page says how to add them.
//   databases   each bound D1 database's size, as D1 reports it after a query (meta.size_after), and its tables.
//   bot         the bot's clock (when it last pulled the inbox), the requests waiting for it, and what it decided in
//               the last 7 days, refusals by code.
//   players     sign-ins (everyone, and active and new in 7 and 30 days), today's daily game, requests in 7 days.
//   top10       this season's ballots by kind and status, and the flagged write-ups waiting for a mod.
//   usage       the usage counts' own daily caps (usage/store.js) and the last 14 days against them, visitors today,
//               and the JavaScript errors browsers reported today and yesterday.
//   data        meta.json on data.ptcatch.com: when the export last changed, the dump, the totals, how many files.
//   domain      when the site's domain registration runs out (RDAP).
//   setup       which bindings and secrets this copy has: true or false, never a value.
//
// Each section is read on its own: one that fails comes back as { error } and the others still show. A missing
// binding is null. The D1 queries read a few thousand rows at most (the requests table three times, the rest by
// index or primary key); `cost.rowsRead` says how many this answer took. Nothing here writes.

import { sessionOf } from '../signin/session.js';
import { ADMIN_DEFAULT, adminIds, json, problem } from '../economy/api.js';
import { lisbonDay } from '../economy/store.js';
import { DAILY_EVENT_CAP, DAILY_READ_BUDGET, DAILY_WRITE_CAP, RAW_KEEP_DAYS, SOURCE_DAILY_CAP, dayOf, envOf } from '../usage/store.js';
import { phaseOf, seasonOf } from '../top10/season.js';
import { CONFIG } from '../assets/js/config.js';
import { cloudflareUsage } from './cloudflare.js';

const nowSec = () => Math.floor(Date.now() / 1000);

/** The bindings and secrets the page lists as set or missing (SETUP-HOSTING.md says what each is for). */
export const SETUP = ['ECONOMY', 'USAGE', 'REPLAYS', 'OSU_CLIENT_ID', 'OSU_CLIENT_SECRET', 'DAILY_SEED', 'ECONOMY_INBOX_KEY',
  'STATS_PASSWORD', 'ADMIN_OSU_IDS', 'CF_ACCOUNT_ID', 'CF_API_TOKEN'];

/** The D1 bindings whose size and tables the page shows. */
const DATABASES = ['ECONOMY', 'USAGE'];

/** A section that failed: its error, short, without a stack. */
const failed = e => ({ error: String(e?.message ?? e).slice(0, 300) });

/** Runs a section; a throw becomes { error }. */
const section = async read => {
  try {
    return await read();
  } catch (e) {
    return failed(e);
  }
};

/** Rows D1 says the results read (0 where it doesn't say: the local stand-in, which only sometimes counts). */
const readOf = results => results.reduce((sum, r) => sum + (Number(r?.meta?.rows_read) || 0), 0);

/** Null for the response when an admin asked; otherwise the Response to send instead. */
async function refuse(request, env, now) {
  if (!env.OSU_CLIENT_SECRET) return problem('Sign-in isn’t set up on this copy of the site, so it can’t tell who’s an admin.', 503);
  const osuId = await sessionOf(request, env, now);
  if (!osuId) return problem('Sign in with osu! first (or again: a sign-in lasts 30 days).', 401);
  return adminIds(env).includes(osuId) ? null : problem('Admins only.', 403);
}

// ---- D1 ---------------------------------------------------------------------------------------------------------------

/** A bound database's size in bytes (null where D1 doesn't say) and its tables, from one cheap query. */
async function database(db, cost) {
  const result = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name").all();
  cost.rowsRead += readOf([result]);
  const size = Number(result.meta?.size_after);
  return { bytes: Number.isFinite(size) && size > 0 ? size : null, tables: result.results.map(r => r.name) };
}

/** The bot's side of the inbox, and the players' use of it, from the Bananas database. */
async function economy(db, now, cost) {
  const week = now - 7 * 86400, month = now - 30 * 86400;
  const results = await db.batch([
    db.prepare("SELECT value FROM inbox_state WHERE key = 'clock'"),
    db.prepare("SELECT COUNT(*) AS n, MIN(created) AS oldest, COALESCE(SUM(kind LIKE 'admin.%'), 0) AS admin FROM requests WHERE status = 'pending'"),
    db.prepare("SELECT status, COALESCE(code, '') AS code, COUNT(*) AS n FROM requests WHERE status != 'pending' AND decided >= ?1 GROUP BY status, code ORDER BY n DESC").bind(week),
    db.prepare("SELECT COUNT(*) AS n FROM requests WHERE created >= ?1 AND kind NOT LIKE 'admin.%' AND kind NOT LIKE 'top10.%' AND kind != 'settings.set'").bind(week),
    db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(last >= ?1), 0) AS active7, COALESCE(SUM(last >= ?2), 0) AS active30,
      COALESCE(SUM(first >= ?1), 0) AS new7, COALESCE(SUM(first >= ?2), 0) AS new30 FROM signins`).bind(week, month),
    db.prepare('SELECT COUNT(*) AS played, COALESCE(SUM(solved), 0) AS solved FROM daily_game WHERE day = ?1').bind(lisbonDay(now)),
  ]);
  cost.rowsRead += readOf(results);
  const [clockRow, pending, decided, asked, signins, daily] = results.map(r => r.results);
  let clock = null;
  try {
    const c = JSON.parse(clockRow[0]?.value ?? 'null');
    if (Number.isSafeInteger(c?.last)) clock = { last: c.last, next: Number.isSafeInteger(c.next) ? c.next : null };
  } catch { /* no clock yet */ }
  const count = status => decided.filter(r => r.status === status).reduce((sum, r) => sum + r.n, 0);
  return {
    bot: {
      clock,
      pending: { n: pending[0]?.n ?? 0, oldest: pending[0]?.oldest ?? null, admin: pending[0]?.admin ?? 0 },
      week: {
        accepted: count('accepted'), rejected: count('rejected'),
        refusals: decided.filter(r => r.status === 'rejected').map(r => ({ code: r.code, n: r.n })),
      },
    },
    players: {
      signins: { total: signins[0]?.total ?? 0, active7: signins[0]?.active7 ?? 0, active30: signins[0]?.active30 ?? 0, new7: signins[0]?.new7 ?? 0, new30: signins[0]?.new30 ?? 0 },
      daily: { day: lisbonDay(now), played: daily[0]?.played ?? 0, solved: daily[0]?.solved ?? 0 },
      requests7: asked[0]?.n ?? 0,
    },
  };
}

/** This season's Top 10: its phase, ballots by kind and status, and what waits for a mod. */
async function top10(db, env, now, cost) {
  const season = seasonOf(env);
  const year = season.year;
  const results = await db.batch([
    db.prepare('SELECT kind, status, COUNT(*) AS n FROM top10_ballots WHERE year = ?1 GROUP BY kind, status').bind(year),
    db.prepare(`SELECT COUNT(*) AS n FROM top10_writeups w JOIN top10_ballots b ON b.year = w.year AND b.kind = w.kind AND b.osu_id = w.voter
      WHERE w.year = ?1 AND b.status != 'draft' AND w.flags != '' AND w.mod = 'ok'`).bind(year),
    db.prepare("SELECT COUNT(*) AS n FROM top10_plays WHERE year = ?1 AND status = 'ok'").bind(year),
    db.prepare('SELECT kind FROM top10_results WHERE year = ?1').bind(year),
  ]);
  cost.rowsRead += readOf(results);
  const [ballots, flagged, plays, finalized] = results.map(r => r.results);
  const by = kind => Object.fromEntries(['submitted', 'draft', 'void'].map(s => [s, ballots.find(b => b.kind === kind && b.status === s)?.n ?? 0]));
  return {
    year, phase: phaseOf(season, now), opens: season.at.opens, closes: season.at.closes, reveal: season.at.reveal,
    ballots: { year: by('year'), alltime: by('alltime') },
    flagged: flagged[0]?.n ?? 0, plays: plays[0]?.n ?? 0, finalized: finalized.map(r => r.kind),
  };
}

/** The usage counts' own guards (usage/store.js) and what they counted lately, from the usage database. */
async function usage(db, now, cost) {
  const ms = now * 1000;
  const today = dayOf(ms), yesterday = dayOf(ms - 86400000), from = dayOf(ms - 13 * 86400000);
  const results = await db.batch([
    db.prepare('SELECT day, events, writes, reads FROM quota WHERE day >= ?1 ORDER BY day').bind(from),
    db.prepare(`SELECT env, COUNT(*) AS sessions, COUNT(DISTINCT visitor) AS visitors, COUNT(DISTINCT player) AS players
      FROM sessions WHERE env IN ('prod', 'dev') AND day = ?1 GROUP BY env`).bind(today),
    db.prepare("SELECT env, day, COUNT(*) AS n FROM events WHERE env IN ('prod', 'dev') AND day IN (?1, ?2) AND kind = 'err' GROUP BY env, day").bind(today, yesterday),
    db.prepare('SELECT COALESCE(SUM(events), 0) AS events, MIN(day) AS since FROM quota'),
  ]);
  cost.rowsRead += readOf(results);
  const [quota, sessions, errors, kept] = results.map(r => r.results);
  const day = quota.find(q => q.day === today) ?? { events: 0, writes: 0, reads: 0 };
  return {
    today: { day: today, events: day.events, writes: day.writes, reads: day.reads },
    caps: { events: DAILY_EVENT_CAP, writes: DAILY_WRITE_CAP, reads: DAILY_READ_BUDGET, source: SOURCE_DAILY_CAP },
    days: quota.map(q => ({ day: q.day, events: q.events, writes: q.writes, reads: q.reads })),
    visitors: Object.fromEntries(sessions.map(s => [s.env, { sessions: s.sessions, visitors: s.visitors, players: s.players }])),
    errors: Object.fromEntries(['prod', 'dev'].map(env => [env, { today: errors.find(e => e.env === env && e.day === today)?.n ?? 0, yesterday: errors.find(e => e.env === env && e.day === yesterday)?.n ?? 0 }])),
    kept: { events: kept[0]?.events ?? 0, since: kept[0]?.since ?? null, days: RAW_KEEP_DAYS },
  };
}

// ---- Outside the site -------------------------------------------------------------------------------------------------

/** What meta.json says about the export: when it last changed, the osu! dump it's from, its totals and files. */
async function data(fetcher, dataUrl) {
  const res = await fetcher(`${dataUrl}meta.json`, { signal: AbortSignal.timeout(5000), cf: { cacheTtl: 60 } });
  if (!res.ok) throw new Error(`${dataUrl}meta.json answered ${res.status}.`);
  const meta = await res.json();
  const totals = meta.totals && typeof meta.totals === 'object' ? meta.totals : {};
  return {
    url: dataUrl,
    generatedAt: Number.isSafeInteger(meta.generatedAt) ? meta.generatedAt : null,
    dump: typeof meta.dump === 'string' ? meta.dump : null,
    files: Object.keys(meta.files ?? {}).length,
    totals: Object.fromEntries(['players', 'scores', 'maps'].filter(k => Number.isFinite(totals[k])).map(k => [k, totals[k]])),
  };
}

/** RDAP servers for the domains the site could have; anything else asks rdap.org, which forwards to the right one. */
const RDAP = { com: 'https://rdap.verisign.com/com/v1/', net: 'https://rdap.verisign.com/net/v1/' };

/** When the site's domain registration runs out, and with whom, from RDAP (public, cached for a day). */
async function domain(fetcher, name) {
  const base = RDAP[name.split('.').pop()] ?? 'https://rdap.org/';
  const res = await fetcher(`${base}domain/${name}`, { signal: AbortSignal.timeout(5000), headers: { accept: 'application/rdap+json' }, cf: { cacheTtl: 86400, cacheEverything: true } });
  if (!res.ok) throw new Error(`RDAP answered ${res.status} for ${name}.`);
  const body = await res.json();
  const when = type => {
    const t = Date.parse(body.events?.find(e => e.eventAction === type)?.eventDate ?? '');
    return Number.isFinite(t) ? Math.floor(t / 1000) : null;
  };
  const registrar = body.entities?.find(e => e.roles?.includes('registrar'))?.vcardArray?.[1]?.find(v => v[0] === 'fn')?.[3];
  return { name, expires: when('expiration'), registered: when('registration'), registrar: typeof registrar === 'string' ? registrar.slice(0, 80) : null };
}

// ---- The endpoint -----------------------------------------------------------------------------------------------------

/**
 * Handles GET /api/admin/status. `fetcher` stands in for fetch in tests (meta.json, RDAP and Cloudflare's API).
 */
export async function adminStatus(request, env, now = nowSec(), { fetcher = fetch } = {}) {
  const refused = await refuse(request, env, now);
  if (refused) return refused;
  const cost = { rowsRead: 0 };
  const dataUrl = env.DATA_URL || CONFIG.data;
  const domainName = new URL(CONFIG.production).hostname;
  const [cloudflare, databases, eco, season, counts, exported, registration] = await Promise.all([
    env.CF_ACCOUNT_ID && env.CF_API_TOKEN ? section(() => cloudflareUsage(env, now, fetcher)) : null,
    Promise.all(DATABASES.map(async binding => ({ binding, ...(env[binding] ? await section(() => database(env[binding], cost)) : { missing: true }) }))),
    env.ECONOMY ? section(() => economy(env.ECONOMY, now, cost)) : null,
    env.ECONOMY ? section(() => top10(env.ECONOMY, env, now, cost)) : null,
    env.USAGE ? section(() => usage(env.USAGE, now, cost)) : null,
    section(() => data(fetcher, dataUrl)),
    section(() => domain(fetcher, domainName)),
  ]);
  const ids = adminIds(env);
  return json({
    at: now,
    site: envOf(new URL(request.url).hostname),
    // adminIds() hands back ADMIN_DEFAULT itself when ADMIN_OSU_IDS is unset or has no ids.
    admins: { ids, fromDefault: ids === ADMIN_DEFAULT },
    setup: Object.fromEntries(SETUP.map(key => [key, Boolean(env[key])])),
    cloudflare,
    databases,
    bot: eco && ('error' in eco ? eco : eco.bot),
    players: eco && ('error' in eco ? eco : eco.players),
    top10: season,
    usage: counts,
    data: exported,
    domain: registration,
    cost,
  });
}
