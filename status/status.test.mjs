// Tests for the owner's status endpoint (status/api.js, through functions/api/admin/status.js) over real SQLite databases
// behind the D1 stand-in (tools/lib/d1-sqlite.mjs), with meta.json, RDAP and Cloudflare's API faked. Run: npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from '../tools/lib/d1-sqlite.mjs';
import { onRequestGet as statusRoute } from '../functions/api/admin/status.js';
import { adminStatus, SETUP } from './api.js';
import { FREE, cloudflareUsage, operationClass, periods, readUsage } from './cloudflare.js';
import { makeSession } from '../signin/session.js';
import * as economy from '../economy/store.js';
import * as top10 from '../top10/store.js';
import * as usage from '../usage/store.js';

const SECRET = 'shh-secret';
const BASE = 'https://ptcatch.com';
const ADMIN = 3821475;
// 2026-12-16 14:00:00 UTC.
const NOW = Date.UTC(2026, 11, 16, 14) / 1000;
const iso = t => new Date(t * 1000).toISOString();

/** A fetch that answers meta.json and RDAP like the real ones, and anything else with `extra` (or a 404). */
const fakeFetch = (extra = () => null) => {
  const calls = [];
  const fn = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const answer = await extra(url, init);
    if (answer) return answer;
    if (url === 'https://data.example/meta.json') return Response.json({ generatedAt: NOW - 600, dump: '2026_12_01', totals: { players: 252, scores: 144258, maps: 59490 }, files: { 'players.json': 'a', 'dan.json': 'b' } });
    if (url === 'https://rdap.verisign.com/com/v1/domain/ptcatch.com') {
      return Response.json({ events: [{ eventAction: 'registration', eventDate: '2025-11-03T10:00:00Z' }, { eventAction: 'expiration', eventDate: '2027-11-03T10:00:00Z' }],
        entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'Cloudflare, Inc.']]] }] });
    }
    return new Response('not here', { status: 404 });
  };
  fn.calls = calls;
  return fn;
};

/** The two databases, with a little of everything in them. */
async function seeded() {
  const eco = sqliteD1();
  await economy.ensureSchema(eco);
  await top10.ensureSchema(eco);
  await economy.recordSignin(eco, ADMIN, NOW - 40 * 86400);
  await economy.recordSignin(eco, ADMIN, NOW - 3600);
  await economy.recordSignin(eco, 111, NOW - 2 * 86400);
  await economy.recordSignin(eco, 222, NOW - 20 * 86400);
  await economy.keepClock(eco, NOW + 300, NOW - 600);
  // Two decided this week (one refused), one waiting since an hour ago, one admin request waiting.
  const a = await economy.queueRequest(eco, 111, { type: 'tip', payload: { to: 222, amount: 5 } }, NOW - 3 * 86400);
  const b = await economy.queueRequest(eco, 111, { type: 'tip', payload: { to: 222, amount: 9999 } }, NOW - 2 * 86400);
  await economy.ack(eco, { cursor: null, results: [{ requestId: a.requestId, status: 'accepted', reason: null }, { requestId: b.requestId, status: 'rejected', code: 'insufficient_funds', reason: 'Not enough bananas.' }] }, NOW - 2 * 86400);
  await economy.queueRequest(eco, 222, { type: 'tip', payload: { to: 111, amount: 1 } }, NOW - 3600);
  await economy.queueRequest(eco, ADMIN, { type: 'admin.set', payload: { key: 'Daily:Reward', value: 5 } }, NOW - 120);
  await eco.prepare('INSERT INTO daily_game (day, osu_id, tries, guesses, solved, finished, seq) VALUES (?1, 111, 1, ?2, 1, ?3, 1), (?1, 222, 3, ?2, 0, ?3, 2)')
    .bind(economy.lisbonDay(NOW), '[0]', NOW - 100).run();
  await eco.prepare("INSERT INTO top10_ballots (year, kind, osu_id, status, updated) VALUES (2026, 'year', 111, 'submitted', ?1), (2026, 'year', 222, 'draft', ?1), (2026, 'alltime', 111, 'submitted', ?1)").bind(NOW).run();
  await eco.prepare("INSERT INTO top10_writeups (year, kind, voter, subject, body, flags, updated) VALUES (2026, 'year', 111, 222, 'x', 'links', ?1), (2026, 'year', 222, 111, 'y', 'links', ?1)").bind(NOW).run();

  const use = sqliteD1();
  await usage.ensureSchema(use);
  const today = usage.dayOf(NOW * 1000), yesterday = usage.dayOf((NOW - 86400) * 1000);
  await use.prepare('INSERT INTO quota (day, events, writes, reads) VALUES (?1, 7000, 20000, 1000), (?2, 6000, 18000, 0)').bind(today, yesterday).run();
  await use.prepare(`INSERT INTO sessions (sid, env, visitor, day, start, last, player) VALUES
    ('s1', 'prod', 'v1', ?1, 1, 2, 111), ('s2', 'prod', 'v1', ?1, 3, 4, 111), ('s3', 'prod', 'v2', ?1, 5, 6, NULL), ('s4', 'dev', 'v3', ?1, 7, 8, NULL)`).bind(today).run();
  await use.prepare(`INSERT INTO events (ts, day, env, visitor, kind, name) VALUES
    (1, ?1, 'prod', 'v1', 'err', 'TypeError'), (1, ?1, 'prod', 'v2', 'err', 'TypeError'), (1, ?2, 'prod', 'v1', 'err', 'x'), (1, ?1, 'prod', 'v1', 'view', 'home')`).bind(today, yesterday).run();
  return { eco, use };
}

