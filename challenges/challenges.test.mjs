// Tests for community challenges: the scoring (challenges/score.js), reading boards out of map buckets
// (challenges/data.js) and the endpoints (challenges/api.js through functions/api/challenges/*) against a real SQLite
// database behind the D1 stand-in, with the site's data faked (global fetch is swapped out). Run: npm test

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from '../tools/lib/d1-sqlite.mjs';
import { onRequestGet as listRoute, onRequestPost as createRoute } from '../functions/api/challenges/index.js';
import { onRequestGet as oneRoute } from '../functions/api/challenges/[id]/index.js';
import { onRequestPost as cancelRoute } from '../functions/api/challenges/[id]/cancel.js';
import { onRequestPost as settleRoute } from '../functions/api/challenges/settle.js';
import { onRequestPost as walletRoute } from '../functions/api/wallet/request.js';
import { onRequestGet as requestsRoute } from '../functions/api/wallet/requests.js';
import { onRequestGet as inboxRoute } from '../functions/api/economy/inbox.js';
import { onRequestPost as ackRoute } from '../functions/api/economy/ack.js';
import { makeSession } from '../signin/session.js';
import { forgetData } from '../top10/data.js';
import { DEFAULT_POINTS, LIMITS, mapFrom, maxPoints, parseChallenge, parseMaps, standings, withNewWinners } from './score.js';
import { BUCKETS_PER_CALL, boardOf, entryIn } from './data.js';
import { END_GRACE, WINNERS_PER_SETTLE } from './store.js';
import { HOUSE } from './house.js';
import { useHouse } from './api.js';

const SECRET = 'shh-secret';
const KEY = 'inbox-key-0123456789';
const BASE = 'https://ptcatch.com';
const DATA = 'https://data.example/';
const TRIS = 3821475, ANA = 111, BEA = 222, CAIO = 333, OUTSIDER = 999;
const T0 = Math.floor(Date.now() / 1000); // the endpoints read the real clock: plays are placed around it

// ---- The site's data, faked ----------------------------------------------------------------------------------------

/** The data the fake R2 serves: when it was made, the PT players, and each map's plays as [player, grade, time]. */
let data;
let fetched;
const mapTuple = id => [`Artist ${id}`, `Title ${id}`, 'Hard', 7000 + id, 6.5, 9, 4, 9, 5, 180, 120, 900, 1, 2, `Mapper${id}`, null, null];
// [uid, map, pp, acc, combo, miss, mods, grade, score, time, hits]
const scoreRow = (map, [uid, grade, time]) => [uid, map, 100, 98.5, 500, 1, 0, grade, 1_000_000, time, 600];
// As in the real data, a map nobody has played has no entry, and a bucket with no such map isn't a file.
const bucketText = n => JSON.stringify(Object.fromEntries(Object.entries(data.plays).filter(([id, plays]) => id % 128 === n && plays.length)
  .map(([id, plays]) => [id, { m: mapTuple(Number(id)), c: 'r', s: plays.map(p => scoreRow(Number(id), p)) }])));
// A bucket's "hash" changes when its text does, as a content hash would.
const hashOf = text => String(text.length).padStart(4, '0') + [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36).padStart(6, '0').slice(0, 6);
function metaJson() {
  const files = { 'players.json': 'PlayersAbc' };
  for (const n of new Set(Object.entries(data.plays).filter(([, plays]) => plays.length).map(([id]) => id % 128))) files[`maps/${n}.json`] = hashOf(bucketText(n));
  return { generatedAt: data.at, files };
}

beforeEach(() => {
  forgetData();
  // No house challenges unless a test brings its own: the real ones would be in every list.
  useHouse([]);
  fetched = [];
  data = { at: T0, players: [TRIS, ANA, BEA, CAIO], plays: {} };
  globalThis.fetch = async input => {
    const url = String(input);
    fetched.push(url);
    if (!url.startsWith(DATA)) return new Response(null, { status: 404 });
    const path = url.slice(DATA.length);
    if (path === 'meta.json') return Response.json(metaJson());
    if (/^players\.\w+\.json$/.test(path)) return Response.json(data.players.map(id => ({ id, name: `P${id}` })));
    const bucket = /^maps\/(\d+)\.(\w+)\.json$/.exec(path);
    if (bucket && hashOf(bucketText(Number(bucket[1]))) === bucket[2]) return new Response(bucketText(Number(bucket[1])));
    return new Response(null, { status: 404 });
  };
});

/** A new export: `change` edits the data, the clock of the data moves to `at`, and what was kept in memory goes. */
function publish(at, change = () => {}) {
  change(data);
  data.at = at;
  forgetData();
}

