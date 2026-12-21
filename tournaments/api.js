// The tournaments' endpoints (Pages Functions in functions/api/tournaments call these). The site keeps a tournament:
// its form, who entered, the bracket, when each match is and on which maps; the bot runs each match as a duel and
// reports back, and holds the bananas. What the browser gets and sends is in web/src/client/tournaments.ts (the shapes
// here are that file's); what the bot gets and sends is in its Docs/tournaments-contract.md §3 and §4.
//
//   GET  /api/tournaments                    ListBody: the tournaments, newest first, and what waits for the visitor
//   POST /api/tournaments        { draft }   a signed-in PT player makes a draft (one unfinished tournament each)
//   GET  /api/tournaments/:id                OneBody; a draft is its organiser's and admins' alone (404 for others)
//   PUT  /api/tournaments/:id    { draft }   the organiser changes a draft
//   POST …/:id/send | cancel { reason } | close | seeds { order } | dates { close, rounds } (an admin)
//   PUT  …/:id/pool/:round       a round's maps: { maps: 'rolled', rolled } or { maps: 'pool', rules, show, pool }
//   POST /api/tournaments/lookup { maps: [beatmap ids] }   each as a pools.json tuple, or why it can't be in a pool
//   POST …/:id/enter | withdraw | team { name } | team/rename | team/invite | team/remove | team/answer | looking
//   POST …/:id/match/:n/propose { time } | answer { accept } | set { time } or { won, points, reason }
//   POST …/:id/replace { out, in }
//   GET  /api/tournaments/due, POST /api/tournaments/result, POST /api/tournaments/live     for the bot
//
// Every call that changes a tournament answers the tournament as it is after ({ ok: true, now, bananas, tournament,
// you }); a refusal is { error, code } with a 4xx. Times are unix seconds. Needs the ECONOMY database, and
// OSU_CLIENT_SECRET for anything signed in; without them these answer 503. Bananas (an entry fee, prize money, the
// posting fee) are on only where TOURNAMENT_BANANAS is set to anything but 0, which is for once the bot takes the four
// tournament.* requests: without it a tournament has no fee and no banana prizes, and nothing is queued.

import { sessionOf } from '../signin/session.js';
import { adminIds, isBot, json } from '../economy/api.js';
import { capProblem, line, newRequestId } from '../economy/store.js';
import { CONVERTS, LIMITS, SHOWS, cleanDraft, cleanRolled, datesOff, draftChecks, isDay, passes, roundLabel, teamName, windowOf } from './rules.js';
import { POOL_LIMITS, checkPool, cleanCounts, inSlotOrder, isSlot, modOf, poolPasses, slotFrom, slotsOf } from './pools.js';
import { mapsFor, playersOf } from './data.js';
import * as store from './store.js';

const nowSec = () => Math.floor(Date.now() / 1000);
const refuse = (code, error, status, more = {}) => json({ error, code, ...more }, status);

// A copy of the site without the endpoints answers 503 with no code: that's how the pages tell it from a refusal.
const notHere = () => json({ error: 'Tournaments aren’t set up on this copy of the site.' }, 503);
const SIGN_IN = 'Sign in with osu! first (or again: a sign-in lasts 30 days).';

const bananasOn = env => Boolean(env.TOURNAMENT_BANANAS) && String(env.TOURNAMENT_BANANAS) !== '0';
const idOf = v => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);
const whole = v => (Number.isSafeInteger(v) && v > 0 ? v : null);

// ---- The refusals, in words -----------------------------------------------------------------------------------------

const no = {
  notFound: () => refuse('not_found', 'There’s no such tournament.', 404),
  noMatch: () => refuse('not_found', 'That tournament has no such match.', 404),
  bad: () => refuse('bad_tournament', 'That wasn’t sent in a form the site reads. Reload the page and try again.', 400),
  dataDown: () => refuse('data_unavailable', 'The site’s data couldn’t be read just now. Try again in a minute.', 503),
  notYours: () => refuse('not_yours', 'Only the tournament’s organiser can do that.', 403),
  notDraft: () => refuse('not_draft', 'This tournament has already been published.', 409),
  wrongState: (why = 'That can’t be done at this point of the tournament.') => refuse('wrong_state', why, 409),
  closed: () => refuse('closed', 'Sign-ups have closed.', 409),
  full: () => refuse('full', 'Every place is taken. One opens if someone leaves before sign-ups close.', 409),
  alreadyIn: (you = true) => refuse('already_in', you ? 'You’re in this tournament already.' : 'That player is in this tournament already.', 409),
  notIn: (why = 'You aren’t in this tournament.') => refuse('not_in', why, 409),
  notCaptain: () => refuse('not_captain', 'Only the team’s captain can do that.', 403),
  teamFull: () => refuse('team_full', 'That team has no place left.', 409),
  badName: () => refuse('bad_name', `A team’s name is ${LIMITS.teamName[0]} to ${LIMITS.teamName[1]} characters.`, 400),
  nameTaken: () => refuse('name_taken', 'Another team has that name. Pick a different one.', 409),
  notInvited: (why = 'That invite isn’t there any more.') => refuse('not_invited', why, 409),
  matchDone: () => refuse('match_done', 'That match has been played already.', 409),
  notYourMatch: (why = 'Only the two teams’ players can do that.') => refuse('not_your_match', why, 403),
  badTime: why => refuse('bad_time', why, 400),
  // The bot runs only so many lobbies at once: `free` is the nearest times that still have room.
  busy: free => refuse('busy', `${LIMITS.slotMax} matches start around then already, and the bot runs only so many lobbies at once. Pick another time.`, 409, { free }),
  botOnly: () => refuse('bot_only', 'Only the bot can do that.', 401),
};

// ---- Who's asking ---------------------------------------------------------------------------------------------------

/**
 * Who's asking: { osuId (null when not signed in), admin, db, bananas }, or { response } to send instead. `need` is a
 * call only a signed-in player can make.
 */
async function asker(request, env, now, need = true) {
  if (!env.ECONOMY || (need && !env.OSU_CLIENT_SECRET)) return { response: notHere() };
  const osuId = env.OSU_CLIENT_SECRET ? await sessionOf(request, env, now) : null;
  if (need && !osuId) return { response: refuse('sign_in', SIGN_IN, 401) };
  return { osuId: osuId ?? null, admin: Boolean(osuId) && adminIds(env).includes(osuId), db: env.ECONOMY, bananas: bananasOn(env) };
}

/** A call's JSON body: an object, or null when there's none or it isn't one. */
async function readBody(request, max = 8000) {
  const text = await request.text().catch(() => '');
  if (!text || text.length > max) return null;
  try { const body = JSON.parse(text); return body && typeof body === 'object' && !Array.isArray(body) ? body : null; } catch { return null; }
}

