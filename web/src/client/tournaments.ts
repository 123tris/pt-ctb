// The tournaments' endpoints in the browser (tournaments/api.js, functions/api/tournaments/), and the shapes they
// answer with: this file is what the pages and the endpoints agree on. Anyone can read the list and a tournament;
// everything else needs the session. Each answer is { ok, status, body }, as client/challenges.ts gives them: 503 is a
// copy of the site without the endpoints, 401 a sign-in that ran out, 0 a site that couldn't be reached.
//
// Times are unix seconds; a round's days are Lisbon days ("2026-12-07"); players are osu! ids, whose names and
// pictures the pages take from the site's own data. A refusal is { error, code } with a 4xx; the codes are in CODES.

import { text } from './i18n.ts';
import { challengesApi, type Answer } from './challenges.ts';

export type { Answer };

// ---- What the endpoints answer ---------------------------------------------------------------------------------------

/**
 * Where a tournament stands. `draft` is its organiser's alone (sent back by an admin, it is a draft again with
 * `reason`); `waiting` is for an admin; `opening` is approved and waiting for the bot to take the posting fee and the
 * prize money (only where bananas are on); `signups`; `playing` from the draw to the last match; `finished`;
 * `cancelled` (called off, at any point; `reason` says why).
 */
export type Status = 'draft' | 'waiting' | 'opening' | 'signups' | 'playing' | 'finished' | 'cancelled';

/** A map in a pool's slot, as tournaments/pools.js slotFrom makes it. An empty slot is { slot, mod, map: null }. */
export interface PoolSlot {
  slot: string; mod: string; map: number | null;
  set?: number; artist?: string; title?: string; version?: string; mapper?: string;
  /** Stars with the slot's mod on; `approx` when that's an estimate (osu!'s own number wasn't known). */
  stars?: number; approx?: boolean;
  /** Seconds and BPM as the mod plays them. */
  length?: number; bpm?: number; convert?: boolean;
  from?: 'deal' | 'own'; kept?: boolean; games?: number; tournaments?: number;
}

/** How a pool is filled: its shape, its stars (with each slot's mod on), and what the deal draws from. */
export interface PoolRules {
  counts: Record<string, number>;
  stars: [number, number];
  /** The longest a map may be as played, in seconds; null for any length. */
  longest: number | null;
  source: 'otr' | 'one' | 'ranked';
  /** The o!TR tournament the deal draws from, for source 'one'. */
  tournament: number | null;
  converts: boolean; preferFresh: boolean; avoidEarlier: boolean;
}

/** A round whose maps the bot rolls, as a duel's: tournaments/rules.js cleanRolled. */
export interface Rolled { stars: [number, number] | null; mods: string[]; converts: 'some' | 'none' | 'only'; rerolls: number }

export interface Round {
  n: number;
  /** The organiser's name for it; '' for the default (the pages name it from `covers`). */
  name: string;
  /** The bracket rounds played in it: 'w1', 'l1', 'gf', … (tournaments/rules.js). */
  covers: string[];
  first: string | null; last: string | null;
  bestOf: number; bans: number;
  /** How it gets its maps; null while the organiser hasn't said. */
  maps: 'pool' | 'rolled' | null;
  /** Its maps are saved and fit its format. */
  ready: boolean;
  /** When players see its pool: at approval, when the round before ends, or when its own round starts. */
  show: 'approval' | 'before' | 'start';
  /** Players can see its pool now. */
  shown: boolean;
  rolled: Rolled | null;
  rules: PoolRules | null;
  /** The pool, in slot order: for everyone once shown, for the organiser and admins always; else null. */
  pool: PoolSlot[] | null;
}

/**
 * A player in a team: `in`, `invited` (hasn't answered), or `paying` (accepted; the bot hasn't taken the entry fee
 * yet, which takes up to 15 minutes).
 */
export interface TeamPlayer { u: number; state: 'in' | 'invited' | 'paying' }

