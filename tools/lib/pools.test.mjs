// pools.json (tools/lib/pools.mjs): the tournament maps and pools from the bot's Hill/tournament-maps.json. The engine's
// PoolsTests.cs has the same cases with the same data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { poolsBlock, MIN_POOL } from './pools.mjs';
import { loadTournamentMaps } from './source.mjs';

// A beatmap as the bot's cache holds one. Maps 1 to 29 have a title; map 30 is cached without one.
const beatmap = (id, extra = {}) => ({
  beatmap_id: id, beatmapset_id: 1000 + id, artist: `Artist ${id}`, title: `Title ${id}`, version: `Diff ${id}`, creator: `mapper${id}`,
  bpm: 170 + id, hit_length: 100 + id, ...extra,
});
const CACHE = new Map([...Array.from({ length: 29 }, (_, i) => [i + 1, beatmap(i + 1)]), [30, beatmap(30, { title: 'Unknown' })]]);
const hasTitle = raw => raw && raw.title && raw.title !== 'Unknown';
const metaOf = id => (hasTitle(CACHE.get(id)) ? CACHE.get(id) : null);
const PLAYERS = new Map([[1, 7], [11, 2]]);
const block = (data, extra = {}) => poolsBlock({ data, metaOf, banned: new Set(), playersOn: id => PLAYERS.get(id) ?? 0, ...extra });

const map = (osuId, extra = {}) => ({ osuId, setId: 500 + osuId, sr: 5, ruleset: 2, tournaments: 1, games: 4, topMods: [], ...extra });
const entry = (osuId, mods = { NM: 2 }, extra = {}) => ({
  osuId, setId: 500 + osuId, sr: 4.5, games: Object.values(mods).reduce((sum, n) => sum + n, 0), mods, ...extra,
});
const pool = (name, maps, extra = {}) => ({ name, status: 4, maps, ...extra });

test('pools.json: the stamp, a tuple per map, the tournaments and the banned list', () => {
  const data = {
    refreshed: '2026-11-01T04:11:00.3521265Z',
    maps: [
      { osuId: 2, setId: 502, sr: 6.105, ruleset: 2, tournaments: 0, games: 3, topMods: [{ mod: 'DT', percentage: 100 }] },
      { osuId: 1, setId: 501, sr: 5.444, srHR: 6.186, srDT: 7.5, ruleset: 2, tournaments: 3, games: 20, topMods: [{ mod: 'HR', percentage: 94.6 }, { mod: 'NM', percentage: 5.4 }] },
    ],
    convertPools: {
      84: pool('Canada Catch Cup 3', [entry(11, { NM: 3 }), entry(12, { HD: 3 }), entry(13, { DT: 8 }), entry(14, { HR: 1, DT: 1 }), entry(15, { EZ: 2, NM: 1 })]),
    },
  };
  const file = block(data, { banned: new Set([456, 123]) });
  assert.deepEqual(Object.keys(file), ['stamp', 'maps', 'tournaments', 'banned']);
  assert.equal(file.stamp, Date.UTC(2026, 10, 1, 4, 11) / 1000);
  // [id, set, artist, title, version, mapper, stars, starsHR, starsDT, bpm, length, tournaments, games, [nm, hd, hr, dt], convert, players]
  assert.deepEqual(file.maps[0], [1, 1001, 'Artist 1', 'Title 1', 'Diff 1', 'mapper1', 5.44, 6.19, 7.5, 171, 101, 3, 20, [5, 0, 95, 0], 0, 7]);
  assert.deepEqual(file.maps[1], [2, 1002, 'Artist 2', 'Title 2', 'Diff 2', 'mapper2', 6.11, null, null, 172, 102, 0, 3, [0, 0, 0, 100], 0, 0]);
  // A map only a pool names: one tournament, its games there, each mod's share of them; a convert, as convertPools' are.
  assert.deepEqual(file.maps[2], [11, 1011, 'Artist 11', 'Title 11', 'Diff 11', 'mapper11', 4.5, null, null, 181, 111, 1, 3, [100, 0, 0, 0], 1, 2]);
  assert.deepEqual(file.maps.map(m => m[0]), [1, 2, 11, 12, 13, 14, 15]);
  assert.deepEqual(file.tournaments, [[84, 'Canada Catch Cup 3', [[11, 'NM'], [12, 'HD'], [13, 'DT'], [14, 'HR'], [15, 'FM']]]]);
  assert.deepEqual(file.banned, [123, 456]);
  assert.equal(JSON.stringify(file),
    '{"stamp":1793506260,"maps":[[1,1001,"Artist 1","Title 1","Diff 1","mapper1",5.44,6.19,7.5,171,101,3,20,[5,0,95,0],0,7],' +
    '[2,1002,"Artist 2","Title 2","Diff 2","mapper2",6.11,null,null,172,102,0,3,[0,0,0,100],0,0],' +
    '[11,1011,"Artist 11","Title 11","Diff 11","mapper11",4.5,null,null,181,111,1,3,[100,0,0,0],1,2],' +
    '[12,1012,"Artist 12","Title 12","Diff 12","mapper12",4.5,null,null,182,112,1,3,[0,100,0,0],1,0],' +
    '[13,1013,"Artist 13","Title 13","Diff 13","mapper13",4.5,null,null,183,113,1,8,[0,0,0,100],1,0],' +
    '[14,1014,"Artist 14","Title 14","Diff 14","mapper14",4.5,null,null,184,114,1,2,[0,0,50,50],1,0],' +
    '[15,1015,"Artist 15","Title 15","Diff 15","mapper15",4.5,null,null,185,115,1,3,[33,0,0,0],1,0]],' +
    '"tournaments":[[84,"Canada Catch Cup 3",[[11,"NM"],[12,"HD"],[13,"DT"],[14,"HR"],[15,"FM"]]]],"banned":[123,456]}');
});