const envWith = (extra = {}) => ({ OSU_CLIENT_ID: '1', OSU_CLIENT_SECRET: SECRET, DATA_URL: 'https://data.example/', ...extra });
const ask = async (env, { token, fetcher = fakeFetch(), now = NOW } = {}) => {
  const request = new Request(`${BASE}/api/admin/status`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const res = await adminStatus(request, env, now, { fetcher });
  return { status: res.status, body: await res.json(), res };
};

// ---- Who gets it --------------------------------------------------------------------------------------------------------

test('only admins get the status: signed out 401, a player 403, no sign-in on this copy 503', async () => {
  assert.equal((await ask(envWith())).status, 401);
  assert.equal((await ask(envWith(), { token: await makeSession(SECRET, 111, NOW) })).status, 403);
  assert.equal((await ask(envWith(), { token: await makeSession('other-secret', ADMIN, NOW) })).status, 401);
  const off = await ask(envWith({ OSU_CLIENT_SECRET: '' }), { token: await makeSession(SECRET, ADMIN, NOW) });
  assert.equal(off.status, 503);
  assert.match(off.body.error, /Sign-in isn’t set up/);
  // ADMIN_OSU_IDS replaces the default list.
  assert.equal((await ask(envWith({ ADMIN_OSU_IDS: '111' }), { token: await makeSession(SECRET, ADMIN, NOW) })).status, 403);
  const listed = await ask(envWith({ ADMIN_OSU_IDS: '111, 5' }), { token: await makeSession(SECRET, 111, NOW) });
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.admins, { ids: [111, 5], fromDefault: false });
});

test('the route answers through the Pages Function, never cached', async () => {
  const request = new Request(`${BASE}/api/admin/status`);
  const res = await statusRoute({ request, env: envWith() });
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
});

// ---- What it says --------------------------------------------------------------------------------------------------------

