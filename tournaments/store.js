// Storage for tournaments, in the ECONOMY database next to Bananas and the challenges, so a tournament's bananas go
// through the one inbox the bot already pulls (economy/store.js). The site keeps who plays whom, when and on which
// maps; the bot runs each match as a duel and stays the bank.
//
//   tournaments           one row each: the form (name, note, size, bracket 'se'/'de', places, third, seeding, mode
//                         'captains'/'draw', rank_limit, close, fee, prize, split, extra), `status` (draft, waiting,
//                         opening, signups, playing, finished, cancelled), `reason` (an admin's note, the bot's
//                         refusal, why it was called off), `request` (its tournament.open request), `seeds` (the
//                         organiser's order of team ids, for seeding by hand), `team_seq` (the last team id given),
//                         created/sent/opened/drawn/ended, `standings` (the final ones) and `brief` (what the list
//                         shows of it, worked out again on every write). `rev` counts the writes and `token` names the
//                         last one: every other row of a write goes in only with that write.
//   tournament_rounds     a tournament's rounds: n, name, the bracket rounds it `covers`, first and last day, best_of,
//                         bans, `maps` ('pool', 'rolled' or null), `ready`, the `rolled` settings or the pool's
//                         `rules`, `show` (when players see the pool) and `shown` (when they first could).
//   tournament_pool_maps  a round's pool, a row a slot, as tournaments/pools.js slotFrom makes one.
//   tournament_teams      id (counted within the tournament), name, captain, seed, status (forming, in, out), place,
//                         and `complete`: when it last became complete, which is the order places are given in.
//   tournament_players    a player in a tournament: `team` (null for a sign-up alone), `status` (looking, paying, in,
//                         out), `request` (their tournament.enter request while it's theirs), `held` (the bananas the
//                         bot holds of theirs), `reason` (why the bot refused their entry).
//   tournament_invites    a team's open invites.
//   tournament_matches    the bracket: n, br, pos, round, team0/team1, feed0/feed1 (where a side comes from), status,
//                         time, a proposed time (prop_by, prop_time), the bot's duel and lobby (duel, mp), points,
//                         won, reason, `live` (the lobby as last reported) and `gone` (the last duel given up on).
//   map_attributes        what the osu! API said of a map: (map, '') its details, (map, 'HR') and (map, 'DT') its star
//                         rating with the mod (tournaments/data.js).
//
// The bananas, as rows in economy's `requests` that only this file inserts, and only where TOURNAMENT_BANANAS is on
// (the bot's Docs/tournaments-contract.md §4): tournament.open, tournament.enter, tournament.refund, tournament.pay.
// A refund's and a pay's request ids are made from what they're for (requestIdFor) and inserted OR IGNORE: asking
// twice is asking once.
//
// A tournament is read whole (load: three statements in one batch), changed in memory, and written back as what differs (save: a
// statement per table that changed, each row as JSON through json_each, so the number of statements doesn't grow with
// the bracket). Free plan: a page view is three statements, and writes nothing unless the bot has decided something
// or sign-ups have just closed.

import { ensureSchema as ensureChallenges, requestIdFor } from '../challenges/store.js';
import { lisbonDay, newRequestId } from '../economy/store.js';
import { LIMITS, defaultTime, lisbonTime, payouts, roundOf, windowOf } from './rules.js';
import { slotsNeeded, slotsOf } from './pools.js';
import { advance, drawBracket, standings } from './bracket.js';
import { ladderOf, playersOf } from './data.js';

