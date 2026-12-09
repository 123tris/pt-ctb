// Storage for community challenges, in the ECONOMY database next to Bananas, so a challenge's bananas go through the
// one inbox the bot already pulls (economy/store.js). The site keeps the challenges and the score; the bot stays the
// bank.
//
//   challenges   one row per challenge: who made it, its title and note, the maps ([[beatmapId, setId or null]]), the
//                points per grade, the target, `fresh` (1: only plays set once it's open count), how many days it runs,
//                the prizes by place ([{ kind: 'bananas', amount } | { kind: 'text', text }]), `stake` (the bananas
//                they add up to, which the creator puts up) and `fee` (what posting it cost). `status`:
//                  pending    the bot hasn't taken the fee and the stake yet (`request` is that request's id)
//                  open       running: `opened` to `ends`
//                  done       every prize has a winner
//                  ended      the time ran out (with prizes left, unless there's one for everyone)
//                  refused    the bot refused the fee and the stake (`reason` is its own)
//                  cancelled  its creator or an admin took it down
//                `winners` ([{ place, id, at, points }]) only ever grows. `standings` (challenges/score.js standings())
//                and `boards` (each map's board as last read, with its bucket's hash: challenges/data.js) are what the
//                last settle worked out, from the data made at `stamp`; `complete` says every board was current then
//                (and every finisher recorded). `rev` counts the writes and `token` names the last one, so two settles
//                at once can't both pay.
//
//                A house challenge (challenges/house.js) is the site's own: `house` is its key there, it's made open
//                by seedHouse() with no request, fee or stake, it ends when the file says, and its prizes are the
//                house's to pay. `rest` is the bananas for everyone who reaches the target after the prizes by place
//                are gone (0 for none; only house challenges have it), so its winners go on past the last place.
//
// The bananas, as rows in economy's `requests` that only this file inserts (economy/store.js parseRequest refuses a
// player's own). The contract with the bot:
//
//   challenge.create  { challengeId, stake, fee, title }, from the creator, when a player makes a challenge. Accepted:
//                     the bot has taken `stake + fee` from the creator's wallet; it holds `stake` for that challenge
//                     and keeps `fee` (it doesn't come back). Refused (not enough bananas, no wallet, …): nothing is
//                     taken and the challenge never opens. Once per challengeId.
//   challenge.payout  { challengeId, place, amount, title }, for the winner (the request's osuId). The bot pays `amount`
//                     out of what it holds for the challenge: never more than is left of the stake, once per place.
//                     With `house: true` there's no stake: the house pays (a house challenge, never a player's).
//   challenge.refund  { challengeId, amount, title }, for the creator, when the challenge ends, is cancelled or has
//                     paid its last prize with bananas left over: what's left of the stake goes back. Once.
//
// A payout's and a refund's request ids are made from what they're for (requestIdFor), and inserted OR IGNORE: asking
// twice is asking once. Until the bot knows these kinds it would refuse them as unknown, so challenges are made (and
// house challenges appear) only where CHALLENGE_BANANAS is set (challenges/api.js).
//
// Free plan: a page view is one read; a settle after a new export is one read per bucket that changed and one batch.

import { ensureSchema as ensureEconomy, lisbonDay, newRequestId } from '../economy/store.js';
import { LIMITS, standings, withNewWinners } from './score.js';
import { BUCKETS_PER_CALL, loadBoards } from './data.js';