test('no tournament maps: no file; a file with nothing in it is an empty one', () => {
  for (const data of [null, undefined, [], 'maps', 7]) assert.equal(block(data), null);
  assert.deepEqual(block({}), { stamp: 0, maps: [], tournaments: [], banned: [] });
  assert.deepEqual(block({ refreshed: 'soon', maps: 'none', pools: [], convertPools: 4 }), { stamp: 0, maps: [], tournaments: [], banned: [] });
  for (const refreshed of [null, 1793506260, '', 'not a date']) assert.equal(block({ refreshed }).stamp, 0);
  assert.equal(block({ refreshed: '2026-11-01T04:11:00' }).stamp, 1793506260); // no zone: UTC, as everywhere in the bot's data
});

test('which maps: the ones a tournament played and the ones a pool names, with a title, not banned', () => {
  const data = {
    maps: [
      map(1), map(2, { tournaments: 0, games: 0 }), map(3, { tournaments: 0, games: 2 }), map(4, { tournaments: 2, games: 0 }),
      map(30), // no title in the cache
      map(31), // not in the cache
      map(5), // banned
      map(1, { sr: 9, games: 99 }), // listed twice: the first counts
      map(0), map(-6), map(6.5), map('7'), null, 'x', { sr: 5, tournaments: 1 },
      map(8, { tournaments: -1, games: 1.5 }), map(9, { tournaments: '2', games: null }),
    ],
    convertPools: { 7: pool('Seven', [entry(2), entry(10), entry(30), entry(31), entry(5), entry(1, { DT: 50 })]) },
  };
  const file = block(data, { banned: new Set([5]) });
  // 2 is in though no tournament played it by the bot's count, as a pool names it; 10 only a pool names.
  assert.deepEqual(file.maps.map(m => m[0]), [1, 2, 3, 4, 10]);
  assert.deepEqual(file.maps[0].slice(6), [5, null, null, 171, 101, 1, 4, [0, 0, 0, 0], 0, 7]); // the bot's own row, not the pool's
  assert.equal(file.banned.includes(5), true);
  // Five of the pool's six maps made it... but two of those are 30 and 31 without a title and 5 is banned: three, so no tournament.
  assert.deepEqual(file.tournaments, []);
  // The metadata is the beatmap's: what's missing is '' or 0, and the set falls back to the bot's.
  const bare = poolsBlock({ data: { maps: [map(40), map(41)] }, metaOf: id => (id === 40 ? { title: 'T' } : { title: 'U', beatmapset_id: 0, bpm: null, hit_length: undefined, artist: null }) });
  assert.deepEqual(bare.maps, [[40, 540, '', 'T', '', '', 5, null, null, 0, 0, 1, 4, [0, 0, 0, 0], 0, 0], [41, 541, '', 'U', '', '', 5, null, null, 0, 0, 1, 4, [0, 0, 0, 0], 0, 0]]);
  assert.deepEqual(poolsBlock({ data: { maps: [map(40, { setId: null })] }, metaOf: () => ({ title: 'T', bpm: 162.14, hit_length: 95 }) }).maps[0].slice(0, 2), [40, 0]);
  assert.deepEqual(poolsBlock({ data: { maps: [map(40)] }, metaOf: () => ({ title: 'T', bpm: 162.14, hit_length: 95 }) }).maps[0].slice(9, 11), [162.14, 95]);
});