/** The PT players (tournaments/data.js playersOf), or null when the site's data can't be read just now. */
const peopleOf = env => playersOf(env).catch(() => null);

/** Why a player can't enter a tournament: 'not_pt', 'rank' (above its rank limit), or null. */
function whyNot(t, people, osuId) {
  const p = people.get(osuId);
  if (!p) return 'not_pt';
  return t.rank_limit && p.rank !== null && p.rank < t.rank_limit ? 'rank' : null;
}

/** The refusal for a player who can't enter (`you`: the one asking; else someone they named), or null. */
function barred(t, people, osuId, you = true) {
  if (!people) return no.dataDown();
  const why = whyNot(t, people, osuId);
  if (why === 'not_pt') {
    return you ? refuse('not_pt', 'Only PT players on the site can do that: your osu! account isn’t in its list of Portuguese players.', 403)
      : refuse('no_such_player', 'That isn’t a PT player on the site.', 404);
  }
  if (why === 'rank') {
    return refuse('rank', `This tournament is only for players ranked #${t.rank_limit} or lower in Portugal, and ${you ? 'you’re' : 'that player is'} above it.`, 403);
  }
  return null;
}

const insider = (t, who) => who.admin || (who.osuId !== null && t.creator === who.osuId);
/** A tournament that hasn't opened is its organiser's and the admins' alone. */
const visible = (t, who) => insider(t, who) || !(store.PRIVATE.includes(t.status) || (t.status === 'cancelled' && !t.opened));

// ---- What a tournament looks like outside -----------------------------------------------------------------------------

const slotOut = s => ({
  slot: s.slot, mod: s.mod, map: s.map, set: s.set_id, artist: s.artist ?? '', title: s.title ?? '', version: s.version ?? '', mapper: s.mapper ?? '',
  stars: s.stars, approx: Boolean(s.approx), length: s.length, bpm: s.bpm, convert: Boolean(s.convert), from: s.src === 'deal' ? 'deal' : 'own', kept: Boolean(s.kept),
  games: s.games ?? 0, tournaments: s.events ?? 0,
});

/** A round; its pool only for those who may see it. */
function roundOut(state, r, who) {
  const mayRead = r.maps === 'pool' && (r.shown !== null || insider(state.t, who));
  return {
    n: r.n, name: r.name, covers: r.covers, first: r.first, last: r.last, bestOf: r.best_of, bans: r.bans, maps: r.maps, ready: Boolean(r.ready),
    show: r.show, shown: r.shown !== null, rolled: r.rolled ?? null, rules: r.rules ?? null,
    pool: mayRead ? inSlotOrder(state.pool.filter(s => s.round === r.n)).map(slotOut) : null,
  };
}

const matchOut = m => ({
  n: m.n, br: m.br, round: m.round, at: m.pos, teams: [m.team0, m.team1], from: [m.feed0 ?? null, m.feed1 ?? null], status: m.status, time: m.time,
  proposal: m.prop_time !== null && m.prop_by !== null ? { by: m.prop_by, time: m.prop_time } : null, duel: m.duel, mp: m.mp,
  points: m.points0 !== null && m.points1 !== null ? [m.points0, m.points1] : null, won: m.won, reason: m.reason, live: m.live ?? null,
});

function teamOut(state, team) {
  return {
    id: team.id, name: team.name, captain: team.captain, seed: team.seed, status: team.status, place: team.place,
    players: [
      ...store.membersOf(state, team.id).map(p => ({ u: p.osu_id, state: p.status })),
      ...state.invites.filter(i => i.team === team.id).map(i => ({ u: i.osu_id, state: 'invited' })),
    ],
  };
}

/** A tournament whole (the contract's Full), as `who` may see it. */
function fullOf(state, who) {
  const { t } = state;
  const drawing = t.mode === 'draw' && t.size > 1 && !t.drawn;
  // Before the draw, show organisers their saved order without assigning or publishing provisional seeds.
  const manual = t.status === 'signups' && t.seeding === 'manual' && insider(t, who)
    ? new Map(t.seeds.map((id, i) => [id, i])) : null;
  const position = team => team.seed ?? manual?.get(team.id) ?? Infinity;
  return {
    id: t.id, name: t.name, note: t.note, creator: t.creator, status: t.status, reason: t.reason ?? null,
    size: t.size, bracket: t.bracket, places: t.places, third: Boolean(t.third), seeding: t.seeding, mode: t.mode, rankLimit: t.rank_limit ?? null,
    close: t.close ?? null, fee: t.fee, prize: t.prize, split: t.split, extra: t.extra, pot: store.potOf(state),
    created: t.created, opened: t.opened ?? null, drawn: t.drawn ?? null, ended: t.ended ?? null,
    rounds: state.rounds.map(r => roundOut(state, r, who)),
    teams: [...state.teams].sort((a, b) => position(a) - position(b) || a.id - b.id).map(team => teamOut(state, team)),
    solo: drawing ? state.players.filter(p => p.team === null && (p.status === 'in' || p.status === 'paying')).map(p => ({ u: p.osu_id, state: p.status })) : [],
    looking: state.players.filter(p => p.status === 'looking').map(p => p.osu_id),
    matches: state.matches.map(matchOut),
  };
}

/** The signed-in visitor in a tournament (the contract's You). Without the site's data, nobody is told they can't enter. */
function youOf(state, who, people) {
  if (who.osuId === null) return null;
  const { t } = state;
  const row = state.players.find(p => p.osu_id === who.osuId);
  const entry = store.entryOf(state, who.osuId);
  const invites = state.invites.filter(i => i.osu_id === who.osuId).map(i => i.team);
  const why = people ? whyNot(t, people, who.osuId) : null;
  return {
    id: who.osuId, admin: who.admin, organiser: t.creator === who.osuId, eligible: why === null, why, team: entry?.team ?? null,
    state: entry ? (entry.status === 'paying' ? 'paying' : entry.team === null ? 'solo' : 'in') : invites.length ? 'invited' : row?.status === 'looking' ? 'looking' : 'none',
    invites, refused: !entry && row?.status === 'out' ? row.reason ?? null : null,
  };
}

const bodyOf = async (env, state, who, now) => ({
  now, bananas: who.bananas, tournament: fullOf(state, who), you: youOf(state, who, who.osuId === null ? null : await peopleOf(env)),
});

// ---- Reading --------------------------------------------------------------------------------------------------------

/** A tournament, brought up to now first (the bot's answers, a draw that's due, pools to show); null when there's none. */
async function current(env, db, id, now) {
  const state = id === null ? null : await store.load(db, id);
  return state ? store.catchUp(env, db, state, now) : null;
}

/** What every list and every call of the bot's does first: the tournaments with something to take in are brought up to now. */
async function upToDate(env, db, now) {
  for (const id of await store.behind(db, now)) await current(env, db, id, now);
}

