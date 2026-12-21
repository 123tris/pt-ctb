// Tests for tournaments: the endpoints (tournaments/api.js, and through functions/api/tournaments/*) against a real
// SQLite database behind the D1 stand-in, with the site's data and osu! faked (global fetch is swapped out) and the
// clock in the test's hands (every endpoint takes `now`). Run: npm test

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sqliteD1 } from '../tools/lib/d1-sqlite.mjs';
import { makeSession } from '../signin/session.js';
import { economyAck, economyInbox, walletRequest } from '../economy/api.js';
import { PENDING_CAP, queueRequest } from '../economy/store.js';
import { forgetData } from '../top10/data.js';
import { forgetTournamentData, tupleIn } from './data.js';
import { LIMITS, addDays, dayOf, freshRounds, lisbonTime, matchTotal, windowOf } from './rules.js';
import { SHAPES, slotsOf } from './pools.js';
import * as api from './api.js';
import * as store from './store.js';

const SECRET = 'shh-secret';
const KEY = 'inbox-key-0123456789';
const BASE = 'https://ptcatch.com';
const DATA = 'https://data.example/';
const OSU = 'https://osu.example';
const DAY = 86400;
/** Noon in Lisbon on 1 March 2027: every test starts its clock here. */
const T0 = lisbonTime('2027-03-01', 12, 0);
const ADMIN = 9001, OUTSIDER = 999;
/** Forty PT players, 1001 the best: 1001 has 9,000 pp and is #1 in Portugal. */
const PLAYERS = Array.from({ length: 40 }, (_, i) => ({ id: 1001 + i, name: `P${1001 + i}`, pp: 9000 - i * 100, country: i + 1 }));
const [A, B, C, D, E, F, G, H, I, J, K, L] = PLAYERS.map(p => p.id);

// ---- The clock, the site's data and osu!, faked ---------------------------------------------------------------------

let NOW;
let data; // { players, pools (or null: no file), ladder }
let osu; // { maps: { id: beatmap }, stars: { 'id:HR': n }, down, calls: [] }
const hashOf = text => `h${[...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)}`.padEnd(10, '0').slice(0, 10);
const fileText = path => (path === 'players.json' ? JSON.stringify(data.players)
  : path === 'duels.json' ? JSON.stringify({ ladder: data.ladder, live: [], recent: [], total: 0, maps: {} })
    : path === 'pools.json' && data.pools ? JSON.stringify(data.pools) : null);
/** A map as pools.json has one: [id, set, artist, title, version, mapper, stars, starsHR, starsDT, bpm, length, tournaments, games, shares, convert, players]. */
const tuple = (id, extra = {}) => [id, extra.set ?? id + 500000, `Artist ${id}`, `Title ${id}`, 'Rain', `Mapper${id}`, extra.stars ?? 5.5, extra.hr ?? null, extra.dt ?? null, 180, extra.length ?? 150, 3, 9, [70, 10, 10, 10], extra.convert ?? 0, 2];
/** A map as osu!'s API describes one. */
const beatmap = (id, extra = {}) => ({
  id, beatmapset_id: id + 700000, mode: 'fruits', status: 'ranked', difficulty_rating: 5.61, version: 'Overdose', total_length: 200, bpm: 175, convert: false,
  beatmapset: { id: id + 700000, artist: `Api artist ${id}`, title: `Api title ${id}`, creator: `ApiMapper${id}` }, ...extra,
});

beforeEach(() => {
  NOW = T0;
  forgetData();
  forgetTournamentData();
  data = { players: PLAYERS.map(p => ({ ...p })), pools: null, ladder: [] };
  osu = { maps: {}, stars: {}, down: false, calls: [] };
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.startsWith(OSU)) {
      const path = url.slice(OSU.length);
      if (path === '/oauth/token') return Response.json({ access_token: 'app-token', expires_in: 86400 });
      osu.calls.push(`${init.method ?? 'GET'} ${path}`);
      if (osu.down) return new Response(null, { status: 502 });
      const [, id, attributes] = /^\/api\/v2\/beatmaps\/(\d+)(\/attributes)?$/.exec(path) ?? [];
      if (!id) return new Response(null, { status: 404 });
      if (!attributes) return osu.maps[id] ? Response.json(osu.maps[id]) : new Response(null, { status: 404 });
      const asked = JSON.parse(init.body);
      assert.equal(asked.ruleset, 'fruits');
      const stars = osu.stars[`${id}:${asked.mods.join('')}`];
      return stars ? Response.json({ attributes: { star_rating: stars, max_combo: 900 } }) : new Response(null, { status: 404 });
    }
    if (!url.startsWith(DATA)) return new Response(null, { status: 404 });
    if (data.down) return new Response(null, { status: 503 });
    const path = url.slice(DATA.length);
    if (path === 'meta.json') {
      return Response.json({ generatedAt: NOW, files: Object.fromEntries(['players.json', 'duels.json', 'pools.json'].filter(fileText).map(p => [p, hashOf(fileText(p))])) });
    }
    const [, name, hash] = /^(\w+)\.(\w+)\.json$/.exec(path) ?? [];
    const text = name ? fileText(`${name}.json`) : null;
    return text && hashOf(text) === hash ? new Response(text) : new Response(null, { status: 404 });
  };
});

/** New data: `change` edits it, and what was kept in memory goes. */
function publish(change) {
  change(data);
  forgetData();
  forgetTournamentData();
}

/**
 * A database with the limits Cloudflare puts on D1's SQLite, which node's doesn't have by itself: 32 arguments to a
 * function, five SELECTs to a UNION, 100 bound values, statements of 100 KB.
 */
function d1() {
  const db = sqliteD1();
  if (db.sqlite.limits) Object.assign(db.sqlite.limits, { length: 2000000, sqlLength: 100000, column: 100, exprDepth: 100, compoundSelect: 5, vdbeOp: 25000, functionArg: 32, likePatternLength: 50, variableNumber: 100, triggerDepth: 10 });
  return db;
}
const envWith = (extra = {}) => ({ ECONOMY: d1(), OSU_CLIENT_SECRET: SECRET, OSU_CLIENT_ID: '77', OSU_URL: OSU, ECONOMY_INBOX_KEY: KEY, DATA_URL: DATA, ADMIN_OSU_IDS: String(ADMIN), ...extra });
const bot = `Bearer ${KEY}`;