test('star ratings to two places, and Hard Rock’s and Double Time’s once the bot has them', () => {
  const stars = extra => block({ maps: [map(1, extra)] }).maps[0].slice(6, 9);
  assert.deepEqual(stars({ sr: 5.444 }), [5.44, null, null]);
  assert.deepEqual(stars({ sr: 5.445, srHR: 6.1851, srDT: 7.999 }), [5.45, 6.19, 8]);
  assert.deepEqual(stars({ sr: 1.005, srHR: null, srDT: 0 }), [1, null, 0]);
  assert.deepEqual(stars({ sr: null, srHR: '6.2', srDT: NaN }), [0, null, null]);
  assert.deepEqual(stars({ sr: '5.4' }), [0, null, null]);
  // A map only a pool names has the pool's (the first that names it), or the bot's own row when it has one without plays.
  const data = {
    maps: [map(2, { tournaments: 0, games: 0, sr: 6.789, srHR: 7.891, srDT: 9.999 })],
    pools: { 3: pool('A', [entry(1, { NM: 1 }, { sr: 4.321, srHR: 5.006, srDT: 6.5 }), entry(2, { NM: 1 }, { sr: 1 })]), 4: pool('B', [entry(1, { NM: 1 }, { sr: 9 })]) },
  };
  assert.deepEqual(block(data).maps.map(m => m.slice(6, 9)), [[4.32, 5.01, 6.5], [6.79, 7.89, 10]]);
});

test('the mods a map was played with: the bot’s percentages, whole; for a map only pools name, each mod’s share of its games', () => {
  const mods = topMods => block({ maps: [map(1, { topMods })] }).maps[0][13];
  assert.deepEqual(mods([{ mod: 'HR', percentage: 94.6 }, { mod: 'NM', percentage: 5.4 }]), [5, 0, 95, 0]);
  assert.deepEqual(mods([{ mod: 'NM', percentage: 0.5 }, { mod: 'HD', percentage: 0.49 }, { mod: 'HR', percentage: 2.5 }, { mod: 'DT', percentage: 96.51 }]), [1, 0, 3, 97]);
  assert.deepEqual(mods([{ mod: 'Other', percentage: 60 }, { mod: 'EZ', percentage: 30 }, { mod: 'DT', percentage: 10 }]), [0, 0, 0, 10]);
  assert.deepEqual(mods([{ mod: 'NM', percentage: 40 }, { mod: 'NM', percentage: 60 }, null, 'HD', { mod: 'HD' }, { mod: 'HR', percentage: '50' }, { mod: 'DT', percentage: -5 }]), [40, 0, 0, 0]);
  for (const topMods of [undefined, null, [], 'NM', { NM: 100 }]) assert.deepEqual(mods(topMods), [0, 0, 0, 0]);

  // Only pools name these: the games are counted over every pool that names the map.
  const data = {
    pools: {
      3: pool('A', [entry(1, { NM: 1, HD: 2 }), entry(2, { HR: 1, DT: 1, EZ: 1 }), entry(3, {}), entry(4, { NM: 3 }, { games: 7 })]),
      4: pool('B', [entry(1, { HD: 1, Other: 4 }), entry(3, { FL: 0 }), entry(4, { NM: -2, HD: 1.5, DT: '3', HR: 2 }, { games: null })]),
    },
  };
  assert.deepEqual(block(data).maps.map(m => [m[0], m[11], m[12], m[13]]), [
    [1, 2, 8, [13, 38, 0, 0]], // 1 of 8, 3 of 8, and 4 with other mods
    [2, 1, 3, [0, 0, 33, 33]],
    [3, 2, 0, [0, 0, 0, 0]], // named, never played
    [4, 2, 7, [60, 0, 40, 0]], // `games` is the entry's; the shares are of the games its mods add up to
  ]);
});