export async function list(request, env, now = nowSec()) {
  const who = await asker(request, env, now, false);
  if (who.response) return who.response;
  await upToDate(env, who.db, now);
  const { tournaments, yours } = await store.list(who.db, { viewer: who.osuId, admin: who.admin });
  const inIt = new Set(yours.players.map(p => p.tournament));
  const briefs = tournaments.map(r => ({
    id: r.id, name: r.name, creator: r.creator, status: r.status, size: r.size, bracket: r.bracket, places: r.places, mode: r.mode,
    close: r.close ?? null, fee: r.fee, prize: r.prize, pot: r.brief.pot ?? 0, extra: r.extra, first: r.brief.first ?? null, last: r.brief.last ?? null, ended: r.ended ?? null,
    entered: r.brief.entered ?? 0, forming: r.brief.forming ?? 0, round: r.brief.round ?? null, rounds: r.brief.rounds ?? 0,
    done: r.brief.done ?? 0, total: r.brief.total ?? 0, winner: r.brief.winner ?? null, yours: who.osuId !== null && (r.creator === who.osuId || inIt.has(r.id)),
  }));
  if (who.osuId === null) return json({ now, bananas: who.bananas, tournaments: briefs, you: null });

  const waiting = yours.invites.map(i => ({ kind: 'invite', tournament: i.tournament, title: i.title, team: i.team, name: i.name, by: i.by }));
  for (const m of yours.matches) {
    if (m.prop_time !== null && m.prop_by !== m.side && m.prop_time > now) waiting.push({ kind: 'proposal', tournament: m.tournament, title: m.title, match: m.n, time: m.prop_time, versus: m.versus ?? '' });
  }
  // The next match in each tournament: the earliest, one with no time yet last.
  const next = new Map();
  for (const m of [...yours.matches].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || a.n - b.n)) if (!next.has(m.tournament)) next.set(m.tournament, m);
  for (const m of next.values()) waiting.push({ kind: 'match', tournament: m.tournament, title: m.title, match: m.n, time: m.time ?? null, versus: m.versus ?? '' });
  for (const r of tournaments) if (r.creator === who.osuId && r.status === 'draft' && r.reason) waiting.push({ kind: 'returned', tournament: r.id, title: r.name });
  const people = await peopleOf(env);
  return json({
    now, bananas: who.bananas, tournaments: briefs,
    you: { id: who.osuId, admin: who.admin, pt: people ? people.has(who.osuId) : true, draft: tournaments.find(r => r.creator === who.osuId && r.status === 'draft')?.id ?? null, waiting },
  });
}

export async function one(request, env, id, now = nowSec()) {
  const who = await asker(request, env, now, false);
  if (who.response) return who.response;
  const state = await current(env, who.db, idOf(id), now);
  if (!state || !visible(state.t, who)) return no.notFound();
  return json(await bodyOf(env, state, who, now));
}

// ---- Changing -------------------------------------------------------------------------------------------------------

/** The answer to a call that changed a tournament: the tournament as it is now, with whatever the call adds. */
async function answer(env, who, id, now, more = null, status = 200) {
  const state = await current(env, who.db, id, now);
  if (!state) return no.notFound();
  return json({ ok: true, ...(await bodyOf(env, state, who, now)), ...(typeof more === 'function' ? more(state) : more) }, status);
}

/**
 * A call that changes a tournament: signed in, the tournament read and brought up to now, `change(state, who, body)`
 * applied in memory (it answers a Response to refuse, or what to add to the answer), then written. When someone
 * else's write came first, it's read and tried again.
 *   body  'none', 'optional' or 'needed'; `max` its size at most
 */
async function changing(request, env, id, now, change, { body = 'none', max = 8000 } = {}) {
  const who = await asker(request, env, now);
  if (who.response) return who.response;
  const sent = body === 'none' ? null : await readBody(request, max);
  if (body === 'needed' && !sent) return no.bad();
  const n = idOf(id);
  for (let attempt = 0; ; attempt++) {
    const state = await current(env, who.db, n, now);
    if (!state || !visible(state.t, who)) return no.notFound();
    const said = await change(state, who, sent ?? {});
    if (said instanceof Response) return said;
    store.reveal(state, now);
    if (await store.save(who.db, state, now)) return answer(env, who, n, now, said ?? null);
    if (attempt >= 2) return no.wrongState('Someone else changed the tournament at the same moment. Try again.');
  }
}

/** The refusal for a tournament that isn't taking sign-ups (or whose sign-ups have run out, the draw still to come), or null. */
function notOpen(t, now) {
  if (t.status === 'signups') return t.close !== null && t.close <= now ? no.closed() : null;
  return store.PRIVATE.includes(t.status) ? no.wrongState('Sign-ups haven’t opened yet.') : no.closed();
}

/** The refusal when a player has too many requests waiting for the bot to queue an entry fee, or null. */
async function capped(who, t, now) {
  if (t.fee <= 0) return null;
  const cap = await capProblem(who.db, who.osuId, 'tournament.enter', now);
  return cap ? refuse('requests_cap', cap.error, cap.status) : null;
}

export async function create(request, env, now = nowSec()) {
  const who = await asker(request, env, now);
  if (who.response) return who.response;
  const sent = await readBody(request);
  if (!sent?.draft || typeof sent.draft !== 'object') return no.bad();
  const people = await peopleOf(env);
  if (!people) return no.dataDown();
  if (!people.has(who.osuId)) return refuse('not_pt', 'Only PT players on the site can make a tournament: your osu! account isn’t in its list of Portuguese players.', 403);
  const id = await store.create(who.db, who.osuId, cleanDraft(sent.draft, { bananas: who.bananas }), now);
  if (id === null) {
    return refuse('one_at_a_time', 'You have a tournament that isn’t finished yet. One at a time: finish it or call it off first.', 409, { other: await store.otherOf(who.db, who.osuId) });
  }
  return answer(env, who, id, now, null, 201);
}

export const save = (request, env, id, now = nowSec()) => changing(request, env, id, now, (state, who, sent) => {
  const { t } = state;
  if (!insider(t, who)) return no.notYours();
  if (!sent.draft || typeof sent.draft !== 'object') return no.bad();
  if (t.status !== 'draft') return no.notDraft();
  store.applyDraft(state, cleanDraft(sent.draft, { bananas: who.bananas }));
  return null;
}, { body: 'needed' });

/** A tournament's form as rules.js draftChecks reads it. */
const draftOf = ({ t, rounds }) => ({
  name: t.name, note: t.note, size: t.size, bracket: t.bracket, places: t.places, third: Boolean(t.third), seeding: t.seeding, mode: t.mode, rankLimit: t.rank_limit,
  close: t.close, fee: t.fee, prize: t.prize, split: t.split, extra: t.extra,
  rounds: rounds.map(r => ({ n: r.n, name: r.name, covers: r.covers, first: r.first, last: r.last, bestOf: r.best_of, bans: r.bans })),
});

