// Tests for a tournament's bracket (tournaments/bracket.js): the draw for every size, seeding, byes, what a result
// moves, and the final places. Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, drawBracket, seedOrder, standings } from './bracket.js';
import { BRACKETS, PLACES, bracketRounds, matchTotal, matchesIn } from './rules.js';

/** A random number generator that gives the same numbers every run. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Teams 1…count, the id being the seed. */
const teamsOf = count => Array.from({ length: count }, (_, i) => i + 1);
const draw = (bracket, places, count = places, third = false) => drawBracket({ bracket, places, third, seeds: teamsOf(count) });
const DONE = new Set(['done', 'forfeit', 'bye', 'skipped']);

/**
 * Plays a bracket to its end: `pick(match)` names the winning side of each ready match, lowest `n` first. Returns the
 * matches and the pairings in the order they were played ([n, br, [team, team], winner]).
 */
function play(matches, pick, until = () => false) {
  let now = matches.map(m => ({ ...m }));
  const log = [];
  for (;;) {
    const next = now.find(m => m.status === 'ready');
    if (!next || until(next)) break;
    const won = pick(next);
    log.push([next.n, next.br, [...next.teams], next.teams[won]]);
    const changed = advance(now, next.n, won);
    now = now.map(m => changed.find(c => c.n === m.n) ?? m);
  }
  return { matches: now, log };
}
const better = m => (m.teams[0] < m.teams[1] ? 0 : 1); // the higher seed wins
const placesOf = (matches, count, opts) => standings(matches, teamsOf(count), opts);
const sorted = places => Object.values(places).sort((a, b) => a - b);

test('the first round’s seeds: 1 v 8, 4 v 5, 2 v 7, 3 v 6, and the same fold for every size', () => {
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual(seedOrder(16), [1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11]);
  for (const places of PLACES) {
    const order = seedOrder(places);
    assert.deepEqual([...order].sort((a, b) => a - b), teamsOf(places));
    // Every pair adds up to places + 1, and the top two seeds are in opposite halves.
    for (let i = 0; i < places; i += 2) assert.equal(order[i] + order[i + 1], places + 1);
    assert.ok(order.indexOf(1) < places / 2 && order.indexOf(2) >= places / 2);
  }
  assert.deepEqual(draw('se', 8).filter(m => m.br === 'w1').map(m => m.teams), [[1, 8], [4, 5], [2, 7], [3, 6]]);
  assert.deepEqual(draw('de', 4).filter(m => m.br === 'w1').map(m => m.teams), [[1, 4], [2, 3]]);
});

test('every size and both brackets: the matches a full bracket has, numbered in the order they can be played', () => {
  for (const bracket of BRACKETS) for (const places of PLACES) for (const third of bracket === 'se' ? [false, true] : [false]) {
    const matches = draw(bracket, places, places, third);
    const label = `${bracket} ${places}${third ? ' third' : ''}`;
    assert.equal(matches.filter(m => m.br !== 'gf2').length, matchTotal(bracket, places, third), label);
    assert.deepEqual(matches.map(m => m.n), matches.map((_, i) => i + 1), label);
    const order = [...bracketRounds(bracket, places), ...(third ? ['3rd'] : []), ...(bracket === 'de' ? ['gf2'] : [])];
    assert.deepEqual([...new Set(matches.map(m => m.br))], order, label);
    for (const br of order) {
      const inRound = matches.filter(m => m.br === br);
      assert.equal(inRound.length, matchesIn(br, bracket, places), `${label} ${br}`);
      assert.deepEqual(inRound.map(m => m.at), inRound.map((_, i) => i), `${label} ${br}`);
    }
    // A full bracket has no byes: the first round is ready, the rest waits, each for matches before it.
    for (const m of matches) {
      assert.equal(m.status, m.br === 'w1' ? 'ready' : 'waiting', `${label} match ${m.n}`);
      assert.deepEqual(Object.keys(m), ['n', 'br', 'at', 'teams', 'from', 'status']);
      for (const from of m.from) if (from) assert.ok(from.match < m.n && ['winner', 'loser'].includes(from.took), `${label} match ${m.n}`);
      if (m.br !== 'w1') assert.ok(m.from[0] && m.from[1], `${label} match ${m.n}`);
    }
    // Every match but the last ones feeds another, and nothing is fed twice from the same place.
    const feeds = matches.flatMap(m => m.from.filter(Boolean).map(f => `${f.match}:${f.took}`));
    assert.equal(new Set(feeds).size, feeds.length, label);
  }
});