test('a convert is an osu!standard map: by the bot’s ruleset, and anything only convertPools names', () => {
  const convert = file => file.maps.map(m => [m[0], m[14]]);
  assert.deepEqual(convert(block({ maps: [map(1, { ruleset: 0 }), map(2, { ruleset: 2 }), map(3, { ruleset: 1 }), map(4, { ruleset: undefined }), map(5, { ruleset: '0' })] })),
    [[1, 1], [2, 0], [3, 0], [4, 0], [5, 0]]);
  // convertPools names converts only.
  assert.deepEqual(convert(block({ convertPools: { 7: pool('C', [entry(1), entry(2, { NM: 1 }, { ruleset: 2 })]) } })), [[1, 1], [2, 0]]);
  // `pools` says which each map is; an entry that doesn't is a catch map.
  const pools = { 7: pool('P', [entry(1, { NM: 1 }, { ruleset: 0 }), entry(2, { NM: 1 }, { ruleset: 2 }), entry(3), entry(4, { NM: 1 }, { ruleset: 0 })]) };
  assert.deepEqual(convert(block({ pools })), [[1, 1], [2, 0], [3, 0], [4, 1]]);
  // The bot's own row for the map says first, also when it has it without plays.
  assert.deepEqual(convert(block({ pools, maps: [map(1, { ruleset: 2 }), map(4, { ruleset: 2, tournaments: 0, games: 0 }), map(3, { ruleset: 0, tournaments: 0, games: 0 })] })),
    [[1, 0], [2, 0], [3, 1], [4, 0]]);
});