export const send = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who) => {
  const { t } = state;
  if (t.creator !== who.osuId) return no.notYours();
  if (t.status !== 'draft') return no.notDraft();
  // The wallet is the bot's to judge, when it's asked for the posting fee and the prize money.
  const checks = draftChecks(draftOf(state), {
    ready: state.rounds.filter(r => r.ready).map(r => r.n), now, bananas: who.bananas, wallet: null, other: await store.otherOf(who.db, t.creator, t.id),
  });
  if (!passes(checks)) return refuse('checks_fail', 'Fix the marked items before publishing.', 400, { checks });
  // Publish in the same revision as the checks. Only the organiser can authorise a charge.
  t.sent = now;
  t.reason = null;
  if (who.bananas) {
    // Sign-ups open when the bot has taken the posting fee and the prize money (store.js catchUp reads its answer).
    t.status = 'opening';
    t.request = newRequestId();
    state.requests.push({ id: t.request, osuId: t.creator, kind: 'tournament.open', payload: { tournamentId: t.id, fee: LIMITS.postingFee, prize: t.prize, name: t.name } });
  } else Object.assign(t, { status: 'signups', opened: now });
  return null;
});

export const cancel = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const { t } = state;
  const organiser = t.creator === who.osuId;
  if (!organiser && !who.admin) return no.notYours();
  if (store.OVER.includes(t.status)) return no.wrongState(t.status === 'finished' ? 'It has finished.' : 'It has been called off already.');
  if (!who.admin && state.matches.some(m => ['live', 'done', 'forfeit'].includes(m.status))) {
    return refuse('not_admin', 'Its first match has started, so only an admin can call it off now.', 403);
  }
  // Nothing has been asked of the bot for one that never left its organiser's or the admins' hands: it just goes.
  if (organiser && t.status === 'draft') {
    return (await store.remove(who.db, state)) ? json({ ok: true, deleted: true }) : no.wrongState('Someone else changed the tournament at the same moment. Try again.');
  }
  store.cancel(state, line(sent.reason, 300) ?? (organiser ? 'Called off by its organiser.' : 'Called off by an admin.'), now);
  return null;
}, { body: 'optional' });

export const close = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who) => {
  const { t } = state;
  if (!insider(t, who)) return no.notYours();
  if (t.status !== 'signups') return no.wrongState(t.drawn ? 'The bracket is drawn already.' : 'Sign-ups aren’t open.');
  let data;
  try { data = await store.drawData(env, who.db, state); } catch { return no.dataDown(); }
  store.draw(state, now, data);
  return null;
});

export const seeds = (request, env, id, now = nowSec()) => changing(request, env, id, now, (state, who, sent) => {
  const { t } = state;
  if (!insider(t, who)) return no.notYours();
  if (t.seeding !== 'manual') return no.wrongState('Its seeds aren’t set by hand. Change that on the form first.');
  if (t.drawn || store.OVER.includes(t.status)) return no.wrongState('The bracket is drawn already.');
  if (!Array.isArray(sent.order) || sent.order.length > 64) return no.bad();
  t.seeds = [...new Set(sent.order.filter(team => store.teamOf(state, team)))];
  return null;
}, { body: 'needed' });

/** How soon sign-ups can be set to close by an admin: sooner than this is drawing the bracket now, which has its own button. */
export const CLOSE_SOONEST = 5 * 60;

/**
 * An admin moves a published tournament's dates: when sign-ups close (until the bracket is drawn) and each round's
 * days. For a schedule that has to change after publishing, or to try a tournament out ahead of its days. A ready
 * match of a moved round whose time falls outside its new days gets the round's usual time again (store.js
 * defaultSlot, or none when that's less than an hour away: the organiser then sets one); a proposed time outside
 * them is dropped. A pool shown "when the round starts" shows at once if its round now has.
 *   { close, rounds: [{ n, first, last }] }   close: unix seconds (left out, or as it was, once drawn); every round
 */
export const dates = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const { t } = state;
  if (!who.admin) return refuse('not_admin', 'Only an admin can do that.', 403);
  if (t.status === 'draft') return no.wrongState('A draft’s dates are on its form.');
  if (store.OVER.includes(t.status)) return no.wrongState(t.status === 'finished' ? 'It has finished.' : 'It has been called off.');
  const drawn = t.status === 'playing';
  let close = t.close;
  if (sent.close !== undefined && sent.close !== null && sent.close !== t.close) {
    if (drawn) return no.wrongState('The bracket is drawn already, so sign-ups can’t close again.');
    if (!Number.isSafeInteger(sent.close)) return no.bad();
    if (sent.close < now + CLOSE_SOONEST) return no.badTime('Sign-ups close at least 5 minutes from now. To close them now, draw the bracket instead.');
    if (sent.close > now + LIMITS.signupMaxDays * 86400) return no.badTime(`Sign-ups close at most ${LIMITS.signupMaxDays} days from now.`);
    close = sent.close;
  }
  const given = new Map((Array.isArray(sent.rounds) ? sent.rounds : []).map(r => [idOf(r?.n), r]));
  if (state.rounds.some(r => !isDay(given.get(r.n)?.first) || !isDay(given.get(r.n)?.last))) return no.bad();
  const next = state.rounds.map(r => ({ n: r.n, first: given.get(r.n).first, last: given.get(r.n).last }));
  const off = datesOff(next, drawn ? null : close);
  if (off !== null) {
    return refuse('bad_dates', `Round ${off}’s days don’t work. A round lasts 1 to ${LIMITS.roundMaxDays} days and starts and ends no earlier than the one before it, and the first one can’t end before sign-ups close.`, 400, { round: off });
  }

  t.close = close;
  const moved = [];
  for (const r of state.rounds) {
    const to = next.find(x => x.n === r.n);
    if (r.first === to.first && r.last === to.last) continue;
    Object.assign(r, { first: to.first, last: to.last });
    moved.push(r);
  }
  if (drawn && moved.length) {
    const outside = (round, time) => { const [from, to] = windowOf(round); return time < from || time > to; };
    const retime = [];
    for (const m of state.matches) {
      const round = moved.find(r => r.n === m.round);
      if (!round || m.status !== 'ready') continue;
      if (m.prop_time !== null && outside(round, m.prop_time)) Object.assign(m, { prop_by: null, prop_time: null });
      if (m.time === null || outside(round, m.time)) retime.push(m);
    }
    const times = [...await store.takenTimes(who.db, now, { tournament: t.id }), ...state.matches.filter(m => !retime.includes(m) && ['ready', 'live'].includes(m.status) && m.time !== null).map(m => m.time)];
    for (const m of retime) {
      m.time = store.defaultSlot(state.rounds.find(r => r.n === m.round), now, times);
      if (m.time !== null) times.push(m.time);
    }
  }
  store.reveal(state, now);
  return null;
}, { body: 'needed' });

