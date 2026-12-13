// Made-up tournaments for the view tests, in the shapes the endpoints answer with (web/src/client/tournaments.ts): the
// bracket is the real one (tournaments/bracket.js drawBracket and advance), the rounds the real defaults
// (tournaments/rules.js). `ids` are players on the site (the core pack's), 16 at least; `now` is unix seconds.

import { drawBracket, advance, standings } from '../../tournaments/bracket.js';
import { addDays, dayOf, defaultStages, defaultTime, roundOf } from '../../tournaments/rules.js';
import { SHAPES, modOf, slotsOf } from '../../tournaments/pools.js';

// The views only need these player columns. Keep previews and tests usable on a checkout without exported packs.
export function sampleCore() {
  const name = ['Eclipse', 'Kiwi', 'Alfama', 'Figo', 'Moonlit', 'Zero', 'Rosa', 'Mirtilo', 'Manga', 'Lime',
    'Rain', 'Blueberry', 'Norte', 'Laranja', 'Peach', 'Maracujá'];
  return {
    info: { generatedAt: [Date.parse('2026-12-13T18:00:00Z') / 1000] },
    players: {
      rows: name.length, id: name.map((_, i) => 100 + i), name, pp: name.map((_, i) => 800000 - i * 23000),
      colour: [], colourUntil: [], avatar64: [], avatar128: [],
    },
  };
}

export const NAME = 'Taça de <Inverno> 2v2';
export const TEAM_NAMES = ['Prato <Cheio>', 'Fruta da Época', 'Os Apanhadores', 'Banana Split', 'Salada Mista', 'Cesto Roto', 'Quinta Feira', 'Último Fruto'];

const RULES = { counts: SHAPES.standard, stars: [5, 6.2], longest: 300, source: 'otr', tournament: null, converts: false, preferFresh: false, avoidEarlier: true };

/** A pool whose maps are made up: beatmap ids from `base`, one set each. */
export const poolOf = (base, counts = SHAPES.standard) => slotsOf(counts).map((slot, i) => ({
  slot, mod: modOf(slot), map: base + i, set: base + 500 + i, artist: 'Artist', title: `Title <${slot}>`, version: 'Overdose', mapper: 'Mapper',
  stars: 5 + (i % 10) / 10, approx: slot.startsWith('DT'), length: 150 + i * 5, bpm: 180, convert: false, from: i === 0 ? 'own' : 'deal', kept: i === 0, games: 12 + i, tournaments: 3,
}));

function roundsFor(bracket, places, closeDay, { maps = 'pool', shown = 1 } = {}) {
  return defaultStages(bracket, places).map((stage, i) => ({
    n: i + 1, name: '', covers: stage.covers, first: addDays(closeDay, 1 + i * 7), last: addDays(closeDay, 7 + i * 7), bestOf: i === 0 ? 5 : 7, bans: 1,
    maps, ready: maps !== null, show: 'before', shown: i < shown, rolled: maps === 'rolled' ? { stars: null, mods: ['NM', 'HD', 'HR', 'DT'], converts: 'some', rerolls: 1 } : null,
    rules: maps === 'pool' ? RULES : null, pool: maps === 'pool' ? poolOf(1000 * (i + 1)) : null,
  }));
}

const base = (over = {}) => ({
  id: 7, name: NAME, note: 'Bring a <friend>.', creator: 0, status: 'signups', reason: null, size: 2, bracket: 'de', places: 8, third: false, seeding: 'pp', mode: 'captains',
  rankLimit: null, close: 0, fee: 100, prize: 1000, split: 3, extra: 'A <mug> for the winners', pot: 1000, created: 0, opened: 0, drawn: null, ended: null,
  rounds: [], teams: [], solo: [], looking: [], matches: [], ...over,
});

const you = (id, over = {}) => ({ id, admin: false, organiser: false, eligible: true, why: null, team: null, state: 'none', invites: [], refused: null, ...over });

/**
 * { now, ids, signups, playing, finished, draft, opening, solo, list, you }: tournaments at each point of their life,
 * the list's answer, and `you(id, over)` for a visitor.
 *   signups   a 2v2, captains' teams: three complete, one forming (ids[6] invited ids[7], who hasn't answered), and
 *             ids[14] asking for a team
 *   playing   the same tournament drawn with eight teams: the first winners' round played (team 1 by forfeit), one
 *             match live, one with a proposed time
 *   finished  a 1v1 single elimination of four, with a match for third place
 *   draft     an organiser's draft with no maps for its second round
 *   solo      a 3v3 whose teams are drawn: five signed up alone
 */