test('an admin gets every section from the databases, meta.json and RDAP, and which secrets are set (never their values)', async () => {
  const { eco, use } = await seeded();
  const env = envWith({ ECONOMY: eco, USAGE: use, STATS_PASSWORD: 'hunter2', DAILY_SEED: 'seed' });
  const { status, body, res } = await ask(env, { token: await makeSession(SECRET, ADMIN, NOW) });
  assert.equal(status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(body.at, NOW);
  assert.equal(body.site, 'prod');
  assert.deepEqual(body.admins, { ids: [3821475, 6205809], fromDefault: true });
  assert.deepEqual(Object.keys(body.setup), SETUP);
  assert.equal(body.setup.STATS_PASSWORD, true);
  assert.equal(body.setup.ECONOMY_INBOX_KEY, false);
  assert.equal(body.setup.CF_API_TOKEN, false);
  assert.ok(!JSON.stringify(body).includes('hunter2') && !JSON.stringify(body).includes(SECRET), 'no secret value is ever sent');
  assert.equal(body.cloudflare, null, 'no Cloudflare figures without CF_ACCOUNT_ID and CF_API_TOKEN');

  const [ecoDb, useDb] = body.databases;
  assert.equal(ecoDb.binding, 'ECONOMY');
  assert.ok(ecoDb.bytes > 0);
  assert.ok(ecoDb.tables.includes('requests') && ecoDb.tables.includes('top10_ballots'));
  assert.equal(useDb.binding, 'USAGE');
  assert.ok(useDb.tables.includes('events'));

  assert.deepEqual(body.bot.clock, { last: NOW - 600, next: NOW + 300 });
  assert.deepEqual(body.bot.pending, { n: 2, oldest: NOW - 3600, admin: 1 });
  assert.equal(body.bot.week.accepted, 1);
  assert.equal(body.bot.week.rejected, 1);
  assert.deepEqual(body.bot.week.refusals, [{ code: 'insufficient_funds', n: 1 }]);

  assert.deepEqual(body.players.signins, { total: 3, active7: 2, active30: 3, new7: 1, new30: 2 });
  assert.deepEqual(body.players.daily, { day: economy.lisbonDay(NOW), played: 2, solved: 1 });
  assert.equal(body.players.requests7, 3, 'players’ own requests only: not the admin’s');

  assert.equal(body.top10.year, 2026);
  assert.equal(body.top10.phase, 'open');
  assert.deepEqual(body.top10.ballots, { year: { submitted: 1, draft: 1, void: 0 }, alltime: { submitted: 1, draft: 0, void: 0 } });
  assert.equal(body.top10.flagged, 1, 'a draft ballot’s flagged write-up isn’t waiting for a mod yet');

  assert.deepEqual(body.usage.today, { day: '2026-12-16', events: 7000, writes: 20000, reads: 1000 });
  assert.equal(body.usage.caps.events, usage.DAILY_EVENT_CAP);
  assert.equal(body.usage.days.length, 2);
  assert.deepEqual(body.usage.visitors.prod, { sessions: 3, visitors: 2, players: 1 });
  assert.deepEqual(body.usage.visitors.dev, { sessions: 1, visitors: 1, players: 0 });
  assert.deepEqual(body.usage.errors, { prod: { today: 2, yesterday: 1 }, dev: { today: 0, yesterday: 0 } });
  assert.deepEqual(body.usage.kept, { events: 13000, since: '2026-12-15', days: usage.RAW_KEEP_DAYS });

  assert.deepEqual(body.data, { url: 'https://data.example/', generatedAt: NOW - 600, dump: '2026_12_01', files: 2, totals: { players: 252, scores: 144258, maps: 59490 } });
  assert.deepEqual(body.domain, { name: 'ptcatch.com', expires: Date.UTC(2027, 10, 3, 10) / 1000, registered: Date.UTC(2025, 10, 3, 10) / 1000, registrar: 'Cloudflare, Inc.' });
  assert.ok(Number.isInteger(body.cost.rowsRead));
});

test('a part that fails says why and the rest still shows; a database that isn’t bound is null', async () => {
  const { eco } = await seeded();
  const fetcher = fakeFetch(url => {
    if (url.endsWith('/meta.json')) throw new Error('network down');
    if (url.includes('rdap')) return new Response('nope', { status: 503 });
    return null;
  });
  const { status, body } = await ask(envWith({ ECONOMY: eco }), { token: await makeSession(SECRET, ADMIN, NOW), fetcher });
  assert.equal(status, 200);
  assert.deepEqual(body.data, { error: 'network down' });
  assert.match(body.domain.error, /RDAP answered 503/);
  assert.equal(body.usage, null);
  assert.deepEqual(body.databases[1], { binding: 'USAGE', missing: true });
  assert.equal(body.bot.pending.n, 2);

  // The Top 10's tables missing (a database from before it): only that part fails.
  const bare = sqliteD1();
  await economy.ensureSchema(bare);
  const second = await ask(envWith({ ECONOMY: bare }), { token: await makeSession(SECRET, ADMIN, NOW) });
  assert.match(second.body.top10.error, /no such table/);
  assert.equal(second.body.bot.clock, null);
  assert.deepEqual(second.body.players.signins, { total: 0, active7: 0, active30: 0, new7: 0, new30: 0 });
});

// ---- Cloudflare's numbers ------------------------------------------------------------------------------------------------

const CF = { CF_ACCOUNT_ID: 'acc123', CF_API_TOKEN: 'cf-token' };
const day = n => periods(NOW).day.slice(0, 8) + String(16 - n).padStart(2, '0');

/** Cloudflare's API as a fake: each GraphQL dataset answers from `data`, or with an error when `refuse` matches the query. */
function cloudflareFake({ refuse = () => false, deployments = null, d1 = null } = {}) {
  return fakeFetch(async (url, init) => {
    if (url === 'https://api.cloudflare.com/client/v4/graphql') {
      assert.equal(init.headers.authorization, 'Bearer cf-token');
      const { query, variables } = JSON.parse(init.body);
      assert.equal(variables.account, 'acc123');
      if (refuse(query)) return Response.json({ data: null, errors: [{ message: `unknown field in ${query.match(/rows: (\w+)/)[1]}` }] });
      const rows = query.includes('workersInvocationsAdaptive') ? (query.includes('date scriptName')
        ? [{ sum: { requests: 900, errors: 2 }, dimensions: { date: day(0), scriptName: 'pt-ctb-worker' } }, { sum: { requests: 300, errors: 0 }, dimensions: { date: day(1), scriptName: 'pt-ctb-worker' } }]
        : [{ sum: { requests: 900, errors: 2 }, dimensions: { scriptName: 'pt-ctb-worker' } }])
        : query.includes('pagesFunctionsInvocationsAdaptiveGroups') ? (query.includes('dimensions { date }')
          ? [{ sum: { requests: 40000 }, dimensions: { date: day(0) } }, { sum: { requests: 55000 }, dimensions: { date: day(1) } }]
          : [{ sum: { requests: 40000 } }])
          : query.includes('d1AnalyticsAdaptiveGroups') ? [
            { sum: { rowsRead: 4_000_000, rowsWritten: 30_000 }, dimensions: { date: day(0), databaseId: 'db-usage' } },
            { sum: { rowsRead: 600_000, rowsWritten: 2_000 }, dimensions: { date: day(0), databaseId: 'db-eco' } },
            { sum: { rowsRead: 100, rowsWritten: 5 }, dimensions: { date: day(3), databaseId: 'db-eco' } },
          ]
            : query.includes('d1StorageAdaptiveGroups') ? [
              { max: { databaseSizeBytes: 80e6 }, dimensions: { date: day(1), databaseId: 'db-usage' } },
              { max: { databaseSizeBytes: 90e6 }, dimensions: { date: day(0), databaseId: 'db-usage' } },
              { max: { databaseSizeBytes: 2e6 }, dimensions: { date: day(0), databaseId: 'db-eco' } },
            ]
              : query.includes('r2OperationsAdaptiveGroups') ? (query.includes('actionType bucketName')
                ? [{ sum: { requests: 70_000 }, dimensions: { actionType: 'PutObject', bucketName: 'ptcatch-data' } },
                  { sum: { requests: 2_000 }, dimensions: { actionType: 'ListObjects', bucketName: 'ptcatch-state' } },
                  { sum: { requests: 400_000 }, dimensions: { actionType: 'GetObject', bucketName: 'ptcatch-data' } },
                  { sum: { requests: 9_000 }, dimensions: { actionType: 'DeleteObject', bucketName: 'ptcatch-data' } },
                  { sum: { requests: 10 }, dimensions: { actionType: 'SomethingNew', bucketName: 'ptcatch-data' } }]
                : [{ sum: { requests: 72_000 }, dimensions: { actionType: 'PutObject' } }, { sum: { requests: 400_000 }, dimensions: { actionType: 'GetObject' } }])
                : query.includes('r2StorageAdaptiveGroups') ? [
                  { max: { objectCount: 700, payloadSize: 50e6, metadataSize: 1e6 }, dimensions: { bucketName: 'ptcatch-data', datetime: iso(NOW - 7200) } },
                  { max: { objectCount: 710, payloadSize: 52e6, metadataSize: 1e6 }, dimensions: { bucketName: 'ptcatch-data', datetime: iso(NOW - 3600) } },
                  { max: { objectCount: 4, payloadSize: 16e6, metadataSize: 0 }, dimensions: { bucketName: 'ptcatch-state', datetime: iso(NOW - 3600) } },
                ] : [];
      return Response.json({ data: { viewer: { accounts: [{ rows }] } } });
    }
    if (url.startsWith('https://api.cloudflare.com/client/v4/accounts/acc123/d1/database')) {
      return d1 ?? Response.json({ success: true, result: [{ uuid: 'db-usage', name: 'ptctb-usage', file_size: 91e6 }, { uuid: 'db-eco', name: 'ptctb-economy', file_size: 2.1e6 }] });
    }
    if (url.startsWith('https://api.cloudflare.com/client/v4/accounts/acc123/pages/projects/pt-ctb/deployments')) {
      return deployments ? deployments(new URL(url)) : Response.json({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }, { status: 403 });
    }
    return null;
  });
}

test('Cloudflare’s numbers make the free plan’s limits: requests, D1 rows and sizes, R2 storage and operations by class', async () => {
  const fetcher = cloudflareFake();
  const cf = await readUsage(CF, NOW, fetcher);
  const by = Object.fromEntries(cf.limits.map(l => [l.key, l]));
  const { nextDay, nextMonth } = periods(NOW);
  assert.deepEqual(by.requests, { key: 'requests', used: 40_900, limit: FREE.requests, per: 'day', resets: nextDay });
  assert.deepEqual(by.d1Read, { key: 'd1Read', used: 4_600_000, limit: FREE.d1Read, per: 'day', resets: nextDay });
  assert.equal(by.d1Written.used, 32_000);
  assert.equal(by.d1Storage.used, 91e6 + 2.1e6, 'the REST list’s sizes win over the analytics');
  assert.deepEqual(by.d1Database, { key: 'd1Database', used: 91e6, limit: FREE.d1Database, per: 'size', resets: null, name: 'ptctb-usage' });
  assert.equal(by.r2Storage.used, 53e6 + 16e6, 'each bucket’s newest report');
  assert.equal(by.r2ClassA.used, 72_010, 'puts, lists and an operation R2 doesn’t name count as Class A; deletes are free');
  assert.equal(by.r2ClassB.used, 400_000);
  assert.equal(by.r2ClassB.resets, nextMonth);
  assert.equal(by.builds, undefined, 'no builds figure when the token can’t read Pages');
  assert.match(cf.errors.join('\n'), /Pages builds \(the token needs Cloudflare Pages: Read\): Authentication error/);

  assert.equal(cf.days.length, 30);
  assert.deepEqual(cf.days.at(-1), { day: day(0), requests: 40_900, rowsRead: 4_600_000, rowsWritten: 32_000 });
  assert.deepEqual(cf.days.at(-2), { day: day(1), requests: 55_300, rowsRead: 0, rowsWritten: 0 });
  assert.deepEqual(cf.requests, { today: 40_900, pages: 40_000, scripts: [{ name: 'pt-ctb-worker', kind: 'worker', requests: 900, errors: 2 }] });
  assert.deepEqual(cf.databases.map(d => [d.name, d.bytes, d.rowsRead, d.rowsWritten]), [['ptctb-usage', 91e6, 4_000_000, 30_000], ['ptctb-economy', 2.1e6, 600_000, 2_000]]);
  assert.deepEqual(cf.buckets, [
    { name: 'ptcatch-data', bytes: 53e6, objects: 710, classA: 70_010, classB: 400_000 },
    { name: 'ptcatch-state', bytes: 16e6, objects: 4, classA: 2_000, classB: 0 },
  ]);
  assert.equal(operationClass('HeadObject'), 'B');
  assert.equal(operationClass('DeleteObject'), 'free');
});

test('where Cloudflare refuses a field, a plainer query stands in, and one it refuses outright costs only its own figures', async () => {
  // No daily `date` for Workers and Pages: today's requests still count, the chart has no requests.
  const fetcher = cloudflareFake({ refuse: q => /date(?: scriptName)? }/.test(q) && /Invocations/.test(q) || q.includes('actionType bucketName') || q.includes('d1StorageAdaptiveGroups'),
    d1: Response.json({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }, { status: 403 }) });
  const cf = await readUsage(CF, NOW, fetcher);
  const by = Object.fromEntries(cf.limits.map(l => [l.key, l]));
  assert.equal(by.requests.used, 40_900);
  assert.ok(cf.days.every(d => d.requests === null));
  assert.equal(cf.days.at(-1).rowsRead, 4_600_000);
  // R2 for the whole account when the bucket can't be asked for: a line of its own, and no bucket's own operations.
  assert.equal(by.r2ClassA.used, 72_000);
  assert.deepEqual(cf.buckets.map(b => [b.name, b.classA, b.classB]), [['ptcatch-data', null, null], ['ptcatch-state', null, null], ['', 72_000, 400_000]]);
  // No sizes for D1 from either source: no storage limits, ids instead of names.
  assert.equal(by.d1Storage, undefined);
  assert.equal(by.d1Database, undefined);
  assert.deepEqual(cf.databases.map(d => d.name), [null, null]);
  assert.match(cf.errors.join('\n'), /D1 sizes: unknown field in d1StorageAdaptiveGroups/);
  assert.match(cf.errors.join('\n'), /D1 database names \(the token needs D1: Read\): Authentication error/);
  assert.ok(!cf.errors.some(e => e.startsWith('Workers requests') || e.startsWith('R2 operations')), 'a fallback that answered is no error');
});