/** A team. In a 1v1 tournament every entrant is a team of one, named after the player. */
export interface Team {
  id: number; name: string; captain: number;
  /** Set when the bracket is drawn. */
  seed: number | null;
  /** `forming` until every place is filled and paid; `in`; `out` (dropped at the draw as incomplete); `withdrawn`. */
  status: 'forming' | 'in' | 'out' | 'withdrawn';
  /** Where it finished, once it's out of the bracket or the tournament ended: 1, 2, 3, 5 (for 5th–6th), … */
  place: number | null;
  players: TeamPlayer[];
}

/** Where a match's side comes from: the winner or the loser of an earlier match. */
export interface Feed { match: number; took: 'winner' | 'loser' }

/** A lobby in progress, as the bot last reported it (the bot's contract §3). */
export interface Live {
  at: number;
  phase: 'waiting' | 'roll' | 'ban' | 'pick' | 'playing' | 'done';
  turn: 0 | 1 | null;
  points: [number, number];
  bans: { team: 0 | 1; slot: string }[];
  picks: { team: 0 | 1 | null; slot: string; winnerTeam: 0 | 1 | null }[];
  map: { slot: string | null; beatmapId: number } | null;
}

export interface Match {
  /** Its number in the tournament, from 1, in the order the bracket lists them. */
  n: number;
  /** Its bracket round: 'w1', 'l2', 'gf', and the two that ride along, '3rd' and 'gf2'. */
  br: string;
  /** The tournament round (Round.n) it is played in. */
  round: number;
  /** Its place in its bracket round, from 0. */
  at: number;
  /** Team ids; null for a side not known yet (see `from`), or empty for good in a bye. */
  teams: [number | null, number | null];
  from: [Feed | null, Feed | null];
  /**
   * `waiting` for a side; `ready` (both known, to be played); `live` (the bot has the lobby open); `done`; `forfeit`;
   * `bye` (one side or none: nothing is played, and a lone side goes through); `skipped` (the grand final's second
   * match when the first settled it).
   */
  status: 'waiting' | 'ready' | 'live' | 'done' | 'forfeit' | 'bye' | 'skipped';
  time: number | null;
  /** A time one captain proposed and the other hasn't answered: `by` is the side (0 or 1) that asked. */
  proposal: { by: 0 | 1; time: number } | null;
  duel: number | null; mp: number | null;
  points: [number, number] | null;
  won: 0 | 1 | null;
  /** A forfeit's or a hand-set result's reason, in words. */
  reason: string | null;
  live: Live | null;
}

/** A tournament whole, for its own pages. */
export interface Full {
  id: number; name: string; note: string; creator: number;
  status: Status; reason: string | null;
  size: 1 | 2 | 3; bracket: 'se' | 'de'; places: number; third: boolean;
  seeding: 'pp' | 'rating' | 'random' | 'manual';
  /** How teams form: captains bring them, or solo sign-ups are drawn into teams. Always 'captains' for 1v1. */
  mode: 'captains' | 'draw';
  /** Only players ranked #N or lower in Portugal; null for everyone. */
  rankLimit: number | null;
  close: number | null;
  fee: number; prize: number; split: 1 | 3 | 4; extra: string;
  /** The prize pool now: the organiser's prize money and every entry fee the bot holds. */
  pot: number;
  created: number; opened: number | null; drawn: number | null; ended: number | null;
  rounds: Round[];
  teams: Team[];
  /** Drawn teams, before the draw: who signed up alone. */
  solo: { u: number; state: 'in' | 'paying' }[];
  /** Captains' teams: players asking for a team. */
  looking: number[];
  /** Empty until the bracket is drawn. */
  matches: Match[];
}

/** The signed-in visitor in a tournament. */
export interface You {
  id: number; admin: boolean; organiser: boolean;
  /** Whether they may enter, and if not why: not on the site's list of PT players, or above the rank limit. */
  eligible: boolean; why: 'not_pt' | 'rank' | null;
  team: number | null;
  /** `solo`: signed up alone for the draw. */
  state: 'none' | 'looking' | 'solo' | 'invited' | 'paying' | 'in';
  /** Teams that invited them. */
  invites: number[];
  /** Why the bot refused their last entry (not enough bananas, usually), until they try again. */
  refused: string | null;
}

