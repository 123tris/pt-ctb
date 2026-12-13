// Made-up duels for the view tests (challenges, player, duel), in exactly the shapes the exporter writes: the bot's
// Duels/ files as tools/lib/duels.mjs reads them, run through its own duelsBlock(). Exports from before duels have
// none, and the bot hasn't played any yet. `ids` are players on the site (the core pack's); OFF is someone it doesn't
// list, which a duel can still name.

import { duelsBlock } from '../../tools/lib/duels.mjs';

export const OFF = 999000111;
/** A map with details in duels.json (the rest have none, as for a map the export doesn't know). */
export const MAP = 4242;
export const MAP_TUPLE = ['Artist', 'A <Title>', 'Insane', 1234, 5.55, 9, 4, 8, 5, 180, 200, 900, 1, 2, 'Mapper', null, null];

const iso = t => new Date(t * 1000).toISOString();

/** The tournament the made-up tournament matches belong to, and its matches' names for their teams. */
export const TOURNAMENT = { id: 7, name: 'Taça de <Inverno>' };
export const TEAMS = ['Prato <Cheio>', 'Fruta da Época'];
/** The made-up team duels' ids: a 2v2, a 3v3 that ended in a forfeit, a tournament's 2v2 and a tournament's 1v1. */
export const TEAM_DUELS = { two: 400, three: 401, match: 402, solo: 403 };

/**
 * { block, a, b, c, d }: duelsBlock()'s result, and the four players on the site it uses. With `teams`, the bot has
 * also played team duels and a tournament's matches (TEAM_DUELS, with players e and f too) and is playing two more;
 * without, every duel is a plain 1v1, as before there were teams.
 */