test('tournaments: from pools when the bot writes it, else convertPools; each map’s mod; by name', () => {
  const five = [entry(1), entry(2), entry(3), entry(4), entry(5)];
  const ids = file => file.tournaments.map(t => t[0]);
  // `pools` wins once it has a tournament; an empty one, or one that isn't an object, doesn't.
  assert.deepEqual(ids(block({ pools: { 3: pool('Full', five) }, convertPools: { 4: pool('Converts', five) } })), [3]);
  for (const pools of [undefined, null, {}, [], 'x']) assert.deepEqual(ids(block({ pools, convertPools: { 4: pool('Converts', five) } })), [4]);

  // The mod most of the entry's games were played with; NM, HD, HR, DT in that order when tied; any other mod is FM.
  const mod = mods => block({ pools: { 3: pool('T', [{ ...entry(1), mods }, ...five.slice(1)]) } }).tournaments[0][2][0][1];
  assert.equal(mod({ NM: 3 }), 'NM');
  assert.equal(mod({ NM: 1, HD: 2, HR: 2, DT: 2 }), 'HD');
  assert.equal(mod({ HR: 2, DT: 2 }), 'HR');
  assert.equal(mod({ DT: 2, FL: 2 }), 'DT');
  assert.equal(mod({ EZ: 1, HT: 1, Other: 1, DT: 2 }), 'FM');
  assert.equal(mod({ FM: 4, NM: 3 }), 'FM');
  assert.equal(mod({ DTEZ: 1 }), 'FM');
  assert.equal(mod({}), 'NM');
  for (const mods of [undefined, null, 'NM', ['HD'], { HD: '3' }, { HD: -1 }, { HD: 1.5 }]) assert.equal(mod(mods), 'NM', JSON.stringify(mods));

  // Only maps that are in `maps`, in the bot's order, a map once; fewer than MIN_POOL of them and the tournament is left out.
  assert.equal(MIN_POOL, 5);
  const data = {
    pools: {
      20: pool('  Zeta Cup  ', [entry(9, { DT: 1 }), entry(30), entry(8, { HD: 1 }), entry(31), entry(7), entry(9, { HR: 5 }), entry(6), null, entry(0), { mods: { NM: 1 } },
        entry(5, { HR: 1 }), entry(4)]),
      3: pool('alpha open', five),
      100: pool('Alpha Open', five),
      7: pool('Beta', five.slice(0, 4)), // four maps
      8: pool('Gamma', [...five.slice(0, 4), entry(30)]), // five maps, one without a title
      9: pool('Delta', [...five.slice(0, 4), entry(6)]), // five, one banned
      11: pool(null, five),
      12: pool(` ${'n'.repeat(90)} `, five),
      13: pool('Beta', five),
      5: pool('Beta', five),
      14: 'not a pool', 15: null, 16: [], 17: pool('No maps', 'x'), 18: { name: 'No maps either' },
      0: pool('Zero', five), '-4': pool('Minus', five), x: pool('Letters', five), 2.5: pool('Half', five),
    },
  };
  const file = block(data, { banned: new Set([6]) });
  // By name as the players are (localeCompare: a sign first, then letters whatever their case), then by id.
  assert.deepEqual(file.tournaments.map(t => [t[0], t[1]]), [
    [11, '#11'], [3, 'alpha open'], [100, 'Alpha Open'], [5, 'Beta'], [13, 'Beta'], [12, 'n'.repeat(80)], [20, 'Zeta Cup'],
  ]);
  assert.deepEqual(file.tournaments.at(-1)[2], [[9, 'DT'], [8, 'HD'], [7, 'NM'], [5, 'HR'], [4, 'NM']]);
  assert.deepEqual(file.tournaments[1][2], [[1, 'NM'], [2, 'NM'], [3, 'NM'], [4, 'NM'], [5, 'NM']]);
});

test('the banned list: every id of the bot’s, ascending; none without one', () => {
  assert.deepEqual(block({}, { banned: new Set([30, 4, 2000000, 17]) }).banned, [4, 17, 30, 2000000]);
  assert.deepEqual(block({}, { banned: new Set([5, '6', 0, -3, 2.5, null, 4]) }).banned, [4, 5]);
  assert.deepEqual(poolsBlock({ data: {}, metaOf }).banned, []);
  // A banned map is in no list of maps, whoever names it.
  const five = [entry(1), entry(2), entry(3), entry(4), entry(5), entry(6)];
  const file = block({ maps: [map(1), map(2)], pools: { 3: pool('T', five) } }, { banned: new Set([1, 6]) });
  assert.deepEqual([file.maps.map(m => m[0]), file.tournaments, file.banned], [[2, 3, 4, 5], [], [1, 6]]);
});

