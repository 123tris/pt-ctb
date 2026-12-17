// node --test tools/lib/ranking-days.test.mjs
// The days the export adds to the ranking history: which reading a day gets, when there's none, days without one, names,
// and restricted players. The engine's tests have the same cases (engine/tests/…/RankingDaysTests.cs).

import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from './build.mjs';
import { RANKING_FROM, rankingDays, readRanking } from './ranking-days.mjs';

const OLD = '2026-12-01T05:00:00Z';
/** Players 1 to 12 in the order of their rank, with 5000, 4900, … pp, all last stamped on 1 December. */
const country = (change = () => {}) => {
  const people = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1, name: `P${i + 1}`, raw: { profile_updated: OLD, pp_raw: 5000 - i * 100, pp_country_rank: i + 1 },
  }));
  change(people);
  return people;
};
const stamped = (at, change = () => {}) => country(people => { people[11].raw.profile_updated = at; change(people); });
const noHistory = { days: [], series: {} };
const run = (people, today, { kept, history = noHistory, hidden = new Set() } = {}) => rankingDays({ kept, people, hidden, history, today });
const ids = day => day[2].map(([id]) => id);
const TEN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

test('the newest stamp in the country dates the reading, whoever has it', () => {
  const { record, file } = run(stamped('2026-12-17T09:30:00.1234567Z'), '2026-12-17');
  assert.deepEqual(file.days, [['2026-12-17', 'c', TEN.map(id => [id, 5100 - id * 100])]]);
  assert.deepEqual(record, file);
  // Just after midnight, it's still the day before's.
  assert.equal(run(stamped('2026-12-17T23:50:00Z'), '2026-12-18').file.days[0][0], '2026-12-17');
});

test('nothing new was read: no new day, and none from before the export’s first', () => {
  assert.equal(run(country(), '2026-12-17').file, null);
  const kept = run(stamped('2026-12-17T09:30:00Z'), '2026-12-17').record;
  assert.deepEqual(run(stamped('2026-12-17T09:30:00Z'), '2026-12-20', { kept }).record, kept);
  assert.equal(RANKING_FROM, '2026-12-17');
});

test('a day’s last complete reading is the one it keeps', () => {
  const first = run(stamped('2026-12-17T09:30:00Z'), '2026-12-17').record;
  const swapped = run(stamped('2026-12-17T19:30:00Z', p => { [p[0].raw.pp_country_rank, p[1].raw.pp_country_rank] = [2, 1]; p[1].raw.pp_raw = 5050.5; }), '2026-12-17', { kept: first }).record;
  assert.equal(swapped.days.length, 1);
  assert.deepEqual(swapped.days[0][2].slice(0, 2), [[2, 5051], [1, 5000]]);
  const twoOnOne = run(stamped('2026-12-17T21:30:00Z', p => { p[4].raw.pp_country_rank = 4; }), '2026-12-17', { kept: swapped }).record;
  assert.deepEqual(twoOnOne, swapped);
});

test('what isn’t a complete ranking', () => {
  const at = '2026-12-17T09:30:00Z', today = '2026-12-17';
  const reads = change => readRanking(stamped(at, change), today);
  assert.equal(reads(() => {}).rows.length, 10);
  assert.equal(reads(p => { p[4].raw.pp_country_rank = 4; }), null, 'two on one place');
  assert.equal(reads(p => { p[4].raw.pp_country_rank = 40; }), null, 'nobody on a place');
  assert.equal(reads(p => { p[4].raw.pp_raw = 4700.01; }), null, 'more pp than the place above');
  assert.equal(reads(p => { Object.assign(p[4].raw, { pp_raw: 0, pp_country_rank: null }); }), null, 'inactive, and the places under not read again yet');
  assert.equal(reads(p => { p[4].raw.profile_updated = null; }), null, 'a profile that never came from osu!');
  assert.equal(readRanking(stamped('2026-12-18T00:30:00Z'), today).day, '2026-12-01', 'a stamp later than the export says nothing');
});

/** history.json with the official pp of players 1 to 12 on 17 December, and player 11 ahead of player 10 from the 18th. */
const recorded = {
  days: ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'],
  series: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, [[0, 1, 1, 5000 - i * 100], ...(i === 11 ? [[1, 1, 1, 3901]] : []), ...(i === 10 ? [[2, 1, 1, 4150.25]] : [])]])),
};