export function duelData(ids, now, { teams = false } = {}) {
  const [a, b, c, d, e, f] = ids;
  const at = hours => iso(now - hours * 3600);
  const side = (u, points, before, after, rd = 90) => ({
    osuId: u, name: u === OFF ? 'Ghost <Duelist>' : `p${u}`, points, discordId: '209017408016318464',
    ...(before !== undefined ? { ratingBefore: before, ratingAfter: after, rdAfter: rd } : {}),
  });
  const score = (u, s, extra = {}) => ({ osuId: u, score: s, acc: 97.456, combo: 500, misses: 2, passed: true, ...extra });
  const round = (n, winner, x, y, extra = {}) => ({
    n, beatmapId: n === 1 ? MAP : 1000 + n, stars: 6.123, winner, void: null,
    scores: [score(x, winner === x ? 900000 : 800000), score(y, winner === y ? 900000 : 800000)], ...extra,
  });
  const matches = [];
  // 24 ordinary duels between a and b, every other one unranked, oldest first.
  for (let i = 1; i <= 24; i++) {
    const ranked = i % 2 === 0, aWins = i % 3 !== 0;
    matches.push({
      id: i, code: `AB${i}`, ranked, bestOf: 5, status: 'finished', startedAt: at(200 - i), endedAt: at(199.5 - i), matchId: 118000000 + i,
      stars: { min: 5.9, max: 6.9 }, wager: i === 2 ? 50 : null, winner: aWins ? a : b,
      players: ranked ? [side(a, aWins ? 3 : 1, 1500, aWins ? 1512 : 1488), side(b, aWins ? 1 : 3, 1500, aWins ? 1488 : 1512)] : [side(a, aWins ? 3 : 1), side(b, aWins ? 1 : 3)],
      rounds: [round(1, a, a, b), round(2, b, a, b), round(3, aWins ? a : b, a, b), round(4, aWins ? a : b, a, b)],
    });
  }
  // A ranked forfeit (b won), an abandoned ranked duel, an unranked one with c.
  matches.push({ id: 25, code: null, ranked: true, bestOf: 3, status: 'forfeit', startedAt: at(20), endedAt: at(19), matchId: null, stars: null, wager: null, winner: b,
    players: [side(a, 0, 1530, 1521), side(b, 1, 1470, 1479)], rounds: [round(1, b, a, b)] });
  matches.push({ id: 26, code: 'AB26', ranked: true, bestOf: 5, status: 'abandoned', startedAt: at(10), endedAt: at(9), matchId: 118000026, stars: { min: 6, max: 7 }, wager: 20, winner: a,
    players: [side(a, 1, 1521, 1521), side(c, 1, 1700, 1700)], rounds: [round(1, a, a, c), round(2, c, a, c)] });
  matches.push({ id: 27, code: 'AB27', ranked: false, bestOf: null, status: 'forfeit', startedAt: at(8), endedAt: at(7.5), matchId: 118000027, stars: null, wager: null, winner: c,
    players: [side(c, 2), side(d, 0)], rounds: [] });
  // Ranked, against someone the site doesn't list, with every void reason, a tie, a missing score and a fail; its
  // first rounds have the mod the bot rolled them with, the rest are from before it wrote one.
  matches.push({
    id: 128, code: 'GH128', ranked: true, bestOf: 7, status: 'finished', startedAt: at(5), endedAt: at(4), matchId: 118000128, stars: { min: 6.12, max: 7.345 }, wager: 100, winner: a,
    players: [side(a, 4, 1521, 1533.6, 80), side(OFF, 2, 1550, 1538.4, 60)],
    rounds: [
      round(1, a, a, OFF, { mods: 'HR' }), round(2, OFF, a, OFF, { mods: 'NM' }), round(3, a, a, OFF, { mods: 'DT' }),
      { n: 4, beatmapId: 1004, stars: 6.5, winner: null, void: 'wrong-map', scores: [score(a, 1), score(OFF, 2)] },
      { n: 5, beatmapId: 1005, stars: 6.5, winner: null, void: 'WrongMode', scores: [] },
      { n: 6, beatmapId: 1006, stars: 6.5, winner: null, void: 'not_score_v2', scores: [score(a, 1)] },
      { n: 7, beatmapId: 1007, stars: 6.5, mods: 'HD', winner: null, void: 'Mods', scores: [score(a, 1)] },
      { n: 8, beatmapId: 1008, stars: 6.5, winner: null, void: 'missing player', scores: [score(a, 1)] },
      { n: 9, beatmapId: 1009, stars: 6.5, winner: null, void: 'Lobby <crashed>', scores: [score(a, 1)] },
      { n: 10, beatmapId: 1010, stars: null, winner: null, void: null, scores: [score(a, 0, { passed: false, acc: null }), score(OFF, 0, { passed: false, misses: 0 })] },
      round(11, OFF, a, OFF), round(12, a, a, OFF), { n: 13, beatmapId: 1013, stars: 6.4, winner: a, void: null, scores: [score(a, 700000)] },
      round(14, a, a, OFF),
    ],
  });
  const ratings = {
    [a]: { name: `p${a}`, r: 1533.6, rd: 80, w: 14, l: 9, streak: 2, peak: 1560.2, lastAt: at(4) },
    [b]: { name: `p${b}`, r: 1479, rd: 95, w: 9, l: 14, streak: -1, peak: 1520, lastAt: at(19) },
    [c]: { name: `p${c}`, r: 1700, rd: 200, w: 2, l: 0, streak: 2, peak: 1700, lastAt: null },
    [d]: { name: `p${d}`, r: 1500, rd: 350, w: 0, l: 0 },
    [OFF]: { name: 'Ghost <Duelist>', r: 1538.4, rd: 60, w: 3, l: 1, streak: -1, peak: 1550, lastAt: at(4) },
  };
  // Enough rated players for the ladder's second page.
  for (const [i, u] of ids.slice(4, 60).entries()) ratings[u] = { name: `p${u}`, r: 1300 + i * 3.3, rd: 70, w: 1 + (i % 4), l: i % 3, streak: (i % 5) - 2, peak: 1500, lastAt: at(24 * i) };
  const active = [
    { id: 300, code: 'LIVE', ranked: true, bestOf: 5, startedAt: at(0.5), matchId: 120000001, players: [{ osuId: a, name: `p${a}`, points: 2 }, { osuId: b, name: `p${b}`, points: 1 }] },
    { id: 301, code: null, ranked: false, bestOf: null, startedAt: null, matchId: null, players: [{ osuId: OFF, name: 'Ghost <Duelist>', points: 0 }, { osuId: c, name: `p${c}`, points: 0 }] },
  ];
  if (teams) {
    const member = (u, team) => ({ osuId: u, name: `p${u}`, points: 0, team, discordId: '209017408016318464' });
    // A team duel's round: the team that took it and every player's score, in any order.
    const teamRound = (n, winnerTeam, scores, extra = {}) => ({ n, beatmapId: n === 1 ? MAP : 2000 + n, stars: 6.2, mods: 'NM', winner: null, winnerTeam, void: null, scores, ...extra });
    // A 2v2, a and b against c and d (its record says ranked, which a team duel never is): a round each way, one where
    // a player has no score and another failed, a void round (its winner doesn't count) and a tie.
    matches.push({
      id: TEAM_DUELS.two, code: 'TD400', ranked: true, bestOf: 5, size: 2, status: 'finished', startedAt: at(3.5), endedAt: at(3), matchId: 118000400,
      stars: { min: 6, max: 7 }, wager: null, winner: null, winnerTeam: 0, teams: [{ name: null, points: 3 }, { name: null, points: 1 }],
      players: [member(c, 1), member(a, 0), member(d, 1), member(b, 0)],
      rounds: [
        teamRound(1, 0, [score(a, 900000), score(b, 500000), score(c, 700000), score(d, 600000)]),
        teamRound(2, 1, [score(d, 450000, { passed: false }), score(c, 450000, { misses: 0 }), score(a, 800000)], { mods: 'HR' }),
        teamRound(3, 0, [score(a, 1), score(b, 2), score(c, 3), score(d, 4)], { void: 'wrong-map' }),
        teamRound(4, null, [score(a, 500000), score(b, 500000), score(c, 400000), score(d, 600000)]),
        teamRound(5, 0, [score(a, 900000), score(b, 900000), score(c, 800000), score(d, 800000)]),
        teamRound(6, 0, [score(a, 900000), score(b, 900000), score(c, 800000), score(d, 800000)]),
      ],
    });
    // A 3v3 that a, b and c gave up: one round played, one void with no scores at all.
    matches.push({
      id: TEAM_DUELS.three, code: null, ranked: false, bestOf: 3, size: 3, status: 'forfeit', startedAt: at(2.9), endedAt: at(2.5), matchId: null,
      stars: null, wager: null, winner: null, winnerTeam: 1, teams: [{ name: null, points: 0 }, { name: null, points: 2 }],
      players: [member(a, 0), member(b, 0), member(c, 0), member(d, 1), member(e, 1), member(f, 1)],
      rounds: [
        teamRound(1, 1, [a, b, c].map(u => score(u, 300000)).concat([d, e, f].map(u => score(u, 400000)))),
        teamRound(2, null, [], { void: 'WrongMode' }),
      ],
    });
    // A tournament's 2v2 with named teams (c and d against a and b, who won it on the tiebreaker): the roll, a ban
    // each, and rounds by their slots in the pool with who picked them, one void, one tied.
    const pick = (n, slot, pickedBy, winnerTeam, extra = {}) => teamRound(n, winnerTeam,
      [score(c, winnerTeam === 0 ? 900000 : 700000), score(d, 800000), score(a, winnerTeam === 1 ? 900000 : 700000), score(b, 800000)],
      { slot, pickedBy, mods: slot === 'TB' ? 'NM' : slot.slice(0, 2), ...extra });
    matches.push({
      id: TEAM_DUELS.match, code: 'TN402', ranked: false, bestOf: 5, size: 2, status: 'finished', startedAt: at(2.4), endedAt: at(2), matchId: 118000402,
      stars: null, wager: null, winner: null, winnerTeam: 1, teams: [{ name: TEAMS[0], points: 2 }, { name: TEAMS[1], points: 3 }],
      tournament: { ...TOURNAMENT, match: 12, round: 'w2' }, roll: { winnerTeam: 1, rolls: [41, 87] },
      bans: [{ team: 0, slot: 'HD2', beatmapId: MAP }, { team: 1, slot: 'NM3', beatmapId: 2903 }, { team: 1, slot: 'XX9', beatmapId: 2904 }],
      players: [member(c, 0), member(d, 0), member(a, 1), member(b, 1)],
      rounds: [
        pick(1, 'NM1', 1, 1), pick(2, 'HR1', 0, 0), pick(3, 'FM1', 1, 1, { void: 'missing player' }),
        pick(4, 'DT1', 0, null, { scores: [score(c, 800000), score(d, 800000), score(a, 800000), score(b, 800000)] }),
        pick(5, 'FM1', 1, 1), pick(6, 'HD1', 0, 0), pick(7, 'TB', null, 1),
      ],
    });
    // A tournament's 1v1 (the bot leaves `size` out), a against the player the site doesn't list, in a tournament with
    // no name: a picked map, then one the bot rolled.
    matches.push({
      id: TEAM_DUELS.solo, code: 'TN403', ranked: false, bestOf: 3, status: 'finished', startedAt: at(1.9), endedAt: at(1.5), matchId: 118000403,
      stars: null, wager: null, winner: a, winnerTeam: 0, teams: [{ name: `p${a}`, points: 2 }, { name: 'Ghost <Duelist>', points: 0 }],
      tournament: { id: TOURNAMENT.id, match: 3, round: 'w1', name: null },
      players: [{ ...member(a, 0), points: 2 }, { osuId: OFF, name: 'Ghost <Duelist>', points: 0, team: 1 }],
      rounds: [
        { ...round(1, a, a, OFF), winnerTeam: 0, slot: 'NM2', pickedBy: 0, mods: 'NM' },
        { ...round(2, a, a, OFF), winnerTeam: 0, slot: null, pickedBy: null, mods: 'HR' },
      ],
    });
    // Being played: a 2v2, and a match of the tournament.
    active.push({
      id: 302, code: 'T302', ranked: false, bestOf: 5, size: 2, startedAt: at(0.2), matchId: 120000002, teams: [{ name: null, points: 1 }, { name: null, points: 0 }],
      players: [member(a, 0), member(c, 0), member(b, 1), member(d, 1)],
    });
    active.push({
      id: 303, code: 'T303', ranked: false, bestOf: 7, size: 2, startedAt: at(0.1), matchId: 120000003, teams: [{ name: TEAMS[0], points: 2 }, { name: TEAMS[1], points: 2 }],
      tournament: { ...TOURNAMENT, match: 13, round: 'w3' }, players: [member(e, 0), member(f, 0), member(a, 1), member(b, 1)],
    });
  }
  const block = duelsBlock({ ratings, matches, active }, () => true);
  block.file.maps[MAP] = MAP_TUPLE;
  for (const page of Object.values(block.pages)) if (MAP in page.maps) page.maps[MAP] = MAP_TUPLE;
  return { block, a, b, c, d, e, f };
}