test('Pages builds: this month’s deployments, a page at a time, skipped ones not counted', async () => {
  const { monthStart } = periods(NOW);
  // 30 deployments, one every 14 hours back from now: 26 of them this month, the newest a dev push, one skipped.
  const all = Array.from({ length: 30 }, (_, i) => ({
    created_on: iso(NOW - 1800 - i * 14 * 3600), environment: i === 0 ? 'preview' : i === 2 ? 'production' : 'preview', is_skipped: i === 5,
    latest_stage: { name: 'deploy', status: 'success' },
    deployment_trigger: { type: 'github:push', metadata: { branch: i === 2 ? 'main' : 'dev', commit_hash: `abcdef${i}0123456`, commit_message: `Commit ${i}\n\nbody` } },
  }));
  const pages = [];
  const fetcher = cloudflareFake({
    deployments: url => {
      const size = Number(url.searchParams.get('per_page')), page = Number(url.searchParams.get('page'));
      pages.push([page, size]);
      if (size > 10) return Response.json({ success: false, errors: [{ code: 8000024, message: 'Invalid list options provided.' }] }, { status: 400 });
      return Response.json({ success: true, result: all.slice((page - 1) * size, page * size) });
    },
  });
  const cf = await readUsage(CF, NOW, fetcher);
  const inMonth = all.filter(d => Date.parse(d.created_on) / 1000 >= monthStart);
  assert.equal(cf.builds.month, inMonth.length - 1);
  assert.equal(cf.builds.capped, false);
  assert.deepEqual(pages, [[1, 25], [1, 10], [2, 10], [3, 10]], 'a page size it refuses is asked again at 10; it stops at the month’s start');
  assert.deepEqual(cf.builds.last, { at: NOW - 1800, env: 'preview', branch: 'dev', commit: 'abcdef0', message: 'Commit 0', status: 'success', stage: 'deploy' });
  assert.equal(cf.builds.production.branch, 'main');
  assert.equal(cf.limits.find(l => l.key === 'builds').used, inMonth.length - 1);
});

