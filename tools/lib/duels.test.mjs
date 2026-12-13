// node --test tools/lib/duels.test.mjs
// Duels: what the exporter copies from the bot's Duels/ files (field by field, osu! ids only), the ladder, the duel
// pages, a duelist's profile slice and the Activity feed's results; and the folder being read, or not there at all.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { duelsBlock, duelCopy, liveCopy, duelMapIds } from './duels.mjs';
import { duelFile, DUEL_PROVISIONAL_RD as PROVISIONAL_RD } from '../../assets/js/core/model.js';
import { loadDuels } from './source.mjs';

const ON_SITE = new Set([1, 2, 3, 4]);
const known = id => ON_SITE.has(id);
const DISCORD = '209017408016318464';

const side = (osuId, points, before = 1500, after = before + (points >= 3 ? 12 : -12)) => ({
  osuId, name: `p${osuId}`, points, ratingBefore: before, ratingAfter: after, rdAfter: 180, discordId: DISCORD,
});
const score = (osuId, s, passed = true) => ({ osuId, score: s, acc: 98.123, combo: 500, misses: 1, passed, discordId: DISCORD });
const round = (n, winner, extra = {}) => ({
  n, beatmapId: 1000 + n, stars: 6.123, winner, void: null,
  scores: [score(1, winner === 1 ? 900000 : 800000), score(2, winner === 2 ? 900000 : 800000)], ...extra,
});
const duel = (id, extra = {}) => ({
  id, code: `AB${id}`, ranked: true, bestOf: 5, status: 'finished',
  startedAt: `2026-11-0${id}T20:00:00Z`, endedAt: `2026-11-0${id}T20:30:00Z`, matchId: 118000000 + id,
  stars: { min: 5.9, max: 6.9 }, wager: 50, winner: 1, threadId: DISCORD, channelId: DISCORD,
  players: [side(1, 3), side(2, 1)],
  rounds: [round(1, 1), round(2, 2), round(3, null, { void: 'Wrong map' }), round(4, 1), round(5, 1)],
  ...extra,
});

test('no Duels folder: nothing', () => {
  assert.deepEqual(duelsBlock(null, known), { file: null, pages: {}, profiles: new Map(), mapIds: [], events: [], summary: null });
});

test('a duel is copied field by field: osu! ids, never Discord ids or anything the bot adds', () => {
  const copy = duelCopy(duel(1, { secret: 'x' }), known);
  assert.deepEqual(Object.keys(copy).sort(), ['bestOf', 'code', 'end', 'id', 'mp', 'players', 'ranked', 'rounds', 'stars', 'start', 'status', 'wager', 'winner']);
  assert.deepEqual(copy.players[0], { u: 1, name: 'p1', pts: 3, before: 1500, after: 1512, rd: 180 });
  assert.deepEqual(copy.rounds[0].scores[0], { u: 1, score: 900000, acc: 98.12, combo: 500, miss: 1, pass: true });
  assert.equal(copy.start, Date.UTC(2026, 10, 1, 20) / 1000);
  assert.deepEqual(copy.stars, [5.9, 6.9]);
  // A void round has its reason and no winner, even if the bot named one.
  assert.deepEqual([copy.rounds[2].winner, copy.rounds[2].void], [null, 'Wrong map']);
  assert.ok(!JSON.stringify(copy).includes(DISCORD));
});

test('a round’s mod: the bot’s acronyms in capitals, and null for anything else', () => {
  const modsOf = (...extra) => duelCopy(duel(1, { rounds: [round(1, 1, ...extra)] }), known).rounds[0];
  assert.deepEqual(Object.keys(modsOf({ mods: 'HR' })), ['n', 'map', 'stars', 'mods', 'winner', 'void', 'scores']);
  const kept = ['NM', 'HD', 'HR', 'DT', 'HDHR', 'HDHRDTNF'];
  assert.deepEqual(kept.map(mods => modsOf({ mods }).mods), kept);
  // Missing (a wrong map, or a round from before the bot wrote it), and whatever isn't one to four acronyms.
  assert.equal(modsOf().mods, null);
  for (const mods of [null, '', 'hr', 'H', 'HDH', 'HDHRDTNFEZ', 'H1', ' HR', 'HR\n', 64, ['HR'], '<b>']) assert.equal(modsOf({ mods }).mods, null, JSON.stringify(mods));
});

test('cancelled duels, unknown statuses, restricted or untracked players and odd shapes are left out', () => {
  assert.equal(duelCopy(duel(1, { status: 'cancelled' }), known), null);
  assert.equal(duelCopy(duel(1, { status: 'weird' }), known), null);
  assert.equal(duelCopy(duel(1, { players: [side(1, 3), side(9, 1)] }), known), null); // 9: not on the site
  assert.equal(duelCopy(duel(1, { players: [side(1, 3)] }), known), null);
  assert.equal(duelCopy(duel(1, { players: [side(1, 3), side(1, 1)] }), known), null);
  assert.equal(duelCopy(duel(1, { id: '7' }), known), null);
  // A score by someone else in the lobby isn't the duel's.
  const crowded = duelCopy(duel(1, { rounds: [{ ...round(1, 1), scores: [score(1, 5), score(3, 9), score(2, 4)] }] }), known);
  assert.deepEqual(crowded.rounds[0].scores.map(s => s.u), [1, 2]);
});

test('unranked and abandoned duels carry no rating change; an abandoned one has no winner, ranked or not', () => {
  const unranked = duelCopy(duel(1, { ranked: false }), known);
  assert.equal(unranked.players[0].after, undefined);
  const abandoned = duelCopy(duel(1, { status: 'abandoned', winner: 1 }), known);
  assert.deepEqual([abandoned.ranked, abandoned.winner, abandoned.players[0].before], [true, null, undefined]);
});

test('a live duel keeps only its allow-listed fields', () => {
  const live = liveCopy({
    id: 9, code: 'ZZ', ranked: true, bestOf: 5, startedAt: '2026-11-03T21:00:00Z', matchId: 1, threadId: DISCORD,
    challengerDiscordId: DISCORD, lastEventId: 55, players: [{ osuId: 3, name: 'p3', points: 2, discordId: DISCORD }, { osuId: 4, name: 'p4', points: 1 }],
  }, known);
  assert.deepEqual(live, { id: 9, code: 'ZZ', ranked: true, bestOf: 5, start: Date.UTC(2026, 10, 3, 21) / 1000, mp: 1, players: [{ u: 3, name: 'p3', pts: 2 }, { u: 4, name: 'p4', pts: 1 }] });
  assert.equal(liveCopy({ id: 9, players: [{ osuId: 3 }, { osuId: 8 }] }, known), null);
});