/** The tables, as economy/migrations/0006_tournaments.sql has them too. */
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS tournaments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, creator INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL, bracket TEXT NOT NULL, places INTEGER NOT NULL, third INTEGER NOT NULL DEFAULT 0, seeding TEXT NOT NULL,
    mode TEXT NOT NULL, rank_limit INTEGER, close INTEGER, fee INTEGER NOT NULL DEFAULT 0, prize INTEGER NOT NULL DEFAULT 0,
    split INTEGER NOT NULL DEFAULT 1, extra TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, reason TEXT, request TEXT,
    seeds TEXT NOT NULL DEFAULT '[]', team_seq INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, sent INTEGER, opened INTEGER,
    drawn INTEGER, ended INTEGER, standings TEXT, brief TEXT NOT NULL DEFAULT '{}', rev INTEGER NOT NULL DEFAULT 0, token TEXT)`,
  'CREATE INDEX IF NOT EXISTS tournaments_by_status ON tournaments (status, id)',
  'CREATE INDEX IF NOT EXISTS tournaments_by_creator ON tournaments (creator, id)',
  `CREATE TABLE IF NOT EXISTS tournament_rounds (
    tournament INTEGER NOT NULL, n INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', covers TEXT NOT NULL DEFAULT '[]', first TEXT, last TEXT,
    best_of INTEGER NOT NULL, bans INTEGER NOT NULL DEFAULT 0, maps TEXT, ready INTEGER NOT NULL DEFAULT 0, show TEXT NOT NULL DEFAULT 'before',
    shown INTEGER, rolled TEXT, rules TEXT, PRIMARY KEY (tournament, n)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS tournament_pool_maps (
    tournament INTEGER NOT NULL, round INTEGER NOT NULL, slot TEXT NOT NULL, mod TEXT NOT NULL, map INTEGER NOT NULL, set_id INTEGER,
    stars REAL, approx INTEGER NOT NULL DEFAULT 0, length INTEGER, bpm INTEGER, convert INTEGER NOT NULL DEFAULT 0, artist TEXT, title TEXT,
    version TEXT, mapper TEXT, src TEXT NOT NULL DEFAULT 'own', kept INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0,
    events INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tournament, round, slot)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS tournament_teams (
    tournament INTEGER NOT NULL, id INTEGER NOT NULL, name TEXT NOT NULL, captain INTEGER NOT NULL, seed INTEGER, status TEXT NOT NULL,
    place INTEGER, complete INTEGER, created INTEGER NOT NULL, PRIMARY KEY (tournament, id)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS tournament_players (
    tournament INTEGER NOT NULL, osu_id INTEGER NOT NULL, team INTEGER, status TEXT NOT NULL, request TEXT, held INTEGER NOT NULL DEFAULT 0,
    reason TEXT, at INTEGER NOT NULL, PRIMARY KEY (tournament, osu_id)) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS tournament_players_by_player ON tournament_players (osu_id, tournament)',
  `CREATE INDEX IF NOT EXISTS tournament_players_paying ON tournament_players (request) WHERE status = 'paying'`,
  `CREATE TABLE IF NOT EXISTS tournament_invites (
    tournament INTEGER NOT NULL, team INTEGER NOT NULL, osu_id INTEGER NOT NULL, inviter INTEGER NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (tournament, team, osu_id)) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS tournament_invites_by_player ON tournament_invites (osu_id, tournament)',
  `CREATE TABLE IF NOT EXISTS tournament_matches (
    tournament INTEGER NOT NULL, n INTEGER NOT NULL, br TEXT NOT NULL, pos INTEGER NOT NULL, round INTEGER, team0 INTEGER, team1 INTEGER,
    feed0 TEXT, feed1 TEXT, status TEXT NOT NULL, time INTEGER, prop_by INTEGER, prop_time INTEGER, duel INTEGER, mp INTEGER,
    points0 INTEGER, points1 INTEGER, won INTEGER, reason TEXT, live TEXT, gone INTEGER, PRIMARY KEY (tournament, n)) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS tournament_matches_by_time ON tournament_matches (status, time)',
  `CREATE TABLE IF NOT EXISTS map_attributes (
    map INTEGER NOT NULL, mods TEXT NOT NULL DEFAULT '', stars REAL, info TEXT, at INTEGER NOT NULL, PRIMARY KEY (map, mods)) WITHOUT ROWID`,
];

const ready = new WeakMap();
/**
 * Creates the tables on first use, once per worker instance, after the economy's and the challenges'.
 * economy/migrations/0006_tournaments.sql has the same, to run by hand; this is the safety net.
 */
export function ensureSchema(db) {
  if (!ready.has(db)) ready.set(db, ensureChallenges(db).then(() => db.batch(SCHEMA.map(sql => db.prepare(sql)))).catch(e => { ready.delete(db); throw e; }));
  return ready.get(db);
}

const changed = result => (result?.meta?.changes ?? 1) > 0;
const parse = (text, fallback) => { try { return text === null || text === undefined ? fallback : JSON.parse(text); } catch { return fallback; } };

/** Statuses a tournament has left for good. */
export const OVER = ['finished', 'cancelled'];
/** Statuses only the organiser and admins see. */
export const PRIVATE = ['draft', 'opening'];
// Pre-release submissions awaiting review stay private. Their organisers can edit and publish
// explicitly, so reading an old submission never queues a charge.
const statusOf = status => status === 'waiting' ? 'draft' : status;
const UNDECIDED = ['waiting', 'ready', 'live'];

// ---- Rows -----------------------------------------------------------------------------------------------------------

/** A tournament's columns that a write sets (everything but its id, `created`, `rev` and `token`). */
const HEAD = ['creator', 'name', 'note', 'size', 'bracket', 'places', 'third', 'seeding', 'mode', 'rank_limit', 'close', 'fee', 'prize', 'split', 'extra',
  'status', 'reason', 'request', 'seeds', 'team_seq', 'sent', 'opened', 'drawn', 'ended', 'standings', 'brief'];
const HEAD_JSON = ['seeds', 'standings', 'brief'];

/** The tables hanging off a tournament: their key within it, their columns, and which hold JSON. */
const KIDS = {
  rounds: { table: 'tournament_rounds', key: ['n'], cols: ['n', 'name', 'covers', 'first', 'last', 'best_of', 'bans', 'maps', 'ready', 'show', 'shown', 'rolled', 'rules'], json: ['covers', 'rolled', 'rules'] },
  pool: { table: 'tournament_pool_maps', key: ['round', 'slot'], cols: ['round', 'slot', 'mod', 'map', 'set_id', 'stars', 'approx', 'length', 'bpm', 'convert', 'artist', 'title', 'version', 'mapper', 'src', 'kept', 'games', 'events'], json: [] },
  teams: { table: 'tournament_teams', key: ['id'], cols: ['id', 'name', 'captain', 'seed', 'status', 'place', 'complete', 'created'], json: [] },
  players: { table: 'tournament_players', key: ['osu_id'], cols: ['osu_id', 'team', 'status', 'request', 'held', 'reason', 'at'], json: [] },
  invites: { table: 'tournament_invites', key: ['team', 'osu_id'], cols: ['team', 'osu_id', 'inviter', 'at'], json: [] },
  matches: { table: 'tournament_matches', key: ['n'], cols: ['n', 'br', 'pos', 'round', 'team0', 'team1', 'feed0', 'feed1', 'status', 'time', 'prop_by', 'prop_time', 'duel', 'mp', 'points0', 'points1', 'won', 'reason', 'live', 'gone'], json: ['feed0', 'feed1', 'live'] },
};
const ORDER = {
  rounds: (a, b) => a.n - b.n,
  pool: (a, b) => a.round - b.round,
  teams: (a, b) => a.id - b.id,
  players: (a, b) => a.at - b.at || a.osu_id - b.osu_id,
  invites: (a, b) => a.at - b.at || a.osu_id - b.osu_id,
  matches: (a, b) => a.n - b.n,
};

// A player's row comes with what the bot said of their entry fee, while they wait for it.
const PAID = `, json((SELECT json_object('status', r.status, 'reason', r.reason, 'decided', r.decided) FROM requests r
  WHERE r.id = tournament_players.request AND tournament_players.status = 'paying'))`;
// Each row as a JSON array of its columns in order: D1 takes 32 arguments to a function at most, and a match has more
// columns than half of that, so not json_object. And five SELECTs to a UNION at most, so the tables are read in twos.
const kidsSql = kinds => kinds.map(kind => `SELECT '${kind}' AS k, json_array(${KIDS[kind].cols.map(c => (KIDS[kind].json.includes(c) ? `json("${c}")` : `"${c}"`)).join(', ')}${kind === 'players' ? PAID : ''}) AS v
  FROM ${KIDS[kind].table} WHERE tournament = ?1`).join('\nUNION ALL ');
const KIDS_SQL = [kidsSql(['rounds', 'pool', 'teams']), kidsSql(['players', 'invites', 'matches'])];
/** A row from kidsSql's array. */
function rowOf(kind, values) {
  const { cols } = KIDS[kind];
  const row = Object.fromEntries(cols.map((c, i) => [c, values[i] ?? null]));
  if (kind === 'players' && values[cols.length]) row.paid = values[cols.length];
  return row;
}

const GUARD = 'EXISTS (SELECT 1 FROM tournaments WHERE id = ?1 AND token = ?3)';
const upsertSql = def => `INSERT OR REPLACE INTO ${def.table} (tournament, ${def.cols.map(c => `"${c}"`).join(', ')})
  SELECT ?1, ${def.cols.map(c => `json_extract(value, '$.${c}')`).join(', ')} FROM json_each(?2) WHERE ${GUARD}`;
const deleteSql = def => `DELETE FROM ${def.table} WHERE tournament = ?1 AND (${def.key.map(c => `"${c}"`).join(', ')}) IN
  (SELECT ${def.key.map((_, i) => `json_extract(value, '$[${i}]')`).join(', ')} FROM json_each(?2)) AND ${GUARD}`;

const keyOf = (def, row) => JSON.stringify(def.key.map(c => row[c]));
const textOf = (def, row) => JSON.stringify(Object.fromEntries(def.cols.map(c => [c, row[c] ?? null])));
const headText = t => JSON.stringify(HEAD.map(c => t[c] ?? null));

/**
 * A tournament whole, or null: { t (its row), open (what the bot said of its tournament.open request, or null), rounds,
 * pool, teams, players, invites, matches (rows as the tables have them, JSON columns parsed), requests (to queue with
 * the next save) }. Change it in place, then save().
 */
export async function load(db, id) {
  await ensureSchema(db);
  const [head, ...kids] = await db.batch([
    db.prepare(`SELECT t.*, r.status AS request_status, r.reason AS request_reason, r.decided AS request_decided
      FROM tournaments t LEFT JOIN requests r ON r.id = t.request WHERE t.id = ?1`).bind(id),
    ...KIDS_SQL.map(sql => db.prepare(sql).bind(id)),
  ]);
  const row = head.results[0];
  if (!row) return null;
  const { request_status: status, request_reason: reason, request_decided: decided, ...t } = row;
  t.status = statusOf(t.status);
  for (const c of HEAD_JSON) t[c] = parse(t[c], c === 'seeds' ? [] : null);
  const state = { t, open: status ? { status, reason, decided } : null, requests: [] };
  for (const kind of Object.keys(KIDS)) state[kind] = [];
  for (const { k, v } of kids.flatMap(part => part.results)) state[k].push(rowOf(k, JSON.parse(v)));
  for (const kind of Object.keys(KIDS)) state[kind].sort(ORDER[kind]);
  remember(state);
  return state;
}

/** Notes a tournament as it is in the database, so a save writes only what changed since. */
function remember(state) {
  state.was = { head: headText({ ...state.t, brief: briefOf(state) }), kids: {} };
  for (const [kind, def] of Object.entries(KIDS)) state.was.kids[kind] = new Map(state[kind].map(r => [keyOf(def, r), textOf(def, r)]));
}

/** What a save would write: null for nothing. */
function changes(state) {
  const brief = briefOf(state);
  const head = headText({ ...state.t, brief });
  const kids = [];
  for (const [kind, def] of Object.entries(KIDS)) {
    const now = new Map(state[kind].map(r => [keyOf(def, r), textOf(def, r)]));
    const put = [...now].filter(([key, text]) => state.was.kids[kind].get(key) !== text).map(([, text]) => text);
    const gone = [...state.was.kids[kind].keys()].filter(key => !now.has(key));
    if (put.length || gone.length) kids.push({ def, put, gone });
  }
  return head !== state.was.head || kids.length || state.requests.length ? { brief, kids } : null;
}

/** Whether a tournament in memory differs from the one that was read. */
export const dirty = state => changes(state) !== null;

/**
 * Writes what changed, and queues the bananas that go with it. Only the write that finds the row as it was read
 * counts (`rev`); every other statement goes in only with that write (`token`). Returns false when someone else's
 * write came first: nothing was written, and the caller reads again.
 */
export async function save(db, state, now) {
  const diff = changes(state);
  if (!diff) return true;
  const t = state.t;
  const token = newRequestId();
  const values = HEAD.map(c => (c === 'brief' ? JSON.stringify(diff.brief) : HEAD_JSON.includes(c) ? (t[c] === null || t[c] === undefined ? null : JSON.stringify(t[c])) : t[c] ?? null));
  const stmts = [db.prepare(`UPDATE tournaments SET ${HEAD.map((c, i) => `"${c}" = ?${i + 4}`).join(', ')}, rev = rev + 1, token = ?3 WHERE id = ?1 AND rev = ?2`)
    .bind(t.id, t.rev, token, ...values)];
  for (const { def, put, gone } of diff.kids) {
    if (gone.length) stmts.push(db.prepare(deleteSql(def)).bind(t.id, `[${gone.join(',')}]`, token));
    if (put.length) stmts.push(db.prepare(upsertSql(def)).bind(t.id, `[${put.join(',')}]`, token));
  }
  if (state.requests.length) {
    const rows = [];
    for (const r of state.requests) rows.push({ id: r.id ?? await requestIdFor(r.key), osuId: r.osuId, kind: r.kind, payload: JSON.stringify(r.payload) });
    stmts.push(db.prepare(`INSERT OR IGNORE INTO requests (id, osu_id, kind, payload, created, day)
      SELECT json_extract(value, '$.id'), json_extract(value, '$.osuId'), json_extract(value, '$.kind'), json_extract(value, '$.payload'), ?4, ?5
      FROM json_each(?2) WHERE ${GUARD}`).bind(t.id, JSON.stringify(rows), token, now, lisbonDay(now)));
  }
  const [update] = await db.batch(stmts);
  if (!changed(update)) return false;
  t.rev += 1;
  t.brief = diff.brief;
  state.requests = [];
  remember(state);
  return true;
}

/**
 * Keeps a new draft (rules.js cleanDraft's) and returns its id, or null when its organiser has an unfinished tournament
 * already: the row goes in only if there's none, so two at once can't both.
 */
export async function create(db, creator, draft, now) {
  await ensureSchema(db);
  const token = newRequestId();
  const rounds = draft.rounds.map(r => roundRow(r, null));
  const [made] = await db.batch([
    db.prepare(`INSERT INTO tournaments (creator, name, note, size, bracket, places, third, seeding, mode, rank_limit, close, fee, prize, split, extra, status, created, token, brief)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'draft', ?16, ?17, ?18
      WHERE NOT EXISTS (SELECT 1 FROM tournaments WHERE creator = ?1 AND status NOT IN ('finished', 'cancelled'))`)
      .bind(creator, draft.name, draft.note, draft.size, draft.bracket, draft.places, draft.third ? 1 : 0, draft.seeding, draft.mode, draft.rankLimit, draft.close,
        draft.fee, draft.prize, draft.split, draft.extra, now, token, JSON.stringify(briefOf({ t: { status: 'draft', prize: draft.prize, opened: null }, rounds, teams: [], players: [], matches: [] }))),
    db.prepare(`INSERT INTO tournament_rounds (tournament, ${KIDS.rounds.cols.map(c => `"${c}"`).join(', ')})
      SELECT (SELECT id FROM tournaments WHERE token = ?1), ${KIDS.rounds.cols.map(c => `json_extract(value, '$.${c}')`).join(', ')} FROM json_each(?2)
      WHERE EXISTS (SELECT 1 FROM tournaments WHERE token = ?1)`).bind(token, JSON.stringify(rounds)),
  ]);
  if (!changed(made)) return null;
  return (await db.prepare('SELECT id FROM tournaments WHERE token = ?').bind(token).first())?.id ?? null;
}

/** Another unfinished tournament of an organiser's (its id), or null. */
export async function otherOf(db, creator, except = 0) {
  await ensureSchema(db);
  const row = await db.prepare(`SELECT id FROM tournaments WHERE creator = ?1 AND id != ?2 AND status NOT IN ('finished', 'cancelled') ORDER BY id LIMIT 1`).bind(creator, except).first();
  return row?.id ?? null;
}

/** Deletes a tournament that never opened, with everything of it. False when it had moved on since it was read. */
export async function remove(db, state) {
  const id = state.t.id;
  const [gone] = await db.batch([
    db.prepare(`DELETE FROM tournaments WHERE id = ?1 AND rev = ?2 AND status IN ('draft', 'waiting')`).bind(id, state.t.rev),
    ...Object.values(KIDS).map(def => db.prepare(`DELETE FROM ${def.table} WHERE tournament = ?1 AND NOT EXISTS (SELECT 1 FROM tournaments WHERE id = ?1)`).bind(id)),
  ]);
  return changed(gone);
}

// ---- The list -------------------------------------------------------------------------------------------------------

/**
 * The tournaments for the list, newest first: every one that has opened, plus the ones only their organiser and admins
 * see (drafts, waiting, opening) for `viewer`. One called off before it opened is in nobody's list. With them, what
 * `viewer` has in any tournament: { players: [{ tournament, team, status }], invites: [{ tournament, title, team, name,
 * by }], matches: [{ tournament, title, n, time, prop_by, prop_time, side, versus }] }.
 */
export async function list(db, { viewer = null, admin = false, limit = 100 } = {}) {
  await ensureSchema(db);
  const mine = `SELECT 'players' AS k, json_object('tournament', tournament, 'team', team, 'status', status) AS v FROM tournament_players WHERE osu_id = ?1 AND status != 'out'
    UNION ALL SELECT 'invites', json_object('tournament', i.tournament, 'title', t.name, 'team', i.team, 'name', g.name, 'by', i.inviter)
      FROM tournament_invites i JOIN tournaments t ON t.id = i.tournament AND t.status = 'signups'
      JOIN tournament_teams g ON g.tournament = i.tournament AND g.id = i.team WHERE i.osu_id = ?1
    UNION ALL SELECT 'matches', json_object('tournament', m.tournament, 'title', t.name, 'n', m.n, 'time', m.time, 'prop_by', m.prop_by, 'prop_time', m.prop_time,
        'side', CASE WHEN m.team0 = p.team THEN 0 ELSE 1 END,
        'versus', (SELECT name FROM tournament_teams o WHERE o.tournament = m.tournament AND o.id = CASE WHEN m.team0 = p.team THEN m.team1 ELSE m.team0 END))
      FROM tournament_players p JOIN tournaments t ON t.id = p.tournament AND t.status = 'playing'
      JOIN tournament_matches m ON m.tournament = p.tournament AND (m.team0 = p.team OR m.team1 = p.team) AND m.status IN ('ready', 'live')
      WHERE p.osu_id = ?1 AND p.team IS NOT NULL AND p.status IN ('in', 'paying')`;
  const [rows, own] = await db.batch([
    db.prepare(`SELECT id, creator, name, status, reason, size, bracket, places, mode, close, fee, prize, extra, opened, ended, brief FROM tournaments
      WHERE status IN ('signups', 'playing', 'finished') OR (status = 'cancelled' AND opened IS NOT NULL)
        OR (status IN ('draft', 'waiting', 'opening') AND (creator = ?1 OR ?2))
      ORDER BY id DESC LIMIT ?3`).bind(viewer ?? 0, admin ? 1 : 0, limit),
    db.prepare(mine).bind(viewer ?? 0),
  ]);
  const yours = { players: [], invites: [], matches: [] };
  for (const { k, v } of own.results) yours[k].push(JSON.parse(v));
  return { tournaments: rows.results.map(r => ({ ...r, status: statusOf(r.status), brief: parse(r.brief, {}) })), yours };
}

/** What the list shows of a tournament that its row doesn't say: worked out on every write, kept in `brief`. */
export function briefOf(state) {
  const { t, rounds, teams, players, matches } = state;
  const drawing = t.mode === 'draw' && t.size > 1 && !t.drawn;
  const solo = players.filter(p => p.team === null && (p.status === 'in' || p.status === 'paying'));
  const real = matches.filter(m => m.status !== 'bye' && m.status !== 'skipped' && !(m.br === 'gf2' && m.status === 'waiting'));
  const open = matches.filter(m => UNDECIDED.includes(m.status) && m.round !== null);
  const winner = t.status === 'finished' ? teams.find(x => x.place === 1 && x.status === 'in') : null;
  return {
    first: rounds[0]?.first ?? null, last: rounds.at(-1)?.last ?? null,
    entered: drawing ? solo.filter(p => p.status === 'in').length : teams.filter(x => x.status === 'in').length,
    forming: drawing ? solo.filter(p => p.status === 'paying').length : teams.filter(x => x.status === 'forming').length,
    round: t.status === 'playing' && open.length ? Math.min(...open.map(m => m.round)) : null, rounds: rounds.length,
    done: real.filter(m => m.status === 'done' || m.status === 'forfeit').length, total: real.length,
    winner: winner ? { name: winner.name, players: membersOf(state, winner.id).map(p => p.osu_id) } : null,
    pot: potOf(state),
  };
}

/** The prize pool now: the organiser's prize money once the tournament has opened, and every entry fee held. */
export function potOf({ t, players }) {
  if (t.status === 'cancelled') return 0;
  return (t.opened ? t.prize : 0) + players.reduce((sum, p) => sum + (p.held ?? 0), 0);
}

// ---- Catching up ----------------------------------------------------------------------------------------------------

/**
 * The tournaments with something to take in, a few at most: the bot has decided an opening or an entry fee, or
 * sign-ups have closed and the bracket isn't drawn. One statement, and nothing most times.
 */
export async function behind(db, now, limit = 3) {
  await ensureSchema(db);
  const { results } = await db.prepare(`SELECT t.id AS id FROM tournaments t JOIN requests r ON r.id = t.request WHERE t.status = 'opening' AND r.status != 'pending'
    UNION SELECT p.tournament FROM tournament_players p JOIN requests r ON r.id = p.request WHERE p.status = 'paying' AND r.status != 'pending'
    UNION SELECT id FROM tournaments WHERE status = 'signups' AND close IS NOT NULL AND close <= ?1
    LIMIT ?2`).bind(now, limit).all();
  return results.map(r => r.id);
}

/**
 * Brings a tournament up to now, and writes it if that changed anything: the bot's answers are taken in, the bracket
 * is drawn once sign-ups have closed (when the site's data can be read; if not, next time), and pools whose time has
 * come are shown. Returns the tournament as it is in the database after.
 */
export async function catchUp(env, db, state, now, rand = Math.random) {
  for (let attempt = 0; attempt < 2 && state; attempt++) {
    syncOpen(state, now);
    syncPlayers(state, now);
    if (state.t.status === 'signups' && state.t.close !== null && state.t.close <= now) {
      let data = null;
      try { data = await drawData(env, db, state); } catch { /* the site's data can't be read just now: next time */ }
      if (data) draw(state, now, data, rand);
    }
    reveal(state, now);
    if (await save(db, state, now)) return state;
    state = await load(db, state.t.id);
  }
  return state;
}

/** The bot's answer on the posting fee and the prize money: sign-ups open, or it's a draft again with the bot's reason. */
function syncOpen(state, now) {
  const { t, open } = state;
  if (t.status !== 'opening' || !open || open.status === 'pending') return;
  if (open.status === 'accepted') {
    t.status = 'signups';
    t.opened = open.decided ?? now;
    t.reason = null;
  } else {
    t.status = 'draft';
    t.reason = open.reason || 'The bot couldn’t take the posting fee and the prize money.';
    t.request = null;
  }
}

/** The bot's answers on entry fees: accepted, the player is in; refused, they're out, with the bot's reason. */
function syncPlayers(state, now) {
  for (const p of [...state.players]) {
    if (p.status !== 'paying' || !p.paid || p.paid.status === 'pending') continue;
    if (p.paid.status === 'accepted') {
      p.status = 'in';
      p.held = state.t.fee;
      if (p.team !== null) settleTeam(state, teamOf(state, p.team), p.paid.decided ?? now);
    } else {
      p.request = null; // nothing was taken: nothing to send back
      leave(state, p, now, p.paid.reason || 'The bot couldn’t take the entry fee.');
    }
    delete p.paid;
  }
}

// ---- Players and teams ----------------------------------------------------------------------------------------------

export const teamOf = (state, id) => state.teams.find(x => x.id === id) ?? null;
/** A team's players (in, or paying), its captain first, then in the order they joined. */
export function membersOf(state, id) {
  const captain = teamOf(state, id)?.captain;
  return state.players.filter(p => p.team === id && (p.status === 'in' || p.status === 'paying'))
    .sort((a, b) => (b.osu_id === captain) - (a.osu_id === captain) || a.at - b.at || a.osu_id - b.osu_id);
}
/** A player's row while they're in the tournament (in or paying, alone or in a team), or null. */
export const entryOf = (state, osuId) => state.players.find(p => p.osu_id === osuId && (p.status === 'in' || p.status === 'paying')) ?? null;
/** How many complete teams there are. */
export const completeTeams = state => state.teams.filter(x => x.status === 'in').length;

/** A team is `in` when every place is filled and paid, and `forming` until then (and again when someone leaves). */
export function settleTeam(state, team, now) {
  if (!team || state.t.status !== 'signups') return;
  const full = state.players.filter(p => p.team === team.id && p.status === 'in').length >= state.t.size;
  if (full && team.status !== 'in') { team.status = 'in'; team.complete = now; }
  if (!full && team.status === 'in') { team.status = 'forming'; team.complete = null; }
}

/**
 * Puts a player in the tournament (in `team`, or alone for null): with an entry fee they're `paying` until the bot
 * has taken it, and their tournament.enter request is queued. Any invites and their asking for a team go.
 */
export function enter(state, osuId, team, now) {
  const { t } = state;
  let p = state.players.find(x => x.osu_id === osuId);
  if (!p) state.players.push(p = { osu_id: osuId, team: null, status: 'out', request: null, held: 0, reason: null, at: now });
  Object.assign(p, { team, status: t.fee > 0 ? 'paying' : 'in', request: null, held: 0, reason: null, at: now });
  delete p.paid;
  if (t.fee > 0) {
    p.request = newRequestId();
    state.requests.push({ id: p.request, osuId, kind: 'tournament.enter', payload: { tournamentId: t.id, amount: t.fee, name: t.name } });
  }
  state.invites = state.invites.filter(i => i.osu_id !== osuId);
  if (team !== null) settleTeam(state, teamOf(state, team), now);
  return p;
}

/** Sends a player's entry fee back, held or still on its way to the bot (a refund behind an entry is right either way). */
function refund(state, p) {
  const { t } = state;
  const amount = p.status === 'paying' && p.request ? t.fee : p.held ?? 0;
  if (amount > 0) {
    state.requests.push({
      key: `tournament.refund:${t.id}:entry:${p.osu_id}:${p.request ?? ''}`, osuId: p.osu_id, kind: 'tournament.refund',
      payload: { tournamentId: t.id, amount, what: 'entry', name: t.name },
    });
  }
  p.held = 0;
}

/**
 * Takes a player out of the tournament, with their fee back. Their team goes on without them; a captain's leaving
 * hands the team to the teammate who is in the longest, or ends it when there's none (everyone else's fee back too).
 */
export function leave(state, p, now, reason = null) {
  const team = p.team === null ? null : teamOf(state, p.team);
  refund(state, p);
  Object.assign(p, { status: 'out', team: null, request: null, reason });
  if (!team) return;
  if (team.captain === p.osu_id) {
    const next = membersOf(state, team.id).find(x => x.status === 'in');
    if (next) team.captain = next.osu_id;
    else { endTeam(state, team, now); return; }
  }
  settleTeam(state, team, now);
}

/** Ends a team before the draw: its players are out with their fees back, its invites are gone. */
function endTeam(state, team, now) {
  for (const p of state.players.filter(x => x.team === team.id)) {
    refund(state, p);
    Object.assign(p, { status: 'out', team: null, request: null, at: now });
  }
  state.invites = state.invites.filter(i => i.team !== team.id);
  state.teams = state.teams.filter(x => x.id !== team.id);
}

/** A new team with its captain in it. */
export function startTeam(state, captain, name, now) {
  const team = { id: ++state.t.team_seq, name, captain, seed: null, status: 'forming', place: null, complete: null, created: now };
  state.teams.push(team);
  enter(state, captain, team.id, now);
  return team;
}

/**
 * One player for another in a team, from the organiser: the newcomer takes the leaver's place (and the captaincy, if
 * it was theirs); with an entry fee the newcomer pays and the leaver gets theirs back.
 */
export function swap(state, out, into, now) {
  const team = teamOf(state, out.team);
  refund(state, out);
  Object.assign(out, { status: 'out', team: null, request: null, reason: null });
  if (team.captain === out.osu_id) team.captain = into;
  enter(state, into, team.id, now);
}

// ---- A draft --------------------------------------------------------------------------------------------------------

/** A round's row from the form's (rules.js cleanDraft), keeping `kept`'s maps: the row it replaces, or null. */
function roundRow(r, kept) {
  return {
    n: r.n, name: r.name, covers: r.covers, first: r.first, last: r.last, best_of: r.bestOf, bans: r.bans,
    maps: kept?.maps ?? null, ready: kept?.ready ?? 0, show: kept?.show ?? 'before', shown: kept?.shown ?? null, rolled: kept?.rolled ?? null, rules: kept?.rules ?? null,
  };
}

/** Whether a round's saved maps fit its format: rolled ones always, a pool when it has slots enough (it passed the rest when it was saved). */
function fits(state, round) {
  if (round.maps === 'rolled') return 1;
  if (round.maps !== 'pool' || !state.pool.some(s => s.round === round.n)) return 0;
  return slotsOf(round.rules?.counts ?? {}).filter(slot => slot !== 'TB').length >= slotsNeeded(round.best_of, round.bans) ? 1 : 0;
}

/**
 * Puts the form (rules.js cleanDraft's) over a tournament. A round keeps its saved maps when a round with its number
 * and the same bracket rounds is still there; one whose format no longer fits its pool stops being ready.
 */
export function applyDraft(state, draft) {
  const { t } = state;
  Object.assign(t, {
    name: draft.name, note: draft.note, size: draft.size, bracket: draft.bracket, places: draft.places, third: draft.third ? 1 : 0, seeding: draft.seeding,
    mode: draft.mode, rank_limit: draft.rankLimit, close: draft.close, fee: draft.fee, prize: draft.prize, split: draft.split, extra: draft.extra,
  });
  const before = new Map(state.rounds.map(r => [r.n, r]));
  state.rounds = draft.rounds.map(r => {
    const had = before.get(r.n);
    return roundRow(r, had && JSON.stringify(had.covers) === JSON.stringify(r.covers) ? had : null);
  });
  const keeps = new Set(state.rounds.filter(r => r.maps === 'pool').map(r => r.n));
  state.pool = state.pool.filter(s => keeps.has(s.round));
  for (const r of state.rounds) r.ready = fits(state, r);
}

/** Saves a round's maps: rolled settings, or a pool that passed its check (slots as pools.js slotFrom makes them). */
export function setMaps(state, round, { rolled = null, rules = null, show = null, slots = [] }) {
  state.pool = state.pool.filter(s => s.round !== round.n);
  if (rolled) Object.assign(round, { maps: 'rolled', rolled, rules: null });
  else {
    Object.assign(round, { maps: 'pool', rolled: null, rules, show: show ?? round.show });
    for (const s of slots) {
      state.pool.push({
        round: round.n, slot: s.slot, mod: s.mod, map: s.map, set_id: s.set ?? null, stars: s.stars ?? null, approx: s.approx ? 1 : 0, length: s.length ?? null,
        bpm: s.bpm ?? null, convert: s.convert ? 1 : 0, artist: s.artist ?? '', title: s.title ?? '', version: s.version ?? '', mapper: s.mapper ?? '',
        src: s.from === 'deal' ? 'deal' : 'own', kept: s.kept ? 1 : 0, games: s.games ?? 0, events: s.tournaments ?? 0,
      });
    }
  }
  round.ready = fits(state, round);
}

/**
 * Shows the pools whose time has come, once the tournament is past its opening: when sign-ups open, when the round before
 * has no match left to play (the first round: when the bracket is drawn), or when the round's first day begins in
 * Lisbon. Once shown, a pool stays shown.
 */
export function reveal(state, now) {
  const { t } = state;
  if (!['signups', 'playing', 'finished'].includes(t.status)) return;
  for (const r of state.rounds) {
    if (r.shown !== null || r.maps !== 'pool' || !state.pool.some(s => s.round === r.n)) continue;
    const show = r.show === 'approval' ? true
      : r.show === 'start' ? r.first !== null && now >= lisbonTime(r.first, 0, 0)
        : Boolean(t.drawn) && (r.n === 1 || !state.matches.some(m => m.round === r.n - 1 && UNDECIDED.includes(m.status)));
    if (show) r.shown = now;
  }
}

// ---- Calling off ----------------------------------------------------------------------------------------------------

/**
 * Calls a tournament off: every entry fee goes back, and the organiser's prize money (queued behind the opening when
 * the bot hasn't decided it yet, which is right either way). The posting fee stays spent.
 */
export function cancel(state, reason, now) {
  const { t } = state;
  for (const p of state.players) {
    refund(state, p);
    if (p.status === 'paying') Object.assign(p, { status: 'out', request: null });
    if (p.status === 'looking') p.status = 'out';
  }
  if (t.request && t.prize > 0) {
    state.requests.push({
      key: `tournament.refund:${t.id}:prize`, osuId: t.creator, kind: 'tournament.refund',
      payload: { tournamentId: t.id, amount: t.prize, what: 'prize', name: t.name },
    });
  }
  state.invites = [];
  Object.assign(t, { status: 'cancelled', reason, ended: now });
}

// ---- Times ----------------------------------------------------------------------------------------------------------

/**
 * Whether a match at `time` is one too many: with it, more than `max` matches would start inside one stretch of `gap`
 * seconds. `times` are the other matches' times.
 */
export function slotBusy(times, time, { gap = LIMITS.slotGap, max = LIMITS.slotMax } = {}) {
  const near = [...times.filter(x => Math.abs(x - time) < gap), time].sort((a, b) => a - b);
  for (let i = 0; i + max < near.length; i++) {
    if (near[i] <= time && time <= near[i + max] && near[i + max] - near[i] < gap) return true;
  }
  return false;
}

/** Up to `count` free times nearest to `around`, on 5-minute marks from `from` to `to`, nearest first. */
export function freeSlots(times, around, { from, to, count = 3, step = 300 } = {}) {
  const out = [];
  const start = Math.round(around / step) * step;
  const lo = Math.ceil(from / step) * step, hi = Math.floor(to / step) * step;
  for (let d = 0; out.length < count && (start - d >= lo || start + d <= hi); d += step) {
    for (const time of d === 0 ? [start] : [start - d, start + d]) {
      if (time >= lo && time <= hi && out.length < count && !slotBusy(times, time)) out.push(time);
    }
  }
  return out;
}

/**
 * The time a match gets when it becomes ready: the last evening of its round (rules.js defaultTime), stepped later by
 * LIMITS.slotGap while that's taken, then earlier, staying inside the round's days; past them only when the whole
 * window is full. Null when that evening is already here (less than LIMITS.hourAhead away) or the round has no days:
 * the organiser then sets one.
 */
export function defaultSlot(round, now, times) {
  if (!round?.first || !round?.last) return null;
  const prefer = defaultTime(round);
  const earliest = now + LIMITS.hourAhead;
  if (prefer < earliest) return null;
  const [from, to] = windowOf(round);
  for (let time = prefer; time <= to; time += LIMITS.slotGap) if (!slotBusy(times, time)) return time;
  for (let time = prefer - LIMITS.slotGap; time >= Math.max(from, earliest); time -= LIMITS.slotGap) if (!slotBusy(times, time)) return time;
  for (let time = prefer, tries = 0; tries < 2000; time += LIMITS.slotGap, tries++) if (time > to && !slotBusy(times, time)) return time;
  return null;
}

/** The times other matches start at, in every tournament being played, from `from` on; `except` leaves one tournament (or one match of it) out. */
export async function takenTimes(db, from, { tournament = 0, match = null } = {}) {
  await ensureSchema(db);
  const { results } = await db.prepare(`SELECT m.time AS time FROM tournament_matches m JOIN tournaments t ON t.id = m.tournament AND t.status = 'playing'
    WHERE m.status IN ('ready', 'live') AND m.time IS NOT NULL AND m.time >= ?1 AND NOT (m.tournament = ?2 AND (?3 IS NULL OR m.n = ?3))`)
    .bind(from, tournament, match).all();
  return results.map(r => r.time);
}

/** The times of a tournament's own matches still to play, but for match `except`. */
export const ownTimes = (state, except = null) => state.matches.filter(m => m.n !== except && (m.status === 'ready' || m.status === 'live') && m.time !== null).map(m => m.time);

// ---- The draw -------------------------------------------------------------------------------------------------------

/** What a draw reads besides the tournament: the players (pp, names), the duel ladder when seeding by rating, and the times other tournaments' matches have. */
export async function drawData(env, db, state) {
  const [players, ladder, taken] = await Promise.all([
    playersOf(env),
    state.t.seeding === 'rating' ? ladderOf(env) : null,
    takenTimes(db, 0, { tournament: state.t.id }),
  ]);
  return { players, ladder, taken };
}

/**
 * Closes sign-ups and draws the bracket. Teams that aren't complete drop out with their fees back, as do the ones
 * past `places` (the first to have become complete are in). Drawn teams: the sign-ups, the earliest first, as many as
 * fill whole teams and the bracket, are sorted by ranked pp and dealt snake-style, each team's first player its
 * captain; the rest get their fee back. With fewer than LIMITS.minTeams teams it's called off. Otherwise the teams
 * are seeded, the bracket is drawn, each match gets its round, and each ready one its time.
 */
export function draw(state, now, { players, ladder = null, taken = [] }, rand = Math.random) {
  const { t } = state;
  if (t.status !== 'signups') return;
  const pp = id => players.get(id)?.pp ?? 0;
  state.invites = [];
  for (const p of state.players) if (p.status === 'looking') p.status = 'out';

  if (t.mode === 'draw' && t.size > 1) {
    const alone = state.players.filter(p => p.team === null && (p.status === 'in' || p.status === 'paying'));
    const signed = alone.filter(p => p.status === 'in').sort((a, b) => a.at - b.at || a.osu_id - b.osu_id);
    const count = Math.min(t.places, Math.floor(signed.length / t.size));
    const dealt = count >= LIMITS.minTeams ? signed.slice(0, count * t.size).sort((a, b) => pp(b.osu_id) - pp(a.osu_id) || a.osu_id - b.osu_id) : [];
    for (const p of alone) if (!dealt.includes(p)) { refund(state, p); Object.assign(p, { status: 'out', request: null }); }
    const made = [];
    dealt.forEach((p, i) => {
      const lap = Math.floor(i / count), at = lap % 2 === 0 ? i % count : count - 1 - (i % count);
      if (lap === 0) {
        made.push({ id: ++t.team_seq, name: `Team ${players.get(p.osu_id)?.name || p.osu_id}`.slice(0, LIMITS.teamName[1]), captain: p.osu_id, seed: null, status: 'in', place: null, complete: now, created: now });
      }
      p.team = made[at].id;
    });
    state.teams.push(...made);
  } else {
    const complete = state.teams.filter(x => x.status === 'in').sort((a, b) => (a.complete ?? 0) - (b.complete ?? 0) || a.id - b.id);
    const inIt = new Set(complete.slice(0, t.places).map(x => x.id));
    for (const team of state.teams) {
      if (inIt.has(team.id)) continue;
      Object.assign(team, { status: 'out', complete: null });
      for (const p of state.players.filter(x => x.team === team.id)) {
        refund(state, p);
        if (p.status === 'paying') Object.assign(p, { status: 'out', team: null, request: null });
      }
    }
  }

  const teams = state.teams.filter(x => x.status === 'in');
  if (teams.length < LIMITS.minTeams) {
    cancel(state, `Fewer than ${LIMITS.minTeams} ${t.size === 1 ? 'players' : 'teams'} had signed up when sign-ups closed, so it was called off.`, now);
    return;
  }

  // Seeds.
  const average = (team, of) => { const ids = membersOf(state, team.id).map(p => p.osu_id); return ids.length ? ids.reduce((sum, id) => sum + of(id), 0) / ids.length : 0; };
  const byPp = (a, b) => average(b, pp) - average(a, pp) || a.id - b.id;
  let order;
  if (t.seeding === 'rating' && ladder) {
    const rating = id => ladder.get(id) ?? 1500;
    order = [...teams].sort((a, b) => average(b, rating) - average(a, rating) || byPp(a, b));
  } else if (t.seeding === 'random') {
    order = [...teams];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  } else if (t.seeding === 'manual') {
    const said = (Array.isArray(t.seeds) ? t.seeds : []).map(id => teams.find(x => x.id === id)).filter(Boolean);
    order = [...new Set(said), ...teams.filter(x => !said.includes(x)).sort(byPp)];
  } else order = [...teams].sort(byPp);
  order.forEach((team, i) => { team.seed = i + 1; });

  const times = [...taken];
  state.matches = drawBracket({ bracket: t.bracket, places: t.places, third: Boolean(t.third), seeds: order.map(x => x.id) }).map(m => {
    const round = roundOf(state.rounds, m.br);
    const row = {
      n: m.n, br: m.br, pos: m.at, round, team0: m.teams[0], team1: m.teams[1], feed0: m.from[0], feed1: m.from[1], status: m.status, time: null,
      prop_by: null, prop_time: null, duel: null, mp: null, points0: null, points1: null, won: null, reason: null, live: null, gone: null,
    };
    if (m.status === 'ready') {
      row.time = defaultSlot(state.rounds.find(r => r.n === round), now, times);
      if (row.time !== null) times.push(row.time);
    }
    return row;
  });
  Object.assign(t, { status: 'playing', drawn: now });
}

// ---- Results --------------------------------------------------------------------------------------------------------

/** A match's row as bracket.js reads one. */
const forBracket = m => ({ n: m.n, br: m.br, at: m.pos, teams: [m.team0, m.team1], from: [m.feed0, m.feed1], status: m.status, won: m.won });

/**
 * A match's result: side `won` took it, as a played match ('done') or a 'forfeit'. The winner (and in double
 * elimination the loser) moves on, newly ready matches get their time, teams that are out get their place, and after
 * the last match the tournament is finished and its prizes are queued. `taken` is other tournaments' match times.
 */
export function decide(state, match, { won, status = 'done', points = null, reason = null, duel, mp }, now, taken = []) {
  const { t } = state;
  Object.assign(match, {
    points0: points?.[0] ?? 0, points1: points?.[1] ?? 0, reason, live: null, prop_by: null, prop_time: null,
    ...(duel !== undefined && duel !== null ? { duel } : {}), ...(mp !== undefined && mp !== null ? { mp } : {}),
  });
  const rows = new Map(state.matches.map(m => [m.n, m]));
  const times = [...taken, ...ownTimes(state, match.n)];
  for (const m of advance(state.matches.map(forBracket), match.n, won, status)) {
    const row = rows.get(m.n);
    const was = row.status;
    Object.assign(row, { team0: m.teams[0], team1: m.teams[1], status: m.status });
    if (m.n === match.n) row.won = won;
    else if (m.status === 'ready' && was !== 'ready') {
      row.time = defaultSlot(state.rounds.find(r => r.n === row.round), now, times);
      if (row.time !== null) times.push(row.time);
    }
  }
  const teams = state.teams.filter(x => x.status === 'in');
  const { places, over } = standings(state.matches.map(forBracket), teams, { bracket: t.bracket, third: Boolean(t.third) });
  for (const team of teams) team.place = places[team.id] ?? null;
  if (over) finish(state, now);
}

/**
 * Ends a tournament: the final standings are kept, and the prize pool is paid by place (rules.js payouts), a payment a
 * player. Teams that share a place share its places' money; what whole numbers leave over goes to the winners' captain.
 */
function finish(state, now) {
  const { t } = state;
  const placed = state.teams.filter(x => x.status === 'in' && x.place !== null).sort((a, b) => a.place - b.place || a.seed - b.seed);
  t.standings = placed.map(team => ({ place: team.place, team: team.id, name: team.name, players: membersOf(state, team.id).map(p => p.osu_id) }));
  const pot = potOf({ ...state, t: { ...t, status: 'finished' } });
  if (pot > 0) {
    const rows = payouts(pot, t.split, t.size);
    const pays = new Map(); // osu id → { place, amount }
    let paid = 0;
    for (const place of [...new Set(placed.map(team => team.place))]) {
      const sharing = placed.filter(team => team.place === place);
      const money = rows.slice(place - 1, place - 1 + sharing.length);
      if (!money.length) continue;
      const each = sharing.length === 1 ? null : Math.floor(money.flat().reduce((a, b) => a + b, 0) / (sharing.length * t.size));
      for (const team of sharing) {
        membersOf(state, team.id).filter(p => p.status === 'in').slice(0, t.size).forEach((p, i) => {
          const amount = each ?? money[0][i] ?? 0;
          pays.set(p.osu_id, { place, amount });
          paid += amount;
        });
      }
    }
    const first = placed[0] ? membersOf(state, placed[0].id).find(p => pays.has(p.osu_id)) : null;
    if (first && paid < pot) pays.get(first.osu_id).amount += pot - paid;
    for (const [osuId, { place, amount }] of pays) {
      if (amount <= 0) continue;
      state.requests.push({ key: `tournament.pay:${t.id}:${osuId}`, osuId, kind: 'tournament.pay', payload: { tournamentId: t.id, place, amount, name: t.name } });
    }
  }
  Object.assign(t, { status: 'finished', ended: now });
}

// ---- For the bot ----------------------------------------------------------------------------------------------------

/**
 * The matches the bot should know about: ready ones with a time up to `until`, and the ones it has started. With each,
 * its tournament's and round's settings, its teams and the round's maps. `soon` is how many matches start by `soon`
 * (for how often the bot should ask).
 */
export async function due(db, until, soon) {
  await ensureSchema(db);
  const wanted = `m.status = 'live' OR (m.status = 'ready' AND m.time IS NOT NULL AND m.time <= ?1)`;
  const mine = `tournament IN (SELECT m.tournament FROM tournament_matches m JOIN tournaments t ON t.id = m.tournament AND t.status = 'playing' WHERE ${wanted})`;
  const [matches, count, extra] = await db.batch([
    db.prepare(`SELECT m.tournament, m.n, m.br, m.round, m.team0, m.team1, m.time, m.duel, t.name, t.size, t.bracket, t.places
      FROM tournament_matches m JOIN tournaments t ON t.id = m.tournament AND t.status = 'playing' WHERE ${wanted} ORDER BY m.time, m.tournament, m.n`).bind(until),
    db.prepare(`SELECT COUNT(*) AS n FROM tournament_matches m JOIN tournaments t ON t.id = m.tournament AND t.status = 'playing' WHERE ${wanted}`).bind(soon),
    db.prepare(`SELECT 'rounds' AS k, json_object('tournament', tournament, 'n', n, 'best_of', best_of, 'bans', bans, 'maps', maps, 'rolled', json(rolled)) AS v FROM tournament_rounds WHERE ${mine}
      UNION ALL SELECT 'pool', json_object('tournament', tournament, 'round', round, 'slot', slot, 'mod', mod, 'map', map, 'set_id', set_id) FROM tournament_pool_maps WHERE ${mine}
      UNION ALL SELECT 'teams', json_object('tournament', tournament, 'id', id, 'name', name, 'captain', captain) FROM tournament_teams WHERE ${mine}
      UNION ALL SELECT 'players', json_object('tournament', tournament, 'osu_id', osu_id, 'team', team, 'at', at) FROM tournament_players WHERE status IN ('in', 'paying') AND team IS NOT NULL AND ${mine}`).bind(until),
  ]);
  const more = { rounds: [], pool: [], teams: [], players: [] };
  for (const { k, v } of extra.results) more[k].push(JSON.parse(v));
  return { matches: matches.results, soon: count.results[0]?.n ?? 0, ...more };
}
