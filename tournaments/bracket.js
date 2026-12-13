// A tournament's bracket, the pure part: every match of a single or double elimination bracket from the seeds, what a
// result does to the matches after it, and where each team finished. The endpoints keep the matches (tournaments/
// store.js) and add what a bracket doesn't know: times, points, duels. No clock, no storage, nothing random.
//
// A match here is the contract's Match (web/src/client/tournaments.ts) without its scheduling fields:
//   { n, br, at, teams: [id or null, id or null], from: [Feed or null, Feed or null], status }
// `n` counts from 1 in the order of rules.js bracketRounds, then the match for third place ('3rd'), then the grand
// final's second match ('gf2'): every match comes after the ones that feed it. A Feed is { match, took: 'winner' |
// 'loser' }. A decided match also has `won` (0 or 1), which advance() sets and standings() reads.
//
// Byes: a side with no team and nothing that could still bring one is empty for good. A match with one such side, or
// two, is a 'bye': nothing is played, a lone team goes through as its winner, and nobody comes out of it as its loser.
// That cascades, at the draw and after every result: in double elimination a first-round bye leaves a hole in the
// losers' bracket, which is a bye there too once its other side is known.

import { bracketRounds, depthOf, matchesIn } from './rules.js';

/** Statuses a match never leaves. */
const DECIDED = new Set(['done', 'forfeit', 'bye', 'skipped']);
const played = m => m.status === 'done' || m.status === 'forfeit';

/**
 * The seeds of the first round, in bracket order: [1, 8, 4, 5, 2, 7, 3, 6] for eight places, so match 0 is 1 v 8 and
 * the top two seeds are in opposite halves. Each doubling puts every seed against the one that makes the round's sum.
 */
export function seedOrder(places) {
  let order = [1, 2];
  while (order.length < places) {
    const sum = order.length * 2 + 1;
    order = order.flatMap(seed => [seed, sum - seed]);
  }
  return order;
}

// Which winners' match's loser drops into losers' match `i` of a round with `m` matches. The first drop keeps a team
// away from the one it has just beaten (who is waiting in the losers' bracket straight below it); the later ones are
// crossed so that two teams that have met stay apart as long as the bracket's size allows.
const DROP = {
  natural: i => i,
  reverse: (i, m) => m - 1 - i,
  halves: (i, m) => (m === 1 ? 0 : (i + m / 2) % m), // the second half first
  flip: (i, m) => (m === 1 ? 0 : i < m / 2 ? m / 2 - 1 - i : m + m / 2 - 1 - i), // each half back to front
};
/** How the losers of winners' rounds 2, 3, … drop, by the bracket's places. */
const DROPS = { 2: [], 4: ['natural'], 8: ['reverse', 'natural'], 16: ['flip', 'reverse', 'natural'], 32: ['reverse', 'halves', 'natural', 'natural'] };

/** What a decided match sends down a feed: { known, team }. `team` null with `known` is "nobody, for good". */
function outcome(feeder, took) {
  if (feeder.status === 'bye') return { known: true, team: took === 'winner' ? feeder.teams[0] ?? feeder.teams[1] ?? null : null };
  if (played(feeder)) return { known: true, team: feeder.teams[took === 'winner' ? feeder.won : 1 - feeder.won] ?? null };
  if (feeder.status === 'skipped') return { known: true, team: null };
  return { known: false, team: null };
}

/**
 * Brings every waiting match up to the ones before it, in place: sides whose feeding match is decided get their team
 * (or stay empty for good), and a match with both sides settled becomes 'ready' or a 'bye'. One pass does it, as a
 * match's feeders always have a lower `n`.
 */
function settle(matches) {
  const byN = new Map(matches.map(m => [m.n, m]));
  for (const m of matches) {
    if (m.status !== 'waiting') continue;
    if (m.br === 'gf2') {
      // The same two teams again, and only if the losers' side (side 1) won the first.
      const gf = byN.get(m.from[0].match);
      if (played(gf) && gf.won === 1) { m.teams = [...gf.teams]; m.status = 'ready'; } else if (DECIDED.has(gf.status)) m.status = 'skipped';
      continue;
    }
    let open = false;
    const teams = [...m.teams];
    for (const side of [0, 1]) {
      if (teams[side] !== null || !m.from[side]) continue;
      const sent = outcome(byN.get(m.from[side].match), m.from[side].took);
      if (sent.known) teams[side] = sent.team; else open = true;
    }
    m.teams = teams;
    if (!open) m.status = teams[0] !== null && teams[1] !== null ? 'ready' : 'bye';
  }
  return matches;
}

/**
 * Every match of a bracket.
 *   bracket  'se' or 'de'
 *   places   4, 8, 16 or 32
 *   third    single elimination: a match for third place between the semifinals' losers
 *   seeds    team ids, the first seed first; fewer than `places` gives the top seeds the byes
 * Double elimination: the first round's losers pair up in the losers' bracket; each later winners' round's losers drop
 * in against its survivors; the winners' final's loser plays the losers' final; 'gf' is the winners' champion (side 0)
 * against the losers' champion; 'gf2' is there from the start and is played only if the losers' champion wins 'gf'.
 */