/** How long after a challenge's end the data must have been made before it's closed: plays reach the export late. */
export const END_GRACE = 3600;
/** New winners one settle records at most: each is a statement in its batch, and D1 counts them (50 a call). */
export const WINNERS_PER_SETTLE = 20;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT, creator INTEGER NOT NULL, title TEXT NOT NULL, note TEXT, maps TEXT NOT NULL,
    points TEXT NOT NULL, target INTEGER NOT NULL, fresh INTEGER NOT NULL DEFAULT 0, days INTEGER NOT NULL, prizes TEXT NOT NULL,
    stake INTEGER NOT NULL DEFAULT 0, fee INTEGER NOT NULL DEFAULT 0, rest INTEGER NOT NULL DEFAULT 0, house TEXT,
    request TEXT, status TEXT NOT NULL, reason TEXT, created INTEGER NOT NULL, day TEXT NOT NULL,
    opened INTEGER, ends INTEGER, closed INTEGER, winners TEXT NOT NULL DEFAULT '[]', standings TEXT NOT NULL DEFAULT '[]',
    boards TEXT NOT NULL DEFAULT '{}', stamp INTEGER NOT NULL DEFAULT 0, complete INTEGER NOT NULL DEFAULT 0,
    rev INTEGER NOT NULL DEFAULT 0, token TEXT)`,
  'CREATE INDEX IF NOT EXISTS challenges_by_status ON challenges (status, id)',
  'CREATE INDEX IF NOT EXISTS challenges_by_creator ON challenges (creator, id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS challenges_by_house ON challenges (house) WHERE house IS NOT NULL',
];

const ready = new WeakMap();
/**
 * Creates the tables on first use, once per worker instance. economy/migrations/0004_challenges.sql has the same, to
 * run by hand; this is the safety net, as in economy/store.js.
 */
export function ensureSchema(db) {
  if (!ready.has(db)) ready.set(db, ensureEconomy(db).then(() => db.batch(SCHEMA.map(sql => db.prepare(sql)))).catch(e => { ready.delete(db); throw e; }));
  return ready.get(db);
}

const nowSec = () => Math.floor(Date.now() / 1000);
const changed = result => (result?.meta?.changes ?? 1) > 0;

/** A request id (24 hex characters) made from what the request is for, so the same payout can only be queued once. */
export async function requestIdFor(what) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(what)));
  return [...digest.slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const COLUMNS = 'id, creator, title, note, maps, points, target, fresh, days, prizes, stake, fee, rest, house, request, status, reason, created, opened, ends, closed, winners, standings, boards, stamp, complete, rev';

/** A row as the rest of the code reads it: the JSON columns parsed, the flags as booleans. */
function challengeOf(row) {
  if (!row) return null;
  const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
  return {
    ...row, fresh: !!row.fresh, complete: !!row.complete, maps: parse(row.maps, []), points: parse(row.points, {}), prizes: parse(row.prizes, []),
    winners: parse(row.winners, []), standings: parse(row.standings, []), boards: parse(row.boards, {}),
  };
}

/**
 * Opens (or refuses) the challenges the bot has decided since the last look: accepted, a challenge runs its days from
 * the bot's decision; refused, it keeps the bot's reason. One statement, and nothing to do most times.
 */
export async function syncPending(db) {
  await ensureSchema(db);
  const decided = col => `(SELECT ${col} FROM requests r WHERE r.id = challenges.request)`;
  await db.prepare(`UPDATE challenges SET
      status = CASE ${decided('status')} WHEN 'accepted' THEN 'open' ELSE 'refused' END,
      reason = CASE ${decided('status')} WHEN 'accepted' THEN NULL ELSE ${decided('reason')} END,
      opened = CASE ${decided('status')} WHEN 'accepted' THEN ${decided('decided')} END,
      ends = CASE ${decided('status')} WHEN 'accepted' THEN ${decided('decided')} + days * 86400 END,
      closed = CASE ${decided('status')} WHEN 'accepted' THEN NULL ELSE ${decided('decided')} END,
      rev = rev + 1
    WHERE status = 'pending' AND request IN (SELECT id FROM requests WHERE status != 'pending')`).run();
}

const seeded = new WeakMap();
/**
 * Makes the house challenges (challenges/house.js's list) that aren't in the table yet, open from now until their end:
 * once per worker instance, and a row per key whatever happens (a cancelled one stays cancelled). One that's already
 * over isn't made.
 */
export function seedHouse(db, house, now = nowSec()) {
  const due = house.filter(h => h.ends > now);
  if (!due.length) return Promise.resolve();
  if (!seeded.has(db)) {
    seeded.set(db, ensureSchema(db).then(() => db.batch(due.map(h => db.prepare(`INSERT OR IGNORE INTO challenges
        (creator, title, note, maps, points, target, fresh, days, prizes, rest, house, status, created, day, opened, ends, token)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'open', ?12, ?13, ?12, ?14, ?15)`)
      .bind(h.creator, h.title, h.note ?? null, JSON.stringify(h.maps), JSON.stringify(h.points), h.target, h.fresh ? 1 : 0, Math.ceil((h.ends - now) / 86400),
        JSON.stringify(h.prizes), h.rest ?? 0, h.key, now, lisbonDay(now), h.ends, newRequestId())))).catch(e => { seeded.delete(db); throw e; }));
  }
  return seeded.get(db);
}

/** A creator's own challenges that are open or waiting for the bot, and the ones they made on `now`'s Lisbon day. */
export async function countsFor(db, creator, now = nowSec()) {
  await ensureSchema(db);
  const row = await db.prepare(`SELECT SUM(status IN ('pending', 'open')) AS open, SUM(day = ?2) AS today FROM challenges WHERE creator = ?1 AND house IS NULL`)
    .bind(creator, lisbonDay(now)).first();
  return { open: row?.open ?? 0, today: row?.today ?? 0 };
}

/**
 * Keeps a new challenge (`c`: challenges/score.js parseChallenge's). It waits for the bot (status 'pending'), which
 * takes the fee and the prizes' bananas: its challenge.create request goes in with it, in one batch. Returns the
 * challenge.
 */
export async function create(db, creator, c, now = nowSec()) {
  await ensureSchema(db);
  const request = newRequestId();
  const token = newRequestId();
  await db.batch([
    db.prepare(`INSERT INTO challenges (creator, title, note, maps, points, target, fresh, days, prizes, stake, fee, request, status, created, day, token)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'pending', ?13, ?14, ?15)`)
      .bind(creator, c.title, c.note ?? null, JSON.stringify(c.maps), JSON.stringify(c.points), c.target, c.fresh ? 1 : 0, c.days, JSON.stringify(c.prizes),
        c.stake, LIMITS.fee, request, now, lisbonDay(now), token),
    db.prepare(`INSERT INTO requests (id, osu_id, kind, payload, created, day)
      SELECT ?1, creator, 'challenge.create', json_object('challengeId', id, 'stake', stake, 'fee', fee, 'title', title), ?2, ?3 FROM challenges WHERE request = ?1`)
      .bind(request, now, lisbonDay(now)),
  ]);
  return challengeOf(await db.prepare(`SELECT ${COLUMNS} FROM challenges WHERE token = ?`).bind(token).first());
}

/** A challenge by id, or null. */
export async function read(db, id) {
  await ensureSchema(db);
  return challengeOf(await db.prepare(`SELECT ${COLUMNS} FROM challenges WHERE id = ?`).bind(id).first());
}

/**
 * The challenges for the list, running ones first, then the newest: every open and finished one, plus `viewer`'s own
 * that are waiting for the bot or were refused. Each without its boards and standings, but with who leads
 * (`lead`, `lead_points`) and how many players have a play (`players`).
 */
export async function list(db, { viewer = null, limit = 60 } = {}) {
  await ensureSchema(db);
  const { results } = await db.prepare(`SELECT id, creator, title, json_array_length(maps) AS maps, target, fresh, days, prizes, stake, fee, rest, house, status, reason,
      created, opened, ends, closed, winners, stamp, json_array_length(standings) AS players,
      json_extract(standings, '$[0].id') AS lead, json_extract(standings, '$[0].points') AS lead_points
    FROM challenges WHERE status IN ('open', 'done', 'ended') OR (creator = ?1 AND status IN ('pending', 'refused'))
    ORDER BY (status IN ('open', 'pending')) DESC, id DESC LIMIT ?2`).bind(viewer ?? 0, limit).all();
  return results.map(r => ({ ...r, fresh: !!r.fresh, prizes: JSON.parse(r.prizes), winners: JSON.parse(r.winners) }));
}

/** The open challenges whose standings are from the oldest data, for a settle that nobody's page view asked for. */
export async function stalest(db, n = 3) {
  await ensureSchema(db);
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM challenges WHERE status = 'open' ORDER BY stamp, id LIMIT ?`).bind(n).all();
  return results.map(challengeOf);
}