test('the block: ladder, live, recent, pages, profiles, events and the summary', () => {
  const ratings = {
    1: { name: 'p1', r: 1620.4, rd: 80, vol: 0.06, lastAt: '2026-11-05T20:30:00Z', w: 6, l: 1, streak: 3, peak: 1650, discordId: DISCORD },
    2: { name: 'p2', r: 1480, rd: 95, w: 2, l: 5, streak: -2, peak: 1500 },
    3: { name: 'p3', r: 1700, rd: 200, w: 2, l: 0, streak: 2, peak: 1700 }, // provisional: shown after the rated ones
    4: { name: 'p4', r: 1500, rd: 350, w: 0, l: 0 }, // no ranked duel
    9: { name: 'restricted', r: 2000, rd: 50, w: 9, l: 0 },
  };
  const matches = [duel(1), duel(2, { winner: 2, players: [side(1, 1), side(2, 3)], status: 'forfeit' }), duel(3, { status: 'cancelled' }),
    duel(4, { status: 'abandoned', players: [side(1, 1), side(2, 1)] }), duel(5, { ranked: false, players: [side(1, 3), side(3, 0)] })];
  const block = duelsBlock({ ratings, matches, active: [{ id: 6, players: [{ osuId: 3, points: 1 }, { osuId: 4, points: 0 }], startedAt: '2026-11-06T20:00:00Z' }] }, known);

  assert.deepEqual(block.file.ladder.map(r => [r.u, r.rank, r.prov]), [[1, 1, false], [2, 2, false], [3, null, true]]);
  assert.deepEqual(block.file.ladder[0], { u: 1, name: 'p1', r: 1620, rd: 80, w: 6, l: 1, streak: 3, peak: 1650, last: Date.UTC(2026, 10, 5, 20, 30) / 1000, prov: false, rank: 1 });
  assert.ok(PROVISIONAL_RD > 95 && PROVISIONAL_RD <= 200);
  assert.deepEqual(block.file.live.map(d => d.id), [6]);
  assert.deepEqual(block.file.recent.map(d => d.id), [5, 4, 2, 1]); // newest first, the cancelled one gone
  assert.equal(block.file.total, 4);
  assert.deepEqual(Object.keys(block.file.maps).map(Number), [1001, 1002, 1003, 1004, 1005]);
  assert.deepEqual(Object.keys(block.pages), ['duels/0.json']);
  assert.deepEqual(Object.keys(block.pages['duels/0.json'].duels).map(Number), [1, 2, 4, 5]);
  assert.equal(duelFile(1234), 'duels/12.json');

  const p1 = block.profiles.get(1);
  assert.deepEqual(p1.rating, { r: 1620, rd: 80, prov: false, rank: 1, w: 6, l: 1, streak: 3, peak: 1650 });
  assert.deepEqual(p1.recent.map(d => [d.id, d.res, d.opp, d.s]), [[5, 'w', 3, [3, 0]], [4, 'x', 2, [1, 1]], [2, 'l', 2, [1, 3]], [1, 'w', 2, [3, 1]]]);
  assert.equal(p1.recent[2].ff, 1);
  assert.equal(p1.recent[3].d, 12);
  assert.equal(p1.recent[0].d, undefined); // unranked
  // Head to head: the abandoned duel counts for nobody; most-played opponent first.
  assert.deepEqual(p1.h2h, [[2, 1, 1], [3, 1, 0]]);
  assert.equal(block.profiles.get(3).rating.prov, true);
  assert.equal(block.profiles.has(9), false);

  // Ranked results only, newest first; a forfeit says so.
  assert.deepEqual(block.events, [
    { t: Date.UTC(2026, 10, 2, 20, 30) / 1000, k: 'duel', u: 2, v: 1, d: 2, sc: [3, 1], r: 12, ff: 1 },
    { t: Date.UTC(2026, 10, 1, 20, 30) / 1000, k: 'duel', u: 1, v: 2, d: 1, sc: [3, 1], r: 12 },
  ]);
  assert.deepEqual(block.summary, { live: 1, players: 3, total: 4, leader: 1 });
  assert.ok(!JSON.stringify([block.file, block.pages, [...block.profiles], block.events]).includes(DISCORD));
  assert.ok(!JSON.stringify(block.file).includes('restricted'));
});

test('the same duel in two month files counts once, as the later file has it', () => {
  const block = duelsBlock({ ratings: {}, matches: [duel(1, { code: 'OLD' }), duel(1, { code: 'NEW' })], active: [] }, known);
  assert.deepEqual(block.file.recent.map(d => d.code), ['NEW']);
});