// The bot takes challenges here (CHALLENGE_BANANAS), as it must for any to be made.
const envWith = (extra = {}) => ({ ECONOMY: sqliteD1(), OSU_CLIENT_SECRET: SECRET, ECONOMY_INBOX_KEY: KEY, DATA_URL: DATA, CHALLENGE_BANANAS: '1', ...extra });
const tokenFor = id => makeSession(SECRET, id);
const bot = `Bearer ${KEY}`;
async function call(route, path, { method = 'GET', as, auth, body, params } = {}, env) {
  const headers = {};
  if (as) headers.Authorization = `Bearer ${await tokenFor(as)}`;
  if (auth) headers.Authorization = auth;
  const request = new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await route({ request, env, params: params ?? {} });
  return { status: res.status, body: await res.json() };
}
const get = (env, id, opts = {}) => call(oneRoute, `/api/challenges/${id}`, { params: { id: String(id) }, ...opts }, env);
const make = (env, as, body) => call(createRoute, '/api/challenges', { method: 'POST', as, body }, env);
const inbox = env => call(inboxRoute, '/api/economy/inbox', { auth: bot }, env);
const ack = (env, cursor, results) => call(ackRoute, '/api/economy/ack', { method: 'POST', auth: bot, body: { cursor, results } }, env);

/** Three maps, the Discord rules (C 1, B 2, A and up 3), first to 5. */
const SUPPORTER = { kind: 'text', text: '1 year of osu! supporter' };
const draft = (extra = {}) => ({ title: 'Reach 5 points', maps: [[1001, 501], [1002, 502], 1003], target: 5, days: 30, prizes: [SUPPORTER], ...extra });

// ---- Reading what was pasted ---------------------------------------------------------------------------------------

test('a pasted list of osu! links becomes the maps, in order, each once', () => {
  const pasted = `The first one to reach 50 points wins.
* C is 1 point
* A/S is 3 points
https://osu.ppy.sh/beatmapsets/1148570#fruits/2397952
https://osu.ppy.sh/beatmapsets/1794214#fruits/3677233
<https://osu.ppy.sh/beatmapsets/1148570#fruits/2397952>
https://osu.ppy.sh/beatmaps/3060693?mode=fruits, 2866964
https://ptcatch.com/map/3450339 https://osu.ppy.sh/b/3461274
https://osu.ppy.sh/beatmapsets/9#mania/77
see https://osu.ppy.sh/users/2 for 3 more`;
  const { maps, bad, wrongMode, skipped } = parseMaps(pasted);
  assert.deepEqual(maps, [[2397952, 1148570], [3677233, 1794214], [3060693, null], [2866964, null], [3450339, null], [3461274, null]]);
  assert.deepEqual(wrongMode, ['https://osu.ppy.sh/beatmapsets/9#mania/77']);
  // The words around the links name no map ("50 points", "1 point", "A/S"): three lines of them. A link to something
  // else is said.
  assert.equal(skipped, 3);
  assert.deepEqual(bad, ['https://osu.ppy.sh/users/2']);
  assert.deepEqual(parseMaps('2397952, 3677233\n12 maps\n\n- 5').maps, [[2397952, null], [3677233, null], [5, null]]);
  assert.deepEqual(mapFrom('https://osu.ppy.sh/beatmapsets/1148570#osu/2397952'), [2397952, 1148570]);
  assert.equal(mapFrom('https://osu.ppy.sh/users/2'), null);
});

test('a challenge is checked field by field', () => {
  const ok = parseChallenge(draft({ note: ' Hard  ones <b>only</b> ', extra: 'dropped', prizes: [{ kind: 'bananas', amount: 500 }, SUPPORTER] }));
  assert.deepEqual(ok.challenge, {
    title: 'Reach 5 points', note: 'Hard ones bonly/b', maps: [[1001, 501], [1002, 502], [1003, null]], points: DEFAULT_POINTS, target: 5, fresh: false,
    days: 30, prizes: [{ kind: 'bananas', amount: 500 }, SUPPORTER], stake: 500,
  });
  const error = extra => parseChallenge(draft(extra)).error;
  assert.match(error({ title: 'ab' }), /title/);
  assert.match(error({ maps: [] }), /at least one map/);
  assert.match(error({ maps: Array.from({ length: LIMITS.maps + 1 }, (_, i) => i + 1) }), /30 maps at most/);
  assert.match(error({ maps: ['abc'] }), /beatmap id/);
  // Three maps at 3 points each give 9 at most.
  assert.equal(maxPoints(DEFAULT_POINTS, 3), 9);
  assert.match(error({ target: 10 }), /between 1 and 9/);
  assert.match(error({ target: 0 }), /between 1 and 9/);
  assert.match(error({ points: { D: 0, C: 0, B: 0, A: 0, S: 0, SS: 0 } }), /has to give points/);
  assert.match(error({ points: { C: 1.5 } }), /whole numbers/);
  assert.match(error({ days: 5 }), /7, 14, 30, 60 or 90 days/);
  assert.match(error({ prizes: [] }), /first place/);
  assert.match(error({ prizes: [{ kind: 'bananas', amount: 10 }] }), /50 or more/);
  assert.match(error({ prizes: [{ kind: 'text', text: '  ' }] }), /what each prize is/);
  assert.match(error({ prizes: [SUPPORTER, SUPPORTER, SUPPORTER, SUPPORTER] }), /3 prizes at most/);
  // Maps given twice count once; a target the remaining maps can't give is refused.
  assert.deepEqual(parseChallenge(draft({ maps: [5, 5, [5, 9]], target: 3 })).challenge.maps, [[5, null]]);
});

