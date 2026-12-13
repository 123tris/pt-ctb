// Duels' words and pieces, shared by Challenges' Duels tab (pages/duels.js), a duel's own page (pages/duel.js), a
// profile's duel section (pages/player.js) and the Activity feed (core/events.js): ratings, records, streaks, the format
// line and a duel as one row. The data is duels.json and duels/<n>.json (tools/lib/duels.mjs).
//
// A duel is a 1v1, a team duel (2v2, 3v3) or a tournament's match, which is a duel with a team on each side, maps from
// a pool and the tournament's tag. sidesOf() is the one place that tells them apart: everything else draws two sides.

import { html } from './html.js';
import { avatar, modBadgesOf, modKind, nameClass, tipTag } from './ui.js';
import * as fmt from './fmt.js';
import { t, tn } from './i18n.js';

/** A duel's lobby on osu!. */
export const matchUrl = id => `https://osu.ppy.sh/community/matches/${id}`;

/** "provisional": a rating still settling, with what that means a tap away. */
export const provisionalTag = (opts = {}) => tipTag(t('provisional'), t('Fewer than about five ranked duels: the rating moves a lot until it settles.'), opts);

/** A rating as a whole number, with its deviation after it in small print ("1,620 ±80"). */
export const ratingText = (r, rd) => html`${fmt.num(r)}${rd ? html` <small class="faint" title="${t('Rating deviation: how sure the rating is (lower is surer)')}">±${fmt.num(rd)}</small>` : ''}`;

/** "6–1", read out as "6 wins, 1 loss". */
export const recordText = (w, l) => html`<span title="${t('{wins}, {losses}', { wins: fmt.plural(w, 'win'), losses: fmt.plural(l, 'loss', 'losses') })}">${fmt.num(w)}–${fmt.num(l)}</span>`;

/** "3 wins in a row"; '' for none. Losing runs (streak < 0) are never shown, only win streaks. */
export const streakWords = n => (n > 0 ? tn(n, '{n} win in a row', '{n} wins in a row') : '');
/** The same, short: "W3", with the words for screen readers and on hover; a dash without a win streak. */
export const streakText = n => (n > 0 ? html`<span title="${streakWords(n)}"><span aria-hidden="true">${t('W{n}', { n: fmt.num(n) })}</span><span class="sr-only">${streakWords(n)}</span></span>` : html`<span class="faint">—</span>`);

/** A rating change: "+12", "−9" (a real minus), "±0". */
export const deltaText = d => html`<span class="duel-delta">${d > 0 ? '+' : d < 0 ? '−' : '±'}${fmt.num(Math.abs(d))}</span>`;

/** Players a side: 1 for a plain 1v1, which doesn't say. */
export const sizeOf = d => d.size ?? 1;
/** A duel with more than one player a side. */
export const isTeamDuel = d => sizeOf(d) > 1;
/** "2v2": players a side, as players say it. */
export const sizeText = d => `${sizeOf(d)}v${sizeOf(d)}`;
/** A tournament's name, or its number when the duel has none for it. */
export const tournamentName = tag => tag.name ?? t('Tournament #{id}', { id: tag.id });

/**
 * What kind of duel it is, in a list: "Ranked" or "Unranked" (a friendly) for a 1v1, "2v2 · Unranked" for a team duel
 * (they're never ranked), and its tournament's name for a tournament match.
 */
export function kindText(d) {
  if (d.tn) return tournamentName(d.tn);
  const ranked = d.ranked ? t('Ranked|duel') : t('Unranked|duel');
  return isTeamDuel(d) ? `${sizeText(d)} · ${ranked}` : ranked;
}

/** "Best of 5", or '' for a duel that doesn't say. */
export const bestOfText = d => (d.bestOf ? t('Best of {n}', { n: d.bestOf }) : '');

/** "Ranked · Best of 5", "2v2 · Unranked · Best of 5", "Taça de Inverno · Best of 7": a duel's kind and its length. */
export const formatText = d => [kindText(d), bestOfText(d)].filter(Boolean).join(' · ');

/** A duel's end in words, for the ones that didn't end on points: '' for a finished duel. */
export const STATUS_TEXT = { finished: '', forfeit: t('Forfeit'), abandoned: t('Abandoned') };

/**
 * Why a round didn't count. The bot gives a reason; the ones it gives as codes ("wrong-map", "wrong_map" and "WrongMap"
 * alike) read in the visitor's language, and any other text shows as the bot wrote it.
 */
const VOID_TEXT = /* i18n */ {
  wrongmap: 'Wrong map',
  wrongmode: 'Not played in osu!catch',
  notscorev2: 'Not scored with ScoreV2',
  mods: 'Mods other than NF',
  missingplayer: 'A player didn’t play it',
};
export const voidText = reason => {
  const code = String(reason).toLowerCase().replace(/[^a-z0-9]/g, '');
  return Object.hasOwn(VOID_TEXT, code) ? t(VOID_TEXT[code]) : reason;
};