// ---- Map pools ------------------------------------------------------------------------------------------------------

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const two = n => Math.round(n * 100) / 100;

/** A pool's rules as kept, from whatever was sent (the contract's PoolRules). */
function cleanRules(v) {
  const L = POOL_LIMITS;
  const given = (x, fallback) => (x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x)) ? Number(x) : fallback);
  const min = clamp(given(v?.stars?.[0], L.starsMin), L.starsMin, L.starsMax - L.bandMin);
  const max = clamp(given(v?.stars?.[1], L.starsMax), min + L.bandMin, L.starsMax);
  const longest = given(v?.longest, null);
  const source = ['otr', 'one', 'ranked'].includes(v?.source) ? v.source : 'otr';
  return {
    counts: cleanCounts(v?.counts), stars: [two(min), two(max)], longest: longest === null ? null : clamp(Math.round(longest), L.longestMin, 3600),
    source, tournament: source === 'one' ? whole(v?.tournament) : null,
    converts: v?.converts === true, preferFresh: v?.preferFresh === true, avoidEarlier: v?.avoidEarlier === true,
  };
}

export const savePool = (request, env, id, roundN, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const { t } = state;
  if (!insider(t, who)) return no.notYours();
  const round = state.rounds.find(r => r.n === idOf(roundN));
  if (!round) return refuse('not_found', 'That tournament has no such round.', 404);
  if (store.OVER.includes(t.status)) return no.wrongState();
  if (t.status !== 'draft' && round.shown !== null && !who.admin) return refuse('pool_shown', 'Players can see that pool already, so only an admin can change it.', 403);
  const shown = s => roundOut(s, s.rounds.find(r => r.n === round.n), who);

  if (sent.maps === 'rolled') {
    store.setMaps(state, round, { rolled: cleanRolled(sent.rolled) });
    return s => ({ round: shown(s), checks: [] });
  }
  if (sent.maps !== 'pool' || !Array.isArray(sent.pool) || sent.pool.length > 64) return no.bad();

  const rules = cleanRules(sent.rules);
  const slots = slotsOf(rules.counts);
  const asked = new Map();
  for (const s of sent.pool) if (isSlot(s?.slot) && slots.includes(s.slot) && !asked.has(s.slot) && whole(s.map)) asked.set(s.slot, s);
  // The browser's word on a map isn't taken: each is read again from the site's data, or from osu!.
  const wants = new Map();
  for (const [slot, s] of asked) {
    const want = wants.get(s.map) ?? wants.set(s.map, { id: s.map, mods: [] }).get(s.map);
    if (['HR', 'DT'].includes(modOf(slot)) && !want.mods.includes(modOf(slot))) want.mods.push(modOf(slot));
  }
  let read;
  try { read = await mapsFor(env, who.db, [...wants.values()], now); } catch { return no.dataDown(); }
  const unknown = [];
  const pool = slots.map(slot => {
    const s = asked.get(slot);
    if (!s) return { slot, mod: modOf(slot), map: null };
    const { tuple, why } = read.maps.get(s.map);
    if (tuple) return slotFrom(tuple, slot, { from: s.from === 'deal' ? 'deal' : 'own', kept: s.kept === true });
    unknown.push(slot);
    return { slot, mod: modOf(slot), map: s.map, why: why ?? 'unavailable' };
  });
  const checks = checkPool(pool.map(s => (s.why ? { ...s, set: -s.map } : s)), {
    counts: rules.counts, rules, format: { bestOf: round.best_of, bans: round.bans },
    earlier: rules.avoidEarlier && round.n > 1 ? state.pool.filter(s => s.round < round.n).map(s => s.set_id) : null,
    banned: read.banned, unknown,
  });
  // A pool that doesn't pass isn't kept, nor are its rules: the builder still has them.
  if (!poolPasses(checks)) return refuse('pool_fails', 'The pool doesn’t pass its check yet. Fix what has a ✕ and save it again.', 400, { checks, pool });
  store.setMaps(state, round, { rules, show: SHOWS.includes(sent.show) ? sent.show : null, slots: pool });
  return s => ({ round: shown(s), checks });
}, { body: 'needed', max: 32000 });

/** How many maps one lookup takes. */
export const LOOKUP_MAX = 20;

export async function lookup(request, env, now = nowSec()) {
  const who = await asker(request, env, now);
  if (who.response) return who.response;
  const sent = await readBody(request);
  const ids = Array.isArray(sent?.maps) ? [...new Set(sent.maps)] : null;
  if (!ids || !ids.length || ids.length > LOOKUP_MAX || !ids.every(whole)) return refuse('bad_tournament', `Send 1 to ${LOOKUP_MAX} beatmap ids at a time.`, 400);
  const people = await peopleOf(env);
  if (!people) return no.dataDown();
  if (!people.has(who.osuId)) return refuse('not_pt', 'Only PT players on the site can do that: your osu! account isn’t in its list of Portuguese players.', 403);
  await store.ensureSchema(who.db);
  let read;
  try { read = await mapsFor(env, who.db, ids.map(map => ({ id: map, mods: ['HR', 'DT'] })), now); } catch { return no.dataDown(); }
  return json({ maps: ids.map(map => { const { tuple, why } = read.maps.get(map); return { id: map, tuple, why: tuple ? null : why ?? 'unavailable' }; }) });
}

// ---- Signing up -----------------------------------------------------------------------------------------------------

const captainsTeams = t => t.size > 1 && t.mode === 'captains';
const nameOf = (people, osuId) => people.get(osuId)?.name || String(osuId);
const nameUsed = (state, name, except = null) => state.teams.some(x => x.id !== except && x.name.toLowerCase() === name.toLowerCase());

export const enter = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who) => {
  const { t } = state;
  const shut = notOpen(t, now);
  if (shut) return shut;
  if (captainsTeams(t)) return no.wrongState('This tournament’s teams are brought by their captains: start a team, or ask for one.');
  const people = await peopleOf(env);
  const out = barred(t, people, who.osuId);
  if (out) return out;
  if (store.entryOf(state, who.osuId)) return no.alreadyIn();
  const alone = state.players.filter(p => p.team === null && p.status === 'in').length;
  if (t.size === 1 ? store.completeTeams(state) >= t.places : alone >= t.places * t.size) return no.full();
  const cap = await capped(who, t, now);
  if (cap) return cap;
  // 1v1: a team of one, named after the player. Drawn teams: a sign-up alone, dealt into a team at the draw.
  if (t.size === 1) store.startTeam(state, who.osuId, nameOf(people, who.osuId), now);
  else store.enter(state, who.osuId, null, now);
  return null;
});