// ---- Scoring -------------------------------------------------------------------------------------------------------

test('standings: points by grade, and who reached the target first', () => {
  const c = { maps: [[1], [2], [3]], points: DEFAULT_POINTS, target: 5 };
  const boards = {
    1: [[ANA, 'A', 100], [BEA, 'XH', 50], [CAIO, 'D', 10]],
    2: [[ANA, 'B', 300], [BEA, 'C', 400]],
    3: [[BEA, 'SH', 200], [ANA, 'F', 1]],
  };
  const rows = standings(c, boards);
  // Bea: SS at 50 (3), S at 200 (6: there at 200). Ana: A at 100 (3), B at 300 (5: there at 300). Caio played, for nothing.
  assert.deepEqual(rows.map(r => [r.id, r.points, r.played, r.at, r.grades]), [
    [BEA, 7, 3, 200, ['SS', 'C', 'S']],
    [ANA, 5, 2, 300, ['A', 'B', null]],
    [CAIO, 0, 1, null, ['D', null, null]],
  ]);
  // Only plays from 100 on: Bea's SS at 50 is out, so she gets there at 400 and Ana at 300 is first.
  assert.deepEqual(standings({ ...c, since: 100 }, boards).map(r => [r.id, r.points, r.at]), [[ANA, 5, 300], [BEA, 4, null]]);
  // And none after 250: nobody reaches 5.
  assert.deepEqual(standings({ ...c, until: 250 }, boards).map(r => [r.id, r.points, r.at]), [[BEA, 6, 200], [ANA, 3, null], [CAIO, 0, null]]);
  // Two plays by one player on a map: the one worth more, then the earlier.
  assert.deepEqual(standings(c, { 1: [[ANA, 'C', 5], [ANA, 'S', 9], [ANA, 'A', 7]] }).map(r => [r.points, r.last, r.grades[0]]), [[3, 7, 'A']]);
  // Short of the target: most points first, then whoever got theirs earlier.
  assert.deepEqual(standings({ ...c, target: 9 }, { 1: [[ANA, 'B', 9], [BEA, 'B', 4], [CAIO, 'A', 99]] }).map(r => r.id), [CAIO, BEA, ANA]);
});

test('winners: finishers in order, never the creator, and the recorded ones stay', () => {
  const rows = [{ id: TRIS, at: 10, points: 9 }, { id: ANA, at: 20, points: 6 }, { id: BEA, at: 30, points: 5 }, { id: CAIO, at: null, points: 4 }];
  assert.deepEqual(withNewWinners(rows, { places: 2, creator: TRIS }), [{ place: 1, id: ANA, at: 20, points: 6 }, { place: 2, id: BEA, at: 30, points: 5 }]);
  // Bea was recorded first by an earlier look: she keeps first place though Ana's finish is the earlier one.
  const kept = [{ place: 1, id: BEA, at: 30, points: 5 }];
  assert.deepEqual(withNewWinners(rows, { winners: kept, places: 3, creator: TRIS }), [...kept, { place: 2, id: ANA, at: 20, points: 6 }]);
  assert.deepEqual(withNewWinners(rows, { winners: kept, places: 1, creator: TRIS }), kept);
});

test('a map’s entry is cut out of its bucket without parsing the rest', () => {
  const tricky = { m: ['Art"ist', 'Title with "128":{ in it } and [brackets', 'Hard', 5, 6.5, 9, 4, 9, 5, 180, 120, 900, 1, 2, 'Mapper'], c: 'r', s: [[ANA, 256, 1, 99, 5, 0, 0, 'S', 1, 77, 9]] };
  const text = JSON.stringify({ 128: { m: ['a', 'b', 'c', 1, 1], c: 'u', s: [] }, 256: tricky, 1280: { m: null, c: 'u', s: [] } });
  assert.deepEqual(entryIn(text, 256), tricky);
  assert.deepEqual(entryIn(text, 128).m, ['a', 'b', 'c', 1, 1]);
  assert.equal(entryIn(text, 28), null);
  assert.deepEqual(boardOf(entryIn(text, 256)), { m: ['Art"ist', tricky.m[1], 'Hard', 5, 6.5, 'Mapper'], s: [[ANA, 'S', 77]] });
  assert.deepEqual(boardOf(null), { m: null, s: [] });
});

// ---- The endpoints -------------------------------------------------------------------------------------------------