/** Calls an endpoint at the test's clock: `args` are what the route gives it after (request, env). */
async function call(env, fn, { as, auth, body, method = body === undefined ? 'GET' : 'POST' } = {}, ...args) {
  const headers = {};
  if (as) headers.Authorization = `Bearer ${await makeSession(SECRET, as, NOW)}`;
  if (auth) headers.Authorization = auth;
  const request = new Request(`${BASE}/api/tournaments`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const res = await fn(request, env, ...args, NOW);
  return { status: res.status, body: await res.json() };
}
const post = (env, fn, as, id, body = {}, ...more) => call(env, fn, { as, body }, id, ...more);
const read = async (env, id, as) => (await call(env, api.one, { as }, id)).body;
const tournament = async (env, id, as) => (await read(env, id, as)).tournament;
const listed = async (env, as) => (await call(env, api.list, { as })).body;
/** A call that has to go through: its body. */
async function ok(promise) {
  const res = await promise;
  assert.ok(res.status < 300 && res.body.ok === true, `${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
  return res.body;
}
/** A call that has to be refused: [status, code]. */
const refused = async promise => { const res = await promise; return [res.status, res.body.code]; };

/** What the bot was asked since its last ack, which says yes to all of it (or what `decide(event)` says): [osu! id, kind, payload]. */
async function asked(env, decide = () => 'accepted') {
  const request = new Request(`${BASE}/api/economy/inbox`, { headers: { Authorization: bot } });
  const pulled = await (await economyInbox(request, env)).json();
  const events = pulled.events.filter(e => e.kind === 'request');
  const results = events.map(e => {
    const said = decide([e.osuId, e.data.type, e.data.payload]);
    return said === 'accepted' ? { requestId: e.data.requestId, status: 'accepted', reason: null } : { requestId: e.data.requestId, status: 'rejected', reason: said, code: 'not_enough' };
  });
  const ack = new Request(`${BASE}/api/economy/ack`, { method: 'POST', headers: { Authorization: bot }, body: JSON.stringify({ cursor: pulled.cursor, results }) });
  assert.equal((await economyAck(ack, env, NOW)).status, 200);
  return events.map(e => [e.osuId, e.data.type, e.data.payload]);
}

/** The form: a 1v1 single elimination for four, sign-ups closing in three days, a week a round. */
function form(extra = {}) {
  const bracket = extra.bracket ?? 'se', places = extra.places ?? 4;
  const closeDay = addDays(dayOf(NOW), 3);
  return {
    name: 'Taça de Teste', note: 'Uma taça.', size: 1, bracket, places, third: false, seeding: 'pp', mode: 'captains', rankLimit: null,
    close: lisbonTime(closeDay, 20, 0), fee: 0, prize: 0, split: 1, extra: '',
    rounds: freshRounds(bracket, places, closeDay).map(r => ({ ...r, bestOf: 3, bans: 0 })), ...extra,
  };
}
const rolledAll = async (env, id, as) => { for (const r of (await tournament(env, id, as)).rounds) await ok(call(env, api.savePool, { as, body: { maps: 'rolled', rolled: {} }, method: 'PUT' }, id, r.n)); };

/** A tournament with sign-ups open: made by `organiser`, every round on rolled maps, published, and the bot's yes taken in. */
async function opened(env, organiser, extra = {}) {
  const made = await ok(call(env, api.create, { as: organiser, body: { draft: form(extra) } }));
  const id = made.tournament.id;
  await rolledAll(env, id, organiser);
  await ok(post(env, api.send, organiser, id));
  await asked(env);
  const t = await tournament(env, id, organiser);
  assert.equal(t.status, 'signups');
  return t;
}
/** The bot reports on a match. */
const report = (env, body) => call(env, api.result, { auth: bot, body });
const dueNow = async env => (await call(env, api.due, { auth: bot })).body;
const byN = (t, n) => t.matches.find(m => m.n === n);

// ---- A draft --------------------------------------------------------------------------------------------------------

test('a draft: made by a signed-in PT player, theirs alone until it opens, one unfinished tournament each', async () => {
  const env = envWith();
  assert.equal((await call(env, api.create, { body: { draft: form() } })).status, 401);
  assert.deepEqual(await refused(call(env, api.create, { as: OUTSIDER, body: { draft: form() } })), [403, 'not_pt']);
  assert.deepEqual(await refused(call(env, api.create, { as: A, body: { nothing: 1 } })), [400, 'bad_tournament']);
  assert.deepEqual(await refused(call({ DATA_URL: DATA }, api.list)), [503, undefined]);
  assert.deepEqual(await refused(call({ ECONOMY: sqliteD1(), DATA_URL: DATA }, api.create, { as: A, body: { draft: form() } })), [503, undefined]);

  // Bananas are off on this copy: a fee and prize money in the form are dropped.
  const made = await call(env, api.create, { as: A, body: { draft: form({ fee: 100, prize: 5000, name: '  Taça   de Inverno ' }) } });
  assert.equal(made.status, 201);
  const t = made.body.tournament;
  assert.deepEqual([made.body.ok, made.body.bananas, t.status, t.name, t.creator, t.fee, t.prize, t.pot, t.reason], [true, false, 'draft', 'Taça de Inverno', A, 0, 0, 0, null]);
  assert.deepEqual([t.size, t.bracket, t.places, t.third, t.seeding, t.mode, t.rankLimit, t.split, t.opened, t.drawn, t.ended], [1, 'se', 4, false, 'pp', 'captains', null, 1, null, null, null]);
  assert.deepEqual(t.rounds.map(r => [r.n, r.covers, r.bestOf, r.bans, r.maps, r.ready, r.show, r.shown, r.rolled, r.rules, r.pool]), [
    [1, ['w1'], 3, 0, null, false, 'before', false, null, null, null], [2, ['w2'], 3, 0, null, false, 'before', false, null, null, null]]);
  assert.deepEqual([t.teams, t.solo, t.looking, t.matches], [[], [], [], []]);
  assert.deepEqual(made.body.you, { id: A, admin: false, organiser: true, eligible: true, why: null, team: null, state: 'none', invites: [], refused: null });
  assert.deepEqual(await refused(call(env, api.create, { as: A, body: { draft: form() } })), [409, 'one_at_a_time']);

  // Nobody else can read it; an admin can. In the list it's only theirs and the admins'.
  assert.equal((await call(env, api.one, { as: B }, t.id)).status, 404);
  assert.equal((await call(env, api.one, {}, t.id)).status, 404);
  assert.equal((await call(env, api.one, { as: ADMIN }, t.id)).status, 200);
  assert.deepEqual(await refused(call(env, api.one, {}, 'new')), [404, 'not_found']);
  assert.deepEqual(await refused(call(env, api.one, {}, 99)), [404, 'not_found']);
  assert.deepEqual((await listed(env)).tournaments, []);
  assert.deepEqual((await listed(env, B)).tournaments, []);
  const mine = await listed(env, A);
  assert.deepEqual(mine.you, { id: A, admin: false, pt: true, draft: t.id, waiting: [] });
  assert.deepEqual(mine.tournaments, [{
    id: t.id, name: 'Taça de Inverno', creator: A, status: 'draft', size: 1, bracket: 'se', places: 4, mode: 'captains', close: t.close, fee: 0, prize: 0, pot: 0, extra: '',
    first: t.rounds[0].first, last: t.rounds[1].last, ended: null, entered: 0, forming: 0, round: null, rounds: 2, done: 0, total: 0, winner: null, yours: true,
  }]);
  assert.deepEqual((await listed(env, ADMIN)).tournaments.map(x => x.id), [t.id]);
  // A signed-in visitor who isn't a PT player is told so.
  assert.deepEqual((await listed(env, OUTSIDER)).you, { id: OUTSIDER, admin: false, pt: false, draft: null, waiting: [] });

  // Saving the form: only its organiser (or an admin), field by field as the form's cleaner keeps them.
  const put = (as, draft) => call(env, api.save, { as, body: { draft }, method: 'PUT' }, t.id);
  assert.deepEqual(await refused(put(B, form())), [404, 'not_found']);
  assert.deepEqual(await refused(call(env, api.save, { as: A, body: { x: 1 }, method: 'PUT' }, t.id)), [400, 'bad_tournament']);
  const saved = await ok(put(A, form({ name: 'Taça da Primavera', size: 2, mode: 'draw', places: 8, rankLimit: 20, extra: 'Um mês de supporter' })));
  assert.deepEqual([saved.tournament.name, saved.tournament.size, saved.tournament.mode, saved.tournament.places, saved.tournament.rankLimit, saved.tournament.extra, saved.tournament.rounds.length],
    ['Taça da Primavera', 2, 'draw', 8, 20, 'Um mês de supporter', 3]);

  // Sending it: every check has to pass, and the answer says which don't.
  assert.deepEqual(await refused(post(env, api.send, B, t.id)), [404, 'not_found']);
  const failed = await post(env, api.send, A, t.id);
  assert.deepEqual([failed.status, failed.body.code], [400, 'checks_fail']);
  assert.deepEqual(failed.body.checks.filter(c => !c.ok).map(c => [c.code, c.rounds]), [['maps', [1, 2, 3]]]);
  await rolledAll(env, t.id, A);
  // Only the creator can publish. Without a posting fee the tournament opens in the same request.
  assert.deepEqual(await refused(post(env, api.send, ADMIN, t.id)), [403, 'not_yours']);
  const open = await ok(post(env, api.send, A, t.id));
  assert.deepEqual((await listed(env, ADMIN)).you.waiting, []);
  assert.deepEqual(await refused(post(env, api.send, A, t.id)), [409, 'not_draft']);
  assert.deepEqual([open.tournament.status, open.tournament.opened, open.tournament.reason], ['signups', NOW, null]);
  assert.deepEqual(await asked(env), []);
  assert.equal((await read(env, t.id)).you, null);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.id, x.status, x.yours]), [[t.id, 'signups', false]]);
  assert.deepEqual(await refused(put(A, form())), [409, 'not_draft']);
  assert.deepEqual(await refused(put(B, form())), [403, 'not_yours']);
  assert.deepEqual(await refused(post(env, api.send, B, t.id)), [403, 'not_yours']);
  // A visitor who isn't a PT player can read it, and is told why they can't enter.
  assert.deepEqual((await read(env, t.id, OUTSIDER)).you, { id: OUTSIDER, admin: false, organiser: false, eligible: false, why: 'not_pt', team: null, state: 'none', invites: [], refused: null });
});

test('a round keeps its maps through a saved form only while it covers the same bracket rounds', async () => {
  const env = envWith();
  const t = (await ok(call(env, api.create, { as: A, body: { draft: form({ bracket: 'de', places: 4 }) } }))).tournament;
  assert.deepEqual(t.rounds.map(r => r.covers), [['w1', 'l1'], ['w2', 'l2', 'gf']]);
  await rolledAll(env, t.id, A);
  const put = draft => ok(call(env, api.save, { as: A, body: { draft }, method: 'PUT' }, t.id));
  // New dates and a new best-of: the maps stay.
  const same = form({ bracket: 'de', places: 4 });
  same.rounds[0].bestOf = 7;
  assert.deepEqual((await put(same)).tournament.rounds.map(r => [r.maps, r.ready, r.bestOf]), [['rolled', true, 7], ['rolled', true, 3]]);
  // The second round split in two: round 1 keeps its maps, round 2 covers something else now, round 3 is new.
  const split = form({ bracket: 'de', places: 4 });
  split.rounds = [split.rounds[0], { ...split.rounds[1], covers: ['w2', 'l2'] }, { ...split.rounds[1], covers: ['gf'] }];
  assert.deepEqual((await put(split)).tournament.rounds.map(r => [r.n, r.maps, r.ready]), [[1, 'rolled', true], [2, null, false], [3, null, false]]);
  // A round that goes takes its maps with it.
  assert.deepEqual((await put(form({ bracket: 'se', places: 4 }))).tournament.rounds.map(r => [r.covers, r.maps]), [[['w1'], null], [['w2'], null]]);
});

test('legacy submissions stay private and uncharged until the organiser publishes', async () => {
  const env = envWith({ TOURNAMENT_BANANAS: '1' });
  const { tournament: { id } } = await ok(call(env, api.create, { as: A, body: { draft: form() } }));
  await rolledAll(env, id, A);
  await env.ECONOMY.prepare("UPDATE tournaments SET status = 'waiting' WHERE id = ?1").bind(id).run();
  assert.equal((await tournament(env, id, A)).status, 'draft');
  assert.equal((await listed(env, A)).you.draft, id);
  assert.deepEqual((await listed(env, ADMIN)).you.waiting, []);
  assert.deepEqual((await listed(env)).tournaments, []);
  assert.deepEqual(await asked(env), []);
  assert.equal((await ok(post(env, api.send, A, id))).tournament.status, 'opening');
  assert.equal((await asked(env)).length, 1);
});

test('deleting: a draft or one that waits is gone for good, and its organiser can make another', async () => {
  const env = envWith();
  const t = (await ok(call(env, api.create, { as: A, body: { draft: form() } }))).tournament;
  assert.deepEqual(await refused(post(env, api.cancel, B, t.id)), [404, 'not_found']);
  assert.deepEqual((await post(env, api.cancel, A, t.id)).body, { ok: true, deleted: true });
  assert.equal((await call(env, api.one, { as: A }, t.id)).status, 404);
  assert.deepEqual((await listed(env, A)).tournaments, []);
  // One that waits, too; and an admin's cancel of someone's draft keeps it, called off, out of every list.
  const second = (await ok(call(env, api.create, { as: A, body: { draft: form() } }))).tournament;
  await rolledAll(env, second.id, A);
  await env.ECONOMY.prepare("UPDATE tournaments SET status = 'waiting' WHERE id = ?1").bind(second.id).run();
  assert.deepEqual((await post(env, api.cancel, A, second.id)).body, { ok: true, deleted: true });
  for (const table of ['tournaments', 'tournament_rounds', 'tournament_teams', 'tournament_players', 'tournament_matches']) {
    assert.equal((await env.ECONOMY.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n, 0, table);
  }
  const third = (await ok(call(env, api.create, { as: A, body: { draft: form() } }))).tournament;
  const off = await ok(post(env, api.cancel, ADMIN, third.id, { reason: 'Não é uma taça.' }));
  assert.deepEqual([off.tournament.status, off.tournament.reason, off.tournament.ended], ['cancelled', 'Não é uma taça.', NOW]);
  assert.deepEqual((await listed(env, A)).tournaments, []);
  assert.deepEqual((await listed(env, ADMIN)).tournaments, []);
  assert.equal((await call(env, api.one, { as: B }, third.id)).status, 404);
  assert.equal((await call(env, api.one, { as: A }, third.id)).status, 200);
  assert.deepEqual(await refused(post(env, api.cancel, A, third.id)), [409, 'wrong_state']);
  assert.equal((await call(env, api.create, { as: A, body: { draft: form() } })).status, 201);
});

// ---- A whole tournament ---------------------------------------------------------------------------------------------

test('a 1v1 tournament without bananas, from sign-ups to the winner', async () => {
  const env = envWith();
  const t = await opened(env, A);
  // Entering: a PT player, once; each is a team of one under their name, complete at once.
  assert.equal((await call(env, api.enter, { body: {} }, t.id)).status, 401);
  assert.deepEqual(await refused(post(env, api.enter, OUTSIDER, t.id)), [403, 'not_pt']);
  const first = await ok(post(env, api.enter, B, t.id));
  assert.deepEqual(first.tournament.teams, [{ id: 1, name: `P${B}`, captain: B, seed: null, status: 'in', place: null, players: [{ u: B, state: 'in' }] }]);
  assert.deepEqual(first.you, { id: B, admin: false, organiser: false, eligible: true, why: null, team: 1, state: 'in', invites: [], refused: null });
  assert.deepEqual(await refused(post(env, api.enter, B, t.id)), [409, 'already_in']);
  assert.deepEqual(await refused(post(env, api.team, C, t.id, { name: 'Equipa' })), [409, 'wrong_state']);
  assert.deepEqual(await refused(post(env, api.looking, C, t.id, { on: true })), [409, 'wrong_state']);
  for (const p of [D, A, E]) await ok(post(env, api.enter, p, t.id));
  // Four places, four entrants: the fifth is told it's full, until someone leaves.
  assert.deepEqual(await refused(post(env, api.enter, C, t.id)), [409, 'full']);
  assert.deepEqual(await refused(post(env, api.withdraw, C, t.id)), [409, 'not_in']);
  const left = await ok(post(env, api.withdraw, E, t.id));
  assert.deepEqual([left.tournament.teams.map(x => x.name), left.you.state, left.you.team], [[`P${B}`, `P${D}`, `P${A}`], 'none', null]);
  await ok(post(env, api.enter, C, t.id));
  assert.deepEqual((await listed(env, C)).tournaments.map(x => [x.entered, x.forming, x.total, x.yours]), [[4, 0, 0, true]]);
  assert.deepEqual(await asked(env), []);

  // Sign-ups close: the next read draws the bracket, seeded by ranked pp (A is the best), each match in its round and
  // at its default time, the last evening of the round at 21:00 Lisbon.
  assert.deepEqual(await refused(post(env, api.close, B, t.id)), [403, 'not_yours']);
  NOW = t.close + 5;
  const drawn = await tournament(env, t.id);
  const evening = lisbonTime(t.rounds[0].last, 21, 0);
  assert.deepEqual([drawn.status, drawn.drawn], ['playing', NOW]);
  const team = Object.fromEntries(drawn.teams.map(x => [x.captain, x.id]));
  assert.deepEqual(drawn.teams.map(x => [x.captain, x.seed, x.status]), [[A, 1, 'in'], [B, 2, 'in'], [C, 3, 'in'], [D, 4, 'in']]);
  assert.deepEqual(drawn.matches, [
    { n: 1, br: 'w1', round: 1, at: 0, teams: [team[A], team[D]], from: [null, null], status: 'ready', time: evening, proposal: null, duel: null, mp: null, points: null, won: null, reason: null, live: null },
    { n: 2, br: 'w1', round: 1, at: 1, teams: [team[B], team[C]], from: [null, null], status: 'ready', time: evening, proposal: null, duel: null, mp: null, points: null, won: null, reason: null, live: null },
    { n: 3, br: 'w2', round: 2, at: 0, teams: [null, null], from: [{ match: 1, took: 'winner' }, { match: 2, took: 'winner' }], status: 'waiting', time: null, proposal: null, duel: null, mp: null, points: null, won: null, reason: null, live: null },
  ]);
  assert.equal(drawn.matches.length, matchTotal('se', 4));
  // Drawn once: reading again changes nothing, and it's too late to enter or leave.
  assert.equal((await tournament(env, t.id)).drawn, drawn.drawn);
  assert.deepEqual(await refused(post(env, api.enter, E, t.id)), [409, 'closed']);
  assert.deepEqual(await refused(post(env, api.withdraw, B, t.id)), [409, 'closed']);
  assert.deepEqual(await refused(post(env, api.close, A, t.id)), [409, 'wrong_state']);
  assert.deepEqual((await listed(env, D)).you.waiting, [{ kind: 'match', tournament: t.id, title: 'Taça de Teste', match: 1, time: evening, versus: `P${A}` }]);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.status, x.entered, x.round, x.rounds, x.done, x.total]), [['playing', 4, 1, 2, 0, 3]]);

  // The bot asks what's due: nothing a week ahead, both matches from six hours before.
  assert.equal((await call(env, api.due, {})).status, 401);
  assert.deepEqual(await dueNow(env), { now: NOW, poll: 900, matches: [] });
  NOW = evening - 86000;
  assert.deepEqual(await dueNow(env), { now: NOW, poll: 60, matches: [] });
  NOW = evening - 6 * 3600;
  const due = await dueNow(env);
  assert.equal(due.poll, 60);
  assert.deepEqual(due.matches, [
    {
      tournament: t.id, name: 'Taça de Teste', match: 1, round: 'w1', roundName: 'Semifinals', time: evening, size: 1, bestOf: 3, bans: 0, duelId: null,
      teams: [{ name: `P${A}`, captain: A, players: [{ osuId: A, name: `P${A}` }] }, { name: `P${D}`, captain: D, players: [{ osuId: D, name: `P${D}` }] }],
      maps: { kind: 'rolled', stars: null, mods: ['NM', 'HD', 'HR', 'DT'], converts: 'some', rerolls: 1 },
    },
    {
      tournament: t.id, name: 'Taça de Teste', match: 2, round: 'w1', roundName: 'Semifinals', time: evening, size: 1, bestOf: 3, bans: 0, duelId: null,
      teams: [{ name: `P${B}`, captain: B, players: [{ osuId: B, name: `P${B}` }] }, { name: `P${C}`, captain: C, players: [{ osuId: C, name: `P${C}` }] }],
      maps: { kind: 'rolled', stars: null, mods: ['NM', 'HD', 'HR', 'DT'], converts: 'some', rerolls: 1 },
    },
  ]);

  // Match 1: the lobby opens, its state shows while it's played, D wins 2–1.
  NOW = evening - 600;
  assert.equal((await call(env, api.result, { body: { tournament: t.id, match: 1, status: 'started' } })).status, 401);
  assert.deepEqual((await report(env, { tournament: t.id, match: 1, status: 'started', duelId: 140, matchId: 118000131, points: [0, 0] })).body, { ok: true });
  assert.deepEqual([byN(await tournament(env, t.id), 1).status, byN(await tournament(env, t.id), 1).duel, byN(await tournament(env, t.id), 1).mp], ['live', 140, 118000131]);
  assert.deepEqual((await dueNow(env)).matches.map(m => [m.match, m.duelId]), [[1, 140], [2, null]]);
  const state = { phase: 'playing', turn: null, points: [1, 0], bans: [], picks: [], map: { slot: null, beatmapId: 4081891 } };
  assert.deepEqual((await call(env, api.live, { auth: bot, body: { tournament: t.id, match: 1, at: NOW + 60, state } })).body, { ok: true });
  assert.deepEqual(byN(await tournament(env, t.id), 1).live, { at: NOW + 60, ...state });
  // An older report doesn't replace a newer one.
  await call(env, api.live, { auth: bot, body: { tournament: t.id, match: 1, at: NOW + 30, state: { ...state, points: [0, 0] } } });
  assert.deepEqual(byN(await tournament(env, t.id), 1).live.points, [1, 0]);
  NOW = evening + 1500;
  const finished = { tournament: t.id, match: 1, status: 'finished', duelId: 140, matchId: 118000131, points: [1, 2], winnerTeam: 1, reason: null };
  assert.deepEqual((await report(env, finished)).body, { ok: true });
  let now = await tournament(env, t.id);
  assert.deepEqual(byN(now, 1), { ...drawn.matches[0], status: 'done', duel: 140, mp: 118000131, points: [1, 2], won: 1 });
  // The winner waits in the final; the loser is out, in third place with the other semifinal's loser to come.
  assert.deepEqual([byN(now, 3).status, byN(now, 3).teams, byN(now, 3).time], ['waiting', [team[D], null], null]);
  assert.deepEqual(now.teams.map(x => [x.captain, x.place]), [[A, 3], [B, null], [C, null], [D, null]]);
  // The same result again is fine; one that says otherwise is refused and changes nothing.
  assert.deepEqual((await report(env, finished)).body, { ok: true });
  assert.deepEqual(await refused(report(env, { ...finished, winnerTeam: 0 })), [409, 'conflict']);
  assert.deepEqual(await refused(report(env, { ...finished, points: [0, 2] })), [409, 'conflict']);
  assert.deepEqual(await refused(report(env, { ...finished, status: 'abandoned', winnerTeam: null })), [409, 'conflict']);
  assert.deepEqual((await report(env, { ...finished, status: 'started' })).body, { ok: true });
  assert.deepEqual(await refused(report(env, { ...finished, match: 3 })), [409, 'conflict']);
  assert.deepEqual(await refused(report(env, { ...finished, match: 9 })), [404, 'not_found']);
  assert.deepEqual(await refused(report(env, { ...finished, tournament: 77 })), [404, 'not_found']);
  assert.deepEqual(await refused(report(env, { ...finished, match: 2, status: 'won' })), [400, 'bad_result']);
  assert.deepEqual(await refused(report(env, { ...finished, match: 2, winnerTeam: 2 })), [400, 'bad_result']);
  assert.deepEqual(byN(await tournament(env, t.id), 1).won, 1);

  // Match 2: C doesn't show up. A forfeit, with the bot's reason; the final is ready, at its round's default time.
  assert.deepEqual((await report(env, { tournament: t.id, match: 2, status: 'forfeit', duelId: 141, matchId: null, points: [0, 0], winnerTeam: 0, reason: 'P1003 wasn’t there 15 minutes after the time.' })).body, { ok: true });
  now = await tournament(env, t.id);
  const finalAt = lisbonTime(t.rounds[1].last, 21, 0);
  assert.deepEqual([byN(now, 2).status, byN(now, 2).won, byN(now, 2).points, byN(now, 2).reason], ['forfeit', 0, [0, 0], 'P1003 wasn’t there 15 minutes after the time.']);
  assert.deepEqual([byN(now, 3).status, byN(now, 3).teams, byN(now, 3).time, byN(now, 3).round], ['ready', [team[D], team[B]], finalAt, 2]);
  assert.deepEqual(now.teams.map(x => [x.captain, x.place]), [[A, 3], [B, null], [C, 3], [D, null]]);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.round, x.done, x.total]), [[2, 2, 3]]);

  // The final: nobody comes the first time (abandoned: back to its organiser for a new time), then B wins it.
  NOW = finalAt - 300;
  await report(env, { tournament: t.id, match: 3, status: 'started', duelId: 150, matchId: 118000200, points: [0, 0] });
  NOW = finalAt + 1200;
  const abandoned = { tournament: t.id, match: 3, status: 'abandoned', duelId: 150, matchId: 118000200, points: [0, 0], winnerTeam: null, reason: 'Neither team came.' };
  assert.deepEqual((await report(env, abandoned)).body, { ok: true });
  now = await tournament(env, t.id);
  assert.deepEqual([byN(now, 3).status, byN(now, 3).time, byN(now, 3).duel, byN(now, 3).mp, byN(now, 3).live], ['ready', null, null, null, null]);
  assert.deepEqual((await dueNow(env)).matches, []);
  assert.deepEqual((await listed(env, B)).you.waiting, [{ kind: 'match', tournament: t.id, title: 'Taça de Teste', match: 3, time: null, versus: `P${D}` }]);
  // Its organiser gives it a new time; the bot saying "abandoned" again doesn't take that away.
  const later = finalAt + 2 * DAY;
  assert.equal(byN((await ok(post(env, api.setMatch, A, t.id, { time: later }, 3))).tournament, 3).time, later);
  assert.deepEqual((await report(env, abandoned)).body, { ok: true });
  assert.equal(byN(await tournament(env, t.id), 3).time, later);
  NOW = later - 300;
  // The lobby is made twice (the first one broke): the second "started" just names the new duel.
  await report(env, { tournament: t.id, match: 3, status: 'started', duelId: 151, matchId: 118000300 });
  assert.deepEqual((await report(env, { tournament: t.id, match: 3, status: 'started', duelId: 152, matchId: 118000301 })).body, { ok: true });
  assert.deepEqual([byN(await tournament(env, t.id), 3).duel, byN(await tournament(env, t.id), 3).mp], [152, 118000301]);
  NOW = later + 1800;
  assert.deepEqual((await report(env, { tournament: t.id, match: 3, status: 'finished', duelId: 152, matchId: 118000301, points: [0, 2], winnerTeam: 1, reason: null })).body, { ok: true });
  const ended = await tournament(env, t.id);
  assert.deepEqual([ended.status, ended.ended], ['finished', NOW]);
  assert.deepEqual(ended.teams.map(x => [x.captain, x.place]), [[A, 3], [B, 1], [C, 3], [D, 2]]);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.status, x.round, x.done, x.total, x.winner, x.ended]), [['finished', null, 3, 3, { name: `P${B}`, players: [B] }, NOW]]);
  // Nothing was ever asked of the bot's bank, and the bot has nothing more to run.
  assert.deepEqual(await asked(env), []);
  assert.deepEqual(await dueNow(env), { now: NOW, poll: 900, matches: [] });
  assert.deepEqual(await refused(post(env, api.cancel, ADMIN, t.id)), [409, 'wrong_state']);
  assert.deepEqual(await refused(post(env, api.setMatch, A, t.id, { time: later + DAY }, 3)), [409, 'wrong_state']);
  // Its organiser is free to make the next one.
  assert.equal((await call(env, api.create, { as: A, body: { draft: form() } })).status, 201);
});

// ---- Bananas --------------------------------------------------------------------------------------------------------

const kindsOf = async env => Object.fromEntries((await env.ECONOMY.prepare('SELECT kind, COUNT(*) AS n FROM requests GROUP BY kind ORDER BY kind').all()).results.map(r => [r.kind, r.n]));

test('with bananas: the posting fee and the prize money, entry fees, refunds, and prizes by place', async () => {
  const env = envWith({ TOURNAMENT_BANANAS: '1' });
  const NAME = 'Taça das Bananas';
  const made = await ok(call(env, api.create, { as: A, body: { draft: form({ name: NAME, size: 2, fee: 100, prize: 1000, split: 3 }) } }));
  const id = made.tournament.id;
  assert.deepEqual([made.bananas, made.tournament.fee, made.tournament.prize, made.tournament.split, made.tournament.pot], [true, 100, 1000, 3, 0]);
  await rolledAll(env, id, A);
  // The form's checks leave the wallet to the bot.
  const waiting = await ok(post(env, api.send, A, id));
  assert.deepEqual((await listed(env, ADMIN)).you.waiting, []);
  assert.deepEqual([waiting.tournament.status, waiting.tournament.opened, waiting.tournament.pot], ['opening', null, 0]);
  assert.equal((await call(env, api.one, { as: B }, id)).status, 404);
  assert.deepEqual((await listed(env, B)).tournaments, []);
  assert.deepEqual(await refused(post(env, api.send, A, id)), [409, 'not_draft']);
  NOW += 60;
  assert.deepEqual(await asked(env), [[A, 'tournament.open', { tournamentId: id, fee: 2000, prize: 1000, name: NAME }]]);
  const open = await tournament(env, id, B);
  assert.deepEqual([open.status, open.opened, open.pot], ['signups', NOW, 1000]);

  const entry = { tournamentId: id, amount: 100, name: NAME };
  const back = { tournamentId: id, amount: 100, what: 'entry', name: NAME };
  // A team: its captain is in it, paying until the bot has taken the fee.
  const alfas = await ok(post(env, api.team, A, id, { name: '  Os   Alfas ' }));
  assert.deepEqual(alfas.tournament.teams, [{ id: 1, name: 'Os Alfas', captain: A, seed: null, status: 'forming', place: null, players: [{ u: A, state: 'paying' }] }]);
  assert.deepEqual([alfas.you.state, alfas.you.team], ['paying', 1]);
  await ok(post(env, api.teamInvite, A, id, { player: B }));
  await ok(post(env, api.teamAnswer, B, id, { team: 1, accept: true }));
  assert.deepEqual((await read(env, id, B)).you, { id: B, admin: false, organiser: false, eligible: true, why: null, team: 1, state: 'paying', invites: [], refused: null });
  // The bot takes A's and can't take B's: B is out, told why, and nothing is sent back for what was never taken.
  NOW += 60;
  assert.deepEqual(await asked(env, ([osuId]) => (osuId === B ? 'You don’t have 100 bananas.' : 'accepted')), [[A, 'tournament.enter', entry], [B, 'tournament.enter', entry]]);
  const after = await read(env, id, B);
  assert.deepEqual(after.tournament.teams[0].players, [{ u: A, state: 'in' }]);
  assert.deepEqual([after.you.state, after.you.team, after.you.refused, after.tournament.pot], ['none', null, 'You don’t have 100 bananas.', 1100]);
  // B is asked again and pays this time; three more teams.
  await ok(post(env, api.teamInvite, A, id, { player: B }));
  assert.equal((await ok(post(env, api.teamAnswer, B, id, { team: 1, accept: true }))).you.refused, null);
  for (const [captain, mate, name, team] of [[C, D, 'Charlies', 2], [E, F, 'Ecos', 3], [G, H, 'Golfes', 4]]) {
    await ok(post(env, api.team, captain, id, { name }));
    await ok(post(env, api.teamInvite, captain, id, { player: mate }));
    await ok(post(env, api.teamAnswer, mate, id, { team, accept: true }));
  }
  NOW += 60;
  assert.deepEqual((await asked(env)).map(([osuId, kind]) => [osuId, kind]), [B, C, D, E, F, G, H].map(p => [p, 'tournament.enter']));
  let now = await tournament(env, id);
  assert.deepEqual(now.teams.map(x => [x.id, x.name, x.status]), [[1, 'Os Alfas', 'in'], [2, 'Charlies', 'in'], [3, 'Ecos', 'in'], [4, 'Golfes', 'in']]);
  assert.equal(now.pot, 1800);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.entered, x.forming, x.pot, x.fee, x.prize]), [[4, 0, 1800, 100, 1000]]);

  // Four places, four complete teams: a fifth can form but not complete, until a place opens.
  await ok(post(env, api.team, I, id));
  await ok(post(env, api.teamInvite, I, id, { player: J }));
  assert.deepEqual(await refused(post(env, api.teamAnswer, J, id, { team: 5, accept: true })), [409, 'full']);
  // H leaves: the fee goes back, and the team is forming again.
  const left = await ok(post(env, api.withdraw, H, id));
  assert.deepEqual([left.you.state, left.tournament.teams.find(x => x.id === 4).status, left.tournament.pot], ['none', 'forming', 1700]);
  await ok(post(env, api.teamAnswer, J, id, { team: 5, accept: true }));
  NOW += 60;
  assert.deepEqual(await asked(env), [[I, 'tournament.enter', entry], [H, 'tournament.refund', back], [J, 'tournament.enter', entry]]);
  await ok(post(env, api.teamInvite, G, id, { player: H }));
  assert.deepEqual(await refused(post(env, api.teamAnswer, H, id, { team: 4, accept: true })), [409, 'full']);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.entered, x.forming, x.pot]), [[4, 1, 1900]]);

  // The draw: the team that isn't complete drops out, its captain's fee back.
  NOW = open.close + 1;
  const drawn = await tournament(env, id);
  assert.deepEqual([drawn.status, drawn.pot], ['playing', 1800]);
  assert.deepEqual(drawn.teams.map(x => [x.id, x.name, x.seed, x.status]), [[1, 'Os Alfas', 1, 'in'], [2, 'Charlies', 2, 'in'], [3, 'Ecos', 3, 'in'], [5, `Team P${I}`, 4, 'in'], [4, 'Golfes', null, 'out']]);
  assert.deepEqual(drawn.matches.map(m => [m.n, m.teams]), [[1, [1, 5]], [2, [2, 3]], [3, [null, null]]]);
  assert.deepEqual(await asked(env), [[G, 'tournament.refund', back]]);
  // The bot's roster has each team's captain first.
  NOW = byN(drawn, 1).time - 3600;
  assert.deepEqual((await dueNow(env)).matches.map(m => m.teams.map(x => [x.name, x.captain, x.players.map(p => p.osuId)])), [
    [['Os Alfas', A, [A, B]], [`Team P${I}`, I, [I, J]]], [['Charlies', C, [C, D]], ['Ecos', E, [E, F]]]]);

  // Ecos beat Charlies, then Os Alfas in the final.
  NOW = byN(drawn, 1).time + 1800;
  await report(env, { tournament: id, match: 1, status: 'finished', duelId: 1, matchId: 11, points: [2, 0], winnerTeam: 0 });
  await report(env, { tournament: id, match: 2, status: 'finished', duelId: 2, matchId: 12, points: [1, 2], winnerTeam: 1 });
  assert.deepEqual(await asked(env), []);
  now = await tournament(env, id);
  assert.deepEqual(byN(now, 3).teams, [1, 3]);
  NOW = byN(now, 3).time + 1800;
  const final = { tournament: id, match: 3, status: 'finished', duelId: 3, matchId: 13, points: [1, 2], winnerTeam: 1 };
  assert.deepEqual((await report(env, final)).body, { ok: true });
  const ended = await tournament(env, id);
  assert.deepEqual([ended.status, ended.pot], ['finished', 1800]);
  assert.deepEqual(ended.teams.map(x => [x.id, x.place]), [[1, 2], [2, 3], [3, 1], [5, 3], [4, null]]);
  // 1,800 in the pool, three places paid 60/30/10: 540 each for the winners, 270 each for second, and the two teams
  // that share third share its 180.
  const pay = (place, amount) => ({ tournamentId: id, place, amount, name: NAME });
  assert.deepEqual(await asked(env), [
    [E, 'tournament.pay', pay(1, 540)], [F, 'tournament.pay', pay(1, 540)], [A, 'tournament.pay', pay(2, 270)], [B, 'tournament.pay', pay(2, 270)],
    [C, 'tournament.pay', pay(3, 45)], [D, 'tournament.pay', pay(3, 45)], [I, 'tournament.pay', pay(3, 45)], [J, 'tournament.pay', pay(3, 45)]]);
  // The bot saying it again pays nobody twice.
  assert.deepEqual((await report(env, final)).body, { ok: true });
  assert.deepEqual(await asked(env), []);
  assert.deepEqual(await kindsOf(env), { 'tournament.enter': 11, 'tournament.open': 1, 'tournament.pay': 8, 'tournament.refund': 2 });
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.status, x.winner, x.pot]), [['finished', { name: 'Ecos', players: [E, F] }, 1800]]);
});

test('with bananas: an opening the bot refuses is a draft again; calling off sends the fees and the prize money back', async () => {
  const env = envWith({ TOURNAMENT_BANANAS: '1' });
  const NAME = 'Taça Cancelada';
  const id = (await ok(call(env, api.create, { as: A, body: { draft: form({ name: NAME, fee: 50, prize: 500 }) } }))).tournament.id;
  await rolledAll(env, id, A);
  await ok(post(env, api.send, A, id));
  NOW += 60;
  await asked(env, () => 'You don’t have 2,500 bananas.');
  const back = await read(env, id, A);
  assert.deepEqual([back.tournament.status, back.tournament.reason, back.tournament.opened, back.tournament.pot], ['draft', 'You don’t have 2,500 bananas.', null, 0]);
  assert.deepEqual((await listed(env, A)).you, { id: A, admin: false, pt: true, draft: id, waiting: [{ kind: 'returned', tournament: id, title: NAME }] });
  // Published again, then called off before the bot answered: the prize money's way back is queued behind
  // the request that takes it, and nobody else ever saw it.
  await ok(post(env, api.send, A, id));
  const off = await ok(post(env, api.cancel, A, id, { reason: 'Mudei de ideias.' }));
  assert.deepEqual([off.tournament.status, off.tournament.reason, off.tournament.pot], ['cancelled', 'Mudei de ideias.', 0]);
  assert.deepEqual(await asked(env), [[A, 'tournament.open', { tournamentId: id, fee: 2000, prize: 500, name: NAME }], [A, 'tournament.refund', { tournamentId: id, amount: 500, what: 'prize', name: NAME }]]);
  assert.equal((await tournament(env, id, A)).status, 'cancelled');
  assert.deepEqual((await listed(env, A)).tournaments, []);
  assert.equal((await call(env, api.one, { as: B }, id)).status, 404);

  // The next one opens and takes entries: D's fee is held, B's and C's are still on their way to the bot.
  const t = await opened(env, A, { name: NAME, fee: 50, prize: 500 });
  await ok(post(env, api.enter, D, t.id));
  NOW += 60;
  await asked(env);
  await ok(post(env, api.enter, B, t.id));
  await ok(post(env, api.enter, C, t.id));
  assert.deepEqual((await tournament(env, t.id)).teams.map(x => [x.captain, x.status, x.players[0].state]), [[D, 'in', 'in'], [B, 'forming', 'paying'], [C, 'forming', 'paying']]);
  assert.deepEqual(await refused(post(env, api.cancel, B, t.id)), [403, 'not_yours']);
  const called = await ok(post(env, api.cancel, ADMIN, t.id));
  assert.deepEqual([called.tournament.status, called.tournament.reason, called.tournament.ended, called.tournament.pot], ['cancelled', 'Called off by an admin.', NOW, 0]);
  const fee = { tournamentId: t.id, amount: 50, what: 'entry', name: NAME };
  assert.deepEqual(await asked(env), [
    [B, 'tournament.enter', { tournamentId: t.id, amount: 50, name: NAME }], [C, 'tournament.enter', { tournamentId: t.id, amount: 50, name: NAME }],
    [D, 'tournament.refund', fee], [B, 'tournament.refund', fee], [C, 'tournament.refund', fee],
    [A, 'tournament.refund', { tournamentId: t.id, amount: 500, what: 'prize', name: NAME }]]);
  // It stays where everyone can see it was called off; nothing more can be done in it.
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.id, x.status, x.pot, x.ended]), [[t.id, 'cancelled', 0, NOW]]);
  assert.deepEqual(await refused(post(env, api.enter, E, t.id)), [409, 'closed']);
  assert.deepEqual(await refused(post(env, api.withdraw, D, t.id)), [409, 'closed']);
  assert.deepEqual(await refused(post(env, api.cancel, ADMIN, t.id)), [409, 'wrong_state']);
  assert.deepEqual(await asked(env), []);
});

test('with bananas: a player with too many requests waiting can’t queue an entry fee, and nobody can ask for a tournament’s bananas by hand', async () => {
  const env = envWith({ TOURNAMENT_BANANAS: '1' });
  const t = await opened(env, A, { fee: 50 });
  for (let i = 0; i < PENDING_CAP; i++) await queueRequest(env.ECONOMY, B, { type: 'tip', payload: { to: C, amount: 1 } }, NOW);
  assert.deepEqual(await refused(post(env, api.enter, B, t.id)), [429, 'requests_cap']);
  assert.deepEqual((await tournament(env, t.id)).teams, []);
  // What the site queues for a player (a refund, a prize, the opening) doesn't count against them.
  await ok(post(env, api.enter, C, t.id));
  await ok(post(env, api.withdraw, C, t.id));
  await ok(post(env, api.enter, C, t.id));
  await ok(post(env, api.withdraw, C, t.id));
  await ok(post(env, api.enter, C, t.id));
  assert.equal((await tournament(env, t.id)).teams.length, 1);
  for (const type of ['tournament.enter', 'tournament.pay', 'tournament.refund', 'tournament.open']) {
    const request = new Request(`${BASE}/api/wallet/request`, { method: 'POST', headers: { Authorization: `Bearer ${await makeSession(SECRET, B, NOW)}` }, body: JSON.stringify({ type, payload: { tournamentId: t.id, amount: 5 } }) });
    assert.equal((await walletRequest(request, env, NOW)).status, 400, type);
  }
});

// ---- Teams ----------------------------------------------------------------------------------------------------------

test('captains’ teams: invites, answers, removals, names, asking for a team, and a captain who leaves', async () => {
  const env = envWith();
  const t = await opened(env, A, { size: 2 });
  const id = t.id;
  // Asking for a team, and stopping.
  assert.deepEqual(await refused(post(env, api.looking, OUTSIDER, id, { on: true })), [403, 'not_pt']);
  const asking = await ok(post(env, api.looking, E, id, { on: true }));
  assert.deepEqual([asking.tournament.looking, asking.you.state], [[E], 'looking']);
  assert.deepEqual((await ok(post(env, api.looking, E, id, { on: false }))).tournament.looking, []);
  await ok(post(env, api.looking, E, id, { on: true }));

  // A team's name: its captain's by default, 3 to 24 characters, no two alike.
  const mine = await ok(post(env, api.team, A, id));
  assert.deepEqual(mine.tournament.teams, [{ id: 1, name: `Team P${A}`, captain: A, seed: null, status: 'forming', place: null, players: [{ u: A, state: 'in' }] }]);
  assert.deepEqual(await refused(post(env, api.team, C, id, { name: `team p${A}` })), [409, 'name_taken']);
  assert.deepEqual(await refused(post(env, api.team, C, id, { name: 'ab' })), [400, 'bad_name']);
  assert.deepEqual(await refused(post(env, api.team, A, id, { name: 'Outra equipa' })), [409, 'already_in']);
  assert.deepEqual(await refused(post(env, api.team, OUTSIDER, id, { name: 'De fora' })), [403, 'not_pt']);
  assert.deepEqual(await refused(post(env, api.enter, C, id)), [409, 'wrong_state']);
  await ok(post(env, api.team, C, id, { name: 'Charlies' }));
  assert.equal((await ok(post(env, api.teamRename, A, id, { name: 'Os Alfas' }))).tournament.teams[0].name, 'Os Alfas');
  assert.deepEqual(await refused(post(env, api.teamRename, A, id, { name: 'CHARLIES' })), [409, 'name_taken']);
  assert.deepEqual(await refused(post(env, api.teamRename, A, id, { name: ' x ' })), [400, 'bad_name']);
  assert.deepEqual(await refused(post(env, api.teamRename, B, id, { name: 'Sem equipa' })), [409, 'not_in']);
  // An admin renames any team; anyone else naming a team renames only their own.
  assert.equal((await ok(post(env, api.teamRename, ADMIN, id, { team: 2, name: 'Carlitos' }))).tournament.teams[1].name, 'Carlitos');
  assert.deepEqual(await refused(post(env, api.teamRename, ADMIN, id, { team: 9, name: 'Nenhuma' })), [404, 'not_found']);

  // Invites: a PT player who isn't in a team here, one for each place left.
  assert.deepEqual(await refused(post(env, api.teamInvite, B, id, { player: D })), [409, 'not_in']);
  assert.deepEqual(await refused(post(env, api.teamInvite, A, id, { player: OUTSIDER })), [404, 'no_such_player']);
  assert.deepEqual(await refused(post(env, api.teamInvite, A, id, { player: C })), [409, 'already_in']);
  assert.deepEqual(await refused(post(env, api.teamInvite, A, id, {})), [400, 'bad_tournament']);
  const invited = await ok(post(env, api.teamInvite, A, id, { player: B }));
  assert.deepEqual(invited.tournament.teams[0].players, [{ u: A, state: 'in' }, { u: B, state: 'invited' }]);
  await ok(post(env, api.teamInvite, A, id, { player: B })); // asked twice: still one invite
  assert.deepEqual(await refused(post(env, api.teamInvite, A, id, { player: D })), [409, 'team_full']);
  assert.deepEqual((await read(env, id, B)).you, { id: B, admin: false, organiser: false, eligible: true, why: null, team: null, state: 'invited', invites: [1], refused: null });
  assert.deepEqual((await listed(env, B)).you.waiting, [{ kind: 'invite', tournament: id, title: 'Taça de Teste', team: 1, name: 'Os Alfas', by: A }]);
  assert.equal((await listed(env, B)).tournaments[0].yours, false);
  // Declined; asked again and taken back by the captain; asked again and left alone by the player.
  assert.deepEqual(await refused(post(env, api.teamAnswer, D, id, { team: 1, accept: true })), [409, 'not_invited']);
  assert.deepEqual((await ok(post(env, api.teamAnswer, B, id, { team: 1, accept: false }))).you.invites, []);
  assert.deepEqual(await refused(post(env, api.teamAnswer, B, id, { team: 1, accept: true })), [409, 'not_invited']);
  await ok(post(env, api.teamInvite, A, id, { player: B }));
  assert.deepEqual((await ok(post(env, api.teamRemove, A, id, { player: B }))).tournament.teams[0].players, [{ u: A, state: 'in' }]);
  assert.deepEqual(await refused(post(env, api.teamRemove, A, id, { player: B })), [409, 'not_invited']);
  await ok(post(env, api.teamInvite, A, id, { player: B }));
  assert.deepEqual((await ok(post(env, api.withdraw, B, id))).you, { id: B, admin: false, organiser: false, eligible: true, why: null, team: null, state: 'none', invites: [], refused: null });
  assert.deepEqual(await refused(post(env, api.withdraw, B, id)), [409, 'not_in']);

  // E, who asked for a team, is invited by both captains and takes one: the team is complete, the other invite is gone.
  await ok(post(env, api.teamInvite, A, id, { player: E }));
  await ok(post(env, api.teamInvite, C, id, { player: E }));
  assert.deepEqual([(await read(env, id, E)).you.state, (await read(env, id, E)).you.invites], ['invited', [1, 2]]);
  const joined = await ok(post(env, api.teamAnswer, E, id, { team: 1, accept: true }));
  assert.deepEqual(joined.tournament.teams.map(x => [x.name, x.status, x.players]), [['Os Alfas', 'in', [{ u: A, state: 'in' }, { u: E, state: 'in' }]], ['Carlitos', 'forming', [{ u: C, state: 'in' }]]]);
  assert.deepEqual([joined.you.state, joined.you.team, joined.you.invites, joined.tournament.looking], ['in', 1, [], []]);
  assert.deepEqual(await refused(post(env, api.teamAnswer, E, id, { team: 2, accept: true })), [409, 'not_invited']);
  assert.deepEqual(await refused(post(env, api.looking, E, id, { on: true })), [409, 'already_in']);
  // Only the captain invites, removes and renames; the captain takes a teammate out, and can't take themselves out that way.
  assert.deepEqual(await refused(post(env, api.teamInvite, E, id, { player: D })), [403, 'not_captain']);
  assert.deepEqual(await refused(post(env, api.teamRemove, E, id, { player: A })), [403, 'not_captain']);
  assert.deepEqual(await refused(post(env, api.teamRename, E, id, { name: 'Dos outros' })), [403, 'not_captain']);
  assert.deepEqual(await refused(post(env, api.teamRemove, A, id, { player: A })), [409, 'wrong_state']);
  const removed = await ok(post(env, api.teamRemove, A, id, { player: E }));
  assert.deepEqual(removed.tournament.teams[0], { id: 1, name: 'Os Alfas', captain: A, seed: null, status: 'forming', place: null, players: [{ u: A, state: 'in' }] });
  // A captain who leaves hands the team to a teammate; the last one out ends it.
  await ok(post(env, api.teamInvite, A, id, { player: E }));
  await ok(post(env, api.teamAnswer, E, id, { team: 1, accept: true }));
  const handed = await ok(post(env, api.withdraw, A, id));
  assert.deepEqual(handed.tournament.teams[0], { id: 1, name: 'Os Alfas', captain: E, seed: null, status: 'forming', place: null, players: [{ u: E, state: 'in' }] });
  assert.deepEqual((await ok(post(env, api.withdraw, E, id))).tournament.teams.map(x => x.name), ['Carlitos']);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.entered, x.forming]), [[0, 1]]);
});

test('a rank limit keeps out the players above it', async () => {
  const env = envWith();
  const t = await opened(env, A, { rankLimit: 5 });
  assert.equal(t.rankLimit, 5);
  // D is #4 in Portugal, E is #5: only players ranked #5 or lower.
  assert.deepEqual(await refused(post(env, api.enter, D, t.id)), [403, 'rank']);
  assert.deepEqual((await read(env, t.id, D)).you, { id: D, admin: false, organiser: false, eligible: false, why: 'rank', team: null, state: 'none', invites: [], refused: null });
  assert.equal((await ok(post(env, api.enter, E, t.id))).you.state, 'in');
  assert.deepEqual([(await read(env, t.id, F)).you.eligible, (await read(env, t.id, F)).you.why], [true, null]);
});

test('drawn teams: players sign up alone and are dealt into teams by ranked pp, snake-style', async () => {
  const env = envWith();
  const t = await opened(env, A, { size: 2, mode: 'draw' });
  assert.equal(t.mode, 'draw');
  assert.deepEqual(await refused(post(env, api.team, B, t.id, { name: 'Equipa' })), [409, 'wrong_state']);
  for (const p of [H, G, F, E, D, C, B, A]) { NOW += 10; await ok(post(env, api.enter, p, t.id)); }
  const before = await read(env, t.id, C);
  assert.deepEqual([before.tournament.teams, before.tournament.solo.map(s => s.u), before.tournament.solo[0].state], [[], [H, G, F, E, D, C, B, A], 'in']);
  assert.deepEqual([before.you.state, before.you.team], ['solo', null]);
  assert.deepEqual((await listed(env, C)).tournaments.map(x => [x.entered, x.forming, x.yours]), [[8, 0, true]]);
  // Eight places in four teams of two, all taken.
  assert.deepEqual(await refused(post(env, api.enter, I, t.id)), [409, 'full']);
  await ok(post(env, api.withdraw, H, t.id));
  await ok(post(env, api.enter, I, t.id));
  // Its organiser closes sign-ups: the best four each start a team, the rest are dealt back the other way. I, who
  // came for H, has less pp, so A's team is the weakest on average and seeded last.
  const drawn = (await ok(post(env, api.close, A, t.id))).tournament;
  assert.deepEqual([drawn.status, drawn.solo], ['playing', []]);
  assert.deepEqual(drawn.teams.map(x => [x.name, x.captain, x.seed, x.players.map(p => p.u)]), [
    [`Team P${B}`, B, 1, [B, G]], [`Team P${C}`, C, 2, [C, F]], [`Team P${D}`, D, 3, [D, E]], [`Team P${A}`, A, 4, [A, I]]]);
  assert.deepEqual(drawn.teams.map(x => x.id), [2, 3, 4, 1]);
  assert.deepEqual(drawn.matches.map(m => m.teams), [[2, 1], [3, 4], [null, null]]);
  assert.deepEqual([(await read(env, t.id, I)).you.state, (await read(env, t.id, I)).you.team], ['in', 1]);
});

// ---- The draw, and brackets -----------------------------------------------------------------------------------------

/** A 1v1 tournament being played: these players entered, and its organiser closed sign-ups. */
async function playing(env, organiser, entrants, extra = {}) {
  const t = await opened(env, organiser, extra);
  for (const p of entrants) { NOW += 10; await ok(post(env, api.enter, p, t.id)); }
  return (await ok(post(env, api.close, organiser, t.id))).tournament;
}
const captainOf = (t, team) => t.teams.find(x => x.id === team)?.captain ?? null;

test('seeding: by duel rating, by hand, and at random; byes when the bracket isn’t full', async () => {
  const env = envWith();
  publish(d => { d.ladder = [{ u: D, r: 1900 }, { u: C, r: 1700 }]; });
  // D and C have a duel rating; A and B never duelled, count as 1500, and go by pp between them.
  const rated = await playing(env, A, [A, B, C, D], { seeding: 'rating' });
  assert.deepEqual(rated.teams.map(x => [x.captain, x.seed]), [[D, 1], [C, 2], [A, 3], [B, 4]]);
  assert.deepEqual(rated.matches.slice(0, 2).map(m => m.teams.map(team => captainOf(rated, team))), [[D, B], [C, A]]);

  // By hand: the teams its organiser named, in that order, then the rest by pp.
  const second = await opened(env, B, { seeding: 'manual' });
  for (const p of [A, B, C, D]) await ok(post(env, api.enter, p, second.id));
  assert.deepEqual(await refused(post(env, api.seeds, A, second.id, { order: [3, 1] })), [403, 'not_yours']);
  assert.deepEqual(await refused(post(env, api.seeds, B, second.id, { order: 'x' })), [400, 'bad_tournament']);
  assert.deepEqual(await refused(post(env, api.seeds, A, rated.id, { order: [1] })), [409, 'wrong_state']);
  const saved = await ok(post(env, api.seeds, B, second.id, { order: [3, 99, 1, 3] }));
  assert.deepEqual(saved.tournament.teams.map(team => team.id), [3, 1, 2, 4]);
  assert.ok(saved.tournament.teams.every(team => team.seed === null));
  const manual = (await ok(post(env, api.close, ADMIN, second.id))).tournament;
  assert.deepEqual(manual.teams.map(x => [x.id, x.captain, x.seed]), [[3, C, 1], [1, A, 2], [2, B, 3], [4, D, 4]]);
  assert.deepEqual(await refused(post(env, api.seeds, B, second.id, { order: [1] })), [409, 'wrong_state']);

  // At random, five players in a bracket of eight with a match for third place: the top three seeds have a bye, and
  // the two that both come from byes can play at once.
  const third = await playing(env, C, [E, F, G, H, I], { seeding: 'random', places: 8, third: true });
  assert.deepEqual(third.teams.map(x => x.seed), [1, 2, 3, 4, 5]);
  assert.deepEqual(third.teams.map(x => x.captain).sort(), [E, F, G, H, I]);
  const seed = n => third.teams[n - 1].id;
  assert.deepEqual(third.matches.map(m => [m.n, m.br, m.round, m.status, m.teams]), [
    [1, 'w1', 1, 'bye', [seed(1), null]], [2, 'w1', 1, 'ready', [seed(4), seed(5)]], [3, 'w1', 1, 'bye', [seed(2), null]], [4, 'w1', 1, 'bye', [seed(3), null]],
    [5, 'w2', 2, 'waiting', [seed(1), null]], [6, 'w2', 2, 'ready', [seed(2), seed(3)]], [7, 'w3', 3, 'waiting', [null, null]], [8, '3rd', 3, 'waiting', [null, null]]]);
  // The first round's evening has the other two tournaments' four matches around it: this one's goes after them.
  assert.deepEqual([rated, manual].map(x => x.matches[0].time - lisbonTime(third.rounds[0].last, 21, 0)), [0, LIMITS.slotGap]);
  assert.deepEqual([byN(third, 2).time, byN(third, 6).time, byN(third, 5).time], [lisbonTime(third.rounds[0].last, 21, 0) + 2 * LIMITS.slotGap, lisbonTime(third.rounds[1].last, 21, 0), null]);
  // The list counts the matches that are played: not the byes.
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.id, x.status, x.entered, x.round, x.rounds, x.done, x.total]), [
    [third.id, 'playing', 5, 1, 3, 0, 5], [second.id, 'playing', 4, 1, 2, 0, 3], [rated.id, 'playing', 4, 1, 2, 0, 3]]);
  // Fewer than four when sign-ups close: called off.
  const few = await opened(env, D);
  for (const p of [A, B, C]) await ok(post(env, api.enter, p, few.id));
  const off = (await ok(post(env, api.close, D, few.id))).tournament;
  assert.deepEqual([off.status, off.reason, off.matches], ['cancelled', 'Fewer than 4 players had signed up when sign-ups closed, so it was called off.', []]);
});

test('double elimination with results set by hand: the grand final is played again when the losers’ champion wins it', async () => {
  const env = envWith();
  const t = await playing(env, A, [A, B, C, D], { bracket: 'de' });
  const id = t.id;
  assert.deepEqual(t.matches.map(m => [m.n, m.br, m.round, m.status, m.teams]), [
    [1, 'w1', 1, 'ready', [1, 4]], [2, 'w1', 1, 'ready', [2, 3]], [3, 'l1', 1, 'waiting', [null, null]], [4, 'w2', 2, 'waiting', [null, null]],
    [5, 'l2', 2, 'waiting', [null, null]], [6, 'gf', 2, 'waiting', [null, null]], [7, 'gf2', 2, 'waiting', [null, null]]]);
  assert.deepEqual(byN(t, 7).from, [{ match: 6, took: 'loser' }, { match: 6, took: 'winner' }]);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.done, x.total]), [[0, 6]]);
  const set = (as, n, body) => post(env, api.setMatch, as, id, body, n);
  assert.deepEqual(await refused(set(B, 1, { won: 0 })), [403, 'not_yours']);
  assert.deepEqual(await refused(set(A, 1, { won: 2 })), [400, 'bad_tournament']);
  assert.deepEqual(await refused(set(A, 1, { won: 0, points: [1] })), [400, 'bad_tournament']);
  assert.deepEqual(await refused(set(A, 4, { won: 0 })), [409, 'wrong_state']);
  assert.deepEqual(await refused(set(A, 9, { won: 0 })), [404, 'not_found']);
  // A beats D (by its organiser's word, with the reason kept); C beats B.
  const first = byN((await ok(set(A, 1, { won: 0, points: [2, 0], reason: '  Jogado   fora do bot. ' }))).tournament, 1);
  assert.deepEqual([first.status, first.won, first.points, first.reason, first.duel], ['done', 0, [2, 0], 'Jogado fora do bot.', null]);
  assert.deepEqual(await refused(set(A, 1, { won: 1 })), [409, 'match_done']);
  assert.deepEqual(await refused(set(A, 1, { time: byN(t, 1).time })), [409, 'match_done']);
  assert.deepEqual(await refused(post(env, api.propose, A, id, { time: byN(t, 1).time }, 1)), [409, 'match_done']);
  let now = (await ok(set(ADMIN, 2, { won: 1 }))).tournament;
  assert.deepEqual([byN(now, 2).points, byN(now, 2).reason], [[0, 0], null]);
  // The losers meet in the losers' bracket, the winners in the winners' final, both ready with a time.
  assert.deepEqual([3, 4].map(n => [byN(now, n).status, byN(now, n).teams, byN(now, n).time]), [
    ['ready', [4, 2], lisbonTime(t.rounds[0].last, 21, 0)], ['ready', [1, 3], lisbonTime(t.rounds[1].last, 21, 0)]]);
  now = (await ok(set(A, 3, { won: 0 }))).tournament; // D beats B: B is fourth
  now = (await ok(set(A, 4, { won: 0 }))).tournament; // A beats C, who drops to the losers' final
  assert.deepEqual([byN(now, 5).status, byN(now, 5).teams, now.teams.map(x => x.place)], ['ready', [4, 3], [null, 4, null, null]]);
  now = (await ok(set(A, 5, { won: 1 }))).tournament; // C beats D: D is third
  assert.deepEqual([byN(now, 6).status, byN(now, 6).teams, byN(now, 7).status, now.teams.map(x => x.place)], ['ready', [1, 3], 'waiting', [null, 4, null, 3]]);
  // C, from the losers' bracket, wins the grand final: A has lost once, so they play again.
  now = (await ok(set(A, 6, { won: 1 }))).tournament;
  assert.deepEqual([now.status, byN(now, 7).status, byN(now, 7).teams, byN(now, 7).round], ['playing', 'ready', [1, 3], 2]);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.status, x.round, x.done, x.total]), [['playing', 2, 6, 7]]);
  now = (await ok(set(A, 7, { won: 0, points: [3, 2] }))).tournament;
  assert.deepEqual([now.status, now.teams.map(x => [x.captain, x.place])], ['finished', [[A, 1], [B, 4], [C, 2], [D, 3]]]);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.status, x.round, x.done, x.total, x.winner]), [['finished', null, 7, 7, { name: `P${A}`, players: [A] }]]);
});

// ---- When a match is played -----------------------------------------------------------------------------------------

test('a match’s time: proposed by one team and accepted by the other, or set by the organiser; only so many at once', async () => {
  const env = envWith();
  const t = await playing(env, A, [A, B, C, D]); // match 1: A (side 0) against D; match 2: B against C
  const id = t.id;
  const TITLE = 'Taça de Teste';
  const evening = byN(t, 1).time;
  const [from, to] = windowOf(t.rounds[0]);
  const noon = lisbonTime(t.rounds[0].first, 12, 0);
  const propose = (as, n, time) => post(env, api.propose, as, id, { time }, n);
  const answer = (as, n, accept) => post(env, api.answerProposal, as, id, { accept }, n);
  // Only the two teams' players propose, for a match whose teams are known.
  assert.equal((await call(env, api.propose, { body: { time: noon } }, id, 1)).status, 401);
  assert.deepEqual(await refused(propose(B, 1, noon)), [403, 'not_your_match']);
  assert.deepEqual(await refused(propose(E, 1, noon)), [403, 'not_your_match']);
  assert.deepEqual(await refused(propose(A, 9, noon)), [404, 'not_found']);
  assert.deepEqual(await refused(propose(A, 3, noon)), [409, 'wrong_state']);
  // On a 5-minute mark, inside the round's days.
  assert.deepEqual(await refused(propose(A, 1, noon + 60)), [400, 'bad_time']);
  assert.deepEqual(await refused(propose(A, 1, from - 300)), [400, 'bad_time']);
  assert.deepEqual(await refused(propose(A, 1, to + 1)), [400, 'bad_time']);
  assert.deepEqual(await refused(post(env, api.propose, A, id, {}, 1)), [400, 'bad_time']);
  // D proposes: A is asked, D isn't. The time stays what it was until A says yes.
  const proposed = await ok(propose(D, 1, noon));
  assert.deepEqual([byN(proposed.tournament, 1).proposal, byN(proposed.tournament, 1).time], [{ by: 1, time: noon }, evening]);
  assert.deepEqual((await listed(env, A)).you.waiting, [
    { kind: 'proposal', tournament: id, title: TITLE, match: 1, time: noon, versus: `P${D}` }, { kind: 'match', tournament: id, title: TITLE, match: 1, time: evening, versus: `P${D}` }]);
  assert.deepEqual((await listed(env, D)).you.waiting, [{ kind: 'match', tournament: id, title: TITLE, match: 1, time: evening, versus: `P${A}` }]);
  assert.deepEqual(await refused(answer(D, 1, true)), [403, 'not_your_match']);
  assert.deepEqual(await refused(answer(B, 1, true)), [403, 'not_your_match']);
  assert.deepEqual(await refused(answer(B, 2, true)), [409, 'no_proposal']);
  const kept = await ok(answer(A, 1, false));
  assert.deepEqual([byN(kept.tournament, 1).proposal, byN(kept.tournament, 1).time], [null, evening]);
  assert.deepEqual(await refused(answer(A, 1, true)), [409, 'no_proposal']);
  // A proposes, D proposes something else instead, A accepts that.
  await ok(propose(A, 1, noon));
  assert.deepEqual(byN((await ok(propose(D, 1, noon + 3600))).tournament, 1).proposal, { by: 1, time: noon + 3600 });
  const agreed = await ok(answer(A, 1, true));
  assert.deepEqual([byN(agreed.tournament, 1).proposal, byN(agreed.tournament, 1).time], [null, noon + 3600]);

  // Its organiser (or an admin) sets any time from now on: outside the round's days, less than an hour away.
  const mark = Math.ceil(NOW / 300) * 300;
  const set = (as, n, time, tournament = id) => post(env, api.setMatch, as, tournament, { time }, n);
  assert.deepEqual(await refused(set(B, 2, noon)), [403, 'not_yours']);
  assert.deepEqual(await refused(set(A, 2, mark - 600)), [400, 'bad_time']);
  assert.deepEqual(await refused(set(A, 2, noon + 7)), [400, 'bad_time']);
  assert.deepEqual(await refused(set(A, 3, noon)), [409, 'wrong_state']);
  await ok(propose(B, 2, noon));
  const moved = await ok(set(A, 2, mark + 300));
  assert.deepEqual([byN(moved.tournament, 2).time, byN(moved.tournament, 2).proposal], [mark + 300, null]);
  await ok(set(ADMIN, 2, evening));
  await ok(set(A, 1, evening));

  // The bot runs only so many lobbies: two tournament matches may start within 45 minutes of each other, in all the
  // tournaments together. Another tournament's matches get the next free evening slot by default.
  const other = await playing(env, B, [E, F, G, H]); // match 1: E against H; match 2: F against G
  assert.deepEqual(other.matches.map(m => m.time), [evening + 2700, evening + 2700, null]);
  const free = [evening - 2700, evening + 2700, evening - 3000];
  const busy = await set(B, 1, evening, other.id);
  assert.equal(busy.status, 409);
  assert.deepEqual(Object.keys(busy.body).sort(), ['code', 'error', 'free']);
  assert.deepEqual([busy.body.code, busy.body.free, typeof busy.body.error], ['busy', free, 'string']);
  const full = await post(env, api.propose, E, other.id, { time: evening + 300 }, 1);
  assert.deepEqual([full.status, full.body.code, full.body.free], [409, 'busy', [evening + 2700, evening + 3000, evening - 2700]]);
  assert.equal(byN(await tournament(env, other.id), 1).time, evening + 2700);
  // A free one is taken; a proposal for a time that has filled up since can't be accepted.
  await ok(post(env, api.propose, H, other.id, { time: evening - 2700 }, 1));
  await ok(set(A, 1, evening - 2700));
  await ok(set(A, 2, evening - 2700));
  const late = await post(env, api.answerProposal, E, other.id, { accept: true }, 1);
  assert.deepEqual([late.status, late.body.code], [409, 'busy']);
  assert.equal(late.body.free.includes(evening), true);

  // Less than an hour ahead is too soon to propose; a proposal left until its time has all but come can't be accepted.
  NOW = evening - 2 * 3600;
  assert.deepEqual(await refused(post(env, api.propose, E, other.id, { time: evening - 3600 - 300 }, 1)), [400, 'bad_time']);
  await ok(post(env, api.propose, E, other.id, { time: evening }, 1));
  NOW = evening - 300;
  assert.deepEqual(await refused(post(env, api.answerProposal, H, other.id, { accept: true }, 1)), [400, 'bad_time']);

  // A lobby that's open has its time; a match that's played is done. Once one is, only an admin calls the tournament off.
  await report(env, { tournament: id, match: 1, status: 'started', duelId: 9, matchId: 99 });
  assert.deepEqual(await refused(propose(A, 1, evening)), [409, 'wrong_state']);
  assert.deepEqual(await refused(set(A, 1, evening)), [409, 'wrong_state']);
  assert.deepEqual(await refused(post(env, api.cancel, A, id)), [403, 'not_admin']);
  await report(env, { tournament: id, match: 1, status: 'finished', duelId: 9, matchId: 99, points: [2, 1], winnerTeam: 0 });
  assert.deepEqual(await refused(propose(A, 1, evening)), [409, 'match_done']);
  assert.deepEqual(await refused(answer(D, 1, true)), [409, 'match_done']);
  assert.deepEqual(await refused(post(env, api.cancel, A, id)), [403, 'not_admin']);
  const off = (await ok(post(env, api.cancel, ADMIN, id, { reason: 'Parou a meio.' }))).tournament;
  assert.deepEqual([off.status, off.reason, byN(off, 1).status], ['cancelled', 'Parou a meio.', 'done']);
  // Its matches no longer count against the limit, and the bot is told of none of them.
  assert.equal(byN((await ok(set(B, 2, evening, other.id))).tournament, 2).time, evening);
  assert.deepEqual((await dueNow(env)).matches.map(m => [m.tournament, m.match]), [[other.id, 2], [other.id, 1]]);
  assert.deepEqual(await refused(propose(B, 2, evening)), [409, 'wrong_state']);
});

// ---- Map pools ------------------------------------------------------------------------------------------------------

/** A saved slot holding one of the fake pools.json's maps. */
const slotOf = (slot, mod, map, extra = {}) => ({
  slot, mod, map, set: map + 500000, artist: `Artist ${map}`, title: `Title ${map}`, version: 'Rain', mapper: `Mapper${map}`, stars: 5.5, approx: false, length: 150, bpm: 180,
  convert: false, from: 'own', kept: false, games: 9, tournaments: 3, ...extra,
});
const RULES = { counts: { NM: 2, HR: 1, DT: 1, TB: 1 }, stars: [4, 8], longest: null, source: 'otr', tournament: null, converts: false, preferFresh: false, avoidEarlier: false };
const SMALL = { ...RULES, counts: { NM: 2, TB: 1 } };
const poolsFile = () => ({ stamp: 1, maps: [...[101, 102, 104, 105, 106, 107, 108, 109].map(m => tuple(m)), tuple(103, { hr: 6.3 })], tournaments: [[7, 'Uma taça', [[101, 'NM'], [103, 'HR']]]], banned: [108] });

test('an admin moves the dates: sign-ups and rounds today to try it out, and the matches follow their round', async () => {
  const env = envWith();
  const t = await opened(env, A);
  const today = dayOf(NOW), tomorrow = addDays(today, 1);
  const move = (as, body) => post(env, api.dates, as, t.id, body);
  const sameDay = [{ n: 1, first: today, last: today }, { n: 2, first: today, last: today }];

  // Only an admin, and only with every round's days, in an order that works.
  assert.deepEqual(await refused(move(A, { close: NOW + 3600, rounds: sameDay })), [403, 'not_admin']);
  assert.deepEqual(await refused(move(ADMIN, { close: NOW + 3600, rounds: sameDay.slice(0, 1) })), [400, 'bad_tournament']);
  assert.deepEqual(await refused(move(ADMIN, { close: NOW + 3600, rounds: [{ n: 1, first: today, last: 'soon' }, sameDay[1]] })), [400, 'bad_tournament']);
  assert.deepEqual(await refused(move(ADMIN, { close: NOW + 60, rounds: sameDay })), [400, 'bad_time']);
  const backwards = await move(ADMIN, { close: NOW + 3600, rounds: [{ n: 1, first: tomorrow, last: tomorrow }, sameDay[1]] });
  assert.deepEqual([backwards.status, backwards.body.code, backwards.body.round], [400, 'bad_dates', 2]);
  // The first round can't be over before sign-ups close.
  assert.deepEqual(await refused(move(ADMIN, { close: lisbonTime(tomorrow, 12, 0), rounds: sameDay })), [400, 'bad_dates']);

  // Sign-ups close in an hour and both rounds are today.
  const moved = (await ok(move(ADMIN, { close: NOW + 3600, rounds: sameDay }))).tournament;
  assert.deepEqual([moved.close, moved.rounds.map(r => [r.first, r.last])], [NOW + 3600, [[today, today], [today, today]]]);
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.close, x.first, x.last]), [[NOW + 3600, today, today]]);

  // When they close the bracket is drawn, and the first matches are tonight; players propose times today.
  for (const p of [A, B, C, D]) { NOW += 10; await ok(post(env, api.enter, p, t.id)); }
  NOW = moved.close + 5;
  const drawn = await tournament(env, t.id);
  assert.equal(drawn.status, 'playing');
  const [from, to] = windowOf({ first: today, last: today });
  assert.ok(drawn.matches.filter(m => m.status === 'ready').every(m => m.time >= from && m.time <= to));
  const mine = drawn.matches.find(m => m.status === 'ready' && m.teams.some(team => captainOf(drawn, team) === B));
  const soon = Math.ceil((NOW + 2 * 3600) / 300) * 300;
  assert.ok(soon <= to);
  await ok(post(env, api.propose, B, t.id, { time: soon }, mine.n));

  // Once drawn, sign-ups can't close again; a round moved to tomorrow takes its ready matches along, and a proposed
  // time that's no longer inside it goes.
  assert.deepEqual(await refused(move(ADMIN, { close: NOW + 7200, rounds: sameDay })), [409, 'wrong_state']);
  const later = (await ok(move(ADMIN, { close: drawn.close, rounds: [{ n: 1, first: tomorrow, last: tomorrow }, { n: 2, first: tomorrow, last: tomorrow }] }))).tournament;
  const after = later.matches.find(m => m.n === mine.n);
  assert.deepEqual([after.time, after.proposal], [lisbonTime(tomorrow, 21, 0), null]);
  assert.ok(later.matches.filter(m => m.status === 'ready').every(m => dayOf(m.time) === tomorrow));
});

test('a pool: its maps read from the site’s data or from osu!, checked, and kept only when it passes', async () => {
  const env = envWith();
  publish(d => { d.pools = poolsFile(); });
  osu.maps[201] = beatmap(201);
  osu.stars['201:DT'] = 7.512;
  const id = (await ok(call(env, api.create, { as: A, body: { draft: form() } }))).tournament.id;
  const put = (as, round, body) => call(env, api.savePool, { as, body, method: 'PUT' }, id, round);
  assert.equal((await call(env, api.savePool, { body: { maps: 'rolled' }, method: 'PUT' }, id, 1)).status, 401);
  assert.deepEqual(await refused(put(B, 1, { maps: 'rolled' })), [404, 'not_found']);
  assert.deepEqual(await refused(put(A, 9, { maps: 'rolled' })), [404, 'not_found']);
  assert.deepEqual(await refused(put(A, 1, { maps: 'pool', rules: RULES })), [400, 'bad_tournament']);
  assert.deepEqual(await refused(put(A, 1, { maps: 'both' })), [400, 'bad_tournament']);

  // Five slots, sent in any order with whatever the browser says of them: the site reads each map itself. 201 isn't in
  // the site's data, so osu! is asked what it is and how many stars it has with Double Time.
  const five = [{ slot: 'TB', map: 104, stars: 1, title: 'Not this' }, { slot: 'NM1', map: 101, from: 'deal', kept: false }, { slot: 'NM2', map: 102, from: 'own', kept: true },
    { slot: 'HR1', map: 103, from: 'deal' }, { slot: 'DT1', map: 201 }, { slot: 'HD1', map: 105 }];
  const saved = await put(A, 1, { maps: 'pool', rules: { ...RULES, stars: ['4', 8.004], source: 'elsewhere' }, show: 'before', pool: five });
  assert.equal(saved.status, 200);
  assert.deepEqual(Object.keys(saved.body).sort(), ['bananas', 'checks', 'now', 'ok', 'round', 'tournament', 'you']);
  assert.deepEqual(saved.body.checks.map(c => [c.code, c.ok]), [['filled', true], ['size', true], ['tb', true], ['stars', true], ['twice', true], ['playable', true]]);
  const { round } = saved.body;
  assert.deepEqual([round.n, round.maps, round.ready, round.show, round.shown, round.rolled], [1, 'pool', true, 'before', false, null]);
  assert.deepEqual(round.rules, { ...RULES, counts: { NM: 2, HD: 0, HR: 1, DT: 1, FM: 0, TB: 1 } });
  assert.deepEqual(round.pool, [
    slotOf('NM1', 'NM', 101, { from: 'deal' }), slotOf('NM2', 'NM', 102, { kept: true }), slotOf('HR1', 'HR', 103, { stars: 6.3, from: 'deal' }),
    { slot: 'DT1', mod: 'DT', map: 201, set: 700201, artist: 'Api artist 201', title: 'Api title 201', version: 'Overdose', mapper: 'ApiMapper201', stars: 7.51, approx: false, length: 133, bpm: 263,
      convert: false, from: 'own', kept: false, games: 0, tournaments: 0 },
    slotOf('TB', 'NM', 104)]);
  assert.deepEqual(saved.body.tournament.rounds[0], round);
  assert.deepEqual(osu.calls, ['GET /api/v2/beatmaps/201', 'POST /api/v2/beatmaps/201/attributes']);
  // What osu! said is kept: saving again asks it nothing.
  assert.equal((await put(A, 1, { maps: 'pool', rules: RULES, show: 'before', pool: five })).status, 200);
  assert.equal(osu.calls.length, 2);
  // A star rating with a mod that neither the data nor osu! has is an estimate, and says so.
  const guessed = await ok(put(A, 1, { maps: 'pool', rules: RULES, show: 'before', pool: [...five.filter(s => s.slot !== 'HR1'), { slot: 'HR1', map: 109 }] }));
  assert.deepEqual(guessed.round.pool[2], slotOf('HR1', 'HR', 109, { stars: 6.32, approx: true }));
  await ok(put(A, 1, { maps: 'pool', rules: RULES, show: 'before', pool: five }));

  // A pool that doesn't pass isn't kept, and the answer says what's wrong.
  osu.maps[203] = beatmap(203, { mode: 'mania' });
  osu.maps[204] = beatmap(204, { status: 'graveyard' });
  const fails = async (pool, rules = SMALL) => {
    const res = await put(A, 2, { maps: 'pool', rules, show: 'start', pool });
    assert.deepEqual([res.status, res.body.code], [400, 'pool_fails']);
    return { off: res.body.checks.filter(c => !c.ok), pool: res.body.pool };
  };
  const three = (a, b, c) => [{ slot: 'NM1', map: a }, { slot: 'NM2', map: b }, { slot: 'TB', map: c }];
  let failed = await fails(three(105, 999, 106));
  assert.deepEqual([failed.off, failed.pool[1]], [[{ code: 'playable', ok: false, off: ['NM2'] }], { slot: 'NM2', mod: 'NM', map: 999, why: 'not_found' }]);
  assert.deepEqual((await fails(three(105, 203, 106))).pool[1].why, 'mode');
  assert.deepEqual((await fails(three(105, 204, 106))).pool[1].why, 'unranked');
  osu.down = true;
  assert.deepEqual((await fails(three(105, 205, 106))).pool[1].why, 'unavailable');
  osu.down = false;
  assert.deepEqual((await fails(three(105, 108, 106))).off, [{ code: 'playable', ok: false, off: ['NM2'] }]); // the bot won't play 108
  failed = await fails([{ slot: 'NM1', map: 105 }, { slot: 'TB', map: 106 }]);
  assert.deepEqual([failed.off, failed.pool[1]], [[{ code: 'filled', ok: false, have: 2, of: 3 }], { slot: 'NM2', mod: 'NM', map: null }]);
  assert.deepEqual((await fails(three(105, 105, 106))).off, [{ code: 'twice', ok: false, off: ['NM2'] }]);
  assert.deepEqual((await fails(three(105, 106, 107), { ...SMALL, stars: [6, 8] })).off.map(c => [c.code, c.off.length]), [['stars', 3]]);
  assert.deepEqual((await fails(three(105, 106, 107), { ...SMALL, longest: 120 })).off, [{ code: 'length', ok: false, off: ['NM1', 'NM2', 'TB'], longest: 120 }]);
  assert.deepEqual((await fails([{ slot: 'NM1', map: 105 }, { slot: 'TB', map: 106 }], { ...SMALL, counts: { NM: 1, TB: 1 } })).off, [{ code: 'size', ok: false, have: 1, need: 2 }]);
  assert.deepEqual((await fails([{ slot: 'NM1', map: 105 }, { slot: 'NM2', map: 106 }], { ...SMALL, counts: { NM: 2 } })).off, [{ code: 'tb', ok: false }]);
  // A map from an earlier round's pool: refused only when the rules say to avoid them.
  assert.deepEqual((await fails(three(101, 106, 107), { ...SMALL, avoidEarlier: true })).off, [{ code: 'earlier', ok: false, off: ['NM1'] }]);
  assert.deepEqual((await tournament(env, id, A)).rounds[1].maps, null);
  assert.equal((await ok(put(A, 2, { maps: 'pool', rules: SMALL, show: 'start', pool: three(101, 106, 107) }))).checks.some(c => c.code === 'earlier'), false);
  // An osu! map plays as a convert, at its osu!catch rating.
  osu.maps[206] = beatmap(206, { mode: 'osu', difficulty_rating: 6.9 });
  osu.stars['206:'] = 4.444;
  const second = await ok(put(A, 2, { maps: 'pool', rules: { ...SMALL, avoidEarlier: true }, show: 'start', pool: three(105, 206, 107) }));
  assert.deepEqual(second.checks.map(c => [c.code, c.ok]), [['filled', true], ['size', true], ['tb', true], ['stars', true], ['twice', true], ['earlier', true], ['playable', true]]);
  assert.deepEqual([second.round.show, second.round.pool[1].stars, second.round.pool[1].convert, second.round.pool[1].set], ['start', 4.44, true, 700206]);

  // A best-of the pool is too small for: the round isn't ready any more, and the form can't be sent.
  const bigger = form();
  bigger.rounds[1].bestOf = 7;
  const unready = await ok(call(env, api.save, { as: A, body: { draft: bigger }, method: 'PUT' }, id));
  assert.deepEqual(unready.tournament.rounds.map(r => [r.maps, r.ready, r.pool.length]), [['pool', true, 5], ['pool', false, 3]]);
  const unsent = await post(env, api.send, A, id);
  assert.deepEqual([unsent.body.code, unsent.body.checks.filter(c => !c.ok)], ['checks_fail', [{ code: 'maps', ok: false, rounds: [2] }]]);
  // Rolled maps instead: the pool goes.
  const rolled = await ok(put(A, 2, { maps: 'rolled', rolled: { stars: [5, 6.5], mods: ['HR', 'NM', 'XX'], converts: 'none', rerolls: 9 } }));
  assert.deepEqual([rolled.round.maps, rolled.round.ready, rolled.round.pool, rolled.round.rules, rolled.round.rolled, rolled.checks],
    ['rolled', true, null, null, { stars: [5, 6.5], mods: ['NM', 'HR'], converts: 'none', rerolls: 3 }, []]);
  assert.equal((await env.ECONOMY.prepare('SELECT COUNT(*) AS n FROM tournament_pool_maps WHERE round = 2').first()).n, 0);
});

test('a pool is shown to players when sign-ups open, when the round before ends, or when its round starts, and is its organiser’s until then', async () => {
  const env = envWith();
  publish(d => { d.pools = poolsFile(); });
  const three = (a, b, c) => [{ slot: 'NM1', map: a }, { slot: 'NM2', map: b }, { slot: 'TB', map: c }];
  const put = (as, id, round, show, pool) => call(env, api.savePool, { as, body: { maps: 'pool', rules: SMALL, show, pool }, method: 'PUT' }, id, round);
  const shownTo = async (id, as) => (await tournament(env, id, as)).rounds.map(r => [r.shown, r.pool === null ? null : r.pool.map(s => s.map)]);

  // One tournament shows its first pool when the bracket is drawn (the round "before" the first), its second when
  // the second round's first day begins.
  const one = (await ok(call(env, api.create, { as: A, body: { draft: form() } }))).tournament;
  await ok(put(A, one.id, 1, 'before', three(101, 102, 104)));
  await ok(put(A, one.id, 2, 'start', three(105, 106, 107)));
  await ok(post(env, api.send, A, one.id));
  // The other shows its first when sign-ups open, its second when the first round has no match left.
  const two = (await ok(call(env, api.create, { as: B, body: { draft: form({ name: 'Outra Taça' }) } }))).tournament;
  await ok(put(B, two.id, 1, 'approval', three(101, 102, 104)));
  await ok(put(B, two.id, 2, 'before', three(105, 106, 107)));
  await ok(post(env, api.send, B, two.id));

  // Sign-ups: players see only what's shown; the rules a pool was built by are no secret. Its organiser and admins see all.
  const hidden = [[false, null], [false, null]];
  const whole = [[false, [101, 102, 104]], [false, [105, 106, 107]]];
  assert.deepEqual(await shownTo(one.id), hidden);
  assert.deepEqual(await shownTo(one.id, C), hidden);
  assert.deepEqual(await shownTo(one.id, B), hidden); // an organiser, but not this one's
  assert.deepEqual(await shownTo(one.id, A), whole);
  assert.deepEqual(await shownTo(one.id, ADMIN), whole);
  assert.deepEqual((await tournament(env, one.id)).rounds.map(r => [r.maps, r.ready, r.show, r.rules.counts.NM]), [['pool', true, 'before', 2], ['pool', true, 'start', 2]]);
  assert.deepEqual(await shownTo(two.id), [[true, [101, 102, 104]], [false, null]]);
  assert.deepEqual(await shownTo(two.id, B), [[true, [101, 102, 104]], [false, [105, 106, 107]]]);
  // Until a pool is shown its organiser can still change it; after, only an admin.
  assert.equal((await put(A, one.id, 1, 'before', three(102, 101, 109))).status, 200);
  assert.deepEqual(await refused(put(B, two.id, 1, 'approval', three(102, 101, 109))), [403, 'pool_shown']);
  assert.deepEqual(await refused(put(C, two.id, 1, 'approval', three(102, 101, 109))), [403, 'not_yours']);
  assert.equal((await put(ADMIN, two.id, 1, 'approval', three(102, 101, 109))).status, 200);
  assert.deepEqual(await shownTo(two.id), [[true, [102, 101, 109]], [false, null]]);

  // The draw shows the first tournament's first pool.
  for (const p of [A, B, C, D]) await ok(post(env, api.enter, p, one.id));
  for (const p of [E, F, G, H]) await ok(post(env, api.enter, p, two.id));
  await ok(post(env, api.close, A, one.id));
  await ok(post(env, api.close, B, two.id));
  assert.deepEqual(await shownTo(one.id), [[true, [102, 101, 109]], [false, null]]);
  assert.deepEqual(await shownTo(two.id), [[true, [102, 101, 109]], [false, null]]);
  assert.deepEqual(await refused(put(A, one.id, 1, 'before', three(101, 102, 104))), [403, 'pool_shown']);
  // The bot gets a pool's slots with a match, shown or not: it needs them to run the lobby.
  NOW = lisbonTime(one.rounds[0].last, 21, 0) - 600;
  const due = await dueNow(env);
  assert.deepEqual(due.matches.map(m => [m.tournament, m.match]), [[one.id, 1], [one.id, 2], [two.id, 1], [two.id, 2]]);
  assert.deepEqual(due.matches[0].maps, { kind: 'pool', slots: [
    { slot: 'NM1', mod: 'NM', beatmapId: 102, setId: 500102 }, { slot: 'NM2', mod: 'NM', beatmapId: 101, setId: 500101 }, { slot: 'TB', mod: 'NM', beatmapId: 109, setId: 500109 }] });

  // "When the round before ends": after its last match, not its first.
  await report(env, { tournament: two.id, match: 1, status: 'finished', duelId: 1, matchId: 1, points: [2, 0], winnerTeam: 0 });
  assert.deepEqual(await shownTo(two.id), [[true, [102, 101, 109]], [false, null]]);
  await report(env, { tournament: two.id, match: 2, status: 'forfeit', duelId: 2, matchId: null, points: [0, 0], winnerTeam: 0, reason: 'No-show.' });
  assert.deepEqual(await shownTo(two.id), [[true, [102, 101, 109]], [true, [105, 106, 107]]]);
  // "When its round starts": midnight in Lisbon on the round's first day, whatever has been played.
  NOW = lisbonTime(one.rounds[1].first, 0, 0) - 1;
  assert.deepEqual(await shownTo(one.id), [[true, [102, 101, 109]], [false, null]]);
  NOW += 1;
  assert.deepEqual(await shownTo(one.id), [[true, [102, 101, 109]], [true, [105, 106, 107]]]);
  NOW = lisbonTime(two.rounds[1].last, 21, 0) - 600;
  assert.deepEqual((await dueNow(env)).matches.find(m => m.tournament === two.id && m.match === 3).maps.slots.map(s => s.beatmapId), [105, 106, 107]);
});

test('looking maps up for a pool: from the site’s data, from osu!, or why not', async () => {
  const env = envWith();
  publish(d => { d.pools = { stamp: 1, maps: [tuple(101), tuple(103, { hr: 6.3, dt: 7.9 })], tournaments: [], banned: [] }; });
  osu.maps[201] = beatmap(201);
  Object.assign(osu.stars, { '201:HR': 6.5, '201:DT': 7.512, '206:': 4.444 });
  osu.maps[203] = beatmap(203, { mode: 'taiko' });
  osu.maps[204] = beatmap(204, { status: 'pending' });
  osu.maps[206] = beatmap(206, { mode: 'osu', difficulty_rating: 6.9 });
  const look = (as, maps) => call(env, api.lookup, { as, body: { maps } });
  assert.equal((await call(env, api.lookup, { body: { maps: [101] } })).status, 401);
  assert.deepEqual(await refused(look(OUTSIDER, [101])), [403, 'not_pt']);
  assert.deepEqual(await refused(look(B, [])), [400, 'bad_tournament']);
  assert.deepEqual(await refused(look(B, ['101'])), [400, 'bad_tournament']);
  assert.deepEqual(await refused(look(B, Array.from({ length: api.LOOKUP_MAX + 1 }, (_, i) => i + 1))), [400, 'bad_tournament']);
  const fromApi = (map, stars, hr, dt, convert) => [map, map + 700000, `Api artist ${map}`, `Api title ${map}`, 'Overdose', `ApiMapper${map}`, stars, hr, dt, 175, 200, 0, 0, [0, 0, 0, 0], convert, 0];
  const found = await look(B, [101, 103, 201, 999, 203, 204, 206]);
  assert.equal(found.status, 200);
  assert.deepEqual(found.body, { maps: [
    { id: 101, tuple: tuple(101), why: null }, { id: 103, tuple: tuple(103, { hr: 6.3, dt: 7.9 }), why: null },
    { id: 201, tuple: fromApi(201, 5.61, 6.5, 7.51, 0), why: null }, { id: 999, tuple: null, why: 'not_found' },
    { id: 203, tuple: null, why: 'mode' }, { id: 204, tuple: null, why: 'unranked' }, { id: 206, tuple: fromApi(206, 4.44, null, null, 1), why: null }] });
  assert.deepEqual(tupleIn(JSON.stringify(data.pools), 103), tuple(103, { hr: 6.3, dt: 7.9 }));
  // osu! is down: what it said before still answers; a map it was never asked about can't be told.
  osu.down = true;
  assert.deepEqual((await look(C, [201, 207, 999])).body, { maps: [{ id: 201, tuple: fromApi(201, 5.61, 6.5, 7.51, 0), why: null }, { id: 207, tuple: null, why: 'unavailable' }, { id: 999, tuple: null, why: 'not_found' }] });
  // A copy of the site with no osu! app of its own has only the site's data.
  const { OSU_CLIENT_ID: _, ...bare } = envWith();
  assert.deepEqual((await call(bare, api.lookup, { as: B, body: { maps: [101, 201] } })).body, { maps: [{ id: 101, tuple: tuple(101), why: null }, { id: 201, tuple: null, why: 'unavailable' }] });
});

// ---- The rest -------------------------------------------------------------------------------------------------------

test('replacing a player: the newcomer takes their place, and with a fee pays it while the leaver gets theirs back', async () => {
  const env = envWith({ TOURNAMENT_BANANAS: '1' });
  const NAME = 'Taça das Trocas';
  const t = await opened(env, A, { name: NAME, size: 2, fee: 100 });
  await ok(post(env, api.team, A, t.id, { name: 'Alfas' }));
  await ok(post(env, api.teamInvite, A, t.id, { player: B }));
  await ok(post(env, api.teamAnswer, B, t.id, { team: 1, accept: true }));
  NOW += 60;
  await asked(env);
  const swap = (as, out, into) => post(env, api.replace, as, t.id, { out, in: into });
  assert.deepEqual(await refused(swap(B, B, C)), [403, 'not_yours']);
  assert.deepEqual(await refused(swap(A, C, D)), [409, 'not_in']);
  assert.deepEqual(await refused(swap(A, B, A)), [409, 'already_in']);
  assert.deepEqual(await refused(swap(A, B, OUTSIDER)), [404, 'no_such_player']);
  assert.deepEqual(await refused(post(env, api.replace, A, t.id, { out: B })), [400, 'bad_tournament']);
  const swapped = await ok(swap(A, B, C));
  assert.deepEqual(swapped.tournament.teams, [{ id: 1, name: 'Alfas', captain: A, seed: null, status: 'forming', place: null, players: [{ u: A, state: 'in' }, { u: C, state: 'paying' }] }]);
  // An admin swaps the captain out: the newcomer is the captain.
  const led = await ok(swap(ADMIN, A, D));
  assert.deepEqual([led.tournament.teams[0].captain, led.tournament.teams[0].players], [D, [{ u: D, state: 'paying' }, { u: C, state: 'paying' }]]);
  const fee = { tournamentId: t.id, amount: 100, name: NAME };
  assert.deepEqual(await asked(env), [[B, 'tournament.refund', { ...fee, what: 'entry' }], [C, 'tournament.enter', fee], [A, 'tournament.refund', { ...fee, what: 'entry' }], [D, 'tournament.enter', fee]]);
  assert.deepEqual((await tournament(env, t.id)).teams.map(x => [x.status, x.players]), [['in', [{ u: D, state: 'in' }, { u: C, state: 'in' }]]]);
  assert.deepEqual([(await read(env, t.id, B)).you.state, (await read(env, t.id, B)).you.refused], ['none', null]);

  // While the bracket is played: not during the team's match; after it, the newcomer plays the next one.
  const plain = envWith();
  const played = await playing(plain, A, [A, B, C, D]);
  await report(plain, { tournament: played.id, match: 1, status: 'started', duelId: 5, matchId: 55 });
  assert.deepEqual(await refused(post(plain, api.replace, A, played.id, { out: D, in: E })), [409, 'wrong_state']);
  const now = (await ok(post(plain, api.replace, A, played.id, { out: B, in: E }))).tournament;
  assert.deepEqual(now.teams[1], { id: 2, name: `P${E}`, captain: E, seed: 2, status: 'in', place: null, players: [{ u: E, state: 'in' }] });
  NOW = byN(played, 2).time;
  assert.deepEqual((await dueNow(plain)).matches.find(m => m.match === 2).teams[0], { name: `P${E}`, captain: E, players: [{ osuId: E, name: `P${E}` }] });
  assert.deepEqual((await listed(plain, E)).you.waiting, [{ kind: 'match', tournament: played.id, title: 'Taça de Teste', match: 2, time: byN(played, 2).time, versus: `P${C}` }]);
  assert.deepEqual((await listed(plain, B)).you.waiting, []);
});

test('when the site’s data can’t be read, nobody is let in on a guess and the draw waits', async () => {
  const env = envWith();
  const t = await opened(env, A);
  for (const p of [A, B, C, D]) await ok(post(env, api.enter, p, t.id));
  publish(d => { d.down = true; });
  assert.deepEqual(await refused(post(env, api.enter, E, t.id)), [503, 'data_unavailable']);
  assert.deepEqual(await refused(call(env, api.create, { as: E, body: { draft: form() } })), [503, 'data_unavailable']);
  assert.deepEqual(await refused(call(env, api.lookup, { as: E, body: { maps: [1] } })), [503, 'data_unavailable']);
  // Reading goes on, and tells nobody they can't enter when it doesn't know.
  const body = await read(env, t.id, E);
  assert.deepEqual([body.tournament.status, body.you.eligible, body.you.why], ['signups', true, null]);
  assert.equal((await listed(env, E)).you.pt, true);
  // Sign-ups run out: nothing more comes in or goes, and the bracket is drawn as soon as the data is back.
  NOW = t.close + 60;
  assert.equal((await tournament(env, t.id)).status, 'signups');
  assert.deepEqual(await refused(post(env, api.withdraw, B, t.id)), [409, 'closed']);
  assert.deepEqual(await refused(post(env, api.close, A, t.id)), [503, 'data_unavailable']);
  assert.deepEqual((await dueNow(env)).matches, []);
  publish(d => { d.down = false; });
  assert.deepEqual((await listed(env)).tournaments.map(x => [x.status, x.total]), [['playing', 3]]);
});

test('the bot’s calls: its key, and what it’s told when something doesn’t fit', async () => {
  const env = envWith();
  const t = await playing(env, A, [A, B, C, D]);
  for (const fn of [api.due, api.result, api.live]) {
    assert.equal((await call(env, fn, { as: A, body: fn === api.due ? undefined : { tournament: t.id, match: 1, status: 'started' } })).status, 401);
    assert.equal((await call({ DATA_URL: DATA }, fn, { auth: bot, body: fn === api.due ? undefined : {} })).status, 503);
  }
  const raw = async text => { const res = await api.result(new Request(`${BASE}/api/tournaments/result`, { method: 'POST', headers: { Authorization: bot }, body: text }), env, NOW); return [res.status, (await res.json()).code]; };
  assert.deepEqual(await raw('not json'), [400, 'bad_result']);
  assert.deepEqual(await raw('[1]'), [400, 'bad_result']);
  // A lobby's state for a match that isn't open is taken and dropped.
  const state = { phase: 'ban', turn: 1, points: [0, 0], bans: [{ team: 0, slot: 'NM2' }, { team: 5, slot: 'NM1' }], picks: [{ team: 1, slot: 'HD1', winnerTeam: null }, { slot: '??' }], map: null };
  assert.deepEqual((await call(env, api.live, { auth: bot, body: { tournament: t.id, match: 1, at: NOW, state } })).body, { ok: true });
  assert.equal(byN(await tournament(env, t.id), 1).live, null);
  assert.deepEqual(await refused(call(env, api.live, { auth: bot, body: { tournament: 99, match: 1, at: NOW, state } })), [404, 'not_found']);
  assert.deepEqual(await refused(call(env, api.live, { auth: bot, body: { tournament: t.id, match: 99, at: NOW, state } })), [404, 'not_found']);
  // Open, its state is kept as the pages read it, without what doesn't belong.
  await report(env, { tournament: t.id, match: 1, status: 'started', duelId: 7, matchId: 77 });
  await call(env, api.live, { auth: bot, body: { tournament: t.id, match: 1, at: NOW, state } });
  assert.deepEqual(byN(await tournament(env, t.id), 1).live, { at: NOW, phase: 'ban', turn: 1, points: [0, 0], bans: [{ team: 0, slot: 'NM2' }], picks: [{ team: 1, slot: 'HD1', winnerTeam: null }], map: null });
  // An abandoned lobby that was never this match's current one changes nothing.
  await report(env, { tournament: t.id, match: 1, status: 'abandoned', duelId: 6, matchId: 66 });
  assert.equal(byN(await tournament(env, t.id), 1).status, 'live');
  await report(env, { tournament: t.id, match: 1, status: 'abandoned', duelId: 7, matchId: 77, reason: 'The lobby closed.' });
  assert.deepEqual([byN(await tournament(env, t.id), 1).status, byN(await tournament(env, t.id), 1).time, byN(await tournament(env, t.id), 1).live], ['ready', null, null]);
  // A result for a match whose teams aren't known yet doesn't fit.
  assert.deepEqual(await refused(report(env, { tournament: t.id, match: 3, status: 'started', duelId: 8, matchId: 88 })), [409, 'conflict']);
});

test('the routes: every file under functions/api/tournaments passes its call on to the endpoints', async () => {
  NOW = Math.floor(Date.now() / 1000); // the routes read the real clock
  const env = envWith();
  const root = new URL('../functions/api/tournaments/', import.meta.url);
  const files = fs.readdirSync(root, { recursive: true }).map(f => String(f).split(path.sep).join('/')).filter(f => f.endsWith('.js')).sort();
  assert.equal(files.length, 24);
  assert.ok(!files.includes('[id]/approve.js') && !files.includes('[id]/return.js'));
  const used = new Set();
  const hit = async (file, method, as, body, params = {}) => {
    const handler = (await import(new URL(file, root).href))[`onRequest${method[0]}${method.slice(1).toLowerCase()}`];
    assert.equal(typeof handler, 'function', `${method} ${file}`);
    used.add(file);
    const headers = as === 'bot' ? { Authorization: bot } : as ? { Authorization: `Bearer ${await makeSession(SECRET, as)}` } : {};
    const res = await handler({ request: new Request(`${BASE}/api/tournaments`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, params });
    return [res.status, await res.json()];
  };
  const draft = form({ size: 2 });
  const [made, body] = await hit('index.js', 'POST', A, { draft });
  assert.equal(made, 201);
  const id = String(body.tournament.id);
  assert.equal((await hit('[id]/index.js', 'PUT', A, { draft: { ...draft, size: 1 } }, { id }))[1].tournament.size, 1);
  for (const round of ['1', '2']) assert.equal((await hit('[id]/pool/[round].js', 'PUT', A, { maps: 'rolled', rolled: {} }, { id, round }))[1].round.maps, 'rolled');
  assert.equal((await hit('[id]/send.js', 'POST', A, {}, { id }))[1].tournament.status, 'signups');
  for (const p of [A, B, C, D, E]) assert.equal((await hit('[id]/enter.js', 'POST', p, {}, { id }))[0], p === E ? 409 : 200);
  assert.equal((await hit('[id]/withdraw.js', 'POST', E, {}, { id }))[1].code, 'not_in');
  assert.deepEqual((await hit('lookup.js', 'POST', A, { maps: [999] }))[1], { maps: [{ id: 999, tuple: null, why: 'not_found' }] });
  // A 1v1 tournament has no teams to form: each of those routes says so.
  for (const [file, sent] of [['[id]/team/index.js', { name: 'Equipa' }], ['[id]/team/invite.js', { player: E }], ['[id]/looking.js', { on: true }]]) {
    assert.equal((await hit(file, 'POST', E, sent, { id }))[1].code, 'wrong_state', file);
  }
  assert.equal((await hit('[id]/team/rename.js', 'POST', A, { name: 'Outro nome' }, { id }))[1].code, 'wrong_state');
  assert.equal((await hit('[id]/team/remove.js', 'POST', A, { player: B }, { id }))[1].code, 'not_invited');
  assert.equal((await hit('[id]/team/answer.js', 'POST', E, { team: 1, accept: true }, { id }))[1].code, 'not_invited');
  assert.equal((await hit('[id]/seeds.js', 'POST', A, { order: [1] }, { id }))[1].code, 'wrong_state');
  assert.equal((await hit('[id]/dates.js', 'POST', ADMIN, { rounds: body.tournament.rounds }, { id }))[1].ok, true);
  assert.equal((await hit('[id]/close.js', 'POST', A, {}, { id }))[1].tournament.status, 'playing');
  assert.equal((await hit('[id]/replace.js', 'POST', A, { out: D, in: E }, { id }))[1].tournament.teams[3].captain, E);
  const [, one] = await hit('[id]/index.js', 'GET', null, undefined, { id });
  const time = Math.ceil(NOW / 300) * 300 + 7200;
  assert.equal((await hit('[id]/match/[n]/set.js', 'POST', A, { time }, { id, n: '1' }))[1].tournament.matches[0].time, time);
  assert.equal((await hit('[id]/match/[n]/propose.js', 'POST', A, { time: one.tournament.matches[0].time }, { id, n: '1' }))[1].tournament.matches[0].proposal.by, 0);
  assert.equal((await hit('[id]/match/[n]/answer.js', 'POST', E, { accept: false }, { id, n: '1' }))[1].tournament.matches[0].proposal, null);
  assert.deepEqual((await hit('due.js', 'GET', 'bot'))[1].matches.map(m => m.match), [1]);
  assert.deepEqual((await hit('result.js', 'POST', 'bot', { tournament: Number(id), match: 1, status: 'started', duelId: 3, matchId: 33 }))[1], { ok: true });
  assert.deepEqual((await hit('live.js', 'POST', 'bot', { tournament: Number(id), match: 1, at: NOW, state: { phase: 'roll', points: [0, 0] } }))[1], { ok: true });
  assert.equal((await hit('[id]/index.js', 'GET', null, undefined, { id }))[1].tournament.matches[0].live.phase, 'roll');
  assert.deepEqual((await hit('index.js', 'GET', E))[1].you.waiting.map(w => w.kind), ['match']);
  assert.equal((await hit('[id]/cancel.js', 'POST', ADMIN, { reason: 'Fim do teste.' }, { id }))[1].tournament.status, 'cancelled');
  assert.deepEqual([...used].sort(), files);
});