/** The prize for a place: the one listed for it, or the one for everyone after the listed places; null for none. */
export const prizeFor = (ch, place) => ch.prizes[place - 1] ?? (ch.rest > 0 ? { kind: 'bananas', amount: ch.rest } : null);

/** The bananas a challenge's winners have been sent out of its stake. */
const paidOut = (prizes, winners) => winners.reduce((n, w) => n + (prizes[w.place - 1]?.kind === 'bananas' ? prizes[w.place - 1].amount : 0), 0);

const requestInsert = (db, { id, osuId, kind, payload, token }, now) => db.prepare(`INSERT OR IGNORE INTO requests (id, osu_id, kind, payload, created, day)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM challenges WHERE token = ?7)`)
  .bind(id, osuId, kind, JSON.stringify(payload), now, lisbonDay(now), token);

/** The refund of what's left of a challenge's stake, as a request to insert with the write named `token`; null for none. */
async function refundOf(db, ch, winners, token, now) {
  const left = ch.stake - paidOut(ch.prizes, winners);
  if (left <= 0) return null;
  return requestInsert(db, {
    id: await requestIdFor(`challenge.refund:${ch.id}`), osuId: ch.creator, kind: 'challenge.refund',
    payload: { challengeId: ch.id, amount: left, title: ch.title }, token,
  }, now);
}

/**
 * For a challenge that's waiting for the bot: reads its maps (`budget` buckets at most), so its page has their names
 * before it opens. Nothing is scored. Returns the challenge; throws when the data can't be read.
 */
export async function look(env, db, ch, budget = BUCKETS_PER_CALL) {
  if (ch.status !== 'pending') return ch;
  const loaded = await loadBoards(env, ch.maps, ch.boards, budget);
  const update = await db.prepare(`UPDATE challenges SET boards = ?1, rev = rev + 1 WHERE id = ?2 AND rev = ?3 AND status = 'pending'`)
    .bind(JSON.stringify(loaded.boards), ch.id, ch.rev).run();
  return changed(update) ? { ...ch, boards: loaded.boards, rev: ch.rev + 1 } : ch;
}

