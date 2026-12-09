// The community challenges' endpoints (Pages Functions in functions/api/challenges call these): challenges players
// make for each other, as the Discord used to run them by hand. A list of maps, points for your grade on each, a
// target, and prizes for the first to reach it: bananas the bot holds from the start, or something the creator hands
// over themselves (osu! supporter, say), which the site only announces.
//
//   GET  /api/challenges             { bananas, challenges: [Brief] }: the running ones first, then the
//                                    finished; signed in, also your own that wait for the bot or that it refused.
//                                    `bananas` says whether challenges can be made on this copy (the bot takes them).
//   POST /api/challenges             a signed-in PT player. The creator's form as challenges/score.js parseChallenge
//                                    reads it → 201 { challenge: Full }, waiting for the bot to take the posting fee
//                                    (LIMITS.fee) and any banana prizes. Refusals are { error, code } with a 4xx.
//   GET  /api/challenges/:id         { challenge: Full, left }: with the standings, brought up to the site's data
//                                    first. `left` is how many map files were still to read when the answer was
//                                    made: ask again (the page does) until it's 0. A cancelled one has no text left.
//   POST /api/challenges/:id/cancel  its creator while nobody has won, or an admin → { challenge: Full }
//   POST /api/challenges/settle      for the bot (ECONOMY_INBOX_KEY), optional: settles the challenges with the oldest
//                                    standings, so prizes are paid even when nobody opens the page → { settled }
//
//   Brief  { id, creator, title, maps (how many), target, fresh, days, prizes, stake, fee, rest (bananas for everyone
//            who reaches the target after the prizes by place; 0 for none), house (the site's own: challenges/house.js),
//            status, reason, created, opened, ends, closed, winners: [{ place, id, at, points }], stamp (when the
//            data its standings are from was made; 0 before the first look), players, lead, lead_points }
//   Full   Brief with maps: [[beatmapId, setId or null]], mapInfo: { [beatmapId]: [artist, title, version, set, stars,
//            creator] } for the maps the data knows, note, points: { D, C, B, A, S, SS }, standings (challenges/score.js
//            standings()) and complete (every map read)
//
// Times are unix seconds. Needs the ECONOMY database and OSU_CLIENT_SECRET (sessions), as Bananas do; without them
// these answer 503. Making one costs bananas, so it also needs CHALLENGE_BANANAS set (to anything but 0), which is for
// once the bot takes the challenge.* requests (challenges/store.js has the contract): until then a challenge would only
// be refused. The house challenges (challenges/house.js) appear with the same setting, since the bot pays their prizes.

import { sessionOf } from '../signin/session.js';
import { adminIds, isBot, json } from '../economy/api.js';
import { capProblem } from '../economy/store.js';
import { ptPlayers } from '../top10/data.js';
import { LIMITS, parseChallenge } from './score.js';
import { HOUSE } from './house.js';
import * as store from './store.js';

const nowSec = () => Math.floor(Date.now() / 1000);
const refuse = (code, error, status) => json({ error, code }, status);

const NOT_HERE = 'Challenges aren’t set up on this copy of the site.';
const SIGN_IN = 'Sign in with osu! first (or again: a sign-in lasts 30 days).';
const DATA_DOWN = 'The site’s data couldn’t be read just now. Try again in a minute.';

const bananasOn = env => Boolean(env.CHALLENGE_BANANAS) && String(env.CHALLENGE_BANANAS) !== '0';
const idOf = v => (/^\d{1,9}$/.test(String(v)) ? Number(v) : null);

let house = HOUSE;
/** For tests: the house challenges to run instead of the file's. */
export const useHouse = list => { house = list; };

/** What every read does first: the house challenges that should exist do, and the bot's answers are taken in. */
async function upToDate(env, db, now) {
  if (bananasOn(env)) await store.seedHouse(db, house, now);
  await store.syncPending(db);
}

/** The signed-in player's osu! id, or null (no token, a bad one). */
const viewerOf = (request, env, now) => (env.OSU_CLIENT_SECRET ? sessionOf(request, env, now) : null);

async function readBody(request) {
  const text = await request.text();
  if (text.length > 8000) return null;
  try { return JSON.parse(text); } catch { return null; }
}

const brief = c => ({
  id: c.id, creator: c.creator, title: c.title, maps: Array.isArray(c.maps) ? c.maps.length : c.maps, target: c.target, fresh: c.fresh, days: c.days,
  prizes: c.prizes, stake: c.stake, fee: c.fee ?? 0, rest: c.rest ?? 0, house: Boolean(c.house), status: c.status, reason: c.reason ?? null, created: c.created, opened: c.opened ?? null, ends: c.ends ?? null,
  closed: c.closed ?? null, winners: c.winners, stamp: c.stamp ?? 0,
  players: c.players ?? c.standings?.length ?? 0, lead: c.lead ?? c.standings?.[0]?.id ?? null, lead_points: c.lead_points ?? c.standings?.[0]?.points ?? null,
});