test('the top two seeds can only meet in the final, and the top four in the semifinals', () => {
  for (const bracket of BRACKETS) for (const places of PLACES) {
    const { matches, log } = play(draw(bracket, places), better);
    const final = log.find(([, br]) => br === (bracket === 'se' ? bracketRounds('se', places).at(-1) : 'gf'));
    assert.deepEqual([...final[2]].sort((a, b) => a - b), [1, 2], `${bracket} ${places}`);
    const meetings = log.filter(([, , teams]) => teams.includes(1) && teams.includes(2));
    assert.equal(meetings.length, bracket === 'se' ? 1 : 2, `${bracket} ${places}`); // double: the winners' final, then the grand final
    if (places >= 8) {
      const semis = log.filter(([, br]) => br === `w${Math.log2(places) - 1}`).map(([, , teams]) => [...teams].sort((a, b) => a - b));
      assert.deepEqual(semis, [[1, 4], [2, 3]], `${bracket} ${places}`);
    }
    // The seeds hold: 1 wins, 2 is second.
    const { places: got, over } = placesOf(matches, places, { bracket });
    assert.equal(over, true);
    assert.deepEqual([got[1], got[2]], [1, 2]);
    if (bracket === 'de') assert.deepEqual([got[3], got[4]], [3, 4]);
  }
});

test('single elimination, eight places: byes for the top seeds with 7, 6 and 5 teams', () => {
  const w = (matches, br) => matches.filter(m => m.br === br).map(m => [m.status, m.teams]);
  // Seven: seed 1 has nobody to play and is in the semifinal already.
  let matches = draw('se', 8, 7);
  assert.deepEqual(w(matches, 'w1'), [['bye', [1, null]], ['ready', [4, 5]], ['ready', [2, 7]], ['ready', [3, 6]]]);
  assert.deepEqual(w(matches, 'w2'), [['waiting', [1, null]], ['waiting', [null, null]]]);
  // Six: seeds 1 and 2.
  matches = draw('se', 8, 6);
  assert.deepEqual(w(matches, 'w1'), [['bye', [1, null]], ['ready', [4, 5]], ['bye', [2, null]], ['ready', [3, 6]]]);
  assert.deepEqual(w(matches, 'w2'), [['waiting', [1, null]], ['waiting', [2, null]]]);
  // Five: seeds 1, 2 and 3, and 2 v 3 is ready at the draw.
  matches = draw('se', 8, 5);
  assert.deepEqual(w(matches, 'w1'), [['bye', [1, null]], ['ready', [4, 5]], ['bye', [2, null]], ['bye', [3, null]]]);
  assert.deepEqual(w(matches, 'w2'), [['waiting', [1, null]], ['ready', [2, 3]]]);
  const changed = advance(matches, 2, 1);
  assert.deepEqual(changed.map(m => [m.n, m.status, m.teams, m.won ?? null]), [[2, 'done', [4, 5], 1], [5, 'ready', [1, 5], null]]);
  // The match that lost was the first round's only one: its loser is fifth of five.
  const after = matches.map(m => changed.find(c => c.n === m.n) ?? m);
  assert.deepEqual(placesOf(after, 5, { bracket: 'se' }), { places: { 1: null, 2: null, 3: null, 4: 5, 5: null }, over: false });

  // Four teams in eight places: the whole first round is byes, and the semifinals are 1 v 4 and 2 v 3.
  matches = draw('se', 8, 4);
  assert.deepEqual(w(matches, 'w1').map(([status]) => status), ['bye', 'bye', 'bye', 'bye']);
  assert.deepEqual(w(matches, 'w2'), [['ready', [1, 4]], ['ready', [2, 3]]]);
  // And in 32: three rounds of byes, some with nobody in them at all.
  matches = draw('se', 32, 4);
  assert.deepEqual(matches.filter(m => m.status === 'ready').map(m => [m.br, m.teams]), [['w4', [1, 4]], ['w4', [2, 3]]]);
  assert.equal(matches.filter(m => m.status === 'bye' && m.teams[0] === null && m.teams[1] === null).length, 12 + 4);
});