export const withdraw = (request, env, id, now = nowSec()) => changing(request, env, id, now, (state, who) => {
  const shut = notOpen(state.t, now);
  if (shut) return shut;
  const entry = store.entryOf(state, who.osuId);
  const row = state.players.find(p => p.osu_id === who.osuId);
  const invited = state.invites.some(i => i.osu_id === who.osuId);
  if (entry) store.leave(state, entry, now);
  else if (row?.status === 'looking' || invited) {
    if (row?.status === 'looking') row.status = 'out';
    state.invites = state.invites.filter(i => i.osu_id !== who.osuId);
  } else return no.notIn();
  return null;
});

export const team = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const { t } = state;
  const shut = notOpen(t, now);
  if (shut) return shut;
  if (!captainsTeams(t)) return no.wrongState(t.size === 1 ? 'A 1v1 tournament has no teams: just enter.' : 'This tournament’s teams are drawn: sign up alone.');
  const people = await peopleOf(env);
  const out = barred(t, people, who.osuId);
  if (out) return out;
  if (store.entryOf(state, who.osuId)) return no.alreadyIn();
  const asked = typeof sent.name === 'string' && sent.name.trim() !== '';
  const name = teamName(asked ? sent.name : `Team ${nameOf(people, who.osuId)}`);
  if (!name) return no.badName();
  if (nameUsed(state, name)) return no.nameTaken();
  const cap = await capped(who, t, now);
  if (cap) return cap;
  store.startTeam(state, who.osuId, name, now);
  return null;
}, { body: 'optional' });

/** The asker's team, as its captain: { team } or { response }. */
function captained(state, who) {
  const entry = store.entryOf(state, who.osuId);
  const mine = entry && entry.team !== null ? store.teamOf(state, entry.team) : null;
  if (!mine) return { response: no.notIn('You aren’t in a team in this tournament.') };
  return mine.captain === who.osuId ? { team: mine } : { response: no.notCaptain() };
}

export const teamRename = (request, env, id, now = nowSec()) => changing(request, env, id, now, (state, who, sent) => {
  const { t } = state;
  if (!['signups', 'playing'].includes(t.status)) return no.wrongState();
  let mine;
  if (who.admin && sent.team !== undefined && sent.team !== null) {
    mine = store.teamOf(state, Number(sent.team));
    if (!mine) return refuse('not_found', 'That tournament has no such team.', 404);
  } else {
    const found = captained(state, who);
    if (found.response) return found.response;
    if (t.size === 1) return no.wrongState('A 1v1 entry goes by the player’s name.');
    mine = found.team;
  }
  const name = teamName(sent.name);
  if (!name) return no.badName();
  if (nameUsed(state, name, mine.id)) return no.nameTaken();
  mine.name = name;
  return null;
}, { body: 'needed' });

export const teamInvite = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const { t } = state;
  const shut = notOpen(t, now);
  if (shut) return shut;
  if (!captainsTeams(t)) return no.wrongState();
  const found = captained(state, who);
  if (found.response) return found.response;
  const player = whole(sent.player);
  if (!player) return no.bad();
  const out = barred(t, await peopleOf(env), player, false);
  if (out) return out;
  if (store.entryOf(state, player)) return no.alreadyIn(false);
  const invites = state.invites.filter(i => i.team === found.team.id);
  if (invites.some(i => i.osu_id === player)) return null;
  // Teammates and open invites together: a place each at most.
  if (store.membersOf(state, found.team.id).length + invites.length >= t.size) return no.teamFull();
  state.invites.push({ team: found.team.id, osu_id: player, inviter: who.osuId, at: now });
  return null;
}, { body: 'needed' });

export const teamRemove = (request, env, id, now = nowSec()) => changing(request, env, id, now, (state, who, sent) => {
  const shut = notOpen(state.t, now);
  if (shut) return shut;
  const found = captained(state, who);
  if (found.response) return found.response;
  const player = whole(sent.player);
  if (!player) return no.bad();
  if (player === who.osuId) return no.wrongState('To leave your own team, withdraw.');
  const invite = state.invites.find(i => i.team === found.team.id && i.osu_id === player);
  const entry = store.entryOf(state, player);
  if (invite) state.invites = state.invites.filter(i => i !== invite);
  else if (entry?.team === found.team.id) store.leave(state, entry, now);
  else return no.notInvited('That player isn’t in your team or invited to it any more.');
  return null;
}, { body: 'needed' });

export const teamAnswer = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const { t } = state;
  const shut = notOpen(t, now);
  if (shut) return shut;
  const invite = state.invites.find(i => i.team === Number(sent.team) && i.osu_id === who.osuId);
  const theirs = invite ? store.teamOf(state, invite.team) : null;
  if (!invite || !theirs) return no.notInvited();
  if (sent.accept !== true) {
    state.invites = state.invites.filter(i => i !== invite);
    return null;
  }
  const out = barred(t, await peopleOf(env), who.osuId);
  if (out) return out;
  if (store.entryOf(state, who.osuId)) return no.alreadyIn();
  const members = store.membersOf(state, theirs.id).length;
  if (members >= t.size) return no.teamFull();
  // The team's last place, with every place in the bracket taken by a complete team already.
  if (members + 1 >= t.size && store.completeTeams(state) >= t.places) return no.full();
  const cap = await capped(who, t, now);
  if (cap) return cap;
  store.enter(state, who.osuId, theirs.id, now);
  return null;
}, { body: 'needed' });

export const looking = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const { t } = state;
  const shut = notOpen(t, now);
  if (shut) return shut;
  if (!captainsTeams(t)) return no.wrongState();
  const row = state.players.find(p => p.osu_id === who.osuId);
  if (sent.on !== true) {
    if (row?.status === 'looking') row.status = 'out';
    return null;
  }
  const out = barred(t, await peopleOf(env), who.osuId);
  if (out) return out;
  if (store.entryOf(state, who.osuId)) return no.alreadyIn();
  if (row) Object.assign(row, { team: null, status: 'looking', request: null, held: 0, reason: null, at: now });
  else state.players.push({ osu_id: who.osuId, team: null, status: 'looking', request: null, held: 0, reason: null, at: now });
  return null;
}, { body: 'needed' });