/**
 * Brings an open challenge up to the site's data: reads the boards that changed since the last time (`budget` buckets
 * at most: challenges/data.js), works the standings out again, and once every board is current, records whoever
 * reached the target (challenges/score.js), closes the challenge when its prizes are gone or its time is up, and
 * queues the bananas (a prize for each new winner, the rest of a stake back to the creator at the close).
 *
 * Returns { challenge, left }: the challenge as it is now, and how much is still to do (buckets to read, or finishers
 * to record beyond WINNERS_PER_SETTLE: ask again). When nothing changed since the last settle, nothing is written.
 * Throws when the data can't be read.
 */
export async function settle(env, db, ch, now = nowSec(), budget = BUCKETS_PER_CALL) {
  if (ch.status !== 'open') return { challenge: ch, left: 0 };
  const loaded = await loadBoards(env, ch.maps, ch.boards, budget);
  const allRead = loaded.left === 0;
  if (allRead && ch.complete && loaded.stamp === ch.stamp) return { challenge: ch, left: 0 };

  const boards = Object.fromEntries(ch.maps.map(([id]) => [id, loaded.boards[id]?.s ?? []]));
  const rows = standings({ maps: ch.maps, points: ch.points, target: ch.target, since: ch.fresh ? ch.opened : null, until: ch.ends }, boards);
  // Winners only from the whole picture: a board still to read could hold an earlier finish. With a prize for
  // everyone the places never run out, so a settle takes the next few and says there's more.
  const places = ch.rest > 0 ? Infinity : ch.prizes.length;
  const winners = allRead ? withNewWinners(rows, { winners: ch.winners, places, creator: ch.creator, most: WINNERS_PER_SETTLE }) : ch.winners;
  const more = allRead && withNewWinners(rows, { winners, places, creator: ch.creator, most: 1 }).length > winners.length;
  const complete = allRead && !more;
  const status = winners.length >= places ? 'done' : complete && loaded.stamp >= ch.ends + END_GRACE ? 'ended' : 'open';
  const closed = status === 'done' ? now : status === 'ended' ? ch.ends : null;

  const token = newRequestId();
  const payouts = [];
  for (const w of winners.slice(ch.winners.length)) {
    const prize = prizeFor(ch, w.place);
    if (prize?.kind !== 'bananas') continue;
    payouts.push(requestInsert(db, {
      id: await requestIdFor(`challenge.payout:${ch.id}:${w.place}`), osuId: w.id, kind: 'challenge.payout',
      payload: { challengeId: ch.id, place: w.place, amount: prize.amount, title: ch.title, ...(ch.house ? { house: true } : {}) }, token,
    }, now));
  }
  const refund = ch.stake > 0 && status !== 'open' ? await refundOf(db, ch, winners, token, now) : null;
  if (refund) payouts.push(refund);
  const left = loaded.left || (more ? 1 : 0);
  // Only the write that finds the row as it was read counts (`rev`); the bananas go in only with that write (`token`).
  const [update] = await db.batch([
    db.prepare(`UPDATE challenges SET standings = ?1, boards = ?2, stamp = ?3, complete = ?4, winners = ?5, status = ?6, closed = ?7, rev = rev + 1, token = ?8
      WHERE id = ?9 AND rev = ?10 AND status = 'open'`)
      .bind(JSON.stringify(rows), JSON.stringify(loaded.boards), loaded.stamp, complete ? 1 : 0, JSON.stringify(winners), status, closed, token, ch.id, ch.rev),
    ...payouts,
  ]);
  if (!changed(update)) return { challenge: await read(db, ch.id), left };
  return { challenge: { ...ch, standings: rows, boards: loaded.boards, stamp: loaded.stamp, complete, winners, status, closed, rev: ch.rev + 1 }, left };
}

/**
 * Takes a challenge down (one that's open, or waiting for the bot), and sends what's left of its stake back: the bot
 * takes its requests in order, so a refund queued behind a stake it hasn't decided yet is right either way (taken and
 * returned, or refused and nothing to return). The fee isn't part of the stake: it stays paid. Returns the challenge,
 * or null when it wasn't running any more.
 */
export async function cancel(db, ch, now = nowSec()) {
  await ensureSchema(db);
  const token = newRequestId();
  const refund = ch.stake > 0 ? await refundOf(db, ch, ch.winners, token, now) : null;
  const [update] = await db.batch([
    db.prepare(`UPDATE challenges SET status = 'cancelled', closed = ?1, rev = rev + 1, token = ?2 WHERE id = ?3 AND rev = ?4 AND status IN ('pending', 'open')`)
      .bind(now, token, ch.id, ch.rev),
    ...(refund ? [refund] : []),
  ]);
  return changed(update) ? { ...ch, status: 'cancelled', closed: now, rev: ch.rev + 1 } : null;
}
