// node --test web/test/admin-status.test.mjs
// The admin panel's status tab drawn in Node in both languages: who gets it (signed out, a member, no sign-in here, the
// endpoint unreachable), every section from a full report, the page without Cloudflare's figures, and what lands in
// "Needs attention" (limits near or past, a month on course to pass one, the bot down, requests stuck, stale data, a
// domain running out, missing setup on the release site, parts that couldn't be read).

import test from 'node:test';
import assert from 'node:assert/strict';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { BOT_LATE, bytes, count, daysChart, issues, levelOf, projected, render } from '../src/views/admin-status.ts';
import { PT } from '../../assets/js/core/pt.js';

// 2026-12-16 14:00 UTC.
const NOW = Date.UTC(2026, 11, 16, 14) / 1000;
const DAY0 = Date.UTC(2026, 11, 16) / 1000;
const MONTH0 = Date.UTC(2026, 11, 1) / 1000;
const ADMIN = 3821475;
const ctxFor = (lang = 'en', me = ADMIN) => {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => NOW, timeZone: 'UTC' }), now: () => NOW, data: 'https://data.example/', me };
};
const iso = t => new Date(t * 1000).toISOString().slice(0, 10);

/** A report as GET /api/admin/status answers it, everything fine; `over` changes parts. */
function report(over = {}) {
  const days = Array.from({ length: 30 }, (_, i) => ({ day: iso(DAY0 - (29 - i) * 86400), requests: 20_000 + i * 100, rowsRead: 1_000_000 + i, rowsWritten: 20_000 }));
  return {
    at: NOW,
    site: 'prod',
    admins: { ids: [3821475, 6205809], fromDefault: true },
    setup: { ECONOMY: true, USAGE: true, REPLAYS: true, OSU_CLIENT_ID: true, OSU_CLIENT_SECRET: true, DAILY_SEED: true, ECONOMY_INBOX_KEY: true, STATS_PASSWORD: true, ADMIN_OSU_IDS: false, CF_ACCOUNT_ID: true, CF_API_TOKEN: true },
    cloudflare: {
      day: '2026-12-16', month: '2026-12', monthStart: MONTH0,
      limits: [
        { key: 'requests', used: 22_900, limit: 100_000, per: 'day', resets: DAY0 + 86400 },
        { key: 'd1Read', used: 1_000_029, limit: 5_000_000, per: 'day', resets: DAY0 + 86400 },
        { key: 'd1Written', used: 20_000, limit: 100_000, per: 'day', resets: DAY0 + 86400 },
        { key: 'd1Storage', used: 93e6, limit: 5e9, per: 'size', resets: null },
        { key: 'd1Database', used: 91e6, limit: 500e6, per: 'size', resets: null, name: 'ptctb-usage' },
        { key: 'r2Storage', used: 69e6, limit: 10e9, per: 'size', resets: null },
        { key: 'r2ClassA', used: 72_000, limit: 1_000_000, per: 'month', resets: Date.UTC(2027, 0, 1) / 1000 },
        { key: 'r2ClassB', used: 400_000, limit: 10_000_000, per: 'month', resets: Date.UTC(2027, 0, 1) / 1000 },
        { key: 'builds', used: 120, limit: 500, per: 'month', resets: Date.UTC(2027, 0, 1) / 1000 },
      ],
      days,
      requests: { today: 22_900, pages: 22_000, scripts: [{ name: 'other-worker', kind: 'worker', requests: 900, errors: 2 }] },
      databases: [{ id: 'db-usage', name: 'ptctb-usage', bytes: 91e6, rowsRead: 900_000, rowsWritten: 19_000 }, { id: 'db-eco', name: 'ptctb-economy', bytes: 2e6, rowsRead: 100_029, rowsWritten: 1_000 }],
      buckets: [{ name: 'ptcatch-data', bytes: 53e6, objects: 710, classA: 70_000, classB: 400_000 }, { name: 'ptcatch-state', bytes: 16e6, objects: 4, classA: 2_000, classB: 0 }],
      builds: {
        project: 'pt-ctb', month: 120, capped: false,
        last: { at: NOW - 3600, env: 'preview', branch: 'dev', commit: 'e1e0b6e', message: 'Merge', status: 'success', stage: 'deploy' },
        production: { at: NOW - 3 * 86400, env: 'production', branch: 'main', commit: 'e0944ac', message: 'Merge', status: 'success', stage: 'deploy' },
      },
      errors: [],
    },
    databases: [{ binding: 'ECONOMY', bytes: 2e6, tables: ['requests', 'signins', 'settings'] }, { binding: 'USAGE', bytes: 91e6, tables: ['events', 'quota'] }],
    bot: { clock: { last: NOW - 300, next: NOW + 600 }, pending: { n: 1, oldest: NOW - 200, admin: 0 }, week: { accepted: 40, rejected: 3, refusals: [{ code: 'insufficient_funds', n: 2 }, { code: 'mystery', n: 1 }] } },
    players: { signins: { total: 80, active7: 25, active30: 50, new7: 3, new30: 9 }, daily: { day: '2026-12-16', played: 12, solved: 7 }, requests7: 31 },
    top10: { year: 2026, phase: 'open', opens: Date.UTC(2026, 11, 1) / 1000, closes: Date.UTC(2026, 11, 31, 23, 59, 59) / 1000, reveal: Date.UTC(2027, 0, 2, 12) / 1000, ballots: { year: { submitted: 14, draft: 3, void: 0 }, alltime: { submitted: 6, draft: 1, void: 0 } }, flagged: 0, plays: 22, finalized: [] },
    usage: {
      today: { day: '2026-12-16', events: 3_000, writes: 9_000, reads: 0 }, caps: { events: 8_000, writes: 45_000, reads: 2_000_000, source: 1_500 },
      days: [], visitors: { prod: { sessions: 140, visitors: 95, players: 18 }, dev: { sessions: 4, visitors: 2, players: 1 } },
      errors: { prod: { today: 5, yesterday: 9 }, dev: { today: 1, yesterday: 0 } }, kept: { events: 900_000, since: '2026-06-20', days: 180 },
    },
    data: { url: 'https://data.ptcatch.com/', generatedAt: NOW - 900, dump: '2026_12_01', files: 1318, totals: { players: 252, scores: 144_258, maps: 59_490 } },
    domain: { name: 'ptcatch.com', expires: Date.UTC(2027, 10, 3) / 1000, registered: Date.UTC(2025, 10, 3) / 1000, registrar: 'Cloudflare, Inc.' },
    cost: { rowsRead: 1234 },
    ...over,
  };
}
const dataFor = (over = {}, extra = {}) => ({ signInHere: true, status: 200, error: '', report: report(over), core: null, ...extra });
const draw = (data, { lang = 'en', me = ADMIN } = {}) => String(render(ctxFor(lang, me), data));
const texts = (r, lang = 'en') => issues(ctxFor(lang), r).map(i => `${i.level}: ${String(i.text).replace(/<[^>]+>/g, '')}`);