test('the Duels folder: ratings, every month of matches, and only state.json\'s active list', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duels-'));
  try {
    assert.equal(loadDuels(root), null);
    fs.mkdirSync(path.join(root, 'Duels', 'matches'), { recursive: true });
    assert.deepEqual(loadDuels(root), { ratings: {}, matches: [], active: [] });
    const write = (file, value) => fs.writeFileSync(path.join(root, 'Duels', file), typeof value === 'string' ? value : JSON.stringify(value));
    write('ratings.json', { players: { 1: { r: 1500 } } });
    write('matches/2026-12.json', { duels: [duel(2)] });
    write('matches/2026-11.json', { duels: [duel(1)] });
    write('matches/notes.json', { duels: [duel(3)] });
    write('matches/2027-01.json', '{ not json');
    write('state.json', { channelId: DISCORD, challenges: [{ discordId: DISCORD }], active: [{ id: 5 }], nextId: 6 });
    const loaded = loadDuels(root);
    assert.deepEqual(loaded.ratings, { 1: { r: 1500 } });
    assert.deepEqual(loaded.matches.map(d => d.id), [1, 2]);
    assert.deepEqual(loaded.active, [{ id: 5 }]);
    assert.deepEqual(Object.keys(loaded), ['ratings', 'matches', 'active']);
    assert.deepEqual(duelMapIds(loaded), [1001, 1002, 1003, 1004, 1005, 1001, 1002, 1003, 1004, 1005]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the export: duels.json, the duel pages, profiles, meta, Activity and the maps it needs', async () => {
  const { build, neededMapIds } = await import('./build.mjs');
  const now = Date.UTC(2026, 10, 10) / 1000;
  const play = uid => ({
    beatmap_id: 500, user_id: uid, pp: 100, score: 1000000, maxcombo: 700, count300: 690, count100: 5, count50: 5,
    countmiss: 0, countkatu: 0, enabled_mods: 0, rank: 'S', date: '2026-11-01T00:00:00Z',
  });
  const player = (uid, extra = {}) => ({
    user_id: uid, username: `p${uid}`, country: 'PT', pp_raw: 5000, pp_rank: 1000, pp_country_rank: 10, accuracy: 98, level: 100,
    playcount: 1000, count_rank_ss: 1, count_rank_s: 2, count_rank_a: 3, profile_updated: '2026-11-01T00:00:00Z',
    TopConvertedScores: [play(uid)], TopUnrankedScores: [], RankedSpecificScores: [], PreRankScores: [], DanPasses: [], ...extra,
  });
  const bot = {
    players: [player(1), player(2), player(3, { restricted_since: '2026-11-02T00:00:00Z' })],
    ptCatch: [], ptCatchState: {}, banned: new Set(), weekly: { weeks: [], current: null },
    duels: {
      ratings: { 1: { name: 'p1', r: 1512, rd: 90, w: 1, l: 0, streak: 1, peak: 1512 }, 3: { name: 'p3', r: 1600, rd: 90, w: 1, l: 0 } },
      matches: [duel(1), duel(2, { players: [side(1, 3), side(3, 0)] })],
      active: [],
    },
  };
  const beatmaps = new Map([[1001, { beatmap_id: 1001, beatmapset_id: 10, artist: 'A', title: 'T', version: 'V', approved: 1, playmode: 2, difficultyrating: 6.1 }]]);
  assert.ok(neededMapIds(bot, 'PT').has(1005));
  const { files } = build({ bot, beatmaps, homeCountry: 'PT', now, state: {} });
  assert.deepEqual(files['duels.json'].recent.map(d => d.id), [1]); // duel 2 had a restricted player
  assert.deepEqual(files['duels.json'].ladder.map(r => r.u), [1]);
  assert.equal(files['duels.json'].maps[1001][1], 'T');
  assert.equal(files['duels.json'].maps[1002], null);
  assert.deepEqual(Object.keys(files['duels/0.json'].duels), ['1']);
  assert.equal(files['players/1-head.json'].duels.rating.r, 1512);
  assert.equal(files['players/1.json'].duels.recent.length, 1);
  assert.deepEqual(files['meta.json'].duels, { live: 0, players: 1, total: 1, leader: 1 });
  assert.ok(files['activity.json'].events.some(e => e.k === 'duel' && e.d === 1));

  const without = build({ bot: { ...bot, duels: null }, beatmaps, homeCountry: 'PT', now, state: {} }).files;
  assert.equal(without['duels.json'], undefined);
  assert.equal(without['meta.json'].duels, null);
});

test('before the bot has written any duels: an empty folder, empty files or junk all export, with nothing to show', async () => {
  const { build } = await import('./build.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duels-empty-'));
  const write = (file, text) => fs.writeFileSync(path.join(root, 'Duels', file), text);
  const states = [];
  try {
    fs.mkdirSync(path.join(root, 'Duels', 'matches'), { recursive: true });
    states.push(loadDuels(root)); // empty folder, empty matches/
    write('ratings.json', '');
    write('state.json', '');
    states.push(loadDuels(root)); // empty files
    write('ratings.json', '{}');
    write('state.json', '{"active":null}');
    write('matches/2026-11.json', '{"duels":null}');
    states.push(loadDuels(root));
    write('ratings.json', '{"players":[]}');
    write('matches/2026-11.json', '[]');
    write('matches/2026-12.json', '{"duels":[null, 5, {"id":1}]}');
    states.push(loadDuels(root));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  for (const loaded of states) {
    assert.deepEqual(loaded.ratings, {});
    assert.deepEqual(loaded.active, []);
    const block = duelsBlock(loaded, known);
    assert.deepEqual(block.file, { ladder: [], live: [], recent: [], total: 0, maps: {} });
    assert.deepEqual(block.pages, {});
    assert.deepEqual(block.summary, { live: 0, players: 0, total: 0, leader: null });
  }

  // The whole export, with no folder and with an empty one: other files are unchanged by it.
  const now = Date.UTC(2026, 10, 10) / 1000;
  const bot = duels => ({
    players: [{ user_id: 1, username: 'p1', country: 'PT', pp_raw: 1, pp_rank: 1, profile_updated: '2026-11-01T00:00:00Z',
      TopConvertedScores: [], TopUnrankedScores: [], RankedSpecificScores: [], PreRankScores: [], DanPasses: [] }],
    ptCatch: [], ptCatchState: {}, banned: new Set(), weekly: { weeks: [], current: null }, duels,
  });
  const none = build({ bot: bot(null), beatmaps: new Map(), homeCountry: 'PT', now, state: {} }).files;
  const empty = build({ bot: bot(states[0]), beatmaps: new Map(), homeCountry: 'PT', now, state: {} }).files;
  assert.equal(none['duels.json'], undefined);
  assert.deepEqual(empty['duels.json'].ladder, []);
  assert.equal(Object.keys(empty).some(f => f.startsWith('duels/')), false);
  assert.equal(empty['players/1-head.json'].duels, undefined);
  const others = files => Object.fromEntries(Object.entries(files).filter(([f]) => f !== 'duels.json' && f !== 'meta.json'));
  assert.deepEqual(others(empty), others(none));
});

// ---- Team duels and tournament matches (the bot's Docs/tournaments-contract.md §1 and §2) -------------------------

const member = (osuId, team, points) => ({
  osuId, name: `p${osuId}`, team, points, ratingBefore: null, ratingAfter: null, rdAfter: null, discordId: DISCORD,
});
// The scores are out of the players' order, and a spectator's is among them.
const teamRound = (n, winnerTeam, extra = {}) => ({
  n, beatmapId: 2000 + n, stars: 5.1, mods: 'NM', winner: null, winnerTeam, void: null,
  scores: [score(3, 700000), score(1, 800000), score(9, 999999), score(4, 600000), score(2, 500000)], ...extra,
});
const teamDuel = (id, extra = {}) => ({
  id, code: `TM${id}`, size: 2, ranked: false, bestOf: 5, status: 'finished',
  startedAt: `2026-12-0${id}T21:00:00Z`, endedAt: `2026-12-0${id}T21:34:00Z`, matchId: 118000100 + id,
  stars: { min: 4.8, max: 5.8 }, wager: 50, winner: null, winnerTeam: 0, threadId: DISCORD,
  teams: [{ name: null, points: 3 }, { name: null, points: 1 }],
  players: [member(1, 0, 3), member(2, 0, 3), member(3, 1, 1), member(4, 1, 1)],
  rounds: [teamRound(1, 0), teamRound(2, 1), teamRound(3, null, { void: 'Wrong mods' }), teamRound(4, 0), teamRound(5, 0)],
  ...extra,
});
const tournamentDuel = (id, extra = {}) => teamDuel(id, {
  wager: 0, bestOf: 11, winnerTeam: 1,
  tournament: { id: 3, match: 8, round: 'w2', name: ' Taça de Inverno 2v2 ', organiser: DISCORD },
  teams: [{ name: 'Prato Cheio', points: 2 }, { name: 'Fruta da Época', points: 4 }],
  roll: { winnerTeam: 1, rolls: [41, 87] },
  bans: [{ team: 0, slot: 'DT2', beatmapId: 2397952 }, { team: 1, slot: 'NM4', beatmapId: 3920486 }],
  rounds: [teamRound(1, 1, { slot: 'HR1', pickedBy: 1, mods: 'HR' }), teamRound(2, 0, { slot: 'FM1', pickedBy: 0, mods: 'FM' }),
    teamRound(3, 1, { slot: 'TB', pickedBy: null })],
  ...extra,
});
// A tournament's 1v1 match: no `size`, a `winner`, and the team fields as well.
const tournament1v1 = (id, extra = {}) => duel(id, {
  ranked: false, wager: 0, winnerTeam: 0, tournament: { id: 3, match: 2, round: 'gf', name: 'Taça de Inverno' },
  teams: [{ name: 'p1', points: 3 }, { name: 'p2', points: 1 }],
  players: [member(1, 0, 3), member(2, 1, 1)],
  rounds: [round(1, 1, { winnerTeam: 0, slot: 'NM1', pickedBy: 0, mods: 'NM' }), round(2, 2, { winnerTeam: 1, slot: 'HD1', pickedBy: 1, mods: 'HD' })],
  ...extra,
});
const DUEL_KEYS = ['id', 'code', 'ranked', 'bestOf', 'status', 'start', 'end', 'mp', 'stars', 'wager', 'winner', 'players', 'rounds'];
const ROUND_KEYS = ['n', 'map', 'stars', 'mods', 'winner', 'void', 'scores'];

test('a plain 1v1 is written byte for byte as it was before there were teams', () => {
  const plain = duel(1, { rounds: [round(1, 1, { mods: 'HR' }), round(3, null, { void: 'Wrong map' })] });
  const before = '{"id":1,"code":"AB1","ranked":true,"bestOf":5,"status":"finished","start":1793563200,"end":1793565000,"mp":118000001,' +
    '"stars":[5.9,6.9],"wager":50,"winner":1,"players":[{"u":1,"name":"p1","pts":3,"before":1500,"after":1512,"rd":180},' +
    '{"u":2,"name":"p2","pts":1,"before":1500,"after":1488,"rd":180}],"rounds":[{"n":1,"map":1001,"stars":6.12,"mods":"HR","winner":1,' +
    '"void":null,"scores":[{"u":1,"score":900000,"acc":98.12,"combo":500,"miss":1,"pass":true},{"u":2,"score":800000,"acc":98.12,' +
    '"combo":500,"miss":1,"pass":true}]},{"n":3,"map":1003,"stars":6.12,"mods":null,"winner":null,"void":"Wrong map","scores":[{"u":1,' +
    '"score":800000,"acc":98.12,"combo":500,"miss":1,"pass":true},{"u":2,"score":800000,"acc":98.12,"combo":500,"miss":1,"pass":true}]}]}';
  assert.equal(JSON.stringify(duelCopy(plain, known)), before);
  // Without a `size` of 2 or 3 or a `tournament`, team fields the bot might add change nothing; nor does a size of 1.
  const dressed = { ...plain, size: 1, tournament: null, winnerTeam: 0, teams: [{ name: 'A', points: 3 }, { name: 'B', points: 1 }], roll: null, bans: null,
    players: plain.players.map((p, team) => ({ ...p, team })), rounds: plain.rounds.map(r => ({ ...r, winnerTeam: 0, slot: 'NM1', pickedBy: 0 })) };
  assert.equal(JSON.stringify(duelCopy(dressed, known)), before);
  const live = { id: 9, code: 'ZZ', ranked: true, bestOf: 5, startedAt: '2026-11-03T21:00:00Z', matchId: 1, players: [{ osuId: 3, name: 'p3', points: 2 }, { osuId: 4, name: 'p4', points: 1 }] };
  const liveBefore = '{"id":9,"code":"ZZ","ranked":true,"bestOf":5,"start":1793739600,"mp":1,"players":[{"u":3,"name":"p3","pts":2},{"u":4,"name":"p4","pts":1}]}';
  assert.equal(JSON.stringify(liveCopy(live, known)), liveBefore);
  assert.equal(JSON.stringify(liveCopy({ ...live, size: 1, tournament: null, teams: [], players: live.players.map((p, team) => ({ ...p, team })) }, known)), liveBefore);
  // Best of 11 is a format now; anything else still isn't.
  assert.deepEqual([11, 13, 2].map(bestOf => duelCopy(duel(1, { bestOf }), known).bestOf), [11, null, null]);
});

test('a 2v2 duel: its teams, every player, the winning team, and each round’s scores in the players’ order', () => {
  const copy = duelCopy(teamDuel(1, { secret: 'x' }), known);
  assert.deepEqual(Object.keys(copy), [...DUEL_KEYS, 'size', 'teams', 'won']);
  assert.deepEqual([copy.size, copy.ranked, copy.winner, copy.won, copy.wager, copy.bestOf], [2, false, null, 0, 50, 5]);
  assert.deepEqual(copy.teams, [{ name: null, pts: 3 }, { name: null, pts: 1 }]);
  assert.deepEqual(copy.players, [{ u: 1, name: 'p1', pts: 3, team: 0 }, { u: 2, name: 'p2', pts: 3, team: 0 }, { u: 3, name: 'p3', pts: 1, team: 1 }, { u: 4, name: 'p4', pts: 1, team: 1 }]);
  assert.deepEqual(Object.keys(copy.rounds[0]), [...ROUND_KEYS, 'won']);
  // No round has a winning player; a void round has no winning team either, even if the bot named one.
  assert.deepEqual(copy.rounds.map(r => [r.winner, r.won, r.void]), [[null, 0, null], [null, 1, null], [null, null, 'Wrong mods'], [null, 0, null], [null, 0, null]]);
  assert.equal(duelCopy(teamDuel(1, { rounds: [teamRound(1, 1, { void: 'Wrong mods' })] }), known).rounds[0].won, null);
  assert.deepEqual(copy.rounds[0].scores.map(s => [s.u, s.score]), [[1, 800000], [2, 500000], [3, 700000], [4, 600000]]);
  assert.deepEqual(copy.rounds[0].scores[0], { u: 1, score: 800000, acc: 98.12, combo: 500, miss: 1, pass: true });
  // A player with no score in a round isn't listed there; one with two keeps the first.
  const sparse = duelCopy(teamDuel(1, { rounds: [teamRound(1, 0, { scores: [score(4, 1), score(2, 2), score(4, 3)] })] }), known);
  assert.deepEqual(sparse.rounds[0].scores.map(s => [s.u, s.score]), [[2, 2], [4, 1]]);
  assert.ok(!JSON.stringify(copy).includes(DISCORD));

  // Team 0's players come first, each team in the bot's order, whatever order the bot listed them in.
  const mixed = duelCopy(teamDuel(1, { players: [member(4, 1, 1), member(2, 0, 3), member(3, 1, 1), member(1, 0, 3)] }), known);
  assert.deepEqual(mixed.players.map(p => [p.u, p.team]), [[2, 0], [1, 0], [4, 1], [3, 1]]);
  // Never ranked and never with a rating change, whatever the record says; the winning team is 0, 1 or null.
  const odd = duelCopy(teamDuel(1, { ranked: true, winner: 1, winnerTeam: 2, players: [{ ...member(1, 0, 3), ratingBefore: 1500, ratingAfter: 1512 }, member(2, 0, 3), member(3, 1, 1), member(4, 1, 1)] }), known);
  assert.deepEqual([odd.ranked, odd.winner, odd.won, Object.keys(odd.players[0])], [false, null, null, ['u', 'name', 'pts', 'team']]);
  // Abandoned: nobody won. A forfeit can have no rounds.
  assert.deepEqual([duelCopy(teamDuel(1, { status: 'abandoned' }), known).won, duelCopy(teamDuel(1, { status: 'forfeit', rounds: [], winnerTeam: 1 }), known).won], [null, 1]);
  // 3v3.
  const six = id => id >= 1 && id <= 6;
  const big = duelCopy(teamDuel(1, { size: 3, players: [member(1, 0, 3), member(2, 0, 3), member(5, 0, 3), member(3, 1, 1), member(4, 1, 1), member(6, 1, 1)] }), six);
  assert.deepEqual([big.size, big.players.map(p => p.u)], [3, [1, 2, 5, 3, 4, 6]]);
});

test('a tournament 2v2: the tournament’s tag, the teams’ names, the roll, the bans, and each round’s slot and who picked it', () => {
  const copy = duelCopy(tournamentDuel(2), known);
  assert.deepEqual(Object.keys(copy), [...DUEL_KEYS, 'size', 'teams', 'won', 'tn', 'roll', 'bans']);
  assert.deepEqual(copy.tn, { id: 3, match: 8, round: 'w2', name: 'Taça de Inverno 2v2' });
  assert.deepEqual(copy.teams, [{ name: 'Prato Cheio', pts: 2 }, { name: 'Fruta da Época', pts: 4 }]);
  assert.deepEqual([copy.size, copy.won, copy.winner, copy.wager, copy.bestOf, copy.ranked], [2, 1, null, null, 11, false]);
  assert.deepEqual(copy.roll, { won: 1, rolls: [41, 87] });
  assert.deepEqual(copy.bans, [{ team: 0, slot: 'DT2', map: 2397952 }, { team: 1, slot: 'NM4', map: 3920486 }]);
  assert.deepEqual(Object.keys(copy.rounds[0]), [...ROUND_KEYS, 'won', 'slot', 'pick']);
  assert.deepEqual(copy.rounds.map(r => [r.slot, r.pick, r.mods, r.won, r.winner]), [['HR1', 1, 'HR', 1, null], ['FM1', 0, 'FM', 0, null], ['TB', null, 'NM', 1, null]]);
  assert.ok(!JSON.stringify(copy).includes(DISCORD));

  // A match on rolled maps has no roll, bans, slots or picks.
  const rolled = duelCopy(tournamentDuel(2, { roll: null, bans: undefined, rounds: [teamRound(1, 1)] }), known);
  assert.deepEqual([rolled.roll, rolled.bans, rolled.rounds[0].slot, rolled.rounds[0].pick], [null, [], null, null]);
  // What doesn't fit: a roll that isn't two whole numbers from 0 to 100, a ban without a team, a pool slot and a map, a
  // slot or a round key that isn't one, a long name.
  for (const rolls of [[41], [41, 87, 3], [41, 101], [-1, 87], [41.5, 87], ['41', 87], null, '41-87']) assert.equal(duelCopy(tournamentDuel(2, { roll: { winnerTeam: 1, rolls } }), known).roll, null, JSON.stringify(rolls));
  assert.deepEqual(duelCopy(tournamentDuel(2, { roll: { winnerTeam: 2, rolls: [0, 100] } }), known).roll, { won: null, rolls: [0, 100] });
  const bans = [{ team: 2, slot: 'NM1', beatmapId: 5 }, { team: 0, slot: 'NM0', beatmapId: 5 }, { team: 0, slot: 'nm1', beatmapId: 5 }, { team: 0, slot: 'TB1', beatmapId: 5 },
    { team: 0, slot: 'NM1', beatmapId: '5' }, null, 7, { team: 1, slot: 'TB', beatmapId: 6, by: DISCORD }, { team: 0, slot: 'FM9', beatmapId: 5 }];
  assert.deepEqual(duelCopy(tournamentDuel(2, { bans }), known).bans, [{ team: 1, slot: 'TB', map: 6 }, { team: 0, slot: 'FM9', map: 5 }]);
  const slots = ['NM1', 'HD2', 'HR3', 'DT4', 'FM5', 'TB', 'EZ1', 'NM10', 'NM', 'TB\n', ' NM1', 3, null];
  assert.deepEqual(duelCopy(tournamentDuel(2, { rounds: slots.map((slot, i) => teamRound(i + 1, 0, { slot, pickedBy: i })) }), known).rounds.map(r => [r.slot, r.pick]),
    [['NM1', 0], ['HD2', 1], ['HR3', null], ['DT4', null], ['FM5', null], ['TB', null], [null, null], [null, null], [null, null], [null, null], [null, null], [null, null], [null, null]]);
  const tagged = tournament => duelCopy(tournamentDuel(2, { tournament }), known)?.tn;
  assert.deepEqual(['w1', 'l2', 'gf', '12345678', '123456789', 'W1', 'w-1', '', 'w1\n', 4, null].map(round => tagged({ id: 3, match: 8, round, name: 'x' }).round),
    ['w1', 'l2', 'gf', '12345678', null, null, null, null, null, null, null]);
  assert.deepEqual(tagged({ id: 3, match: 8, name: `  ${'n'.repeat(70)}  ` }), { id: 3, match: 8, round: null, name: 'n'.repeat(60) });
  assert.deepEqual(tagged({ id: 3, match: 8, name: 7 }), { id: 3, match: 8, round: null, name: null });
  // A tournament tag without the site's two numbers isn't one: the duel is left out.
  for (const tournament of [{}, { id: 3 }, { id: 0, match: 8 }, { id: '3', match: 8 }, { id: 3, match: 8.5 }, 'x', 3, true, []]) assert.equal(tagged(tournament), undefined, JSON.stringify(tournament));
});

test('a tournament 1v1: one a side, with the winner as well as the winning team', () => {
  const copy = duelCopy(tournament1v1(3), known);
  assert.deepEqual(Object.keys(copy), [...DUEL_KEYS, 'size', 'teams', 'won', 'tn', 'roll', 'bans']);
  assert.deepEqual([copy.size, copy.winner, copy.won, copy.ranked, copy.wager], [1, 1, 0, false, null]);
  assert.deepEqual(copy.tn, { id: 3, match: 2, round: 'gf', name: 'Taça de Inverno' });
  assert.deepEqual(copy.players, [{ u: 1, name: 'p1', pts: 3, team: 0 }, { u: 2, name: 'p2', pts: 1, team: 1 }]);
  assert.deepEqual(copy.teams, [{ name: 'p1', pts: 3 }, { name: 'p2', pts: 1 }]);
  assert.deepEqual([copy.roll, copy.bans], [null, []]);
  assert.deepEqual(Object.keys(copy.rounds[0]), [...ROUND_KEYS, 'won', 'slot', 'pick']);
  assert.deepEqual(copy.rounds.map(r => [r.winner, r.won, r.slot, r.pick, r.scores.map(s => s.u)]), [[1, 0, 'NM1', 0, [1, 2]], [2, 1, 'HD1', 1, [1, 2]]]);
  // Its two players are a team each; a ranked one (the bot plays none) keeps no rating change.
  assert.equal(duelCopy(tournament1v1(3, { players: [member(1, 0, 3), member(2, 0, 1)] }), known), null);
  assert.equal(duelCopy(tournament1v1(3, { players: [side(1, 3), side(2, 1)] }), known), null);
  const ranked = duelCopy(tournament1v1(3, { ranked: true, players: [{ ...side(1, 3), team: 0 }, { ...side(2, 1), team: 1 }] }), known);
  assert.deepEqual([ranked.ranked, Object.keys(ranked.players[0])], [true, ['u', 'name', 'pts', 'team']]);
});

test('a team duel with a player the site doesn’t show, or with team fields that don’t add up, is left out whole', () => {
  const left = extra => duelCopy(teamDuel(1, extra), known);
  assert.ok(left({}));
  assert.equal(left({ players: [member(1, 0, 3), member(2, 0, 3), member(3, 1, 1), member(9, 1, 1)] }), null); // 9: not on the site
  assert.equal(liveCopy(teamDuel(1, { players: [member(1, 0, 3), member(9, 0, 3), member(3, 1, 1), member(4, 1, 1)] }), known), null);
  // Team numbers that aren't 0 or 1, or a team with too many players.
  for (const team of [2, -1, '0', null, undefined, 0.5, true]) assert.equal(left({ players: [member(1, 0, 3), member(2, 0, 3), member(3, 1, 1), member(4, team, 1)] }), null, String(team));
  assert.equal(left({ players: [member(1, 0, 3), member(2, 0, 3), member(3, 0, 3), member(4, 1, 1)] }), null);
  assert.equal(left({ players: [member(1, 1, 3), member(2, 1, 3), member(3, 1, 3), member(4, 1, 1)] }), null);
  // A player twice.
  assert.equal(left({ players: [member(1, 0, 3), member(2, 0, 3), member(3, 1, 1), member(1, 1, 1)] }), null);
  assert.equal(left({ players: [member(1, 0, 3), member(1, 0, 3), member(3, 1, 1), member(4, 1, 1)] }), null);
  // The wrong number of players for the size.
  assert.equal(left({ players: [member(1, 0, 3), member(3, 1, 1)] }), null);
  assert.equal(left({ players: [member(1, 0, 3), member(2, 0, 3), member(3, 1, 1)] }), null);
  assert.equal(left({ size: 3 }), null);
  assert.equal(left({ players: 'p1, p2' }), null);
  // A size that isn't 1, 2 or 3, also on what would otherwise be a 1v1.
  for (const size of [0, 4, '2', 2.5, true, []]) assert.equal(left({ size }), null, JSON.stringify(size));
  assert.equal(duelCopy(duel(1, { size: 4 }), known), null);
  assert.equal(duelCopy(duel(1, { size: 2 }), known), null);
  // Not two teams.
  for (const teams of [undefined, null, [], [{ name: null, points: 3 }], [{}, {}, {}], { 0: {}, 1: {} }]) assert.equal(left({ teams }), null, JSON.stringify(teams));
  assert.deepEqual(left({ teams: [null, { name: ` ${'t'.repeat(50)} `, points: -1 }] }).teams, [{ name: null, pts: 0 }, { name: 't'.repeat(40), pts: 0 }]);
});

test('a live team duel or tournament match has its size, teams, each player’s team, and the tournament’s tag', () => {
  const live = { ...teamDuel(7), lastEventId: 55, challengerDiscordId: DISCORD, teams: [{ name: null, points: 1 }, { name: null, points: 0 }] };
  delete live.endedAt;
  assert.deepEqual(liveCopy(live, known), {
    id: 7, code: 'TM7', ranked: false, bestOf: 5, start: Date.UTC(2026, 11, 7, 21) / 1000, mp: 118000107,
    players: [{ u: 1, name: 'p1', pts: 3, team: 0 }, { u: 2, name: 'p2', pts: 3, team: 0 }, { u: 3, name: 'p3', pts: 1, team: 1 }, { u: 4, name: 'p4', pts: 1, team: 1 }],
    size: 2, teams: [{ name: null, pts: 1 }, { name: null, pts: 0 }],
  });
  assert.deepEqual(Object.keys(liveCopy(live, known)), ['id', 'code', 'ranked', 'bestOf', 'start', 'mp', 'players', 'size', 'teams']);
  const match = liveCopy(tournamentDuel(8), known);
  assert.deepEqual(Object.keys(match), ['id', 'code', 'ranked', 'bestOf', 'start', 'mp', 'players', 'size', 'teams', 'tn']);
  assert.deepEqual([match.tn, match.teams[1], match.bestOf], [{ id: 3, match: 8, round: 'w2', name: 'Taça de Inverno 2v2' }, { name: 'Fruta da Época', pts: 4 }, 11]);
  const single = liveCopy(tournament1v1(3), known);
  assert.deepEqual([single.size, single.players, single.tn.match], [1, [{ u: 1, name: 'p1', pts: 3, team: 0 }, { u: 2, name: 'p2', pts: 1, team: 1 }], 2]);
  assert.ok(!JSON.stringify([liveCopy(live, known), match, single]).includes(DISCORD));
  // Left out like a finished one: a bad size, team or tournament tag, a player twice, not two teams.
  assert.equal(liveCopy({ ...live, size: 4 }, known), null);
  assert.equal(liveCopy({ ...live, teams: [] }, known), null);
  assert.equal(liveCopy({ ...live, tournament: { id: 3 } }, known), null);
  assert.equal(liveCopy({ ...live, players: [member(1, 0, 0), member(2, 0, 0), member(3, 1, 0), member(3, 1, 0)] }, known), null);
});

test('team duels and tournament matches are on the lists, the pages and their players’ profiles; the ladder, head-to-head and Activity stay 1v1', () => {
  const ratings = { 1: { name: 'p1', r: 1620, rd: 80, w: 1, l: 0, streak: 1, peak: 1620 }, 2: { name: 'p2', r: 1480, rd: 95, w: 0, l: 1, streak: -1, peak: 1500 } };
  // Newest first: 6 (a 3v3 the site can't show), 5 (2v2, abandoned), 4 (tournament 2v2), 3 (tournament 1v1), 2 (2v2, a
  // forfeit that the bot wrongly calls ranked), 1 (a ranked 1v1).
  const matches = [
    duel(1, { startedAt: '2026-12-01T20:00:00Z', endedAt: '2026-12-01T20:30:00Z' }),
    teamDuel(2, { status: 'forfeit', ranked: true, winnerTeam: 1, teams: [{ name: null, points: 0 }, { name: null, points: 3 }] }),
    tournament1v1(3, { startedAt: '2026-12-03T20:00:00Z', endedAt: '2026-12-03T20:30:00Z' }),
    tournamentDuel(4),
    teamDuel(5, { status: 'abandoned', players: [member(3, 0, 1), member(1, 0, 1), member(4, 1, 1), member(2, 1, 1)] }),
    teamDuel(6, { size: 3, players: [member(1, 0, 3), member(2, 0, 3), member(3, 0, 3), member(4, 1, 1), member(8, 1, 1), member(9, 1, 1)] }),
  ];
  const block = duelsBlock({ ratings, matches, active: [teamDuel(7), duel(8)] }, known);

  assert.deepEqual(block.file.recent.map(d => [d.id, d.size ?? null]), [[5, 2], [4, 2], [3, 1], [2, 2], [1, null]]);
  assert.equal(block.file.total, 5);
  assert.deepEqual(Object.keys(block.pages['duels/0.json'].duels).map(Number), [1, 2, 3, 4, 5]);
  assert.deepEqual(block.pages['duels/0.json'].duels[4].tn.id, 3);
  assert.deepEqual(block.file.live.map(d => [d.id, d.size ?? null]), [[7, 2], [8, null]]);
  // The ladder is ratings.json's, as before: team duels put nobody on it.
  assert.deepEqual(block.file.ladder.map(r => r.u), [1, 2]);
  assert.deepEqual(block.summary, { live: 2, players: 2, total: 5, leader: 1 });
  // The maps a tournament match's teams banned are named beside the ones played.
  const maps = [1001, 1002, 1003, 1004, 1005, 2001, 2002, 2003, 2004, 2005, 2397952, 3920486];
  assert.deepEqual(Object.keys(block.file.maps).map(Number), maps);
  assert.deepEqual(Object.keys(block.pages['duels/0.json'].maps).map(Number), maps);
  assert.deepEqual([...block.mapIds].sort((a, b) => a - b), maps);
  assert.deepEqual(duelMapIds({ matches: [tournamentDuel(4), null, { bans: 5 }, { bans: [null, { beatmapId: '7' }, { beatmapId: 8 }] }] }), [2001, 2002, 2003, 2397952, 3920486, 8]);

  // Player 1's list: every duel they were in, from their side. A team duel's row has the size, the team-mates and
  // the other team (`opp` is its first player), and the teams' points; a tournament match's has the tournament's id.
  const p1 = block.profiles.get(1);
  assert.deepEqual(p1.recent, [
    { id: 5, t: Date.UTC(2026, 11, 5, 21, 34) / 1000, opp: 4, s: [3, 1], res: 'x', ranked: false, size: 2, mates: [3], opps: [4, 2] },
    { id: 4, t: Date.UTC(2026, 11, 4, 21, 34) / 1000, opp: 3, s: [2, 4], res: 'l', ranked: false, size: 2, mates: [2], opps: [3, 4], tn: 3 },
    { id: 3, t: Date.UTC(2026, 11, 3, 20, 30) / 1000, opp: 2, s: [3, 1], res: 'w', ranked: false, tn: 3 },
    { id: 2, t: Date.UTC(2026, 11, 2, 21, 34) / 1000, opp: 3, s: [0, 3], res: 'l', ranked: false, ff: 1, size: 2, mates: [2], opps: [3, 4] },
    { id: 1, t: Date.UTC(2026, 11, 1, 20, 30) / 1000, opp: 2, s: [3, 1], res: 'w', ranked: true, d: 12 },
  ]);
  assert.deepEqual(Object.keys(p1.recent[3]), ['id', 't', 'opp', 's', 'res', 'ranked', 'ff', 'size', 'mates', 'opps']);
  assert.deepEqual(Object.keys(p1.recent[1]), ['id', 't', 'opp', 's', 'res', 'ranked', 'size', 'mates', 'opps', 'tn']);
  // Head to head: the two 1v1s (the tournament one counts, as an unranked 1v1 does); no team duel, won or lost.
  assert.deepEqual(p1.h2h, [[2, 2, 0]]);
  assert.deepEqual(p1.rating, { r: 1620, rd: 80, prov: false, rank: 1, w: 1, l: 0, streak: 1, peak: 1620 });
  // A player with team duels only has a list, no rating and no head-to-head.
  const p3 = block.profiles.get(3);
  assert.deepEqual([p3.rating, p3.h2h, p3.recent.map(d => [d.id, d.res, d.opp, d.mates, d.opps])],
    [null, [], [[5, 'x', 4, [1], [4, 2]], [4, 'w', 1, [4], [1, 2]], [2, 'w', 1, [4], [1, 2]]]]);
  assert.deepEqual(block.profiles.get(2).h2h, [[1, 0, 2]]);
  assert.equal(block.profiles.has(9), false);

  // Activity: the ranked 1v1 only.
  assert.deepEqual(block.events, [{ t: Date.UTC(2026, 11, 1, 20, 30) / 1000, k: 'duel', u: 1, v: 2, d: 1, sc: [3, 1], r: 12 }]);
  assert.ok(!JSON.stringify([block.file, block.pages, [...block.profiles], block.events]).includes(DISCORD));

  // A profile's list stops at PROFILE_DUELS with team duels as with any other.
  const many = duelsBlock({ ratings: {}, matches: Array.from({ length: 25 }, (_, i) => teamDuel(100 + i, { startedAt: null, endedAt: null })), active: [] }, known);
  assert.deepEqual([many.file.total, many.profiles.get(4).recent.length, many.profiles.get(4).recent[0].id, many.profiles.get(4).h2h], [25, 20, 124, []]);
});

test('the export with team duels: the files, the profiles, the banned maps’ titles, and nothing in Activity', async () => {
  const { build, neededMapIds } = await import('./build.mjs');
  const now = Date.UTC(2026, 11, 10) / 1000;
  const player = uid => ({
    user_id: uid, username: `p${uid}`, country: 'PT', pp_raw: 5000, pp_rank: 1000, pp_country_rank: 10, accuracy: 98, level: 100,
    playcount: 1000, count_rank_ss: 1, count_rank_s: 2, count_rank_a: 3, profile_updated: '2026-11-01T00:00:00Z',
    TopConvertedScores: [], TopUnrankedScores: [], RankedSpecificScores: [], PreRankScores: [], DanPasses: [],
  });
  const bot = {
    players: [1, 2, 3, 4].map(player), ptCatch: [], ptCatchState: {}, banned: new Set(), weekly: { weeks: [], current: null },
    duels: { ratings: {}, matches: [teamDuel(1), tournamentDuel(4)], active: [teamDuel(7)] },
  };
  const map = (beatmap_id, title) => ({ beatmap_id, beatmapset_id: 10, artist: 'A', title, version: 'V', approved: 1, playmode: 2, difficultyrating: 6.1 });
  const beatmaps = new Map([[2001, map(2001, 'Played')], [2397952, map(2397952, 'Banned')]]);
  assert.ok(neededMapIds(bot, 'PT').has(2005) && neededMapIds(bot, 'PT').has(3920486));
  const { files } = build({ bot, beatmaps, homeCountry: 'PT', now, state: {} });
  assert.deepEqual(files['duels.json'].recent.map(d => [d.id, d.size]), [[4, 2], [1, 2]]);
  assert.deepEqual(files['duels.json'].live.map(d => [d.id, d.size]), [[7, 2]]);
  assert.deepEqual(Object.keys(files['duels/0.json'].duels), ['1', '4']);
  assert.deepEqual([files['duels.json'].maps[2001][1], files['duels.json'].maps[2397952][1], files['duels.json'].maps[3920486]], ['Played', 'Banned', null]);
  assert.equal(files['duels/0.json'].maps[2397952][1], 'Banned');
  for (const id of [1, 2, 3, 4]) {
    assert.deepEqual(files[`players/${id}.json`].duels.recent.map(d => d.id), [4, 1]);
    assert.deepEqual(files[`players/${id}-head.json`].duels, { rating: null, recent: files[`players/${id}.json`].duels.recent, h2h: [] });
  }
  assert.deepEqual(files['meta.json'].duels, { live: 1, players: 0, total: 2, leader: null });
  assert.equal(files['activity.json'].events.some(e => e.k === 'duel'), false);
});
