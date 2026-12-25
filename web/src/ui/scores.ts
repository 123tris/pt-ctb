// Plays in markup, as assets/js/core/ui.js draws them: categories, mods, grades, a play's stats and a play as a row that wears its map's art. A
// play is the JSON's score tuple (S in model.ts).

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { M, S, modString } from '../kernel/model.ts';
import { mapText, rowArt, starsBadge, type MapMeta } from './maps.ts';
import { playerLinkId, ppText, type Players } from './players.ts';

/** A play from the JSON: [map, pp, acc, combo, misses, mods, grade, score, time, hits, pos, score id] (S). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Play = readonly any[];

export type Cat = 'c' | 'u' | 'r';
export const CAT_SLUG = { c: 'converts', u: 'loved', r: 'ranked' } as const;
export const SLUG_CAT = { converts: 'c', loved: 'u', ranked: 'r' } as const;
export const catLabel = (ctx: Ctx, cat: Cat) => ({ c: ctx.t('Converts'), u: ctx.t('Loved & Unranked'), r: ctx.t('Ranked') })[cat];
export const catShort = (ctx: Ctx, cat: Cat) => ({ c: ctx.t('Converts'), u: ctx.t('Loved'), r: ctx.t('Ranked') })[cat];

const MOD_KIND: Record<string, string> = {
  EZ: 'reduce', NF: 'reduce', HT: 'reduce', HD: 'increase', HR: 'increase', DT: 'increase', NC: 'increase',
  FL: 'increase', SD: 'increase', PF: 'increase', RX: 'auto', AU: 'auto', AP: 'auto',
};

/** A mod's class (site.css .mod-*): "nm" for nomod, osu!'s own kinds for the rest, "other" for any it doesn't know (FM). */
export const modKind = (name: string): string => (name === 'NM' ? 'nm' : MOD_KIND[name] || 'other');

/** Mods by their acronyms in a row ("NM", "HR", "HDHR"), as a duel's round has them. */
export function modBadgesOf(text: string): Safe {
  if (text === 'NM') return html`<span class="mods"><span class="mod mod-nm">NM</span></span>`;
  const names = text.match(/.{2}/g) ?? [];
  return html`<span class="mods">${names.map(n => html`<span class="mod mod-${MOD_KIND[n] || 'other'}">${n}</span>`)}</span>`;
}

export const modsBadges = (mask: number): Safe => modBadgesOf(modString(mask));

const GRADE_TEXT: Record<string, string> = { X: 'SS', XH: 'SS', S: 'S', SH: 'S' };
export const gradeBadge = (g: string): Safe => html`<span class="grade grade-${g}">${GRADE_TEXT[g] ?? g}</span>`;
export const catChip = (ctx: Ctx, cat: Cat): Safe => html`<span class="cat cat-${cat}">${catShort(ctx, cat)}</span>`;

/** A PT position badge (#1–#3 coloured), or nothing for no position. */
export const posBadge = (ctx: Ctx, n: number | null | undefined, label = ctx.t('Position in Portugal')): Safe | '' =>
  (n ? html`<span class="pos pos-${n <= 3 ? n : 'n'}" title="${label}"><span class="sr-only">${label}: </span>#${n}</span>` : '');

/** A play's page on osu!, or null when its score id isn't known (see S.ID in model.js). */
export const scoreUrl = (s: Play): string | null =>
  (s[S.ID] > 0 ? `https://osu.ppy.sh/scores/${s[S.ID]}` : s[S.ID] < 0 ? `https://osu.ppy.sh/scores/fruits/${-s[S.ID]}` : null);

/** When a play was set (`text`), linked to its page on osu! when that's known. */
export function scoreWhen(ctx: Ctx, s: Play, text: Value): Value {
  const url = scoreUrl(s);
  return url ? html`<a class="dim-link" href="${url}" target="_blank" rel="noopener" title="${ctx.t('{date}: this play on osu!', { date: ctx.fmt.dateTime(s[S.TIME]) })}">${text}</a>` : text;
}

/** The stats of a play: mods (none shown for nomod), grade, accuracy, combo, misses. */
export function scoreStats(ctx: Ctx, s: Play, { combo = true } = {}): Safe {
  const { fmt } = ctx;
  return html`${modString(s[S.MODS]) === 'NM' ? '' : modsBadges(s[S.MODS])}
    ${gradeBadge(s[S.GRADE])}
    <span class="acc">${fmt.acc(s[S.ACC])}</span>
    ${combo ? html`<span class="combo">${fmt.num(s[S.COMBO])}x</span>` : ''}
    ${missText(ctx, s)}`;
}

