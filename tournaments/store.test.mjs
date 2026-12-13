// Tests for the tournaments' storage (tournaments/store.js) on its own: writes that race, how many statements a page
// view costs, and the limit on matches at once. The endpoints' tests (api.test.mjs) cover the rest through them.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from '../tools/lib/d1-sqlite.mjs';
import { LIMITS, addDays, cleanDraft, dayOf, defaultTime, freshRounds, lisbonTime } from './rules.js';
import * as api from './api.js';
import * as store from './store.js';

const NOW = lisbonTime('2027-03-01', 12, 0);
const GAP = LIMITS.slotGap;

/** A database with D1's limits (see api.test.mjs), that notes every statement run on it. */
function counted() {
  const db = sqliteD1();
  if (db.sqlite.limits) Object.assign(db.sqlite.limits, { length: 2000000, sqlLength: 100000, column: 100, exprDepth: 100, compoundSelect: 5, vdbeOp: 25000, functionArg: 32, likePatternLength: 50, variableNumber: 100, triggerDepth: 10 });
  const seen = [];
  const wrap = (sql, stmt) => ({
    bind: (...args) => wrap(sql, stmt.bind(...args)),
    first: () => { seen.push(sql); return stmt.first(); }, all: () => { seen.push(sql); return stmt.all(); },
    run: () => { seen.push(sql); return stmt.run(); }, exec: () => { seen.push(sql); return stmt.exec(); },
  });
  return { db: { sqlite: db.sqlite, prepare: sql => wrap(sql, db.prepare(sql)), batch: stmts => db.batch(stmts) }, seen };
}

function draft(extra = {}) {
  const closeDay = addDays(dayOf(NOW), 3);
  return cleanDraft({
    name: 'Taça', size: 1, bracket: 'se', places: 4, seeding: 'pp', close: lisbonTime(closeDay, 20, 0),
    rounds: freshRounds('se', 4, closeDay).map(r => ({ ...r, bestOf: 3, bans: 0 })), ...extra,
  });
}
const refund = id => ({ key: `tournament.refund:${id}:test`, osuId: 1, kind: 'tournament.refund', payload: { tournamentId: id, amount: 5, what: 'entry', name: 'Taça' } });
const count = async (db, table) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n;

test('one unfinished tournament each, however many are made at once; only a draft or one that waits can be deleted', async () => {
  const { db } = counted();
  const made = await Promise.all([store.create(db, 1, draft(), NOW), store.create(db, 1, draft(), NOW), store.create(db, 2, draft(), NOW)]);
  assert.deepEqual(made.map(id => id === null), [false, true, false]);
  assert.deepEqual([await store.otherOf(db, 1), await store.otherOf(db, 1, made[0]), await store.otherOf(db, 3)], [made[0], null, null]);
  const state = await store.load(db, made[0]);
  assert.deepEqual([state.t.status, state.t.rev, state.rounds.map(r => [r.n, r.covers, r.best_of, r.maps, r.ready])], ['draft', 0, [[1, ['w1'], 3, null, 0], [2, ['w2'], 3, null, 0]]]);
  assert.equal(await store.load(db, 99), null);
  // Open, it can't be deleted; a draft goes with its rounds.
  const open = await store.load(db, made[2]);
  open.t.status = 'signups';
  assert.equal(await store.save(db, open, NOW), true);
  assert.equal(await store.remove(db, open), false);
  assert.equal(await store.remove(db, state), true);
  assert.deepEqual([await count(db, 'tournaments'), await count(db, 'tournament_rounds')], [1, 2]);
  assert.notEqual(await store.create(db, 1, draft(), NOW), null);
});

test('two writes from the same reading: the first counts, the second writes nothing and queues nothing', async () => {
  const { db, seen } = counted();
  const id = await store.create(db, 1, draft(), NOW);
  const a = await store.load(db, id), b = await store.load(db, id);
  // Nothing changed: nothing written.
  seen.length = 0;
  assert.deepEqual([store.dirty(a), await store.save(db, a, NOW), seen.length], [false, true, 0]);
  a.t.name = 'A primeira';
  a.requests.push(refund(id));
  b.t.name = 'A segunda';
  b.rounds[0].name = 'Mudada';
  b.teams.push({ id: 1, name: 'Equipa', captain: 5, seed: null, status: 'in', place: null, complete: NOW, created: NOW });
  b.requests.push({ ...refund(id), key: `tournament.refund:${id}:other` });
  assert.equal(await store.save(db, a, NOW), true);
  assert.equal(await store.save(db, b, NOW), false);
  const now = await store.load(db, id);
  assert.deepEqual([now.t.name, now.t.rev, now.rounds[0].name, now.teams, await count(db, 'requests')], ['A primeira', 1, '', [], 1]);
  // The same thing asked of the bot again is asked once.
  now.requests.push(refund(id));
  now.t.note = 'Outra vez.';
  assert.equal(await store.save(db, now, NOW), true);
  assert.equal(await count(db, 'requests'), 1);
  // A write changes only the tables that differ: the tournament's row and one other here.
  now.rounds[1].name = 'Final';
  seen.length = 0;
  assert.equal(await store.save(db, now, NOW), true);
  assert.deepEqual(seen.map(sql => /^\s*(\w+ (?:OR \w+ )?\w+ \w+)/.exec(sql)[1]), ['UPDATE tournaments SET', 'INSERT OR REPLACE INTO tournament_rounds']);
});