test('loadTournamentMaps: the bot’s file as it is; null without one, or when it isn’t an object', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pools-'));
  try {
    assert.equal(loadTournamentMaps(dir), null);
    fs.mkdirSync(path.join(dir, 'Hill'));
    assert.equal(loadTournamentMaps(dir), null, 'a Hill folder without the file');
    const file = path.join(dir, 'Hill', 'tournament-maps.json');
    fs.writeFileSync(file, '﻿{"refreshed":"2026-11-01T04:11:00Z","maps":[{"osuId":1}],"convertPools":{}}'); // the bot writes a byte order mark
    assert.deepEqual(loadTournamentMaps(dir), { refreshed: '2026-11-01T04:11:00Z', maps: [{ osuId: 1 }], convertPools: {} });
    for (const text of ['{"maps":', '', '[]', 'null', '7', '"maps"']) {
      fs.writeFileSync(file, text);
      assert.equal(loadTournamentMaps(dir), null, text);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the export: pools.json once the bot keeps tournament maps, with the titles and players the export has', async () => {
  const { build, neededMapIds } = await import('./build.mjs');
  const now = Date.UTC(2026, 11, 10) / 1000;
  const play = (beatmap_id, score) => ({
    beatmap_id, score, pp: 100, maxcombo: 500, count300: 500, count100: 0, count50: 0, countmiss: 0, countkatu: 0, enabled_mods: 0, rank: 'S', date: '2026-11-20 12:00:00',
  });
  const player = (uid, maps) => ({
    user_id: uid, username: `p${uid}`, country: 'PT', pp_raw: 5000, pp_rank: 1000, pp_country_rank: 10, accuracy: 98, level: 100,
    playcount: 1000, count_rank_ss: 1, count_rank_s: 2, count_rank_a: 3, profile_updated: '2026-11-01T00:00:00Z',
    TopConvertedScores: [], TopUnrankedScores: [], RankedSpecificScores: maps.map((id, i) => play(id, 900000 - i)), PreRankScores: [], DanPasses: [],
  });
  const cached = (beatmap_id, title) => ({ ...beatmap(beatmap_id), title, approved: 1, playmode: 2, difficultyrating: 6.1, max_combo: 500 });
  const bot = {
    players: [player(1, [101, 102]), player(2, [101])], ptCatch: [], ptCatchState: {}, banned: new Set([105, 999]), weekly: { weeks: [], current: null },
    tournamentMaps: {
      refreshed: '2026-11-01T04:11:00Z',
      maps: [map(101), map(102), map(103), map(104), map(105), map(106)],
      convertPools: { 84: pool('Cup', [entry(101), entry(102), entry(103), entry(104), entry(107)]) },
    },
  };
  // 101 and 102 are played here and titled; 103's title is only in the exporter's own cache; 104 is cached without a
  // title anywhere; 105 is banned; 106 isn't cached at all; 107 is titled in the exporter's cache only.
  const beatmaps = new Map([[101, cached(101, 'One')], [102, cached(102, 'Two')], [103, cached(103, 'Unknown')], [104, cached(104, '')], [105, cached(105, 'Five')]]);
  const extraTitles = [cached(103, 'Three'), cached(104, 'Unknown'), cached(107, 'Seven'), cached(101, 'Not this one')];
  // The pool's maps aren't asked for on their own: the export fetches nothing for them.
  assert.equal(neededMapIds(bot, 'PT').has(107), false);
  const { files } = build({ bot, beatmaps, homeCountry: 'PT', now, state: {}, extraTitles });
  assert.deepEqual(files['pools.json'], {
    stamp: Date.UTC(2026, 10, 1, 4, 11) / 1000,
    maps: [
      [101, 1101, 'Artist 101', 'One', 'Diff 101', 'mapper101', 5, null, null, 271, 201, 1, 4, [0, 0, 0, 0], 0, 2],
      [102, 1102, 'Artist 102', 'Two', 'Diff 102', 'mapper102', 5, null, null, 272, 202, 1, 4, [0, 0, 0, 0], 0, 1],
      [103, 1103, 'Artist 103', 'Three', 'Diff 103', 'mapper103', 5, null, null, 273, 203, 1, 4, [0, 0, 0, 0], 0, 0],
      [107, 1107, 'Artist 107', 'Seven', 'Diff 107', 'mapper107', 4.5, null, null, 277, 207, 1, 2, [100, 0, 0, 0], 1, 0],
    ],
    tournaments: [],
    banned: [105, 999],
  });
  // It's a file like the others: after the duels' in the list, so meta.json gives it its address.
  const names = Object.keys(files);
  assert.equal(names[names.indexOf('pools.json') + 1], 'unlocks.json');
  assert.ok(names.indexOf('pools.json') > names.indexOf('quiz.json'));
  // Without the bot's file there is none, and nothing else changes.
  const without = build({ bot: { ...bot, tournamentMaps: null }, beatmaps, homeCountry: 'PT', now, state: {}, extraTitles }).files;
  assert.equal('pools.json' in without, false);
  assert.deepEqual(Object.keys(without), names.filter(name => name !== 'pools.json'));
  for (const name of Object.keys(without)) assert.deepEqual(without[name], files[name], name);
  assert.equal('pools.json' in build({ bot: { ...bot, tournamentMaps: undefined }, beatmaps, homeCountry: 'PT', now, state: {} }).files, false);
});