/** The bot says yes to everything waiting in its inbox (a new challenge's fee and stake); the challenge, now open. */
async function accept(env, id) {
  const pulled = (await inbox(env)).body;
  await ack(env, pulled.cursor, pulled.events.filter(e => e.kind === 'request').map(e => ({ requestId: e.data.requestId, status: 'accepted', reason: null })));
  return (await get(env, id)).body.challenge;
}
/** What the bot was asked since its last ack: [osu! id, kind, payload]. */
const asked = async env => (await inbox(env)).body.events.map(e => [e.osuId, e.data.type, e.data.payload]);

test('making a challenge needs a sign-in, a PT player, a challenge that makes sense and a bot that takes it', async () => {
  const env = envWith();
  assert.equal((await call(createRoute, '/api/challenges', { method: 'POST', body: draft() }, env)).status, 401);
  assert.deepEqual((await make(env, OUTSIDER, draft())).body.code, 'not_pt');
  const bad = await make(env, ANA, draft({ target: 99 }));
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'bad_challenge');
  assert.equal((await call(listRoute, '/api/challenges', {}, { DATA_URL: DATA })).status, 503);
  assert.equal((await get(env, 1)).status, 404);
  assert.equal((await get(env, 'new')).status, 404);
  // Posting costs bananas, which only the bot can take: where it doesn't take challenges yet, none is made.
  for (const off of [{ CHALLENGE_BANANAS: undefined }, { CHALLENGE_BANANAS: '0' }]) {
    const closed = envWith(off);
    const res = await make(closed, ANA, draft());
    assert.deepEqual([res.status, res.body.code], [503, 'not_yet']);
    assert.deepEqual((await call(listRoute, '/api/challenges', {}, closed)).body, { bananas: false, challenges: [] });
  }
});

test('a challenge waits for the bot to take the posting fee, then the first to the target wins its prize', async () => {
  const env = envWith();
  data.plays = { 1001: [[ANA, 'B', T0 - 500], [TRIS, 'X', T0 - 900]], 1002: [[BEA, 'A', T0 - 100]], 1003: [] };
  const made = await make(env, TRIS, draft());
  assert.equal(made.status, 201);
  // Even with a prize its creator hands over, it waits: the fee is the bot's to take.
  assert.deepEqual([made.body.challenge.status, made.body.challenge.fee, made.body.challenge.stake, made.body.challenge.opened], ['pending', LIMITS.fee, 0, null]);
  assert.equal(LIMITS.fee, 2000);
  // The maps' names are there while it waits; nothing is scored yet.
  assert.deepEqual(made.body.challenge.mapInfo[1001], ['Artist 1001', 'Title 1001', 'Hard', 8001, 6.5, 'Mapper1001']);
  assert.deepEqual(made.body.challenge.standings, []);
  assert.deepEqual(await asked(env), [[TRIS, 'challenge.create', { challengeId: made.body.challenge.id, stake: 0, fee: 2000, title: 'Reach 5 points' }]]);

  const c = await accept(env, made.body.challenge.id);
  assert.equal(c.status, 'open');
  assert.equal(c.ends - c.opened, 30 * 86400);
  assert.deepEqual(c.maps, [[1001, 501], [1002, 502], [1003, null]]);
  // Old plays count (it isn't `fresh`): the standings are there from the start.
  assert.deepEqual(c.standings.map(r => [r.id, r.points]), [[TRIS, 3], [BEA, 3], [ANA, 2]]);
  assert.equal(c.mapInfo[1003], undefined);
  assert.deepEqual(c.winners, []);

  // Nothing new in the data: a look reads no map file and writes nothing.
  fetched = [];
  const again = await get(env, c.id);
  assert.equal(again.body.left, 0);
  assert.deepEqual(fetched.filter(u => u.includes('/maps/')), []);

  // A new export: Ana sets an A on 1003 (5 points: there), Bea a C on it later (4), Tris, who made it, an SS (6).
  const now = c.opened + 3600;
  publish(now, d => { d.plays[1003] = [[ANA, 'A', now - 300], [BEA, 'C', now - 200], [TRIS, 'XH', now - 400]]; });
  fetched = [];
  const after = (await get(env, c.id)).body.challenge;
  // Only the bucket that changed is read again.
  assert.equal(fetched.filter(u => u.includes('/maps/')).length, 1);
  assert.deepEqual(after.standings.map(r => [r.id, r.points, r.at]), [[TRIS, 6, now - 400], [ANA, 5, now - 300], [BEA, 4, null]]);
  // The creator can't win their own challenge; Ana is first, and with one prize that's the end of it.
  assert.deepEqual(after.winners, [{ place: 1, id: ANA, at: now - 300, points: 5 }]);
  assert.equal(after.status, 'done');
  // No bananas in its prize, and the fee isn't a stake: nothing more for the bot.
  assert.deepEqual(await asked(env), []);

  const listed = (await call(listRoute, '/api/challenges', {}, env)).body;
  assert.equal(listed.bananas, true);
  assert.deepEqual(listed.challenges.map(x => [x.id, x.status, x.maps, x.lead, x.lead_points, x.players, x.fee, x.rest, x.house]), [[c.id, 'done', 3, TRIS, 6, 3, 2000, 0, false]]);
});