export function tournamentData(ids, now) {
  const today = dayOf(now);
  const creator = ids[15];
  const close = now + 3 * 86400;

  // ---- Sign-ups open ----
  const team = (id, name, members, { status = 'in', seed = null, invited = [] } = {}) => ({
    id, name, captain: members[0], seed, status, place: null, players: [...members.map(u => ({ u, state: 'in' })), ...invited.map(u => ({ u, state: 'invited' }))],
  });
  const signups = base({
    creator, close, created: now - 5 * 86400, opened: now - 4 * 86400, rounds: roundsFor('de', 8, dayOf(close), { shown: 0 }), pot: 1000 + 6 * 100,
    teams: [team(1, TEAM_NAMES[0], [ids[0], ids[1]]), team(2, TEAM_NAMES[1], [ids[2], ids[3]]), team(3, TEAM_NAMES[2], [ids[4], ids[5]]), team(4, TEAM_NAMES[3], [ids[6]], { status: 'forming', invited: [ids[7]] })],
    looking: [ids[14]],
  });

  // ---- Being played ----
  const closed = now - 2 * 86400;
  const rounds = roundsFor('de', 8, dayOf(closed));
  const teams = TEAM_NAMES.map((name, i) => team(i + 1, name, [ids[2 * i], ids[2 * i + 1]], { seed: i + 1 }));
  let matches = drawBracket({ bracket: 'de', places: 8, seeds: teams.map(t => t.id) }).map(m => {
    const round = rounds.find(r => r.n === roundOf(rounds, m.br));
    return { ...m, round: round.n, time: null, proposal: null, duel: null, mp: null, points: null, won: null, reason: null, live: null };
  });
  const merge = changed => { matches = matches.map(m => ({ ...m, ...(changed.find(c => c.n === m.n) ?? {}) })); };
  const play = (n, won, points, more = {}) => {
    merge(advance(matches, n, won, more.status ?? 'done'));
    matches = matches.map(m => (m.n === n ? { ...m, points, duel: more.duel ?? null, mp: more.mp ?? null, reason: more.reason ?? null } : m));
  };
  // Every match that can be played has its default time, as the endpoints give it.
  const timed = () => { matches = matches.map(m => (m.status === 'ready' && m.time === null ? { ...m, time: defaultTime(rounds.find(r => r.n === m.round)) } : m)); };
  timed();
  const w1 = matches.filter(m => m.br === 'w1').map(m => m.n);
  play(w1[0], 0, [3, 0], { status: 'forfeit', reason: 'Último Fruto didn’t show up.' });
  play(w1[1], 1, [1, 3], { duel: 402, mp: 111222333 });
  play(w1[2], 0, [3, 2], { duel: 9999, mp: 111222334 });
  timed();
  const live = matches.find(m => m.n === w1[3]);
  matches = matches.map(m => (m.n === live.n ? {
    ...m, status: 'live', time: now - 900, mp: 111222335,
    live: { at: now - 30, phase: 'pick', turn: 1, points: [1, 0], bans: [{ team: 1, slot: 'DT1' }, { team: 0, slot: 'HR2' }], picks: [{ team: 0, slot: 'NM1', winnerTeam: 0 }], map: null },
  } : m));
  const next = matches.find(m => m.br === 'w2' && m.status === 'ready');
  if (next) matches = matches.map(m => (m.n === next.n ? { ...m, proposal: { by: 1, time: m.time - 86400 } } : m));
  const playing = base({
    creator, status: 'playing', close: closed, created: now - 12 * 86400, opened: now - 10 * 86400, drawn: closed, rounds, teams, matches, pot: 1000 + 16 * 100,
  });

  // ---- Finished: a 1v1 of four, with a match for third place ----
  const ended = now - 86400;
  const soloTeams = [0, 1, 2, 3].map(i => ({ id: i + 1, name: `p${ids[i]}`, captain: ids[i], seed: i + 1, status: 'in', place: null, players: [{ u: ids[i], state: 'in' }] }));
  const seRounds = roundsFor('se', 4, addDays(today, -20), { maps: 'rolled', shown: 2 });
  let se = drawBracket({ bracket: 'se', places: 4, third: true, seeds: [1, 2, 3, 4] }).map(m => ({
    ...m, round: roundOf(seRounds, m.br), time: ended - 3600, proposal: null, duel: null, mp: null, points: null, won: null, reason: null, live: null,
  }));
  const end = (n, won, points) => {
    const changed = advance(se, n, won);
    se = se.map(m => ({ ...m, ...(changed.find(c => c.n === m.n) ?? {}) })).map(m => (m.n === n ? { ...m, points } : m));
  };
  for (const m of se.filter(x => x.br === 'w1')) end(m.n, 0, [3, 1]);
  end(se.find(m => m.br === 'w2').n, 1, [2, 4]);
  end(se.find(m => m.br === '3rd').n, 0, [3, 0]);
  const { places } = standings(se, [1, 2, 3, 4], { bracket: 'se', third: true });
  const finished = base({
    id: 5, name: 'Solo cup', note: '', creator, status: 'finished', size: 1, bracket: 'se', places: 4, third: true, mode: 'captains', close: now - 20 * 86400, fee: 0, prize: 0, split: 1, extra: '',
    pot: 0, created: now - 30 * 86400, opened: now - 28 * 86400, drawn: now - 20 * 86400, ended, rounds: seRounds, teams: soloTeams.map(t => ({ ...t, place: places[t.id] ?? null })), matches: se,
  });

  // ---- A draft, one waiting for an admin, and one whose teams are drawn ----
  const draftRounds = roundsFor('se', 8, addDays(today, 7), { shown: 0 }).map((r, i) => (i === 1 ? { ...r, maps: null, ready: false, rules: null, pool: null } : r));
  const draft = base({
    id: 9, name: 'Draft cup', note: '', creator, status: 'draft', size: 1, bracket: 'se', places: 8, close: now + 7 * 86400, fee: 0, prize: 0, split: 1, extra: '', pot: 0, created: now - 3600, opened: null,
    rounds: draftRounds,
  });
  const opening = { ...draft, id: 10, name: 'Opening cup', status: 'opening', rounds: roundsFor('se', 8, addDays(today, 7), { shown: 0 }) };
  const solo = base({
    id: 11, name: 'Drawn trios', creator, size: 3, mode: 'draw', close, created: now - 86400, opened: now - 3600, fee: 0, prize: 0, split: 1, extra: '', pot: 0,
    rounds: roundsFor('de', 8, dayOf(close), { shown: 0 }), solo: ids.slice(0, 5).map(u => ({ u, state: 'in' })),
  });

  const brief = (tn, over = {}) => ({
    id: tn.id, name: tn.name, creator: tn.creator, status: tn.status, size: tn.size, bracket: tn.bracket, places: tn.places, mode: tn.mode, close: tn.close, fee: tn.fee, prize: tn.prize,
    pot: tn.pot, extra: tn.extra, first: tn.rounds[0]?.first ?? null, last: tn.rounds.at(-1)?.last ?? null,
    entered: tn.teams.filter(t => t.status === 'in').length + tn.solo.filter(p => p.state === 'in').length, forming: tn.teams.filter(t => t.status === 'forming').length,
    round: tn.status === 'playing' ? 1 : null, rounds: tn.rounds.length, done: tn.matches.filter(m => m.status === 'done' || m.status === 'forfeit').length,
    total: tn.matches.filter(m => m.status !== 'bye' && m.status !== 'skipped' && !(m.br === 'gf2' && m.status === 'waiting')).length,
    winner: tn.status === 'finished' ? (() => { const w = tn.teams.find(t => t.place === 1); return w ? { name: w.name, players: w.players.map(p => p.u) } : null; })() : null, yours: false, ...over,
  });
  /** The list as a visitor gets it: `me` null for signed out. */
  const list = (me = null, { admin = false } = {}) => ({
    now, bananas: true,
    tournaments: [brief(signups), brief({ ...playing, id: 8, name: 'Autumn <cup>' }), brief(finished), brief(solo),
      ...(me === creator || admin ? [brief(draft, { yours: me === creator }), brief(opening, { yours: me === creator })] : [])],
    you: me === null ? null : {
      id: me, admin, pt: true, draft: me === creator ? draft.id : null,
      waiting: [
        ...(me === ids[7] ? [{ kind: 'invite', tournament: signups.id, title: signups.name, team: 4, name: TEAM_NAMES[3], by: ids[6] }] : []),
      ],
    },
  });
  /** A tournament as a visitor gets it: a pool players can't see yet is only its organiser's and an admin's. */
  const one = (tn, visitor = null) => ({
    now, bananas: true, you: visitor,
    tournament: visitor?.organiser || visitor?.admin ? tn : { ...tn, rounds: tn.rounds.map(r => (r.shown ? r : { ...r, pool: null })) },
  });

  return { now, ids, creator, signups, playing, finished, draft, opening, solo, list, one, you, liveMatch: live.n, proposedMatch: next?.n ?? null, forfeitMatch: w1[0], duelMatch: w1[1] };
}
