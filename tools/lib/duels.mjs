// Duels: rated 1v1 osu!catch matches played in osu! multiplayer lobbies, which the bot follows and scores (DuelService
// in the bot). It writes Duels/ratings.json (Glicko-2 ratings by osu! id), Duels/matches/<month>.json (every finished
// duel with its rounds) and Duels/state.json, whose `active` list is the duels being played right now. This turns them
// into what the site reads: duels.json for Challenges' Duels tab, duels/<n>.json for each duel's own page, a slice on
// each duelist's profile and the Activity feed's duel results. No DOM, no osu! calls.
//
// The bot also plays team duels (2v2, 3v3) and the site's tournament matches as duels (the bot's
// Docs/tournaments-contract.md §1 and §2). Those are copied with their teams, and a tournament's with its roll, bans and
// picks. They are on the lists and have their own pages; the ladder, the ratings, a profile's head-to-head and the
// Activity feed stay 1v1. A plain 1v1 duel is written exactly as it was before there were teams.
//
// state.json is the bot's own and holds Discord ids (threads, messages, who clicked what); so may anything the bot adds
// to the other files later. Nothing is passed through: every row below is built field by field from the public ones,
// and players are only ever osu! ids. A duel with a player the site doesn't show (restricted, or not a Portuguese
// player it tracks) is left out whole, as is a cancelled one (it never started).

import { isoTime } from './build.mjs';
import { DUEL_PROVISIONAL_RD, duelFile } from '../../assets/js/core/model.js';

/** Duels in duels.json's recent list. Older ones are on their own pages (duels/<n>.json). */
export const RECENT_DUELS = 100;
/** Duels on a profile. */
export const PROFILE_DUELS = 20;
/** Duel results in the Activity feed at most, newest first, so a busy week of duels doesn't crowd out the rest. */
const FEED_DUELS = 60;

const STATUSES = new Set(['finished', 'forfeit', 'abandoned']);
const FORMATS = new Set([1, 3, 5, 7, 9, 11]);
/** Players a side: 1 (the bot leaves `size` out of a 1v1), 2 or 3. */
const SIZES = [1, 2, 3];