/** "2 ✕", or "FC" for a play without misses. */
export const missText = ({ t, fmt }: Ctx, s: Play): Safe =>
  html`<span class="miss ${s[S.MISS] ? 'miss-n' : 'miss-fc'}" title="${s[S.MISS] ? t('Misses') : t('Full combo')}">${s[S.MISS] ? html`${fmt.num(s[S.MISS])} ✕<span class="sr-only"> ${t('misses')}</span>` : 'FC'}</span>`;

export interface PlayRowOptions {
  s: Play;
  meta: MapMeta;
  /** Whose play it is (osu! id), from the core pack's players: only where the list has more than one player's. */
  player?: number;
  players?: Players;
  /** A tag after the player's name ("inactive"). */
  tag?: Value;
  pos?: number | null;
  /** What the position is a place in; Portugal's on the map unless said otherwise. */
  posLabel?: string;
  cat?: Cat;
  /** A line over the map's name: the Dan stage it is. */
  lead?: Value;
  /** The last line in place of when it was played, linked to the play on osu!. */
  when?: Value;
  /** Show the combo (not where the list has none). */
  combo?: boolean;
  cls?: string;
  /** Half as wide: how it went stands under the map's name, in place of who made the map. */
  small?: boolean;
  /** Marks the row for a filter by name. */
  name?: string;
}

/** The map's art at the start of a play's row, with its stars on it. */
export const playArt = (ctx: Ctx, meta: MapMeta): Safe => html`<span class="play-art">${rowArt(meta)}${starsBadge(ctx, meta?.[M.STARS])}</span>`;

/**
 * One play as a row that wears its map's art: the map, whose play it is where the list has more than one player's, how it
 * went, its place in Portugal, and its pp and when. The map's name is the link and the whole row answers to it; a player
 * and the play on osu! are links of their own on top. On a phone pp and when have a line of their own (site.css .play-row).
 */
export function playRow(ctx: Ctx, o: PlayRowOptions): Safe {
  const { fmt } = ctx;
  const { s, meta, pos } = o;
  const id = s[S.MAP] as number;
  const known = meta && meta[M.TITLE] && meta[M.TITLE] !== 'Unknown';
  const { title, sub } = mapText(ctx, id, meta);
  const named = o.player !== undefined && o.players;
  const mods = modString(s[S.MODS]) === 'NM' ? '' : modsBadges(s[S.MODS]);
  return html`<div class="${['play-row', named ? 'named' : '', o.small ? 'small' : '', o.cls].filter(Boolean).join(' ')}"${o.name === undefined ? '' : html` data-name="${o.name}"`}>
    ${playArt(ctx, meta)}
    <span class="play-text">${o.lead ? html`<span class="play-lead">${o.lead}</span>` : ''}<a class="play-map" href="/map/${id}" title="${title}">${known ? meta[M.TITLE] : title}</a>
      <span class="play-sub">${o.small ? html`${mods ? html`${mods} ` : ''}${fmt.acc(s[S.ACC])} ${missText(ctx, s)}` : html`${known ? html`${meta[M.ARTIST]} ` : ''}${sub}`}</span></span>
    ${named ? html`<span class="play-who">${playerLinkId(ctx, o.players!, o.player!, 'avatar-sm')}${o.tag ? html` ${o.tag}` : ''}</span>` : ''}
    ${o.small ? '' : html`<span class="play-run"><span>${mods}${gradeBadge(s[S.GRADE])}<b>${fmt.acc(s[S.ACC])}</b></span>
      <span>${o.cat ? catChip(ctx, o.cat) : ''}${o.combo === false ? '' : html`<span class="combo">${fmt.num(s[S.COMBO])}x</span>`}${missText(ctx, s)}</span></span>`}
    <span class="play-pos">${posBadge(ctx, pos, o.posLabel)}</span>
    <span class="play-end">${ppText(ctx, s[S.PP])}<span class="play-when">${o.when ?? scoreWhen(ctx, s, html`<span title="${fmt.dateTime(s[S.TIME])}">${fmt.ago(s[S.TIME])}</span>`)}</span></span>
  </div>`;
}

/** Plays as a list of rows. */
export const playRows = (rows: readonly Safe[]): Safe => html`<div class="play-rows">${rows}</div>`;