test('double elimination: a bye leaves a hole in the losers’ bracket, which closes as results come in', () => {
  // Five teams of eight: only 4 v 5 is played in the first round.
  const matches = draw('de', 8, 5);
  const at = (list, br, i) => list.find(m => m.br === br && m.at === i);
  assert.deepEqual(matches.filter(m => m.br === 'w1').map(m => m.status), ['bye', 'ready', 'bye', 'bye']);
  // Losers' round 1: one match waits for 4 v 5's loser with nobody to meet them; the other never has anyone.
  assert.deepEqual([at(matches, 'l1', 0).status, at(matches, 'l1', 0).teams], ['waiting', [null, null]]);
  assert.deepEqual([at(matches, 'l1', 1).status, at(matches, 'l1', 1).teams], ['bye', [null, null]]);
  assert.deepEqual([at(matches, 'w2', 1).status, at(matches, 'w2', 1).teams], ['ready', [2, 3]]);

  // 4 beats 5: 5 drops, has a bye through losers' round 1, and waits in round 2 for a semifinal's loser.
  const changed = advance(matches, at(matches, 'w1', 1).n, 0);
  const after = matches.map(m => changed.find(c => c.n === m.n) ?? m);
  assert.deepEqual([at(after, 'w2', 0).status, at(after, 'w2', 0).teams], ['ready', [1, 4]]);
  assert.deepEqual([at(after, 'l1', 0).status, at(after, 'l1', 0).teams], ['bye', [null, 5]]);
  assert.deepEqual([at(after, 'l2', 0).status, at(after, 'l2', 0).teams], ['waiting', [5, null]]);
  // The input wasn't touched.
  assert.equal(at(matches, 'l1', 0).status, 'waiting');

  for (const count of [5, 6, 7]) {
    const { matches: ended, log } = play(draw('de', 8, count), better);
    const { places, over } = placesOf(ended, count, { bracket: 'de' });
    assert.equal(over, true, `${count} teams`);
    // Everyone is placed, 1 and 2 as seeded, and nobody played a match that had one side.
    assert.ok(Object.values(places).every(p => Number.isInteger(p)), `${count} teams`);
    assert.deepEqual([places[1], places[2], places[3], places[4]], [1, 2, 3, 4], `${count} teams`);
    assert.ok(log.every(([, , teams]) => teams[0] !== null && teams[1] !== null));
    // Every team but the winner lost twice.
    for (const team of teamsOf(count)) {
      const lost = log.filter(([, , teams, winner]) => teams.includes(team) && winner !== team).length;
      assert.equal(lost, team === 1 ? 0 : 2, `${count} teams, team ${team}`);
    }
  }
});