test('Cloudflare is asked once a minute at most, and the endpoint passes its figures on', async () => {
  const fetcher = cloudflareFake({ deployments: () => Response.json({ success: true, result: [] }) });
  const graphqlCalls = () => fetcher.calls.filter(c => c.url.endsWith('/graphql')).length;
  const first = await cloudflareUsage(CF, NOW, fetcher);
  const asked = graphqlCalls();
  assert.ok(asked >= 6);
  const again = await cloudflareUsage(CF, NOW + 30, fetcher);
  assert.equal(graphqlCalls(), asked, 'a minute’s answer is kept');
  assert.equal(again.cached, NOW);
  assert.deepEqual(again.limits, first.limits);
  await cloudflareUsage(CF, NOW + 61, fetcher);
  assert.ok(graphqlCalls() > asked, 'and asked again after it');

  const { body } = await ask(envWith(CF), { token: await makeSession(SECRET, ADMIN, NOW), fetcher });
  assert.equal(body.cloudflare.limits.length, 9);
  assert.equal(body.setup.CF_API_TOKEN, true);
  assert.ok(!JSON.stringify(body).includes('cf-token'));
});

test('a token Cloudflare refuses comes back as the section’s error, in Cloudflare’s words', async () => {
  const fetcher = fakeFetch(url => (url.includes('api.cloudflare.com')
    ? Response.json({ success: false, errors: [{ message: 'Invalid API Token' }], data: null }, { status: 400 })
    : null));
  const { body } = await ask(envWith(CF), { token: await makeSession(SECRET, ADMIN, NOW), fetcher });
  assert.deepEqual(body.cloudflare.limits, []);
  assert.match(body.cloudflare.errors[0], /^Workers requests: Invalid API Token/);
  assert.equal(body.cloudflare.days.every(d => d.requests === null && d.rowsRead === null), true);
});