/** A challenge with everything its page shows. One that was taken down keeps no text: it may be why it was. */
function full(c) {
  if (c.status === 'cancelled') {
    return { id: c.id, creator: c.creator, status: c.status, created: c.created, closed: c.closed ?? null, title: null, maps: [], mapInfo: {}, prizes: [], stake: 0, fee: 0, rest: 0, house: Boolean(c.house), winners: c.winners, standings: [] };
  }
  const mapInfo = {};
  for (const [id] of c.maps) if (c.boards?.[id]?.m) mapInfo[id] = c.boards[id].m;
  return { ...brief(c), maps: c.maps, mapInfo, note: c.note ?? null, points: c.points, standings: c.standings, stamp: c.stamp, complete: c.complete };
}

export async function list(request, env, now = nowSec()) {
  if (!env.ECONOMY) return refuse('not_here', NOT_HERE, 503);
  const viewer = await viewerOf(request, env, now);
  await upToDate(env, env.ECONOMY, now);
  const challenges = await store.list(env.ECONOMY, { viewer });
  return json({ bananas: bananasOn(env), challenges: challenges.map(brief) });
}

export async function create(request, env, now = nowSec()) {
  if (!env.ECONOMY || !env.OSU_CLIENT_SECRET) return refuse('not_here', NOT_HERE, 503);
  const osuId = await sessionOf(request, env, now);
  if (!osuId) return refuse('sign_in', SIGN_IN, 401);
  const parsed = parseChallenge(await readBody(request));
  if (parsed.error) return refuse('bad_challenge', parsed.error, 400);
  const c = parsed.challenge;
  if (!bananasOn(env)) return refuse('not_yet', 'Challenges can’t be made here yet: the bot doesn’t take them on this copy of the site.', 503);
  let players;
  try { players = await ptPlayers(env); } catch { return refuse('data_unavailable', DATA_DOWN, 503); }
  if (!players.has(osuId)) return refuse('not_pt', 'Only PT players on the site can make a challenge: your osu! account isn’t in its list of Portuguese players.', 403);

  const db = env.ECONOMY;
  await store.syncPending(db);
  const counts = await store.countsFor(db, osuId, now);
  if (counts.open >= LIMITS.openAtOnce) return refuse('open_limit', `You have ${LIMITS.openAtOnce} challenges running already. Wait for one to end, or cancel one.`, 409);
  if (counts.today >= LIMITS.perDay) return refuse('day_limit', `That’s ${LIMITS.perDay} challenges today. Try again tomorrow.`, 429);
  const capped = await capProblem(db, osuId, 'challenge.create', now);
  if (capped) return refuse('requests_cap', capped.error, capped.status);

  let made = await store.create(db, osuId, c, now);
  // A first look at the maps, so the page it opens on has their names while the bot decides.
  try { made = await store.look(env, db, made); } catch { /* names come once it opens */ }
  return json({ challenge: full(made) }, 201);
}

export async function one(request, env, id, now = nowSec()) {
  if (!env.ECONOMY) return refuse('not_here', NOT_HERE, 503);
  const n = idOf(id);
  const db = env.ECONOMY;
  if (n !== null) await upToDate(env, db, now);
  const found = n === null ? null : await store.read(db, n);
  if (!found) return refuse('not_found', 'There’s no such challenge.', 404);
  try {
    const { challenge, left } = await store.settle(env, db, found, now);
    return json({ challenge: full(challenge), left });
  } catch {
    // The data can't be read just now: the standings as they were, which is better than nothing.
    return json({ challenge: full(found), left: 0, stale: true });
  }
}

export async function cancel(request, env, id, now = nowSec()) {
  if (!env.ECONOMY || !env.OSU_CLIENT_SECRET) return refuse('not_here', NOT_HERE, 503);
  const osuId = await sessionOf(request, env, now);
  if (!osuId) return refuse('sign_in', SIGN_IN, 401);
  const n = idOf(id);
  const db = env.ECONOMY;
  if (n !== null) await store.syncPending(db);
  const found = n === null ? null : await store.read(db, n);
  if (!found) return refuse('not_found', 'There’s no such challenge.', 404);
  const admin = adminIds(env).includes(osuId);
  if ((found.creator !== osuId || found.house) && !admin) return refuse('not_yours', 'Only the player who made a challenge can cancel it.', 403);
  if (!['pending', 'open'].includes(found.status)) return refuse('over', 'That challenge is over already.', 409);
  if (found.winners.length && !admin) return refuse('has_winners', 'Someone has won a prize in it already, so it runs to its end.', 409);
  const done = await store.cancel(db, found, now);
  if (!done) return refuse('over', 'That challenge is over already.', 409);
  return json({ challenge: full(done) });
}

/** How many challenges one call from the bot settles: each can be a few fetches (challenges/data.js). */
const SETTLE_PER_CALL = 3;

export async function settleSome(request, env, now = nowSec()) {
  if (!env.ECONOMY) return refuse('not_here', NOT_HERE, 503);
  if (!(await isBot(request, env))) return refuse('bot_only', 'Only the bot settles challenges.', 401);
  const db = env.ECONOMY;
  await store.syncPending(db);
  let settled = 0;
  for (const ch of await store.stalest(db, SETTLE_PER_CALL)) {
    try { await store.settle(env, db, ch, now); settled++; } catch { /* the data can't be read: next time */ }
  }
  return json({ ok: true, settled });
}