/**
 * The mod a round was played with ("NM", "HD", "HR" or "DT": the bot rolls each map with one), as plays show theirs;
 * nothing for a round that has none (a wrong map, or one from before the bot wrote it).
 */
export const roundMods = r => (r.mods ? html`<span class="sr-only">${t('Mod')}: </span>${modBadgesOf(r.mods)}` : '');

/**
 * A pool slot's badge ("NM1", "HD2", "FM1", "TB"): its mod's own badge, with the slot's number. The tiebreaker has a
 * look of its own (site.css .mod-tb).
 */
export const slotBadge = slot => html`<span class="mods"><span class="mod tn-slot mod-${slot === 'TB' ? 'tb' : modKind(slot.slice(0, 2))}">${slot}</span></span>`;

/**
 * What a round was played as, before its stars: a tournament match's round by its slot in the pool, any other by the
 * mod the bot rolled it with; nothing for a round that has neither.
 */
export const roundBadge = r => (r.slot ? html`<span class="sr-only">${t('Slot')}: </span>${slotBadge(r.slot)}` : roundMods(r));

/** A player in a duel: their site entry, or the name the duel has. */
export const duelist = (side, index) => index.get(side.u) ?? { id: side.u, name: side.name };

/** Names in a row, as a team without a name of its own is called: "A", "A & B", "A, B & C". */
export function joinNames(names) {
  if (names.length < 2) return names[0] ?? '';
  if (names.length === 2) return t('{a} & {b}', { a: names[0], b: names[1] });
  return t('{a}, {b} & {c}', { a: names.slice(0, -2).join(', '), b: names.at(-2), c: names.at(-1) });
}

/** A duel's players by side: by their team when they have one, else the two of a 1v1. */
function split(list) {
  const [a, b] = [list.filter(p => p.team === 0), list.filter(p => p.team === 1)];
  if (a.length && b.length && a.length + b.length === list.length) return [a, b];
  const half = Math.ceil(list.length / 2);
  return [list.slice(0, half), list.slice(half)];
}

/**
 * The two sides of any duel, finished or being played, each { team, name, named, players, pts, won }: the one place
 * that knows a 1v1 from a team duel from a tournament match. `name` is the player's name, a tournament team's own
 * (`named`), or its players' names joined; a side of one player is called by that player's name. `team` is its place
 * in the duel (0 or 1), which rounds, bans and the roll name it by.
 */
export function sidesOf(d, index) {
  const halves = split(d.players);
  return [0, 1].map(team => {
    const own = halves[team];
    const one = own.length === 1 ? own[0] : null;
    const title = one ? null : d.teams?.[team]?.name ?? null;
    return {
      team, players: own, named: title !== null,
      name: title ?? joinNames(own.map(p => duelist(p, index).name)),
      pts: d.teams?.[team]?.pts ?? own[0]?.pts ?? 0,
      won: d.won !== undefined ? d.won === team : one !== null && d.winner !== undefined && d.winner === one.u,
    };
  });
}

/**
 * One side of a duel as it reads in a list (no link: the row is one): a player's avatar and name, or a team's name;
 * the winner's in bold with a hidden "won".
 */
function sideText(side, index) {
  const one = side.players.length === 1 ? side.players[0] : null;
  return html`<span class="duel-side ${side.won ? 'duel-winner' : ''}">${one ? avatar(one.u, 'avatar-sm') : ''}<span class="duel-name ${one ? nameClass(duelist(one, index)) : ''}">${side.name}</span>${side.won ? html`<span class="sr-only"> (${t('won')})</span>` : ''}</span>`;
}

/** "Alice 3 – 1 Bob", "Alice & Bob 3 – 1 Carol & Dan": both sides and the points between them. */
export function scoreline(d, index) {
  const [a, b] = sidesOf(d, index);
  return html`<span class="duel-line">${sideText(a, index)}<span class="duel-points">${fmt.num(a.pts)}<span class="duel-dash">–</span>${fmt.num(b.pts)}</span>${sideText(b, index)}</span>`;
}

/**
 * A finished duel as one row linking to its page: the scoreline, then its format, how it ended and when. An abandoned
 * duel is muted and says so; `me` marks the visitor's own.
 */
export function duelRow(d, index, me) {
  const ended = d.end ?? d.start;
  const mine = d.players.some(p => p.u === me);
  return html`<a class="row card-link duel-row ${d.status === 'abandoned' ? 'duel-muted' : ''} ${mine ? 'me' : ''}" href="/duel/${d.id}">
    ${scoreline(d, index)}
    <span class="row-meta">
      <span>${formatText(d)}</span>
      ${STATUS_TEXT[d.status] ? html`<span class="sep"></span><span>${STATUS_TEXT[d.status]}</span>` : ''}
      ${d.stars ? html`<span class="sep"></span><span>${fmt.num(d.stars[0], 1)}–${fmt.num(d.stars[1], 1)}★</span>` : ''}
      ${ended ? html`<span class="sep"></span><span class="faint" title="${fmt.dateTime(ended)}">${fmt.ago(ended)}</span>` : ''}
    </span>
  </a>`;
}