/** A tournament in the list. */
export interface Brief {
  id: number; name: string; creator: number; status: Status;
  size: 1 | 2 | 3; bracket: 'se' | 'de'; places: number; mode: 'captains' | 'draw';
  close: number | null; fee: number; prize: number; pot: number; extra: string;
  /** The first round's first day and the last round's last; when it finished or was called off. */
  first: string | null; last: string | null; ended?: number | null;
  /** Complete teams (or, before a draw, solo sign-ups), and teams still forming. */
  entered: number; forming: number;
  /** The round being played (its n) and how many there are; matches played and to play in all. */
  round: number | null; rounds: number; done: number; total: number;
  winner: { name: string; players: number[] } | null;
  /** The visitor is in it, or it's theirs. */
  yours: boolean;
}

/** Something that waits for the visitor, for the list's first section. `title` is the tournament's name. */
export type Waiting =
  | { kind: 'invite'; tournament: number; title: string; team: number; name: string; by: number }
  | { kind: 'match'; tournament: number; title: string; match: number; time: number | null; versus: string }
  | { kind: 'proposal'; tournament: number; title: string; match: number; time: number; versus: string }
  | { kind: 'returned'; tournament: number; title: string }
  | { kind: 'approve'; tournament: number; title: string };

export interface ListBody {
  now: number; bananas: boolean;
  /** Drafts and ones waiting for an admin are only in their organiser's list, and an admin's. */
  tournaments: Brief[];
  you: { id: number; admin: boolean; pt: boolean; draft: number | null; waiting: Waiting[] } | null;
}

/** GET /api/tournaments/:id, and what every call that changes a tournament answers with (plus `ok: true`). */
export interface OneBody { now: number; bananas: boolean; tournament: Full; you: You | null }

/** A check from tournaments/rules.js draftChecks or tournaments/pools.js checkPool. */
export interface Check { code: string; ok: boolean; [more: string]: unknown }

/** POST /api/tournaments/lookup: each map as a pools.json tuple (tournaments/pools.js P), or why it can't be used. */
export interface LookupBody { maps: { id: number; tuple: unknown[] | null; why: 'not_found' | 'mode' | 'unranked' | 'unavailable' | null }[] }

// ---- The calls --------------------------------------------------------------------------------------------------------
//
//   GET  /api/tournaments                              ListBody
//   GET  /api/tournaments/:id                          OneBody (404 for a draft that isn't yours)
//   POST /api/tournaments                 { draft }    makes a draft                         → OneBody
//   PUT  /api/tournaments/:id             { draft }    changes a draft (or, by an admin, one that waits)
//   POST /api/tournaments/:id/send                     draft → waiting; 400 checks_fail with { checks } otherwise
//   POST /api/tournaments/:id/approve                  admin: waiting → opening or signups
//   POST /api/tournaments/:id/return      { note }     admin: waiting → draft, with the note as `reason`
//   POST /api/tournaments/:id/cancel      { reason }   organiser until the first match starts, an admin after
//   POST /api/tournaments/:id/close                    organiser or admin: close sign-ups now and draw the bracket
//   POST /api/tournaments/:id/seeds       { order: [team ids] }   organiser, seeding 'manual', before the draw
//   PUT  /api/tournaments/:id/pool/:round { maps: 'pool', rules, show, pool: [{ slot, map, from, kept }] }
//                                         { maps: 'rolled', rolled }                 → { ok, round, checks }; 400 pool_fails with { checks }
//   POST /api/tournaments/lookup          { maps: [beatmap ids] }                    → LookupBody
//   POST /api/tournaments/:id/enter                    1v1 and drawn teams: enter alone
//   POST /api/tournaments/:id/withdraw                 leave: your entry, your team (a captain's leaving ends the team
//                                                      unless a teammate is in, who becomes captain), or your invite
//   POST /api/tournaments/:id/team        { name }     start a team (name optional: "Team <you>")
//   POST /api/tournaments/:id/team/rename { name, team }   its captain, or an admin (who names the team)
//   POST /api/tournaments/:id/team/invite { player }   its captain
//   POST /api/tournaments/:id/team/remove { player }   its captain: an invite or a teammate
//   POST /api/tournaments/:id/team/answer { team, accept }
//   POST /api/tournaments/:id/looking     { on }       ask for a team, or stop asking
//   POST /api/tournaments/:id/match/:n/propose { time }      a player of either team; 409 busy with { free: [times] }
//   POST /api/tournaments/:id/match/:n/answer  { accept }    a player of the other team
//   POST /api/tournaments/:id/match/:n/set     { time } or { won, points, reason }   organiser or admin
//   POST /api/tournaments/:id/replace     { out, in }  organiser or admin: one player for another, before their next match

