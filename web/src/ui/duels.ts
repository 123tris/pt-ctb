// Duels' words and pieces, as assets/js/core/duels.js has them, shared by Challenges' Duels tab (views/duels.ts), a
// duel's own page (views/duel.ts), a profile's duel section (views/player.ts) and the Activity feed (ui/events.ts):
// ratings, records, streaks, the format line and a duel as one row. The data is duels.json and duels/<n>.json
// (tools/lib/duels.mjs); a duelist is a row in the core pack, or the name the duel has for someone the site doesn't
// list.
//
// A duel is a 1v1, a team duel (2v2, 3v3) or a tournament's match, which is a duel with a team on each side (of one
// player, in a 1v1 tournament), maps from a pool by ban and pick, and the tournament's tag. sidesOf() is the one place
// that tells them apart: everything else draws two sides.

import { html, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { MapMeta } from './maps.ts';
import { avatar, avatarUrl, nameClass, playerLink, rowOf, tipTag, type Players } from './players.ts';
import { modBadgesOf, modKind } from './scores.ts';

/**
 * A player in a duel: osu! id, the name the duel has and their points; a ranked duel's ratings before and after. In a
 * team duel or a tournament match they have their team (0 or 1) and no rating, and the points that count are their
 * team's (Duel.teams).
 */
export interface DuelSide {
  u: number;
  name: string;
  pts: number;
  before?: number;
  after?: number;
  rd?: number | null;
  team?: 0 | 1;
}

/** A player's score on a round. */
export interface DuelScore {
  u: number;
  score: number;
  acc: number | null;
  combo: number;
  miss: number;
  pass: boolean;
}

/**
 * A round: its map, the mod the bot rolled it with and its stars with that mod, the winner (null for a tie or a void
 * round), why it didn't count, and both scores. `mods` is acronyms in a row ("NM", "HD", "HR", "DT"; "FM" for a
 * tournament's free mod): every round is played with NF too, and on HR and DT a player may add HD, neither of which it
 * says. It's null on a wrong map and on rounds from before the bot wrote it, and missing in a file from before the
 * site read it.
 *
 * In a team duel or a tournament match the round also has `won`, the team that won it (null for a tie or a void
 * round); `winner` is then an osu! id only in a 1v1, and `scores` has every player's, in the duel's order of players
 * (one with no score is absent, and counts 0). A tournament match's round has its place in the pool too, and the team
 * that picked it.
 */
export interface DuelRound {
  n: number | null;
  map: number;
  stars: number | null;
  mods?: string | null;
  winner: number | null;
  void: string | null;
  scores: DuelScore[];
  won?: 0 | 1 | null;
  /** The pool's slot ("NM1", "HD2", "FM1", "TB"); null for a map that was rolled. */
  slot?: string | null;
  /** The team that picked it; null for the tiebreaker and for a rolled map. */
  pick?: 0 | 1 | null;
}

export type DuelStatus = 'finished' | 'forfeit' | 'abandoned';

/** One of a duel's two teams: its name (only tournaments name them) and its points. */
export interface DuelTeam {
  name: string | null;
  pts: number;
}

/**
 * The tournament match a duel was: the tournament's id and name, the match's number in it, and the bracket round's key
 * ("w2", "l1", "gf"), which the tournament's own pages put into words.
 */
export interface DuelTournament {
  id: number;
  match: number;
  round: string | null;
  name: string | null;
}

/** A tournament match's roll for first pick: the team that won it, and both rolls (team 0's, then team 1's). */
export interface DuelRoll {
  won: 0 | 1 | null;
  rolls: [number, number];
}

/** A map a team banned from the pool, by its slot. */
export interface DuelBan {
  team: 0 | 1;
  slot: string;
  map: number;
}

/** A duel's players: two in a 1v1; in a team duel every player of both teams, team 0's first. */
export type DuelPlayers = [DuelSide, DuelSide, ...DuelSide[]];

/** What only a team duel or a tournament match has, on a finished duel and on one being played. */
interface TeamKeys {
  /** Players a side: 2 or 3, or 1 in a 1v1 tournament's match. Missing on a plain 1v1. */
  size?: 1 | 2 | 3;
  teams?: [DuelTeam, DuelTeam];
  tn?: DuelTournament;
}

/** A finished, forfeited or abandoned duel. */
export interface Duel extends TeamKeys {
  id: number;
  code: string | null;
  ranked: boolean;
  bestOf: number | null;
  status: DuelStatus;
  start: number | null;
  end: number | null;
  /** The lobby on osu!. */
  mp: number | null;
  stars: [number, number] | null;
  wager: number | null;
  /** The winner's osu! id in a 1v1; null in a team duel, which has `won`. */
  winner: number | null;
  players: DuelPlayers;
  rounds: DuelRound[];
  /** The team that won a team duel or a tournament match, null when nobody did; missing on a plain 1v1. */
  won?: 0 | 1 | null;
  /** A tournament match's roll (null when the bot has none) and bans. */
  roll?: DuelRoll | null;
  bans?: DuelBan[];
}

/** A duel being played as of the last update (state.json's `active` list). */
export interface LiveDuel extends TeamKeys {
  id: number;
  code: string | null;
  ranked: boolean;
  bestOf: number | null;
  start: number | null;
  mp: number | null;
  players: DuelPlayers;
}

/** A row of the ladder: rated players by rating with their place, then the provisional ones (`rank` null). */
export interface LadderRow {
  u: number;
  name: string;
  r: number;
  rd: number;
  w: number;
  l: number;
  streak: number;
  peak: number;
  last: number | null;
  prov: boolean;
  rank: number | null;
}

/** duels.json. */
export interface DuelsFile {
  ladder: LadderRow[];
  live: LiveDuel[];
  /** The newest duels, newest first. */
  recent: Duel[];
  /** How many duels there are in all. */
  total: number;
  maps: Record<string, MapMeta>;
}

/** duels/<n>.json: a hundred duels by id, and their maps. */
export interface DuelPage {
  duels: Record<string, Duel>;
  maps: Record<string, MapMeta>;
}

/** meta.json's line on duels: how many are being played now, rated players, duels in all; null before them. */
export interface DuelsBrief {
  live: number;
  players: number;
  total: number;
  leader: number | null;
}

/**
 * A duel from a profile's player's side: won, lost or abandoned, the score, a forfeit, the rating change. A team duel
 * has its size, the player's teammates and the other team (`opp` is its first player), and its teams' points as the
 * score; a tournament match has its tournament's id.
 */
export interface ProfileDuel {
  id: number;
  t: number;
  opp: number;
  s: [number, number];
  res: 'w' | 'l' | 'x';
  ranked: boolean;
  ff?: number;
  d?: number;
  size?: number;
  mates?: number[];
  opps?: number[];
  tn?: number;
}

/** A profile's slice (players/{id}.json `duels`): `rating` is null until their first ranked duel. */
export interface ProfileDuels {
  rating: { r: number; rd: number; prov: boolean; rank: number | null; w: number; l: number; streak: number; peak: number } | null;
  recent: ProfileDuel[];
  /** [opponent, wins, losses], most played first. */
  h2h: [number, number, number][];
}

/** A duel's lobby on osu!. */
export const matchUrl = (id: number) => `https://osu.ppy.sh/community/matches/${id}`;

/** "provisional": a rating still settling, with what that means a tap away. */
export const provisionalTag = ({ t }: Ctx, opts: { cls?: string; plain?: boolean } = {}): Safe =>
  tipTag(t('provisional'), t('Fewer than about five ranked duels: the rating moves a lot until it settles.'), opts);

/** A rating as a whole number, with its deviation after it in small print ("1,620 ±80"). */
export const ratingText = ({ t, fmt }: Ctx, r: number, rd?: number | null): Safe =>
  html`${fmt.num(r)}${rd ? html` <small class="faint" title="${t('Rating deviation: how sure the rating is (lower is surer)')}">±${fmt.num(rd)}</small>` : ''}`;

/** "6 wins, 1 loss". */
export const recordWords = ({ t, fmt }: Ctx, w: number, l: number): string =>
  t('{wins}, {losses}', { wins: fmt.plural(w, 'win'), losses: fmt.plural(l, 'loss', 'losses') });

/** "6–1", read out as "6 wins, 1 loss". */
export const recordText = (ctx: Ctx, w: number, l: number): Safe =>
  html`<span title="${recordWords(ctx, w, l)}">${ctx.fmt.num(w)}–${ctx.fmt.num(l)}</span>`;

/** "3 wins in a row"; '' for none. Losing runs (streak < 0) are never shown, only win streaks. */
export const streakWords = ({ tn }: Ctx, n: number): string => (n > 0 ? tn(n, '{n} win in a row', '{n} wins in a row') : '');

/** The same, short: "W3", with the words for screen readers and on hover; a dash without a win streak. */
export function streakText(ctx: Ctx, n: number): Safe {
  const { t, fmt } = ctx;
  return n > 0
    ? html`<span title="${streakWords(ctx, n)}"><span aria-hidden="true">${t('W{n}', { n: fmt.num(n) })}</span><span class="sr-only">${streakWords(ctx, n)}</span></span>`
    : html`<span class="faint">—</span>`;
}

/** A rating change: "+12", "−9" (a real minus), "±0". */
export const deltaText = ({ fmt }: Ctx, d: number): Safe => html`<span class="duel-delta">${d > 0 ? '+' : d < 0 ? '−' : '±'}${fmt.num(Math.abs(d))}</span>`;

/** Players a side: 1 for a plain 1v1, which doesn't say. */
export const sizeOf = (d: { size?: number }): number => d.size ?? 1;

/** A duel with more than one player a side. */
export const isTeamDuel = (d: { size?: number }): boolean => sizeOf(d) > 1;

/** "2v2": players a side, as players say it. */
export const sizeText = (d: { size?: number }): string => `${sizeOf(d)}v${sizeOf(d)}`;

/** A tournament's name, or its number when the duel has none for it. */
export const tournamentName = ({ t }: Ctx, tn: DuelTournament): string => tn.name ?? t('Tournament #{id}', { id: tn.id });

/**
 * What kind of duel it is, in a list: "Ranked" or "Unranked" (a friendly) for a 1v1, "2v2 · Unranked" for a team duel
 * (they're never ranked), and its tournament's name for a tournament match.
 */
export function kindText(ctx: Ctx, d: { ranked: boolean; size?: number; tn?: DuelTournament }): string {
  if (d.tn) return tournamentName(ctx, d.tn);
  const ranked = d.ranked ? ctx.t('Ranked|duel') : ctx.t('Unranked|duel');
  return isTeamDuel(d) ? `${sizeText(d)} · ${ranked}` : ranked;
}

/** "Best of 5", or '' for a duel that doesn't say. */
export const bestOfText = ({ t }: Ctx, d: { bestOf: number | null }): string => (d.bestOf ? t('Best of {n}', { n: d.bestOf }) : '');

/** "Ranked · Best of 5", "2v2 · Unranked · Best of 5", "Taça de Inverno · Best of 7": a duel's kind and its length. */
export const formatText = (ctx: Ctx, d: { ranked: boolean; bestOf: number | null; size?: number; tn?: DuelTournament }): string =>
  [kindText(ctx, d), bestOfText(ctx, d)].filter(Boolean).join(' · ');

/** A duel's end in words, for the ones that didn't end on points: '' for a finished duel. */
export const statusText = ({ t }: Ctx, status: DuelStatus): string => ({ finished: '', forfeit: t('Forfeit'), abandoned: t('Abandoned') })[status] ?? '';

/**
 * Why a round didn't count. The bot gives a reason; the ones it gives as codes ("wrong-map", "wrong_map" and "WrongMap"
 * alike) read in the visitor's language, and any other text shows as the bot wrote it.
 */
const VOID_TEXT: Record<string, string> = /* i18n */ {
  wrongmap: 'Wrong map',
  wrongmode: 'Not played in osu!catch',
  notscorev2: 'Not scored with ScoreV2',
  mods: 'Mods other than NF',
  missingplayer: 'A player didn’t play it',
};
export function voidText({ t }: Ctx, reason: string): string {
  const code = String(reason).toLowerCase().replace(/[^a-z0-9]/g, '');
  return Object.hasOwn(VOID_TEXT, code) ? t(VOID_TEXT[code]) : reason;
}

/** The mod a round was played with, as plays show theirs; nothing for a round that has none. */
export const roundMods = ({ t }: Ctx, r: { mods?: string | null }): Safe | '' =>
  (r.mods ? html`<span class="sr-only">${t('Mod')}: </span>${modBadgesOf(r.mods)}` : '');

/**
 * A pool slot's badge ("NM1", "HD2", "FM1", "TB"): its mod's own badge, with the slot's number. The tiebreaker has a
 * look of its own (site.css .mod-tb).
 */
export const slotBadge = (_ctx: Ctx, slot: string): Safe =>
  html`<span class="mods"><span class="mod tn-slot mod-${slot === 'TB' ? 'tb' : modKind(slot.slice(0, 2))}">${slot}</span></span>`;

/**
 * What a round was played as, before its stars: a tournament match's round by its slot in the pool, any other by the
 * mod the bot rolled it with; nothing for a round that has neither.
 */
export const roundBadge = (ctx: Ctx, r: { mods?: string | null; slot?: string | null }): Safe | '' =>
  (r.slot ? html`<span class="sr-only">${ctx.t('Slot')}: </span>${slotBadge(ctx, r.slot)}` : roundMods(ctx, r));

/** Displayed avatar sizes by class (site.css), as ui/players.ts has them. */
const AVATAR_SIZE: Record<string, number> = { 'avatar-lg': 88, 'avatar-md': 44, 'avatar-sm': 22 };

/** A duelist's name: the site's, or the one the duel has for someone the site doesn't list. */
export function duelistName(players: Players, side: { u: number; name: string }): string {
  const row = rowOf(players, side.u);
  return row < 0 ? side.name : players.name.at(row);
}

/** The class for a duelist's name (a bought colour), '' for someone the site doesn't list. */
export function duelistClass(ctx: Ctx, players: Players, id: number): string {
  const row = rowOf(players, id);
  return row < 0 ? '' : nameClass(ctx, players, row);
}

/** A duelist's avatar: the site's thumbnails, or osu!'s own for someone the site doesn't list. */
export function duelistAvatar(ctx: Ctx, players: Players, id: number, cls = ''): Safe {
  const row = rowOf(players, id);
  if (row >= 0) return avatar(ctx, players, row, cls);
  const size = AVATAR_SIZE[cls] ?? 32;
  return html`<img class="avatar ${cls}" src="${avatarUrl(id)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" data-hide-broken>`;
}

/** A duelist's name with avatar, linking to their profile: the site's, or the duel's name for someone it doesn't list. */
export function duelistLink(ctx: Ctx, players: Players, side: { u: number; name: string }, cls = ''): Safe {
  const row = rowOf(players, side.u);
  return row >= 0 ? playerLink(ctx, players, row, cls)
    : html`<a class="player" href="/player/${side.u}">${duelistAvatar(ctx, players, side.u, cls)}<span>${side.name}</span></a>`;
}

/** Names in a row, as a team without a name of its own is called: "A", "A & B", "A, B & C". */
export function joinNames({ t }: Ctx, names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? '';
  if (names.length === 2) return t('{a} & {b}', { a: names[0], b: names[1] });
  return t('{a}, {b} & {c}', { a: names.slice(0, -2).join(', '), b: names.at(-2), c: names.at(-1) });
}

/**
 * One side of a duel: a player in a 1v1, a team in a team duel or a tournament match. `name` is what to call it: the
 * player's name, a tournament team's own, or its players' names joined ("A & B"); `named` says the team has a name of
 * its own, which goes above its players'. `team` is its place in the duel (0 or 1), which rounds, bans and the roll
 * name it by.
 */
export interface DuelParty {
  team: 0 | 1;
  name: string;
  named: boolean;
  players: DuelSide[];
  pts: number;
  won: boolean;
}

/** A duel's players by side: by their team when they have one, else the two of a 1v1. */
function split(list: readonly DuelSide[]): [DuelSide[], DuelSide[]] {
  const [a, b] = [list.filter(p => p.team === 0), list.filter(p => p.team === 1)];
  if (a.length && b.length && a.length + b.length === list.length) return [a, b];
  const half = Math.ceil(list.length / 2);
  return [list.slice(0, half), list.slice(half)];
}

/**
 * The two sides of any duel, finished or being played: the one place that knows a 1v1 from a team duel from a
 * tournament match. A side of one player is called by that player's name, whatever its team is called (a 1v1
 * tournament's teams are their players).
 */
export function sidesOf(ctx: Ctx, players: Players, d: Duel | LiveDuel): [DuelParty, DuelParty] {
  const halves = split(d.players);
  // Only a finished duel has a winner: a team by its number, a 1v1's player by their id.
  const ended = 'rounds' in d ? d : null;
  const party = (team: 0 | 1): DuelParty => {
    const own = halves[team];
    const one = own.length === 1 ? own[0] : null;
    const title = one ? null : d.teams?.[team]?.name ?? null;
    return {
      team, players: own, named: title !== null,
      name: title ?? joinNames(ctx, own.map(p => duelistName(players, p))),
      pts: d.teams?.[team]?.pts ?? own[0]?.pts ?? 0,
      won: ended !== null && (ended.won !== undefined ? ended.won === team : one !== null && ended.winner === one.u),
    };
  };
  return [party(0), party(1)];
}

/**
 * One side of a duel as it reads in a list (no link: the row is one): a player's avatar and name, or a team's name;
 * the winner's in bold with a hidden "won".
 */
function sideText(ctx: Ctx, side: DuelParty, players: Players): Safe {
  const one = side.players.length === 1 ? side.players[0] : null;
  return html`<span class="duel-side ${side.won ? 'duel-winner' : ''}">${one ? duelistAvatar(ctx, players, one.u, 'avatar-sm') : ''}<span class="duel-name ${one ? duelistClass(ctx, players, one.u) : ''}">${side.name}</span>${side.won ? html`<span class="sr-only"> (${ctx.t('won')})</span>` : ''}</span>`;
}

/** "Alice 3 – 1 Bob", "Alice & Bob 3 – 1 Carol & Dan": both sides and the points between them. */
export function scoreline(ctx: Ctx, d: Duel, players: Players): Safe {
  const [a, b] = sidesOf(ctx, players, d);
  const { fmt } = ctx;
  return html`<span class="duel-line">${sideText(ctx, a, players)}<span class="duel-points">${fmt.num(a.pts)}<span class="duel-dash">–</span>${fmt.num(b.pts)}</span>${sideText(ctx, b, players)}</span>`;
}

/**
 * A finished duel as one row linking to its page: the scoreline, then its format, how it ended and when. An abandoned
 * duel is muted and says so; the visitor's own is marked.
 */
export function duelRow(ctx: Ctx, d: Duel, players: Players): Safe {
  const { fmt } = ctx;
  const ended = d.end ?? d.start;
  const mine = d.players.some(p => p.u === ctx.me);
  const status = statusText(ctx, d.status);
  return html`<a class="row card-link duel-row ${d.status === 'abandoned' ? 'duel-muted' : ''} ${mine ? 'me' : ''}" href="/duel/${d.id}">
    ${scoreline(ctx, d, players)}
    <span class="row-meta">
      <span>${formatText(ctx, d)}</span>
      ${status ? html`<span class="sep"></span><span>${status}</span>` : ''}
      ${d.stars ? html`<span class="sep"></span><span>${fmt.num(d.stars[0], 1)}–${fmt.num(d.stars[1], 1)}★</span>` : ''}
      ${ended ? html`<span class="sep"></span><span class="faint" title="${fmt.dateTime(ended)}">${fmt.ago(ended)}</span>` : ''}
    </span>
  </a>`;
}