test('`fresh` counts only plays set once the challenge is open, and none after it ends', async () => {
  const env = envWith();
  data.plays = { 1001: [[ANA, 'X', T0 - 5000]], 1002: [[ANA, 'X', T0 - 5000]], 1003: [] };
  const c = await accept(env, (await make(env, TRIS, draft({ fresh: true, target: 3, days: 7 }))).body.challenge.id);
  assert.deepEqual(c.standings, []);
  const late = c.ends + 60;
  publish(late, d => { d.plays[1003] = [[BEA, 'S', late - 30]]; d.plays[1001].push([CAIO, 'C', c.opened + 10]); });
  const after = (await get(env, c.id)).body.challenge;
  // Bea's S came after the end; Caio's C counts. Still open: the data isn't an hour past the end yet.
  assert.deepEqual(after.standings.map(r => [r.id, r.points]), [[CAIO, 1]]);
  assert.equal(after.status, 'open');
  publish(c.ends + END_GRACE + 1);
  const ended = (await get(env, c.id)).body.challenge;
  assert.equal(ended.status, 'ended');
  assert.equal(ended.closed, c.ends);
  assert.deepEqual(ended.winners, []);
});

test('banana prizes: the bot takes the fee and the stake first, pays each winner, and sends the rest of the stake back', async () => {
  const env = envWith();
  data.plays = { 1001: [], 1002: [], 1003: [] };
  const prizes = [{ kind: 'bananas', amount: 500 }, { kind: 'bananas', amount: 200 }, SUPPORTER];

  const c = (await make(env, TRIS, draft({ prizes, target: 3, days: 7 }))).body.challenge;
  assert.equal(c.status, 'pending');
  assert.deepEqual([c.stake, c.fee], [700, 2000]);
  assert.equal(c.opened, null);
  // Waiting for the bot, it's only in its creator's list.
  const listFor = async as => (await call(listRoute, '/api/challenges', { as }, env)).body.challenges.map(x => [x.id, x.status]);
  assert.deepEqual(await listFor(TRIS), [[c.id, 'pending']]);
  assert.deepEqual(await listFor(ANA), []);

  // The fee and the stake are in the bot's inbox, from the creator, and in their requests.
  const first = (await inbox(env)).body;
  assert.deepEqual(first.events.map(e => [e.kind, e.osuId, e.data.type, e.data.payload]),
    [['request', TRIS, 'challenge.create', { challengeId: c.id, stake: 700, fee: 2000, title: 'Reach 5 points' }]]);
  const mine = (await call(requestsRoute, '/api/wallet/requests', { as: TRIS }, env)).body.requests;
  assert.deepEqual(mine.map(r => [r.type, r.status]), [['challenge.create', 'pending']]);

  // Plays while it waits change nothing: it isn't open.
  publish(T0 + 100, d => { d.plays[1001] = [[ANA, 'X', T0 + 50]]; });
  assert.deepEqual((await get(env, c.id)).body.challenge.winners, []);

  await ack(env, first.cursor, [{ requestId: first.events[0].data.requestId, status: 'accepted', reason: null }]);
  const open = (await get(env, c.id)).body.challenge;
  assert.equal(open.status, 'open');
  assert.equal(open.ends - open.opened, 7 * 86400);
  // Ana's SS from before the bot's answer counts (old plays do), and she's there: 500 for her, out of the stake.
  assert.deepEqual(open.winners.map(w => [w.place, w.id]), [[1, ANA]]);
  const second = (await inbox(env)).body;
  assert.deepEqual(second.events.map(e => [e.osuId, e.data.type, e.data.payload]),
    [[ANA, 'challenge.payout', { challengeId: c.id, place: 1, amount: 500, title: 'Reach 5 points' }]]);
  // Asked again (two pages at once, the bot's own settle): still one payout.
  await get(env, c.id);
  assert.equal((await call(settleRoute, '/api/challenges/settle', { method: 'POST', auth: bot }, env)).body.settled, 1);
  assert.equal((await call(settleRoute, '/api/challenges/settle', { method: 'POST' }, env)).status, 401);
  assert.equal((await inbox(env)).body.events.length, 1);
  // Prizes the site pays aren't the winner's requests to send: they never count against her caps.
  assert.deepEqual((await call(requestsRoute, '/api/wallet/requests', { as: ANA }, env)).body.requests.map(r => r.type), ['challenge.payout']);
  await ack(env, second.cursor, [{ requestId: second.events[0].data.requestId, status: 'accepted', reason: null }]);

  // The time runs out with second and third place open: 200 goes back to the creator. The fee doesn't.
  publish(open.ends + END_GRACE + 5);
  const ended = (await get(env, c.id)).body.challenge;
  assert.equal(ended.status, 'ended');
  assert.deepEqual(await asked(env), [[TRIS, 'challenge.refund', { challengeId: c.id, amount: 200, title: 'Reach 5 points' }]]);
});