/** Asks the tournaments' endpoints. Signed in, the session goes along; a refused session is forgotten. */
export const tournamentsApi = challengesApi;

/** The endpoints' refusals by code, in words, for where the server's own English message isn't shown. */
const CODES: Readonly<Record<string, string>> = /* i18n */ {
  bad_tournament: 'Something in the tournament isn’t right. Check the fields and try again.',
  data_unavailable: 'The site’s data couldn’t be read just now. Try again in a minute.',
  not_pt: 'Only PT players on the site can do that: your osu! account isn’t in its list of Portuguese players.',
  not_found: 'There’s no such tournament.',
  not_yours: 'Only the tournament’s organiser can do that.',
  not_admin: 'Only an admin can do that.',
  one_at_a_time: 'You have a tournament that isn’t finished yet. One at a time.',
  not_draft: 'It has been sent already, so it can’t be changed here.',
  checks_fail: 'Something on the list still has a ✕.',
  wrong_state: 'That can’t be done at this point of the tournament.',
  closed: 'Sign-ups have closed.',
  full: 'Every place is taken.',
  rank: 'This tournament is only for players below a rank in Portugal, and you’re above it.',
  already_in: 'That player is in this tournament already.',
  not_in: 'You aren’t in this tournament.',
  team_full: 'That team has no place left.',
  no_such_player: 'That isn’t a PT player on the site.',
  not_captain: 'Only the team’s captain can do that.',
  name_taken: 'Another team has that name.',
  bad_name: 'A team’s name is 3 to 24 characters.',
  not_invited: 'That invite isn’t there any more.',
  pool_fails: 'The pool doesn’t pass its check yet.',
  pool_shown: 'Players can see that pool already, so only an admin can change it.',
  bad_time: 'That time isn’t inside the round’s dates, or is less than an hour away.',
  busy: 'Two matches start around then already, and the bot runs only so many lobbies at once. Pick another time.',
  not_your_match: 'Only the two teams’ players can do that.',
  no_proposal: 'There’s no proposed time to answer.',
  match_done: 'That match has been played already.',
  conflict: 'That doesn’t fit what the site has for the match.',
};

/** What went wrong with a call, in words. */
export function problemText(res: Answer): string {
  const { t, lang } = text();
  if (res.status === 401) return t('Your sign-in has run out. Sign in with osu! again.');
  if (res.status === 503 && !res.body?.code) return t('Tournaments aren’t set up on this copy of the site.');
  if (res.status === 0) return t('The site couldn’t be reached. Check your connection and try again.');
  if (res.status === 429 && res.body?.code === 'requests_cap') return t('You have several requests waiting for the bot already. It takes them every 15 minutes; try again after.');
  const said = typeof res.body?.error === 'string' ? res.body.error : '';
  const code = typeof res.body?.code === 'string' ? res.body.code : '';
  if (lang !== 'en' && Object.hasOwn(CODES, code)) return t(CODES[code]!);
  if (said) return said;
  if (Object.hasOwn(CODES, code)) return t(CODES[code]!);
  return res.status === 403 ? t('You can’t do that.') : t('That didn’t go through. Try again in a moment.');
}