test('a finished day nobody read gets the order of the pp recorded then, as an estimate', () => {
  const { days } = run(stamped('2026-12-19T09:30:00Z'), '2026-12-19', { history: recorded }).file;
  assert.deepEqual(days.map(d => [d[0], d[1]]), [['2026-12-17', 'e'], ['2026-12-18', 'e'], ['2026-12-19', 'c']]);
  assert.deepEqual(ids(days[0]), TEN);
  assert.deepEqual(days[1][2].slice(8), [[9, 4200], [11, 4150]]);
  // The day the export runs on isn't over, and a day it never ran isn't made up.
  assert.equal(run(country(), '2026-12-17', { history: recorded }).file, null);
  assert.deepEqual(run(country(), '2026-12-25', { history: { ...recorded, days: recorded.days.slice(0, 2) } }).file.days.map(d => d[0]), ['2026-12-17']);
  // A day nobody's pp changed could be the export running on old data.
  const quiet = { ...recorded, days: [...recorded.days.slice(0, 3), '2026-12-19', '2026-12-20'] };
  assert.deepEqual(run(country(), '2026-12-20', { history: quiet }).file.days.map(d => d[0]), ['2026-12-17', '2026-12-18']);
  // Fewer than ten with pp: left out.
  assert.equal(run(country().slice(0, 9), '2026-12-19', { history: recorded }).file, null);
});

test('a reading is never replaced by an estimate, and an estimate gives way to a reading', () => {
  const read = run(stamped('2026-12-17T09:30:00Z'), '2026-12-17').record;
  assert.equal(run(country(), '2026-12-19', { kept: read, history: recorded }).record.days[0][1], 'c');
  const estimated = run(country(), '2026-12-18', { history: recorded }).record;
  assert.deepEqual(run(stamped('2026-12-17T23:50:00Z'), '2026-12-18', { kept: estimated, history: recorded }).record.days.map(d => d[1]), ['c']);
});

test('names are kept with the day each was first seen', () => {
  let kept = run(stamped('2026-12-17T09:30:00Z'), '2026-12-17').record;
  kept = run(stamped('2026-12-18T09:30:00Z', p => { p[0].name = 'Nova'; }), '2026-12-18', { kept }).record;
  kept = run(stamped('2026-12-18T19:30:00Z', p => { p[0].name = 'Novíssima'; }), '2026-12-18', { kept }).record;
  kept = run(stamped('2026-12-19T19:30:00Z', p => { p[0].name = 'Novíssima'; }), '2026-12-19', { kept }).record;
  assert.deepEqual(kept.names[1], [['2026-12-17', 'P1'], ['2026-12-18', 'Novíssima']]);
  assert.deepEqual(kept.names[2], [['2026-12-17', 'P2']]);
  assert.ok(!kept.names[11]);
});

test('a restricted player is in the record, not in the file, and back once that’s lifted', () => {
  const kept = run(stamped('2026-12-17T09:30:00Z'), '2026-12-17').record;
  const without = run(country().filter(p => p.id !== 3), '2026-12-18', { kept, hidden: new Set([3]) });
  assert.deepEqual(without.file.days[0][2].slice(1, 4), [[2, 4900], [0, 4800], [4, 4700]]);
  assert.ok(!without.file.names[3] && without.record.names[3]);
  assert.deepEqual(run(country(), '2026-12-18', { kept: without.record }).file, kept);
});

test('the export writes the file once there’s a day, and keeps the record in its state', () => {
  const players = Array.from({ length: 11 }, (_, i) => ({
    user_id: i + 1, username: `P${i + 1}`, country: 'PT', pp_raw: 5000 - i * 100.5, pp_rank: 100 + i, pp_country_rank: i + 1, accuracy: 98, level: 100,
    playcount: 1, profile_updated: '2026-12-17T10:00:00Z', TopConvertedScores: [], TopUnrankedScores: [], RankedSpecificScores: [], PreRankScores: [], DanPasses: [],
  }));
  const bot = { players, ptCatch: [], ptCatchState: {}, banned: new Set(), weekly: { weeks: [], current: null } };
  const at = (date, state = {}) => build({ bot, beatmaps: new Map(), homeCountry: 'PT', now: Date.parse(date) / 1000, state });
  const first = at('2026-12-17T12:00:00Z');
  assert.deepEqual(first.files['ranking-days.json'].days[0][2].slice(0, 2), [[1, 5000], [2, 4900]]);
  assert.deepEqual(first.state.rankingDays, first.files['ranking-days.json']);
  // The same data later that day: the same file, so nothing to upload.
  assert.equal(JSON.stringify(at('2026-12-17T20:00:00Z', first.state).files['ranking-days.json']), JSON.stringify(first.files['ranking-days.json']));
  assert.ok(!('ranking-days.json' in at('2026-12-16T12:00:00Z').files));
});