export function drawBracket({ bracket, places, third = false, seeds }) {
  const k = depthOf(places);
  const order = seedOrder(places);
  const matches = [];
  const at = new Map();
  const add = (br, i, teams, from) => {
    const match = { n: matches.length + 1, br, at: i, teams, from, status: 'waiting' };
    matches.push(match);
    at.set(`${br}:${i}`, match);
  };
  const feed = (br, i, took) => ({ match: at.get(`${br}:${i}`).n, took });
  const none = () => [null, null];
  for (const br of bracketRounds(bracket, places)) {
    const count = matchesIn(br, bracket, places);
    const round = Number(br.slice(1));
    for (let i = 0; i < count; i++) {
      if (br === 'gf') add(br, i, none(), [feed(`w${k}`, 0, 'winner'), feed(`l${2 * k - 2}`, 0, 'winner')]);
      else if (br === 'w1') add(br, i, [seeds[order[2 * i] - 1] ?? null, seeds[order[2 * i + 1] - 1] ?? null], none());
      else if (br[0] === 'w') add(br, i, none(), [feed(`w${round - 1}`, 2 * i, 'winner'), feed(`w${round - 1}`, 2 * i + 1, 'winner')]);
      else if (br === 'l1') add(br, i, none(), [feed('w1', 2 * i, 'loser'), feed('w1', 2 * i + 1, 'loser')]);
      else if (round % 2 === 0) {
        // A drop round: the losers' bracket's survivors against the losers of winners' round round / 2 + 1.
        const winners = round / 2 + 1;
        add(br, i, none(), [feed(`l${round - 1}`, i, 'winner'), feed(`w${winners}`, DROP[DROPS[places][winners - 2]](i, count), 'loser')]);
      } else add(br, i, none(), [feed(`l${round - 1}`, 2 * i, 'winner'), feed(`l${round - 1}`, 2 * i + 1, 'winner')]);
    }
  }
  if (bracket === 'se' && third && k >= 2) add('3rd', 0, none(), [feed(`w${k - 1}`, 0, 'loser'), feed(`w${k - 1}`, 1, 'loser')]);
  // Side 0 stays the winners' champion: by then the first match's loser.
  if (bracket === 'de') add('gf2', 0, none(), [feed('gf', 0, 'loser'), feed('gf', 0, 'winner')]);
  return settle(matches);
}

/**
 * A result: match `n` was won by side `won` (0 or 1). Returns the matches it changed, as new objects (`matches` isn't
 * touched): match `n` itself, with `won` and `status` ('done', or 'forfeit' when told so); the matches it feeds, with
 * the winner (and where a feed takes it, the loser) in place and 'ready' once both sides are; the byes that follow
 * from it; and the grand final's second match, 'ready' or 'skipped'.
 */
export function advance(matches, n, won, status = 'done') {
  const next = matches.map(m => ({ ...m, teams: [...m.teams] }));
  const match = next.find(m => m.n === n);
  match.status = status;
  match.won = won;
  settle(next);
  return next.filter((m, i) => m.n === n || m.status !== matches[i].status || m.teams[0] !== matches[i].teams[0] || m.teams[1] !== matches[i].teams[1]);
}

/**
 * Where each team stands: { places: { [team id]: place or null }, over }. A place is given once it can't change: 1
 * and 2 from the final (the grand final, or its second match when the losers' side won the first); in single
 * elimination 3 and 4 from the match for third place, or 3 for both semifinals' losers without one, then 5 for the
 * quarterfinals' losers, 9, 17; in double elimination 3 for the losers' final's loser, 4, then 5, 7, 9, 13, 17, 25,
 * shared by the teams that went out in the same round. Null for a team still in it. `over`: no match is left.
 *   matches  the bracket's, with `won` on the decided ones
 *   teams    the team ids (or teams with an `id`) to answer for
 */
export function standings(matches, teams, { bracket, third = false } = {}) {
  const k = Math.max(1, ...matches.filter(m => m.br[0] === 'w').map(m => Number(m.br.slice(1))));
  const places = 2 ** k;
  const out = Object.fromEntries(teams.map(t => [typeof t === 'object' && t !== null ? t.id : t, null]));
  const put = (team, place) => { if (team !== null && team !== undefined && Object.hasOwn(out, team)) out[team] = place; };
  // The losers' final's loser is third; each round before it adds the teams that went out in the round after.
  const losersPlace = round => {
    let place = 3;
    for (let later = 2 * k - 2; later > round; later--) place += matchesIn(`l${later}`, 'de', places);
    return place;
  };
  for (const m of matches) {
    const round = Number(m.br.slice(1));
    if (m.status === 'bye') {
      // A last match nobody could contest still names its place.
      const lone = m.teams[0] ?? m.teams[1] ?? null;
      if (m.br === '3rd') put(lone, 3);
      else if (m.br === 'gf' || (bracket === 'se' && m.br === `w${k}`)) put(lone, 1);
      continue;
    }
    if (!played(m)) continue;
    const winner = m.teams[m.won], loser = m.teams[1 - m.won];
    if (m.br === '3rd') { put(winner, 3); put(loser, 4); }
    else if (m.br === 'gf2' || (m.br === 'gf' && m.won === 0)) { put(winner, 1); put(loser, 2); }
    else if (m.br === 'gf') continue; // the losers' side won: the second match decides
    else if (m.br[0] === 'l') put(loser, losersPlace(round));
    else if (bracket !== 'se') continue; // a winners' round's loser drops, and is still in it
    else if (round === k) { put(winner, 1); put(loser, 2); }
    else if (!(third && round === k - 1)) put(loser, places / 2 ** round + 1);
  }
  return { places: out, over: matches.every(m => DECIDED.has(m.status)) };
}