test('what a page view costs: the same few statements however many tournaments and however big the bracket', async () => {
  const { db, seen } = counted();
  const request = () => new Request('https://ptcatch.com/api/tournaments');
  const env = { ECONOMY: db };
  const open = async creator => {
    const state = await store.load(db, await store.create(db, creator, draft({ places: 32, bracket: 'de', rounds: freshRounds('de', 32, addDays(dayOf(NOW), 3)) }), NOW));
    Object.assign(state.t, { status: 'signups', opened: NOW });
    for (let i = 0; i < 32; i++) store.startTeam(state, creator * 100 + i, `Team ${i}`, NOW);
    store.draw(state, NOW, { players: new Map() });
    assert.equal(state.matches.length, 63); // 31 in the winners' bracket, 30 in the losers', the grand final and its second match
    assert.equal(await store.save(db, state, NOW), true);
    return state.t.id;
  };
  const first = await open(1);
  seen.length = 0;
  assert.equal((await api.list(request(), env, NOW)).status, 200);
  const forOne = seen.length;
  seen.length = 0;
  assert.equal((await (await api.one(request(), env, first, NOW)).json()).tournament.matches.length, 63);
  const forOneWhole = seen.length;
  for (let creator = 2; creator <= 6; creator++) await open(creator);
  seen.length = 0;
  assert.equal((await (await api.list(request(), env, NOW)).json()).tournaments.length, 6);
  assert.deepEqual([forOne, seen.length, forOneWhole], [3, 3, 3]);
  // A write of the whole bracket's worth is a statement a table, not a statement a match.
  const state = await store.load(db, first);
  for (const m of state.matches) m.time = NOW + 86400;
  for (const team of state.teams) team.name += '!';
  seen.length = 0;
  assert.equal(await store.save(db, state, NOW), true);
  assert.equal(seen.length, 3);
});

test('only so many matches at once: what counts as busy, the free times nearest, and a match’s default time', () => {
  const t = lisbonTime('2027-03-10', 21, 0);
  assert.equal(LIMITS.slotMax, 2);
  // Two within 45 minutes of each other are fine; a third inside the same 45 minutes isn't.
  assert.equal(store.slotBusy([], t), false);
  assert.equal(store.slotBusy([t], t), false);
  assert.equal(store.slotBusy([t, t], t), true);
  assert.equal(store.slotBusy([t - 100, t + 100], t), true);
  assert.equal(store.slotBusy([t + 100, t + 200], t), true);
  assert.equal(store.slotBusy([t - GAP + 1, t - 1], t), true);
  // One a little under 45 minutes before and one a little under after: no 45 minutes hold all three.
  assert.equal(store.slotBusy([t - GAP + 1, t + GAP - 1], t), false);
  assert.equal(store.slotBusy([t - GAP, t - GAP, t + GAP, t + GAP], t), false);
  // The nearest free times, on 5-minute marks, inside what's asked.
  assert.deepEqual(store.freeSlots([], t, { from: t - 3600, to: t + 3600 }), [t, t - 300, t + 300]);
  assert.deepEqual(store.freeSlots([t, t], t, { from: t - 3600, to: t + 3600 }), [t - GAP, t + GAP, t - GAP - 300]);
  assert.deepEqual(store.freeSlots([t, t], t, { from: t, to: t + GAP + 300 }), [t + GAP, t + GAP + 300]);
  assert.deepEqual(store.freeSlots([t, t], t + 120, { from: t - 600, to: t + 600 }), []);

  // A match's default time: its round's last evening at 21:00, then later that evening, then earlier, then past the round.
  const round = { first: '2027-03-04', last: '2027-03-10' };
  assert.equal(defaultTime(round), t);
  assert.equal(store.defaultSlot(round, NOW, []), t);
  assert.equal(store.defaultSlot(round, NOW, [t, t]), t + GAP);
  const evening = [0, 1, 2, 3].flatMap(i => [t + i * GAP, t + i * GAP]); // 21:00, 21:45, 22:30 and 23:15, two each
  assert.equal(store.defaultSlot(round, NOW, evening), t - GAP);
  // The evening already here (or the round without days): none, and its organiser sets one.
  assert.equal(store.defaultSlot(round, t - LIMITS.hourAhead + 1, []), null);
  assert.equal(store.defaultSlot({ first: null, last: null }, NOW, []), null);
});