test('a challenge the bot refuses never opens', async () => {
  const env = envWith();
  const c = (await make(env, ANA, draft({ prizes: [{ kind: 'bananas', amount: 500 }] }))).body.challenge;
  const pulled = (await inbox(env)).body;
  await ack(env, pulled.cursor, [{ requestId: pulled.events[0].data.requestId, status: 'rejected', reason: 'Not enough bananas: you have 20.', code: 'not_enough' }]);
  const refused = (await get(env, c.id)).body.challenge;
  assert.equal(refused.status, 'refused');
  assert.equal(refused.reason, 'Not enough bananas: you have 20.');
  // Its creator still sees it, with the reason; it no longer counts as running.
  assert.deepEqual((await call(listRoute, '/api/challenges', { as: ANA }, env)).body.challenges.map(x => x.status), ['refused']);
  assert.deepEqual((await call(listRoute, '/api/challenges', {}, env)).body.challenges, []);
  assert.equal((await make(env, ANA, draft())).status, 201);
});

test('players can’t send a challenge’s requests themselves', async () => {
  const env = envWith();
  for (const type of ['challenge.payout', 'challenge.refund', 'challenge.create', 'Challenge.Payout']) {
    const res = await call(walletRoute, '/api/wallet/request', { method: 'POST', as: ANA, body: { type, payload: { challengeId: 1, place: 1, amount: 99999 } } }, env);
    assert.equal(res.status, 400, type);
  }
  assert.deepEqual((await inbox(env)).body.events, []);
});

test('cancelling: the creator while nobody has won, an admin any time; the stake comes back, the fee doesn’t, the text goes', async () => {
  const env = envWith({ ADMIN_OSU_IDS: String(TRIS) });
  data.plays = { 1001: [], 1002: [], 1003: [] };
  const post = (id, as) => call(cancelRoute, `/api/challenges/${id}/cancel`, { method: 'POST', as, params: { id: String(id) } }, env);

  // One with bananas, cancelled before the bot has answered: the refund of the stake queues behind the request.
  const a = (await make(env, ANA, draft({ prizes: [{ kind: 'bananas', amount: 300 }] }))).body.challenge;
  assert.equal((await post(a.id, BEA)).body.code, 'not_yours');
  assert.equal((await post(a.id)).status, 401);
  const gone = (await post(a.id, ANA)).body.challenge;
  assert.deepEqual([gone.status, gone.title, gone.prizes], ['cancelled', null, []]);
  assert.deepEqual(await asked(env), [
    [ANA, 'challenge.create', { challengeId: a.id, stake: 300, fee: 2000, title: 'Reach 5 points' }],
    [ANA, 'challenge.refund', { challengeId: a.id, amount: 300, title: 'Reach 5 points' }],
  ]);
  assert.equal((await post(a.id, ANA)).body.code, 'over');
  // The bot accepting it afterwards doesn't bring it back.
  assert.equal((await accept(env, a.id)).status, 'cancelled');
  assert.deepEqual((await call(listRoute, '/api/challenges', { as: ANA }, env)).body.challenges, []);

  // One with two prizes and a winner: its creator can't cancel it any more, an admin can. With no bananas in its
  // prizes there's nothing to send back: the fee stays paid.
  const b = await accept(env, (await make(env, BEA, draft({ target: 3, prizes: [SUPPORTER, SUPPORTER] }))).body.challenge.id);
  publish(T0 + 50, d => { d.plays[1002] = [[CAIO, 'S', b.opened + 5]]; });
  assert.deepEqual((await get(env, b.id)).body.challenge.winners.map(w => w.id), [CAIO]);
  assert.equal((await post(b.id, BEA)).body.code, 'has_winners');
  assert.equal((await post(b.id, TRIS)).body.challenge.status, 'cancelled');
  assert.deepEqual(await asked(env), []);
});

test('two running at most, and five made a day', async () => {
  const env = envWith();
  const post = (id, as) => call(cancelRoute, `/api/challenges/${id}/cancel`, { method: 'POST', as, params: { id: String(id) } }, env);
  const first = (await make(env, ANA, draft())).body.challenge;
  assert.equal((await make(env, ANA, draft())).status, 201);
  assert.equal((await make(env, ANA, draft())).body.code, 'open_limit');
  // Someone else's don't count against hers.
  assert.equal((await make(env, BEA, draft())).status, 201);
  // Cancelling one makes room for another, three more times: that's five made today.
  let last = first;
  for (let i = 0; i < 3; i++) {
    assert.equal((await post(last.id, ANA)).status, 200);
    last = (await make(env, ANA, draft())).body.challenge;
    assert.equal(last.status, 'pending');
  }
  await post(last.id, ANA);
  assert.equal((await make(env, ANA, draft())).body.code, 'day_limit');
});