const osuId = v => (Number.isSafeInteger(v) && v > 0 ? v : null);
const int = v => (Number.isSafeInteger(v) ? v : null);
const count = v => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
const round = (n, places = 0) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10 ** places) / 10 ** places : null);
const time = iso => {
  const t = typeof iso === 'string' ? isoTime(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};
const text = (v, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
/**
 * A round's mod as the bot names it: one to four two-letter acronyms in capitals ("NM", "HR", "HDHR"; "FM" for a
 * tournament's free mod slot), else null.
 */
const mods = v => (typeof v === 'string' && /^(?:[A-Z]{2}){1,4}$/.test(v) ? v : null);
/** A team inside one duel: 0 or 1. */
const isTeam = v => v === 0 || v === 1;
/** A tournament pool's slot ("NM1", "HD2", "FM1", "TB"), else null. */
const slot = v => (typeof v === 'string' && /^(?:(?:NM|HD|HR|DT|FM)[1-9]|TB)$/.test(v) ? v : null);

/** A duel's two players as the site shows them, or null when it doesn't have exactly two the site can show. */
function sides(players, known, ranked) {
  if (!Array.isArray(players) || players.length !== 2) return null;
  const out = players.map(p => {
    const u = osuId(p?.osuId);
    if (!u || !known(u)) return null;
    const rating = ranked && round(p.ratingBefore) !== null && round(p.ratingAfter) !== null;
    return {
      u, name: text(p.name, 40) ?? `#${u}`, pts: count(p.points),
      ...(rating ? { before: round(p.ratingBefore), after: round(p.ratingAfter), rd: round(p.rdAfter) } : {}),
    };
  });
  return out.every(Boolean) && out[0].u !== out[1].u ? out : null;
}

/**
 * The players of a team duel or a tournament match, team 0's first (each team in the bot's order), or null unless there
 * are exactly `size` a team, each one a different player the site can show. No ratings: these duels are never ranked.
 */
function teamSides(players, size, known) {
  if (!Array.isArray(players) || players.length !== 2 * size) return null;
  const seen = new Set();
  const out = [];
  for (const p of players) {
    const u = osuId(p?.osuId);
    if (!u || !known(u) || seen.has(u) || !isTeam(p.team)) return null;
    seen.add(u);
    out.push({ u, name: text(p.name, 40) ?? `#${u}`, pts: count(p.points), team: p.team });
  }
  const sorted = [...out.filter(p => p.team === 0), ...out.filter(p => p.team === 1)];
  return sorted[size - 1].team === 0 && sorted[size].team === 1 ? sorted : null;
}

/** A duel's two teams, team 0 then team 1, with a name (tournaments only) and their points; null unless there are two. */
function teamsCopy(teams) {
  if (!Array.isArray(teams) || teams.length !== 2) return null;
  return teams.map(t => ({ name: text(t?.name, 40), pts: count(t?.points) }));
}

/**
 * How a duel says how many play a side and which tournament match it is: { size, tn }, where `tn` is the tournament's
 * tag ({ id, match, round, name }, the site's own numbers and its key for the bracket round) or null for none. Null
 * when either is there but isn't what the contract says, which leaves the duel out.
 */
function shapeOf(d) {
  const size = d.size ?? 1;
  if (!SIZES.includes(size)) return null;
  const t = d.tournament;
  if (t === undefined || t === null) return { size, tn: null };
  const id = osuId(t.id), match = osuId(t.match);
  if (!id || !match) return null;
  return { size, tn: { id, match, round: typeof t.round === 'string' && /^[a-z0-9]{1,8}$/.test(t.round) ? t.round : null, name: text(t.name, 60) } };
}

/** A tournament match's roll for first pick: who won it and both rolls (team 0's, then team 1's), or null. */
function rollCopy(roll) {
  const rolls = roll?.rolls;
  if (!Array.isArray(rolls) || rolls.length !== 2 || !rolls.every(v => Number.isSafeInteger(v) && v >= 0 && v <= 100)) return null;
  return { won: isTeam(roll.winnerTeam) ? roll.winnerTeam : null, rolls: [rolls[0], rolls[1]] };
}

/** A tournament match's bans, in the order they were made; one that isn't a team, a pool slot and a map is dropped. */
function bansCopy(bans) {
  return (Array.isArray(bans) ? bans : []).map(b => {
    const map = osuId(b?.beatmapId), at = slot(b?.slot);
    return map && at && isTeam(b.team) ? { team: b.team, slot: at, map } : null;
  }).filter(Boolean);
}

/**
 * A round: its map, the mod the bot rolled it with (null on a wrong map, and on rounds from before the bot wrote it) and
 * its stars with that mod, the winner (null for a tie or a void round) and both players' scores.
 *
 * In a team duel or a tournament match (`shape`: its { size, tn }) the round also says which team won it (`won`; null
 * for a tie or a void round), `winner` is null unless it's a 1v1, and the scores are one a player, in the duel's order
 * of players. A tournament match's round has its pool slot and the team that picked it too (both null on rolled maps,
 * and `pick` on the tiebreaker).
 */
function roundCopy(r, ids, shape = null) {
  const map = osuId(r?.beatmapId);
  if (!map) return null;
  const recorded = (Array.isArray(r.scores) ? r.scores : []).filter(s => ids.includes(s?.osuId));
  const scores = (shape ? ids.map(u => recorded.find(s => s.osuId === u)).filter(Boolean) : recorded).map(s => ({
    u: s.osuId, score: count(s.score), acc: round(s.acc, 2), combo: count(s.combo), miss: count(s.misses), pass: s.passed !== false,
  }));
  const reason = text(r.void, 120);
  return {
    n: int(r.n), map, stars: round(r.stars, 2), mods: mods(r.mods),
    winner: !reason && !(shape?.size > 1) && ids.includes(r.winner) ? r.winner : null,
    void: reason, scores,
    ...(shape ? { won: !reason && isTeam(r.winnerTeam) ? r.winnerTeam : null } : {}),
    ...(shape?.tn ? { slot: slot(r.slot), pick: isTeam(r.pickedBy) ? r.pickedBy : null } : {}),
  };
}

/**
 * A finished, forfeited or abandoned duel as the site shows it, or null to leave it out.
 *
 * A team duel or a tournament match has, after a 1v1's keys: `size` (players a side), `teams` ([{ name, pts }] twice),
 * `won` (the winning team, null when nobody won) and, for a tournament match, `tn`, `roll` and `bans`. Its players are
 * { u, name, pts, team }, and `winner` is an osu! id only when it's a 1v1.
 */
export function duelCopy(d, known) {
  const id = osuId(d?.id);
  if (!id || !STATUSES.has(d.status)) return null;
  const shape = shapeOf(d);
  if (!shape) return null;
  const { size, tn } = shape;
  const team = size > 1 || tn !== null;
  // A team duel is never ranked, whatever its record says.
  const ranked = d.ranked === true && size === 1;
  const abandoned = d.status === 'abandoned';
  // An abandoned duel counts for nobody's rating, ranked or not.
  const players = team ? teamSides(d.players, size, known) : sides(d.players, known, ranked && !abandoned);
  const teams = team ? teamsCopy(d.teams) : null;
  if (!players || (team && !teams)) return null;
  const ids = players.map(p => p.u);
  const min = round(d.stars?.min, 2), max = round(d.stars?.max, 2);
  return {
    id, code: text(d.code, 24), ranked, bestOf: FORMATS.has(d.bestOf) ? d.bestOf : null, status: d.status,
    start: time(d.startedAt), end: time(d.endedAt), mp: osuId(d.matchId),
    stars: min !== null && max !== null ? [min, max] : null,
    wager: osuId(d.wager),
    winner: !abandoned && size === 1 && ids.includes(d.winner) ? d.winner : null,
    players,
    rounds: (Array.isArray(d.rounds) ? d.rounds : []).map(r => roundCopy(r, ids, team ? shape : null)).filter(Boolean),
    ...(team ? { size, teams, won: !abandoned && isTeam(d.winnerTeam) ? d.winnerTeam : null } : {}),
    ...(tn ? { tn, roll: rollCopy(d.roll), bans: bansCopy(d.bans) } : {}),
  };
}

/**
 * A duel being played now (state.json `active`), from its allow-listed fields only, or null to leave it out. A team
 * duel or a tournament match also has `size`, `teams`, each player's `team` and, for a tournament match, `tn`.
 */
export function liveCopy(d, known) {
  const id = osuId(d?.id);
  const shape = id ? shapeOf(d) : null;
  if (!shape) return null;
  const { size, tn } = shape;
  const head = { id, code: text(d.code, 24), ranked: d.ranked === true && size === 1, bestOf: FORMATS.has(d.bestOf) ? d.bestOf : null, start: time(d.startedAt), mp: osuId(d.matchId) };
  if (size > 1 || tn) {
    const players = teamSides(d.players, size, known), teams = teamsCopy(d.teams);
    return players && teams ? { ...head, players, size, teams, ...(tn ? { tn } : {}) } : null;
  }
  if (!Array.isArray(d.players) || d.players.length !== 2) return null;
  const players = d.players.map(p => (osuId(p?.osuId) && known(p.osuId) ? { u: p.osuId, name: text(p.name, 40) ?? `#${p.osuId}`, pts: count(p.points) } : null));
  if (!players.every(Boolean) || players[0].u === players[1].u) return null;
  return { ...head, players };
}

/** A ladder row from ratings.json, or null for a player the site doesn't show or who has no ranked duel yet. */
function ladderRow(key, r, known) {
  const u = osuId(Number(key));
  if (!u || !known(u) || !r || round(r.r) === null) return null;
  const w = count(r.w), l = count(r.l);
  if (!w && !l) return null;
  const rd = round(r.rd) ?? 350;
  return {
    u, name: text(r.name, 40) ?? `#${u}`, r: round(r.r), rd, w, l, streak: int(r.streak) ?? 0,
    peak: Math.max(round(r.peak) ?? 0, round(r.r)), last: time(r.lastAt), prov: rd >= DUEL_PROVISIONAL_RD,
  };
}

/** Sorts newest first: by when it ended, else when it started, then by id. */
const newestFirst = (a, b) => (b.end ?? b.start ?? 0) - (a.end ?? a.start ?? 0) || b.id - a.id;
/** The maps a duel's page names: each round's, then the ones a tournament match's teams banned. */
const mapsIn = d => [...d.rounds.map(r => r.map), ...(d.bans ?? []).map(b => b.map)];

/**
 * Everything the site shows of duels, or { file: null, … } before the bot has a Duels/ folder. `known(osuId)` is
 * whether the player is on the site (restricted players and players it doesn't track aren't).
 *   file:    duels.json: { ladder, live, recent, total, maps }. The ladder is every player with a ranked duel, rated
 *            ones by rating with their place (`rank`), then the provisional ones (rank null); `recent` the newest
 *            RECENT_DUELS duels with their rounds (abandoned ones too, which the site shows muted; team duels and
 *            tournament matches too); `total` how many duels there are in all.
 *   pages:   { 'duels/12.json': { duels: { id: duel }, maps } }, every duel by id for its own page, a hundred ids a
 *            file (duelFile in model.js), so a file stops changing once its hundred are played.
 *   profiles: osu! id → the profile's slice: rating (null with no ranked duel), place, record, the last PROFILE_DUELS
 *            duels and the head-to-head against each opponent. A team duel is on the list of each of its players, with
 *            `size`, `mates` (the rest of the player's team) and `opps` (the other team; `opp` is its first player) and
 *            the teams' points as the score; it's in nobody's head-to-head. A tournament match's row has `tn`, the
 *            tournament's id.
 *   mapIds:  the duels' maps, for build.mjs to fill in (maps: { id: null } until it does).
 *   events:  the Activity feed's duel results: { t, k: 'duel', u: winner, v: loser, d: id, sc: [won, lost], r: rating
 *            change, ff: 1 for a forfeit }, ranked duels only.
 *   summary: meta.json's line: { live, players, total, leader }.
 */
export function duelsBlock(duels, known) {
  if (!duels) return { file: null, pages: {}, profiles: new Map(), mapIds: [], events: [], summary: null };
  // The same duel twice (in two month files): the one read last, from the later month, wins.
  const byId = new Map();
  for (const d of duels.matches ?? []) {
    const copy = duelCopy(d, known);
    if (copy) byId.set(copy.id, copy);
  }
  const all = [...byId.values()].sort(newestFirst);

  const rows = Object.entries(duels.ratings ?? {}).map(([key, r]) => ladderRow(key, r, known)).filter(Boolean);
  const rated = rows.filter(r => !r.prov).sort((a, b) => b.r - a.r || a.u - b.u);
  const provisional = rows.filter(r => r.prov).sort((a, b) => b.r - a.r || a.u - b.u);
  const ladder = [...rated.map((r, i) => ({ ...r, rank: i + 1 })), ...provisional.map(r => ({ ...r, rank: null }))];
  const live = (duels.active ?? []).map(d => liveCopy(d, known)).filter(Boolean).sort((a, b) => (b.start ?? 0) - (a.start ?? 0) || b.id - a.id);

  const recent = all.slice(0, RECENT_DUELS);
  const mapsOf = list => Object.fromEntries([...new Set(list.flatMap(mapsIn))].sort((a, b) => a - b).map(id => [id, null]));
  const pages = {};
  for (const d of all) ((pages[duelFile(d.id)] ??= { duels: {}, maps: {} }).duels[d.id] = d);
  for (const page of Object.values(pages)) page.maps = mapsOf(Object.values(page.duels));

  // Each duelist's slice: their rating, their last duels and their record against each opponent (abandoned duels
  // show in the list but count for nobody).
  const profiles = new Map();
  const ladderOf = new Map(ladder.map(r => [r.u, r]));
  const profile = u => profiles.get(u) ?? profiles.set(u, { rating: null, recent: [], h2h: new Map() }).get(u);
  for (const r of ladder) profile(r.u).rating = { r: r.r, rd: r.rd, prov: r.prov, rank: r.rank, w: r.w, l: r.l, streak: r.streak, peak: r.peak };
  for (const d of all) {
    const tn = d.tn ? { tn: d.tn.id } : {};
    if (d.size > 1) {
      // A team duel: on each of its players' lists, from their team's side, and in nobody's head-to-head.
      for (const me of d.players) {
        const p = profile(me.u);
        if (p.recent.length >= PROFILE_DUELS) continue;
        const other = 1 - me.team;
        const opps = d.players.filter(x => x.team === other).map(x => x.u);
        p.recent.push({
          id: d.id, t: d.end ?? d.start, opp: opps[0], s: [d.teams[me.team].pts, d.teams[other].pts],
          res: d.won === me.team ? 'w' : d.won === other ? 'l' : 'x', ranked: d.ranked,
          ...(d.status === 'forfeit' ? { ff: 1 } : {}),
          size: d.size, mates: d.players.filter(x => x.team === me.team && x.u !== me.u).map(x => x.u), opps, ...tn,
        });
      }
      continue;
    }
    for (const [me, them] of [[d.players[0], d.players[1]], [d.players[1], d.players[0]]]) {
      const p = profile(me.u);
      const res = d.winner === me.u ? 'w' : d.winner === them.u ? 'l' : 'x';
      if (p.recent.length < PROFILE_DUELS) {
        p.recent.push({
          id: d.id, t: d.end ?? d.start, opp: them.u, s: [me.pts, them.pts], res, ranked: d.ranked,
          ...(d.status === 'forfeit' ? { ff: 1 } : {}), ...(me.after !== undefined ? { d: Math.round(me.after - me.before) } : {}), ...tn,
        });
      }
      if (res === 'x') continue;
      const h = p.h2h.get(them.u) ?? p.h2h.set(them.u, [them.u, 0, 0]).get(them.u);
      h[res === 'w' ? 1 : 2]++;
    }
  }
  for (const p of profiles.values()) p.h2h = [...p.h2h.values()].sort((a, b) => b[1] + b[2] - a[1] - a[2] || b[1] - a[1] || a[0] - b[0]);

  const events = all.filter(d => !(d.size > 1) && d.ranked && d.winner && d.end).slice(0, FEED_DUELS).map(d => {
    const [won, lost] = d.players[0].u === d.winner ? d.players : [d.players[1], d.players[0]];
    return {
      t: d.end, k: 'duel', u: won.u, v: lost.u, d: d.id, sc: [won.pts, lost.pts],
      ...(won.after !== undefined ? { r: Math.round(won.after - won.before) } : {}), ...(d.status === 'forfeit' ? { ff: 1 } : {}),
    };
  });

  return {
    file: { ladder, live, recent, total: all.length, maps: mapsOf(recent) },
    pages,
    profiles,
    mapIds: [...new Set(all.flatMap(mapsIn))],
    events,
    summary: { live: live.length, players: ladder.length, total: all.length, leader: rated[0]?.u ?? null },
  };
}

/**
 * The maps duels were played on and the ones their teams banned, from the bot's files as they are: for neededMapIds,
 * before anything is filtered.
 */
export function duelMapIds(duels) {
  const ids = (list, key) => (Array.isArray(list) ? list : []).map(x => osuId(x?.[key])).filter(Boolean);
  return (duels?.matches ?? []).flatMap(d => [...ids(d?.rounds, 'beatmapId'), ...ids(d?.bans, 'beatmapId')]);
}