export const replace = (request, env, id, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const { t } = state;
  if (!insider(t, who)) return no.notYours();
  if (!['signups', 'playing'].includes(t.status)) return no.wrongState();
  const leaving = whole(sent.out), coming = whole(sent.in);
  if (!leaving || !coming) return no.bad();
  const entry = store.entryOf(state, leaving);
  const theirs = entry && entry.team !== null ? store.teamOf(state, entry.team) : null;
  if (!theirs || theirs.status === 'out') return no.notIn('That player isn’t in a team in this tournament.');
  if (state.matches.some(m => m.status === 'live' && (m.team0 === theirs.id || m.team1 === theirs.id))) {
    return no.wrongState('That team is playing a match right now. Replace the player once it has ended.');
  }
  const people = await peopleOf(env);
  const out = barred(t, people, coming, false);
  if (out) return out;
  if (store.entryOf(state, coming)) return no.alreadyIn(false);
  store.swap(state, entry, coming, now);
  if (t.size === 1) theirs.name = nameOf(people, coming);
  return null;
}, { body: 'needed' });

// ---- Matches --------------------------------------------------------------------------------------------------------

/** A match by its number in a tournament that's being played: { match } or { response }. */
function matchOf(state, n) {
  if (state.t.status !== 'playing') return { response: no.wrongState(state.t.status === 'finished' ? 'The tournament has finished.' : 'The tournament isn’t being played.') };
  const match = state.matches.find(m => m.n === idOf(n));
  return match ? { match } : { response: no.noMatch() };
}
/** The side (0 or 1) a player is on in a match, or null. */
function sideOf(state, match, osuId) {
  const mine = store.entryOf(state, osuId)?.team ?? null;
  return mine === null ? null : mine === match.team0 ? 0 : mine === match.team1 ? 1 : null;
}
/** The refusal for a match whose time can't be changed, or null. */
const notReady = match => (match.status === 'ready' ? null : ['done', 'forfeit'].includes(match.status) ? no.matchDone()
  : no.wrongState(match.status === 'live' ? 'The match is being played.' : 'That match’s teams aren’t known yet.'));
const onMark = time => Number.isSafeInteger(time) && time % 300 === 0;

/** The other matches' times around a match's round, in every tournament: what the lobby limit counts. */
const timesAround = (who, state, match, from) => store.takenTimes(who.db, from - LIMITS.slotGap, { tournament: state.t.id, match: match.n });

export const propose = (request, env, id, n, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const found = matchOf(state, n);
  if (found.response) return found.response;
  const { match } = found;
  const fixed = notReady(match);
  if (fixed) return fixed;
  const side = sideOf(state, match, who.osuId);
  if (side === null) return no.notYourMatch();
  const round = state.rounds.find(r => r.n === match.round);
  const [from, to] = round?.first && round?.last ? windowOf(round) : [0, 0];
  const { time } = sent;
  if (!onMark(time)) return no.badTime('A match starts on a 5-minute mark: 21:00, 21:05, …');
  if (time < from || time > to) return no.badTime(`That isn’t inside the round’s dates (${round?.first} to ${round?.last}, Lisbon time).`);
  if (time < now + LIMITS.hourAhead) return no.badTime('That’s less than an hour away. Propose a time at least an hour from now.');
  const times = await timesAround(who, state, match, Math.min(from, now));
  if (store.slotBusy(times, time)) return no.busy(store.freeSlots(times, time, { from: Math.max(from, now + LIMITS.hourAhead), to }));
  Object.assign(match, { prop_by: side, prop_time: time });
  return null;
}, { body: 'needed' });

export const answerProposal = (request, env, id, n, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  const found = matchOf(state, n);
  if (found.response) return found.response;
  const { match } = found;
  const fixed = notReady(match);
  if (fixed) return fixed;
  const side = sideOf(state, match, who.osuId);
  if (side === null) return no.notYourMatch();
  if (match.prop_time === null) return refuse('no_proposal', 'There’s no proposed time to answer.', 409);
  if (side === match.prop_by) return no.notYourMatch('Your team proposed that time: the other team answers it.');
  if (sent.accept === true) {
    const time = match.prop_time;
    if (time < now + LIMITS.lobbyOpens) return no.badTime('That time has all but passed. Propose a new one.');
    const round = state.rounds.find(r => r.n === match.round);
    const [from, to] = round?.first && round?.last ? windowOf(round) : [now, time];
    const times = await timesAround(who, state, match, Math.min(from, now));
    if (store.slotBusy(times, time)) return no.busy(store.freeSlots(times, time, { from: Math.max(from, now + LIMITS.hourAhead), to: Math.max(to, time) }));
    match.time = time;
  }
  Object.assign(match, { prop_by: null, prop_time: null });
  return null;
}, { body: 'needed' });

const pointsOf = v => (Array.isArray(v) && v.length === 2 && v.every(x => Number.isSafeInteger(x) && x >= 0 && x <= 99) ? [v[0], v[1]] : null);

export const setMatch = (request, env, id, n, now = nowSec()) => changing(request, env, id, now, async (state, who, sent) => {
  if (!insider(state.t, who)) return no.notYours();
  const found = matchOf(state, n);
  if (found.response) return found.response;
  const { match } = found;
  if (sent.won !== undefined) {
    // A result by hand: what the bot's "finished" does, with the reason kept.
    if (sent.won !== 0 && sent.won !== 1) return no.bad();
    if (['done', 'forfeit'].includes(match.status)) return no.matchDone();
    if (!['ready', 'live'].includes(match.status)) return no.wrongState('That match’s teams aren’t known yet.');
    const points = sent.points === undefined || sent.points === null ? [0, 0] : pointsOf(sent.points);
    if (!points) return no.bad();
    store.decide(state, match, { won: sent.won, points, reason: line(sent.reason, 200) }, now, await store.takenTimes(who.db, now, { tournament: state.t.id }));
    return null;
  }
  const fixed = notReady(match);
  if (fixed) return fixed;
  const { time } = sent;
  if (!onMark(time)) return no.badTime('A match starts on a 5-minute mark: 21:00, 21:05, …');
  if (time < now) return no.badTime('That time has passed. Set one from now on.');
  const times = await timesAround(who, state, match, now);
  if (store.slotBusy(times, time)) {
    const round = state.rounds.find(r => r.n === match.round);
    const to = Math.max(round?.first && round?.last ? windowOf(round)[1] : 0, time + 86400);
    return no.busy(store.freeSlots(times, time, { from: now, to }));
  }
  Object.assign(match, { time, prop_by: null, prop_time: null });
  return null;
}, { body: 'needed' });

// ---- For the bot ----------------------------------------------------------------------------------------------------

/** What the bot may ask ahead: matches starting within this long. */
const DUE_AHEAD = 6 * 3600;