test('the grand final: one match when the winners’ champion wins it, two when the losers’ champion does', () => {
  for (const places of PLACES) {
    // Up to the grand final, the higher seed wins: it's 1 (from the winners' side) against 2.
    const upTo = play(draw('de', places), better, m => m.br === 'gf');
    const before = upTo.matches;
    const gf = before.find(m => m.br === 'gf'), gf2 = before.find(m => m.br === 'gf2');
    assert.deepEqual([gf.status, gf.teams, gf2.status, gf2.teams], ['ready', [1, 2], 'waiting', [null, null]], `${places}`);
    assert.deepEqual(gf2.from, [{ match: gf.n, took: 'loser' }, { match: gf.n, took: 'winner' }]);
    assert.equal(placesOf(before, places, { bracket: 'de' }).over, false);

    // The winners' champion wins: over, and the second match is skipped.
    const straight = before.map(m => advance(before, gf.n, 0).find(c => c.n === m.n) ?? m);
    assert.equal(straight.find(m => m.br === 'gf2').status, 'skipped');
    let result = placesOf(straight, places, { bracket: 'de' });
    assert.deepEqual([result.over, result.places[1], result.places[2]], [true, 1, 2]);

    // The losers' champion wins: nobody is placed yet, and the second match is on, same sides.
    const reset = before.map(m => advance(before, gf.n, 1).find(c => c.n === m.n) ?? m);
    assert.deepEqual([reset.find(m => m.br === 'gf2').status, reset.find(m => m.br === 'gf2').teams], ['ready', [1, 2]]);
    result = placesOf(reset, places, { bracket: 'de' });
    assert.deepEqual([result.over, result.places[1], result.places[2]], [false, null, null]);
    for (const won of [0, 1]) {
      const ended = reset.map(m => advance(reset, gf2.n, won).find(c => c.n === m.n) ?? m);
      result = placesOf(ended, places, { bracket: 'de' });
      assert.deepEqual([result.over, result.places[1], result.places[2]], won === 0 ? [true, 1, 2] : [true, 2, 1]);
    }
  }
});

test('the match for third place: between the semifinals’ losers, and 3 and 4 come from it', () => {
  for (const places of PLACES) {
    const matches = draw('se', places, places, true);
    const third = matches.at(-1);
    const semis = matches.filter(m => m.br === `w${Math.log2(places) - 1}`);
    assert.equal(third.br, '3rd');
    assert.deepEqual(third.from, semis.map(m => ({ match: m.n, took: 'loser' })));
    const { matches: ended, log } = play(matches, better);
    assert.deepEqual(log.find(([, br]) => br === '3rd')[2], [4, 3]);
    const { places: got, over } = placesOf(ended, places, { bracket: 'se', third: true });
    assert.deepEqual([over, got[1], got[2], got[3], got[4]], [true, 1, 2, 3, 4]);
    // While it's still to play, the semifinals' losers have no place; without it they share third.
    const open = ended.map(m => (m.br === '3rd' ? { ...m, status: 'ready', won: undefined } : m));
    assert.deepEqual([placesOf(open, places, { bracket: 'se', third: true }).places[3], placesOf(open, places, { bracket: 'se', third: true }).over], [null, false]);
    const without = play(draw('se', places), better).matches;
    const shared = placesOf(without, places, { bracket: 'se' }).places;
    assert.deepEqual([shared[3], shared[4]], [3, 3]);
  }
});

/** The places a full bracket hands out, lowest first. */
function expectedPlaces(bracket, places, third) {
  const k = Math.log2(places);
  if (bracket === 'se') {
    const out = [1, 2, ...(third ? [3, 4] : [3, 3])];
    for (let left = 4; left < places; left *= 2) for (let i = 0; i < left; i++) out.push(left + 1);
    return out;
  }
  // Double: 1, 2, 3, 4, then the losers' rounds in pairs, each round's losers sharing a place.
  const out = [1, 2];
  let place = 3;
  for (let round = 2 * k - 2; round >= 1; round--) {
    const count = matchesIn(`l${round}`, 'de', places);
    for (let i = 0; i < count; i++) out.push(place);
    place += count;
  }
  return out.sort((a, b) => a - b);
}