test('a challenge with many maps is read a few files at a time', async () => {
  const env = envWith();
  // 20 maps in 20 buckets, each with a play by Ana.
  const ids = Array.from({ length: 20 }, (_, i) => 5000 + i);
  data.plays = Object.fromEntries(ids.map(id => [id, [[ANA, 'S', T0 - id]]]));
  const made = (await make(env, TRIS, draft({ maps: ids, target: 60 }))).body.challenge;
  // While it waits for the bot, the first 8 maps have their names.
  assert.equal(Object.keys(made.mapInfo).length, BUCKETS_PER_CALL);
  // Open: the next 8 are read, and no winner is named from part of the picture; then the last 4.
  const first = await accept(env, made.id);
  assert.deepEqual([first.complete, first.standings[0].points, first.winners], [false, 3 * 2 * BUCKETS_PER_CALL, []]);
  const opened = (await get(env, made.id)).body;
  assert.equal(opened.left, 0);
  assert.equal(opened.challenge.complete, true);
  assert.equal(opened.challenge.standings[0].points, 60);
  assert.deepEqual(opened.challenge.winners.map(w => w.id), [ANA]);
  assert.equal(Object.keys(opened.challenge.mapInfo).length, 20);
});

test('when the data can’t be read, a challenge shows the standings it had', async () => {
  const env = envWith();
  data.plays = { 1001: [[ANA, 'B', T0 - 500]], 1002: [], 1003: [] };
  const c = await accept(env, (await make(env, TRIS, draft())).body.challenge.id);
  forgetData();
  globalThis.fetch = async () => new Response(null, { status: 500 });
  const res = await get(env, c.id);
  assert.equal(res.status, 200);
  assert.equal(res.body.stale, true);
  assert.deepEqual(res.body.challenge.standings.map(r => [r.id, r.points]), [[ANA, 2]]);
});

// ---- House challenges ----------------------------------------------------------------------------------------------

const banana = amount => ({ kind: 'bananas', amount });
const houseRace = (extra = {}) => ({
  key: 'test-race', creator: TRIS, title: 'House race', note: null, maps: [[1001, 501], [1002, 502], [1003, null]], points: { ...DEFAULT_POINTS },
  target: 3, fresh: false, ends: T0 + 200 * 86400, prizes: [banana(5000), banana(2500)], rest: 500, ...extra,
});
/** The same database as a new worker instance would see it: nothing remembered about what it has made. */
const anew = db => ({ prepare: (...a) => db.prepare(...a), batch: (...a) => db.batch(...a) });

test('the house challenges in the file keep to the rules, and the Discord one is as it was posted', () => {
  assert.equal(new Set(HOUSE.map(h => h.key)).size, HOUSE.length);
  for (const h of HOUSE) {
    assert.ok(h.maps.length >= 1 && h.maps.length <= LIMITS.maps, h.key);
    assert.equal(new Set(h.maps.map(m => m[0])).size, h.maps.length, h.key);
    assert.ok(h.target >= 1 && h.target <= maxPoints(h.points, h.maps.length), h.key);
    assert.ok(Number.isSafeInteger(h.ends) && Number.isSafeInteger(h.creator), h.key);
    assert.ok(h.prizes.length >= 1 && h.prizes.every(p => p.kind === 'bananas' && p.amount > 0), h.key);
    assert.ok(h.title.length >= 3 && h.title.length <= LIMITS.title && (h.note ?? '').length <= LIMITS.note, h.key);
  }
  const race = HOUSE.find(h => h.key === 'grade-race-2027');
  assert.equal(race.maps.length, 23);
  assert.deepEqual(race.maps[0], [2397952, 1148570]);
  assert.deepEqual(race.maps.at(-1), [3035752, 1479835]);
  assert.deepEqual([race.target, maxPoints(race.points, 23), race.fresh], [50, 69, false]);
  assert.deepEqual(race.points, { D: 0, C: 1, B: 2, A: 3, S: 3, SS: 3 });
  assert.deepEqual([...race.prizes.map(p => p.amount), race.rest], [5000, 2500, 1000, 500]);
  // The last second of June 2027 in Lisbon.
  assert.equal(new Date(race.ends * 1000).toLocaleString('sv-SE', { timeZone: 'Europe/Lisbon' }), '2027-06-30 23:59:59');
});