export async function due(request, env, now = nowSec()) {
  if (!env.ECONOMY) return notHere();
  if (!(await isBot(request, env))) return no.botOnly();
  const db = env.ECONOMY;
  await upToDate(env, db, now);
  const found = await store.due(db, now + DUE_AHEAD, now + 86400);
  const people = await peopleOf(env);
  const of = (list, m) => list.filter(x => x.tournament === m.tournament);
  const matches = found.matches.map(m => {
    const round = of(found.rounds, m).find(r => r.n === m.round);
    const rolled = cleanRolled(round?.rolled ?? null);
    return {
      tournament: m.tournament, name: m.name, match: m.n, round: m.br, roundName: roundLabel(m.br, m.bracket, m.places), time: m.time, size: m.size,
      bestOf: round?.best_of ?? 5, bans: round?.bans ?? 0, duelId: m.duel ?? null,
      teams: [m.team0, m.team1].map(team => {
        const row = of(found.teams, m).find(x => x.id === team);
        const players = of(found.players, m).filter(p => p.team === team)
          .sort((a, b) => (b.osu_id === row?.captain) - (a.osu_id === row?.captain) || a.at - b.at || a.osu_id - b.osu_id);
        return { name: row?.name ?? '', captain: row?.captain ?? null, players: players.map(p => ({ osuId: p.osu_id, name: people?.get(p.osu_id)?.name || String(p.osu_id) })) };
      }),
      maps: round?.maps === 'pool'
        ? { kind: 'pool', slots: inSlotOrder(of(found.pool, m).filter(s => s.round === m.round)).map(s => ({ slot: s.slot, mod: s.mod, beatmapId: s.map, setId: s.set_id })) }
        : { kind: 'rolled', stars: rolled.stars ? { min: rolled.stars[0], max: rolled.stars[1] } : null, mods: rolled.mods, converts: CONVERTS.includes(rolled.converts) ? rolled.converts : 'some', rerolls: rolled.rerolls },
    };
  });
  return json({ now, poll: found.soon > 0 ? 60 : 900, matches });
}

/** What a result does to a match, in memory: null when it's taken in (or was already), a Response to refuse it. */
async function takeResult(db, state, match, sent, now) {
  const { t } = state;
  const duel = whole(sent.duelId), mp = whole(sent.matchId);
  const final = ['done', 'forfeit'].includes(match.status);
  const playable = t.status === 'playing' && ['ready', 'live'].includes(match.status);
  const conflict = () => refuse('conflict', 'That doesn’t fit what the site has for the match.', 409);
  if (sent.status === 'started') {
    // The lobby is open; a lobby made again says so again, with its new duel.
    if (final) return null;
    if (!playable) return conflict();
    Object.assign(match, { status: 'live', duel: duel ?? match.duel, mp: mp ?? match.mp, live: match.status === 'live' && (duel ?? match.duel) === match.duel ? match.live : null, prop_by: null, prop_time: null });
    return null;
  }
  if (sent.status === 'finished' || sent.status === 'forfeit') {
    const won = sent.winnerTeam;
    const points = sent.points === undefined || sent.points === null ? [0, 0] : pointsOf(sent.points);
    if ((won !== 0 && won !== 1) || !points) return refuse('bad_result', 'A result needs the winning team (0 or 1) and both teams’ points.', 400);
    if (final) return match.won === won && match.points0 === points[0] && match.points1 === points[1] ? null : conflict();
    if (!playable) return conflict();
    store.decide(state, match, { won, status: sent.status === 'forfeit' ? 'forfeit' : 'done', points, reason: sent.status === 'forfeit' ? line(sent.reason, 200) : null, duel, mp },
      now, await store.takenTimes(db, now, { tournament: t.id }));
    return null;
  }
  // Abandoned: the match didn't happen, and goes back to its organiser for a new time.
  if (final || !playable) return conflict();
  const again = (duel !== null && match.gone === duel) // told already
    || (match.status === 'live' && duel !== null && match.duel !== null && match.duel !== duel) // an earlier lobby's; this one goes on
    || (match.status === 'ready' && (match.time === null || (duel === null && match.time > now + LIMITS.lobbyOpens + 300))); // back already, and maybe given a new time
  if (again) return null;
  Object.assign(match, { status: 'ready', time: null, prop_by: null, prop_time: null, live: null, gone: duel ?? match.duel ?? match.gone, duel: null, mp: null });
  return null;
}

/** A call of the bot's on one match: read, changed in memory by `change(state, match, sent)`, written; tried again when someone else's write came first. */
async function botChange(request, env, now, change) {
  if (!env.ECONOMY) return notHere();
  if (!(await isBot(request, env))) return no.botOnly();
  const sent = await readBody(request, 16000);
  if (!sent) return refuse('bad_result', 'That isn’t a result the site reads.', 400);
  const db = env.ECONOMY;
  for (let attempt = 0; ; attempt++) {
    const state = await current(env, db, idOf(sent.tournament), now);
    if (!state) return no.notFound();
    const match = state.matches.find(m => m.n === sent.match);
    if (!match) return no.noMatch();
    const said = await change(db, state, match, sent);
    if (said instanceof Response) return said;
    store.reveal(state, now);
    if (await store.save(db, state, now)) return json({ ok: true });
    // Its own code, not 'conflict': the bot takes 'conflict' as final and sends anything else again at its next look.
    if (attempt >= 2) return refuse('retry', 'The tournament was being changed at the same moment. Send it again.', 503);
  }
}

export const result = (request, env, now = nowSec()) => botChange(request, env, now, (db, state, match, sent) => {
  if (!['started', 'finished', 'forfeit', 'abandoned'].includes(sent.status)) return refuse('bad_result', 'A result is started, finished, forfeit or abandoned.', 400);
  return takeResult(db, state, match, sent, now);
});

const PHASES = ['waiting', 'roll', 'ban', 'pick', 'playing', 'done'];
const sideOr = v => (v === 0 || v === 1 ? v : null);

export const live = (request, env, now = nowSec()) => botChange(request, env, now, (db, state, match, sent) => {
  const s = sent.state;
  const at = whole(sent.at) ?? now;
  // Only a lobby that's open has a state to show, and only the latest is kept.
  if (match.status !== 'live' || !s || typeof s !== 'object' || (match.live?.at ?? 0) > at) return null;
  match.live = {
    at, phase: PHASES.includes(s.phase) ? s.phase : 'waiting', turn: sideOr(s.turn), points: pointsOf(s.points) ?? [0, 0],
    bans: (Array.isArray(s.bans) ? s.bans : []).filter(b => sideOr(b?.team) !== null && isSlot(b?.slot)).slice(0, 12).map(b => ({ team: b.team, slot: b.slot })),
    picks: (Array.isArray(s.picks) ? s.picks : []).filter(p => isSlot(p?.slot)).slice(0, 24).map(p => ({ team: sideOr(p.team), slot: p.slot, winnerTeam: sideOr(p.winnerTeam) })),
    map: whole(s.map?.beatmapId) ? { slot: isSlot(s.map.slot) ? s.map.slot : null, beatmapId: s.map.beatmapId } : null,
  };
  return null;
});