test('whole tournaments with random results: every size, both brackets, full and short of teams', () => {
  assert.deepEqual(expectedPlaces('de', 16), [1, 2, 3, 4, 5, 5, 7, 7, 9, 9, 9, 9, 13, 13, 13, 13]);
  assert.deepEqual(expectedPlaces('se', 8, false), [1, 2, 3, 3, 5, 5, 5, 5]);
  const rand = seeded(20261213);
  for (const bracket of BRACKETS) for (const places of PLACES) for (const third of bracket === 'se' ? [false, true] : [false]) {
    for (let run = 0; run < 40; run++) {
      // Half the runs are full; the rest have anything from four teams up.
      const count = run % 2 === 0 ? places : 4 + Math.floor(rand() * (places - 3));
      const label = `${bracket} ${places}${third ? ' third' : ''}, ${count} teams, run ${run}`;
      const drawn = drawBracket({ bracket, places, third, seeds: teamsOf(count) });
      // Nobody is drawn twice, and everybody is drawn.
      const first = drawn.filter(m => m.br === 'w1').flatMap(m => m.teams).filter(t => t !== null);
      assert.deepEqual(first.sort((a, b) => a - b), teamsOf(count), label);
      const { matches, log } = play(drawn, () => (rand() < 0.5 ? 0 : 1));
      const { places: got, over } = standings(matches, teamsOf(count), { bracket, third });
      assert.equal(over, true, label);
      assert.ok(matches.every(m => DONE.has(m.status)), label);
      assert.ok(Object.values(got).every(p => Number.isInteger(p) && p >= 1), label);
      assert.equal(sorted(got).filter(p => p === 1).length, 1, label);
      assert.equal(sorted(got).filter(p => p === 2).length, 1, label);
      if (count === places) assert.deepEqual(sorted(got), expectedPlaces(bracket, places, third), label);
      // A played match always had two teams, and no team plays itself.
      assert.ok(log.every(([, , teams]) => teams[0] !== null && teams[1] !== null && teams[0] !== teams[1]), label);
      const losses = team => log.filter(([, , teams, winner]) => teams.includes(team) && winner !== team).length;
      const champion = Number(Object.keys(got).find(team => got[team] === 1));
      for (const team of teamsOf(count)) {
        if (bracket === 'de') assert.equal(losses(team), team === champion ? losses(champion) : 2, label);
        else if (!third) assert.equal(losses(team), team === champion ? 0 : 1, label);
        // Out for good once placed: no match after a team's last loss.
        const last = log.findLastIndex(([, , teams]) => teams.includes(team));
        if (team !== champion && bracket === 'de') assert.notEqual(log[last][3], team, label);
      }
      if (bracket === 'de') assert.ok(losses(champion) <= 1, label);
      // The champion won the last match played (the match for third place comes after the final).
      assert.equal(log.findLast(([, br]) => br !== '3rd')[3], champion, label);
      // A better place never went out earlier than a worse one (double elimination's order of rounds).
      if (bracket === 'de' && count === places) {
        const outAt = team => log.findLastIndex(([, , teams]) => teams.includes(team));
        for (const a of teamsOf(count)) for (const b of teamsOf(count)) if (got[a] < got[b] && got[b] > 2) assert.ok(outAt(a) > outAt(b) || got[a] <= 2, label);
      }
    }
  }
});

test('dropping into the losers’ bracket never brings an immediate rematch', () => {
  const rand = seeded(7);
  for (const places of [8, 16, 32]) {
    for (let run = 0; run < 60; run++) {
      const { log } = play(draw('de', places), () => (rand() < 0.5 ? 0 : 1));
      const met = new Set();
      for (const [, br, teams] of log) {
        const pair = [...teams].sort((a, b) => a - b).join('v');
        // The first drop for 8 places, the first two for 16 and 32: two teams that have met can't meet again there.
        if (br === 'l2' || (br === 'l4' && places >= 16)) assert.ok(!met.has(pair), `${places} places, ${br}: ${pair} again`);
        met.add(pair);
      }
    }
  }
});

test('a forfeit moves the bracket as a played match does', () => {
  const matches = draw('se', 4);
  const changed = advance(matches, 1, 1, 'forfeit');
  assert.deepEqual(changed.map(m => [m.n, m.status, m.teams]), [[1, 'forfeit', [1, 4]], [3, 'waiting', [4, null]]]);
  const after = matches.map(m => changed.find(c => c.n === m.n) ?? m);
  assert.equal(standings(after, [1, 2, 3, 4], { bracket: 'se' }).places[1], 3);
  // Teams can be given as objects with an id.
  assert.deepEqual(Object.keys(standings(after, [{ id: 7 }, { id: 9 }], { bracket: 'se' }).places), ['7', '9']);
});