// ---- Who gets it --------------------------------------------------------------------------------------------------------

test('signed out, a member, no sign-in here and an unreachable site each get a page with the tabs and no figures', () => {
  const out = draw({ signInHere: true, status: 401, error: '', report: null, core: null }, { me: null });
  assert.match(out, /Admins only\./);
  assert.match(out, /Sign in with osu!/);
  assert.match(out, /href="\/admin\?tab=status" class="active" aria-current="page">Status/);
  assert.ok(!out.includes('Free plan limits'));
  assert.match(draw({ signInHere: true, status: 403, error: 'Admins only.', report: null, core: null }, { me: 111 }), /Admins only\./);
  assert.match(draw({ signInHere: true, status: 503, error: '', report: null, core: null }), /needs sign-in set up/);
  assert.match(draw({ signInHere: true, status: 0, error: '', report: null, core: null }), /couldn’t be reached/);
  assert.match(draw({ signInHere: true, status: 500, error: '', report: null, core: null }), /The status couldn’t be read/);
  assert.match(draw({ signInHere: true, status: 403, error: '', report: null, core: null }, { lang: 'pt', me: 111 }), /Só para administradores\./);
});

// ---- The page -----------------------------------------------------------------------------------------------------------

test('a full report draws every section: limits as meters, the chart, databases, buckets, the bot, the data and the setup', () => {
  const out = draw(dataFor());
  assert.match(out, /Nothing needs you right now\./);
  for (const heading of ['Free plan limits', 'Databases', 'The bot', 'Site data', 'Visitors and usage counts', 'Players on the site', 'Top 10', 'Setup']) assert.ok(out.includes(`>${heading}</h2>`), heading);
  assert.equal((out.match(/role="meter"/g) ?? []).length, 9 + 3, 'the nine limits and the usage counts’ three caps');
  assert.match(out, /aria-label="D1 rows read today" aria-valuemin="0" aria-valuemax="5000000"\s+aria-valuenow="1000029"/);
  assert.match(out, />1M of 5M</);
  assert.match(out, />93 MB of 5 GB</);
  assert.match(out, /ptctb-usage/);
  assert.match(out, /starts over in 10 hours/);
  assert.match(out, /about 143K by the month’s end at this pace/, 'a month’s operations run on to its end');
  assert.match(out, /Requests today: 22,000 to Pages Functions, 900 to Workers \(other-worker\)\./);
  assert.match(out, /<svg class="chart"[^>]*aria-label="Functions requests per day, 17 Nov 2026 to 16 Dec 2026; most on 16 Dec 2026: 22,900"/);
  assert.match(out, /data-metric="rowsRead" aria-pressed="false">D1 rows read/);
  assert.match(out, /<td>ptcatch-data<\/td><td class="num">53 MB<\/td><td class="num">710<\/td>/);
  assert.match(out, /ECONOMY <span class="faint">Bananas, the Top 10, settings<\/span>/);
  assert.match(out, /3 tables/);
  assert.match(out, /Last inbox pull<\/dt><dd><time[^>]*>5 minutes ago<\/time>/);
  assert.match(out, /Refused: <code>insufficient_funds<\/code> \(2\), <code>mystery<\/code> \(1\)\./);
  assert.match(out, /1 draft</);
  assert.match(out, /dev\.ptcatch\.com today: 2 visitors and 1 error\./);
  assert.match(out, /osu! data dump<\/dt><dd>1 Dec 2026/);
  assert.match(out, /ptcatch\.com is registered until 3 Nov 2027 \(in 11 months\), with Cloudflare, Inc\.<\/p>/);
  assert.match(out, /Events counted today<\/span><span class="status-figure">3,000 of 8,000/);
  assert.match(out, /Top 10 2026: voting is open until 31 Dec 2026\./);
  assert.match(out, /Admins: #3821475, #6205809\. That’s the default list: ADMIN_OSU_IDS isn’t set\./);
  assert.match(out, /ptcatch\.com’s last deploy: main · e0944ac · 3 days ago · succeeded\. Latest deploy: dev · e1e0b6e · 1 hour ago · succeeded\./);
  assert.match(out, /Next pull<\/dt><dd><time[^>]*>in 10 minutes<\/time>/);
  assert.match(out, /<code>CF_API_TOKEN<\/code><\/td><td>Set<\/td>/);
  assert.match(out, /<code>ADMIN_OSU_IDS<\/code><\/td><td><span class="faint">Not set<\/span><\/td>/);
  assert.match(out, /this page read 1,234 rows from D1\./);
  assert.match(out, /data-refresh>Refresh</);
});

test('the admins are named from the core pack when it’s there', () => {
  const core = { players: { rows: 2, id: [3821475, 6205809], name: { at: row => ['Tris', 'DemiGod Yoxide'][row] } } };
  assert.match(draw(dataFor({}, { core })), /Admins: Tris, DemiGod Yoxide\./);
});

test('without Cloudflare’s figures the page says how to add them, and shows what the site counts itself', () => {
  const out = draw(dataFor({ cloudflare: null, setup: { ...report().setup, CF_ACCOUNT_ID: false, CF_API_TOKEN: false } }));
  assert.match(out, /show here once the Pages project has <code>CF_ACCOUNT_ID<\/code> and <code>CF_API_TOKEN<\/code>/);
  assert.match(out, /Each D1 database may hold up to 500 MB/);
  assert.equal((out.match(/role="meter"/g) ?? []).length, 3, 'only the usage counts’ own caps');
  assert.ok(!out.includes('<svg class="chart"'));
  assert.match(out, /Nothing needs you right now\./, 'not being connected is no problem in itself');
});

test('the chart offers only the figures Cloudflare gave, and draws the one asked for', () => {
  const ctx = ctxFor();
  const cf = report().cloudflare;
  const rows = String(daysChart(ctx, cf, 'rowsWritten'));
  assert.match(rows, /aria-label="D1 rows written per day/);
  assert.match(rows, /data-metric="rowsWritten" aria-pressed="true"/);
  const noRequests = { ...cf, days: cf.days.map(d => ({ ...d, requests: null })) };
  const fallback = String(daysChart(ctx, noRequests, 'requests'));
  assert.match(fallback, /aria-label="D1 rows read per day/, 'a figure that isn’t there falls to the first that is');
  assert.ok(!fallback.includes('data-metric="requests"'));
  assert.equal(String(daysChart(ctx, { ...cf, days: cf.days.map(d => ({ ...d, requests: null, rowsRead: null, rowsWritten: null })) }, 'requests')), '');
});

test('both languages: the Portuguese page has no English left in its sections', () => {
  const out = draw(dataFor({ top10: { ...report().top10, flagged: 2 } }), { lang: 'pt' });
  for (const heading of ['Limites do plano gratuito', 'Bases de dados', 'O bot', 'Dados do site', 'Visitantes e contagem de utilização', 'Jogadores no site', 'Configuração', 'Precisa de atenção']) assert.ok(out.includes(heading), heading);
  assert.match(out, /2 textos sinalizados do Top 10 estão à espera de um moderador\./);
  assert.match(out, /Pedidos a Functions hoje/);
  assert.match(out, /22\u00a0900 de 100\u00a0mil|22 900 de 100\u00a0mil/);
  assert.match(out, /recomeça dentro de 10 horas/);
  assert.ok(!/starts over|Needs attention|Free plan|of the limit/.test(out));
});

// ---- Needs attention ----------------------------------------------------------------------------------------------------

test('a limit is a problem from 90%, past it says so, and from 70% it’s worth a check', () => {
  const at = (key, used) => {
    const r = report();
    r.cloudflare.limits = r.cloudflare.limits.map(l => (l.key === key ? { ...l, used } : l));
    return r;
  };
  assert.deepEqual(texts(at('d1Read', 3_600_000)), ['warn: D1 rows read today: 3.6M of the free plan’s 5M (72%).']);
  assert.deepEqual(texts(at('d1Read', 4_600_000)), ['bad: D1 rows read today: 4.6M of the free plan’s 5M (92%). Past it, every database query fails until midnight UTC: Bananas, the Top 10 and the usage counts stop.']);
  assert.deepEqual(texts(at('requests', 100_500)), ['bad: Functions requests today: 101K, past the free plan’s 100K. Past it, Cloudflare stops running the site’s Functions until midnight UTC: page addresses, sign-in and Bananas.']);
  assert.match(draw(dataFor(at('d1Database', 480e6))), /class="goal-bar status-bar-bad"[^>]*aria-label="Largest D1 database"/);
  assert.match(draw(dataFor(at('d1Database', 480e6))), /<span class="badge badge-red">Near the limit<\/span>/);
  assert.equal(levelOf(0.69), 'ok');
  assert.equal(levelOf(0.7), 'warn');
  assert.equal(levelOf(0.9), 'bad');
});

test('a month on course to pass its limit is worth a check, but not in its first three days', () => {
  const r = report();
  r.cloudflare.limits = r.cloudflare.limits.map(l => (l.key === 'builds' ? { ...l, used: 300 } : l));
  // 300 builds in 15 days and 14 hours is about 597 by the 31st.
  assert.deepEqual(texts(r), ['warn: Pages builds this month: at this pace, about 597 by the month’s end, past the free plan’s 500.']);
  const builds = r.cloudflare.limits.find(l => l.key === 'builds');
  assert.equal(projected(builds, MONTH0, MONTH0 + 2 * 86400), null);
  assert.equal(projected({ ...builds, per: 'day' }, MONTH0, NOW), null);
});

test('the bot down, requests stuck, stale data, a domain running out, missing setup and unreadable parts all land there', () => {
  const down = report({ bot: { ...report().bot, clock: { last: NOW - BOT_LATE - 60, next: NOW - BOT_LATE + 840 } } });
  assert.deepEqual(texts(down), ['bad: The bot last pulled the inbox 46 minutes ago. It looks every 15 minutes, so it may be down: requests from the site wait until it’s back.']);
  assert.match(draw(dataFor(down)), /Next pull<\/dt><dd>due <time[^>]*>31 minutes ago<\/time>/, 'a pull that didn’t come says it was due');
  assert.match(draw(dataFor(down), { lang: 'pt' }), /Próxima recolha<\/dt><dd>prevista <time[^>]*>há 31 minutos<\/time>/);
  assert.deepEqual(texts(report({ bot: { ...report().bot, pending: { n: 3, oldest: NOW - 7200, admin: 0 } } })),
    ['warn: 3 requests have waited for the bot since 2 hours ago, though it pulls the inbox.']);
  assert.deepEqual(texts(report({ bot: { ...report().bot, clock: null } })), ['warn: The bot hasn’t pulled the inbox yet, so requests from the site wait until it does.']);
  assert.deepEqual(texts(report({ data: { ...report().data, generatedAt: NOW - 30 * 3600 } })),
    ['warn: The data last changed yesterday. publish.ps1 runs every 15 minutes: if scores have come in since, check its scheduled task.']);
  assert.deepEqual(texts(report({ domain: { ...report().domain, expires: NOW + 20 * 86400 } })),
    ['bad: ptcatch.com runs out in 3 weeks (5 Jan 2027). Renew it, or check that it renews by itself.']);
  assert.deepEqual(texts(report({ setup: { ...report().setup, DAILY_SEED: false } })),
    ['warn: DAILY_SEED isn’t set on this copy of the site. It’s for: The paying daily game’s maps.']);
  assert.deepEqual(texts(report({ site: 'dev', setup: { ...report().setup, ECONOMY: false } })), [], 'dev may go without');
  assert.deepEqual(texts(report({ usage: { ...report().usage, today: { day: '2026-12-16', events: 8_000, writes: 30_000, reads: 0 } } })),
    ['warn: Usage counting has stopped until midnight UTC: today reached its own cap, which keeps it far inside D1’s free plan.']);
  assert.deepEqual(texts(report({ top10: { ...report().top10, phase: 'closed', finalized: [] } })),
    ['warn: Top 10 2026: voting has closed and the results aren’t finalized yet. They’re revealed in 2 weeks. Open the Top 10 tab']);
  assert.deepEqual(texts(report({ usage: { error: 'D1_ERROR: no such table: quota' }, databases: [{ binding: 'ECONOMY', error: 'boom' }, { binding: 'USAGE', missing: true }] })),
    ['warn: The usage counts couldn’t be read: D1_ERROR: no such table: quota', 'warn: ECONOMY couldn’t be read: boom']);
  const partial = report();
  partial.cloudflare.errors = ['Pages builds (the token needs Cloudflare Pages: Read): Authentication error'];
  assert.deepEqual(texts(partial), ['warn: Cloudflare didn’t give everything. Pages builds (the token needs Cloudflare Pages: Read): Authentication error']);
  assert.deepEqual(texts(report({ cloudflare: { error: 'Invalid API Token' } })), ['warn: Cloudflare’s figures couldn’t be read: Invalid API Token']);
});

test('a failed deploy is a problem on ptcatch.com and worth a check on another branch', () => {
  const withBuilds = (production, last) => {
    const r = report();
    r.cloudflare.builds = { ...r.cloudflare.builds, production, last };
    return r;
  };
  const failedRelease = { at: NOW - 7200, env: 'production', branch: 'main', commit: 'abc1234', message: 'Merge', status: 'failure', stage: 'build' };
  const r = withBuilds(failedRelease, failedRelease);
  assert.deepEqual(texts(r), ['bad: ptcatch.com’s last deploy failed: main · abc1234 · 2 hours ago. The site still runs the one before it; the build log is in the Pages project on Cloudflare.'],
    'once, though it’s also the latest');
  assert.match(draw(dataFor(r)), /ptcatch\.com’s last deploy: main · abc1234 · 2 hours ago · failed\.<\/p>/);
  const failedDev = { ...failedRelease, env: 'preview', branch: 'dev', at: NOW - 600 };
  assert.deepEqual(texts(withBuilds(report().cloudflare.builds.production, failedDev)),
    ['warn: The latest deploy failed: dev · abc1234 · 10 minutes ago. The build log is in the Pages project on Cloudflare.']);
  const building = { ...failedDev, status: 'active' };
  assert.deepEqual(texts(withBuilds(report().cloudflare.builds.production, building)), []);
  assert.match(draw(dataFor(withBuilds(report().cloudflare.builds.production, building))), /Latest deploy: dev · abc1234 · 10 minutes ago · in progress\./);
  assert.match(draw(dataFor(withBuilds(report().cloudflare.builds.production, { ...building, status: 'new_state' }))), /10 minutes ago · new_state\./, 'a state Cloudflare adds shows as it came');
});

test('problems come before checks, each with its state in words', () => {
  const r = report({ data: { ...report().data, generatedAt: NOW - 30 * 3600 }, bot: { ...report().bot, clock: { last: NOW - 7200, next: null } } });
  const list = issues(ctxFor(), r);
  assert.deepEqual(list.map(i => i.level), ['bad', 'warn']);
  const out = draw(dataFor(r));
  assert.match(out, /<li><span class="badge badge-red">Problem<\/span><span>The bot last pulled/);
  assert.match(out, /<li><span class="badge badge-accent">Check<\/span><span>The data last changed/);
});

test('sizes and counts read short, in each language’s own way', () => {
  const en = ctxFor(), pt = ctxFor('pt');
  assert.equal(bytes(en, 812), '812 B');
  assert.equal(bytes(en, 51_234_567), '51 MB');
  assert.equal(bytes(en, 1.25e9), '1.3 GB');
  assert.equal(bytes(pt, 1.25e9), '1,3 GB');
  assert.equal(bytes(en, null), '—');
  assert.equal(count(en, 99_999), '99,999');
  assert.equal(count(en, 4_118_000), '4.1M');
  assert.equal(count(en, 5_000_000), '5M');
  assert.equal(count(en, 12_400_000), '12M');
  assert.equal(count(en, 248_000), '248K');
  assert.equal(count(pt, 4_118_000), '4,1\u00a0M');
  assert.equal(count(pt, 248_000), '248\u00a0mil');
});