test('a house challenge is there from the first read, costs nobody anything, and the house pays everyone who gets there', async () => {
  useHouse([houseRace()]);
  const DUDA = 444;
  data.plays = { 1001: [[TRIS, 'S', T0 - 400], [ANA, 'S', T0 - 300], [BEA, 'S', T0 - 200], [CAIO, 'A', T0 - 100], [DUDA, 'X', T0 - 50], [OUTSIDER, 'B', T0 - 10]], 1002: [], 1003: [] };
  // Where the bot doesn't take challenges, there's nobody to pay its prizes: it isn't there.
  assert.deepEqual((await call(listRoute, '/api/challenges', {}, envWith({ CHALLENGE_BANANAS: undefined }))).body.challenges, []);

  const env = envWith({ ADMIN_OSU_IDS: String(CAIO) });
  const listed = (await call(listRoute, '/api/challenges', {}, env)).body.challenges;
  assert.deepEqual(listed.map(c => [c.title, c.status, c.house, c.creator, c.stake, c.fee, c.rest, c.ends, c.prizes.length]), [['House race', 'open', true, TRIS, 0, 0, 500, T0 + 200 * 86400, 2]]);
  const id = listed[0].id;
  // Another read, another worker: still the one.
  env.ECONOMY = anew(env.ECONOMY);
  assert.equal((await call(listRoute, '/api/challenges', {}, env)).body.challenges.length, 1);
  // Nothing was asked of the bot to make it.
  assert.deepEqual(await asked(env), []);

  // Everyone with an A or better has the 3 points, in the order they got there: the two places, then 500 each. Tris,
  // whose challenge it is, takes none; a B is 2 points, not there yet.
  const c = (await get(env, id)).body.challenge;
  assert.deepEqual(c.winners.map(w => [w.place, w.id]), [[1, ANA], [2, BEA], [3, CAIO], [4, DUDA]]);
  assert.equal(c.status, 'open');
  const pay = (osuId, place, amount) => [osuId, 'challenge.payout', { challengeId: id, place, amount, title: 'House race', house: true }];
  assert.deepEqual(await asked(env), [pay(ANA, 1, 5000), pay(BEA, 2, 2500), pay(CAIO, 3, 500), pay(DUDA, 4, 500)]);
  // The next one to get there is fifth; the ones before keep their places, and are paid once.
  publish(T0 + 100, d => { d.plays[1002] = [[OUTSIDER, 'C', T0 + 60]]; });
  assert.deepEqual((await get(env, id)).body.challenge.winners.map(w => [w.place, w.id]), [[1, ANA], [2, BEA], [3, CAIO], [4, DUDA], [5, OUTSIDER]]);
  assert.deepEqual((await asked(env)).slice(4), [pay(OUTSIDER, 5, 500)]);

  // It doesn't count as one of its creator's two.
  assert.equal((await make(env, TRIS, draft())).status, 201);
  assert.equal((await make(env, TRIS, draft())).status, 201);
  assert.equal((await make(env, TRIS, draft())).body.code, 'open_limit');

  // It runs to its date, then ends with nothing to send back.
  const before = (await asked(env)).length;
  publish(T0 + 200 * 86400 + END_GRACE + 1);
  const ended = (await get(env, id)).body.challenge;
  assert.deepEqual([ended.status, ended.closed], ['ended', T0 + 200 * 86400]);
  assert.equal((await asked(env)).length, before);
});

test('a house challenge is an admin’s to take down, stays down, and one already over is never made', async () => {
  useHouse([houseRace(), houseRace({ key: 'long-gone', title: 'Long gone', ends: T0 - 86400 })]);
  const env = envWith({ ADMIN_OSU_IDS: String(CAIO) });
  const post = (id, as) => call(cancelRoute, `/api/challenges/${id}/cancel`, { method: 'POST', as, params: { id: String(id) } }, env);
  const listed = (await call(listRoute, '/api/challenges', {}, env)).body.challenges;
  assert.deepEqual(listed.map(c => c.title), ['House race']);
  // Tris's name is on it, but it's the house's: only an admin cancels it.
  assert.equal((await post(listed[0].id, TRIS)).body.code, 'not_yours');
  assert.equal((await post(listed[0].id, CAIO)).body.challenge.status, 'cancelled');
  env.ECONOMY = anew(env.ECONOMY);
  assert.deepEqual((await call(listRoute, '/api/challenges', {}, env)).body.challenges, []);
  assert.deepEqual(await asked(env), []);
});

test('with a prize for everyone, a crowd reaching the target is recorded a few at a time', async () => {
  useHouse([houseRace()]);
  const env = envWith();
  const crowd = Array.from({ length: WINNERS_PER_SETTLE + 5 }, (_, i) => 7000 + i);
  data.plays = { 1001: crowd.map((id, i) => [id, 'S', T0 - 1000 + i]), 1002: [], 1003: [] };
  const id = (await call(listRoute, '/api/challenges', {}, env)).body.challenges[0].id;
  const first = (await get(env, id)).body;
  assert.equal(first.challenge.winners.length, WINNERS_PER_SETTLE);
  assert.equal(first.left, 1, 'more to record: the page asks again');
  const second = (await get(env, id)).body;
  assert.deepEqual(second.challenge.winners.map(w => w.id), crowd);
  assert.equal(second.left, 0);
  assert.deepEqual((await asked(env)).map(e => e[2].amount), [5000, 2500, ...crowd.slice(2).map(() => 500)]);
  // Settled: nothing more is written or asked.
  assert.equal((await get(env, id)).body.left, 0);
  assert.equal((await asked(env)).length, crowd.length);
});
