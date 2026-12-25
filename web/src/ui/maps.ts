// Maps in markup, as assets/js/core/ui.js draws them: titles, covers, star badges and links. A map's details are the
// JSON's map tuple (M in model.ts), as player files and map buckets carry them.

import { html, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { M } from '../kernel/model.ts';
import { placeTop, type PlaceTop } from './page.ts';

/** A map tuple from the JSON ([artist, title, version, set, stars, …], M), or nothing when the export has none. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MapMeta = readonly any[] | null | undefined;

export const osuUser = (id: number) => `https://osu.ppy.sh/users/${id}/fruits`;
export const osuMap = (id: number) => `https://osu.ppy.sh/beatmaps/${id}?mode=fruits`;
/** Opens the difficulty in the osu! game (osu!direct's own link): a custom scheme, so never a new tab. */
export const osuGame = (id: number) => `osu://b/${id}`;
export const coverUrl = (set: number | null | undefined, kind = 'list') => (set ? `https://assets.ppy.sh/beatmaps/${set}/covers/${kind}.jpg` : '');

/**
 * osu!'s preview of a set's song: the 10-second clip osu!'s own pages play. The address says .mp3, but osu! serves Ogg
 * Vorbis (audio/ogg). It goes straight from osu! to the visitor (client/preview.ts): the site keeps no audio and passes
 * none through.
 */
export const previewUrl = (set: number) => `https://b.ppy.sh/preview/${set}.mp3`;

/**
 * The round button that plays the set's song preview (client/preview.ts), or nothing without a set id: a play sign, a stop
 * sign while the clip plays, and a rim that fills as it does (site.css .play-btn).
 */
export function previewButton(ctx: Ctx, set: number | null | undefined): Safe | '' {
  return set
    ? html`<button class="play-btn" type="button" data-preview="${set}" aria-pressed="false" aria-label="${ctx.t('Listen')}" title="${ctx.t('Plays osu!’s 10-second preview of the song')}"><svg viewBox="0 0 44 44" aria-hidden="true"><circle class="play-rim" cx="22" cy="22" r="20"/><path class="play-sign" d="M18 14.6v14.8c0 .8.9 1.3 1.6.9l11.6-7.4c.6-.4.6-1.4 0-1.8l-11.6-7.4c-.7-.4-1.6.1-1.6.9Z"/><rect class="play-stop" x="16" y="16" width="12" height="12" rx="2"/></svg></button>`
    : '';
}

/** { title, sub } for a map; maps the bot only knows by id get a placeholder title. */
export function mapText(ctx: Ctx, id: number, meta: MapMeta): { title: string; sub: string } {
  if (!meta || !meta[M.TITLE] || meta[M.TITLE] === 'Unknown') return { title: ctx.t('Map #{id}', { id }), sub: ctx.t('No map details') };
  return { title: `${meta[M.ARTIST]} - ${meta[M.TITLE]}`, sub: `[${meta[M.VERSION]}] · ${meta[M.CREATOR]}` };
}

/**
 * A map's title in a list: "Artist - Title", and on phones the song's title first, then the artist, so a title that's
 * too long loses the end of the artist and not the song.
 */
export const titleText = (meta: MapMeta, title: string): Safe => (meta?.[M.TITLE] && meta[M.TITLE] !== 'Unknown'
  ? html`<span class="t-wide">${title}</span><span class="t-narrow">${meta[M.TITLE]} <span class="map-artist">${meta[M.ARTIST]}</span></span>`
  : html`${title}`);

export function mapLabel(ctx: Ctx, id: number, meta: MapMeta): string {
  const { title } = mapText(ctx, id, meta);
  return meta && meta[M.VERSION] ? `${title} [${meta[M.VERSION]}]` : title;
}

const STAR_STOPS = [0.1, 1.25, 2, 2.5, 3.3, 4.2, 4.9, 5.8, 6.7, 7.7, 9];
const STAR_COLORS = ['#4290fb', '#4fc0ff', '#4fffd5', '#7cff4f', '#f6f05c', '#ff8068', '#ff4e6f', '#c645b8', '#6563de', '#18158e', '#000000'];

/** osu!'s star-rating colour spectrum. */
export function starColor(stars: number): string {
  if (stars <= STAR_STOPS[0]) return STAR_COLORS[0];
  if (stars >= STAR_STOPS[STAR_STOPS.length - 1]) return STAR_COLORS[STAR_COLORS.length - 1];
  const i = STAR_STOPS.findIndex(stop => stop > stars) - 1;
  const t = (stars - STAR_STOPS[i]) / (STAR_STOPS[i + 1] - STAR_STOPS[i]);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
  const [a, b] = [STAR_COLORS[i], STAR_COLORS[i + 1]].map(c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)));
  return `rgb(${mix(a[0], b[0])}, ${mix(a[1], b[1])}, ${mix(a[2], b[2])})`;
}

/** WCAG relative luminance of an `rgb(r, g, b)` or `#rrggbb` colour. */
function luminance(color: string): number {
  const rgb = color.startsWith('#') ? [1, 3, 5].map(k => parseInt(color.slice(k, k + 2), 16)) : color.match(/\d+/g)!.map(Number);
  const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Black or white, whichever reads better on `background` (osu!'s spectrum spans both). */
export function textOn(background: string): string {
  const l = luminance(background);
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? '#000000' : '#ffffff';
}

/** A star badge that says something of its own ("★ 6", "★ 10+"), in the colour of `stars`. */
export function starsTag(stars: number, text: string): Safe {
  const bg = starColor(stars);
  return html`<span class="stars" style="background:${bg};color:${textOn(bg)}">★ ${text}</span>`;
}

export function starsBadge(ctx: Ctx, stars: number | null | undefined): Safe | '' {
  if (!stars) return '';
  return starsTag(stars, ctx.fmt.num(stars, 2));
}

/** osu!'s cover sizes: list 150×104 (shown at 60×42), card 400×140, cover 900×250 (18:5). */
const COVER_SIZE: Record<string, [number, number]> = { list: [60, 42], card: [400, 140], cover: [900, 250], 'cover@2x': [900, 250] };

/** A beatmapset's cover image (`kind`: list, card, cover, cover@2x), or an empty placeholder of the same size. */
export function setCover(set: number | null | undefined, kind = 'list', cls = 'map-cover'): Safe {
  const [w, h] = COVER_SIZE[kind] ?? COVER_SIZE.list;
  return set
    ? html`<img class="${cls}" src="${coverUrl(set, kind)}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async" data-hide-broken>`
    : html`<span class="${cls}"></span>`;
}

/**
 * A map's art for a row (.play-art): osu!'s 400×140 card, and its 800×280 one where a wide row on a sharp screen needs
 * it. A phone's rows are narrow and always take the small one.
 */
export function rowArt(meta: MapMeta): Safe | '' {
  const set = meta?.[M.SET] as number | undefined;
  return set
    ? html`<img src="${coverUrl(set, 'card')}" srcset="${coverUrl(set, 'card')} 400w, ${coverUrl(set, 'card@2x')} 800w" sizes="(max-width: 760px) 130px, 310px" alt="" width="400" height="140" loading="lazy" decoding="async" data-hide-broken>`
    : '';
}

export const cover = (meta: MapMeta, kind = 'list', cls = 'map-cover') => setCover(meta?.[M.SET], kind, cls);

/**
 * The wide art at the top of a map or challenge banner, with the song's play button on its lower edge; site.css picks the
 * art's size (cover@2x on wide screens).
 */
export const bannerArt = (ctx: Ctx, set: number | null | undefined): Safe =>
  html`<div class="banner-art"${set ? html` style="--art:url('${coverUrl(set, 'cover')}');--art-2x:url('${coverUrl(set, 'cover@2x')}')"` : ''}>${previewButton(ctx, set)}</div>`;

/** A map with its cover, title and difficulty, linking to its page. */
export function mapLink(ctx: Ctx, id: number, meta: MapMeta, { showStars = true } = {}): Safe {
  const { title, sub } = mapText(ctx, id, meta);
  return html`<a class="map" href="/map/${id}">
    ${cover(meta)}
    <span class="map-text">
      <span class="map-title" title="${title}">${titleText(meta, title)}</span>
      <span class="map-sub">${showStars && meta ? html`${starsBadge(ctx, meta[M.STARS])} ` : ''}${sub}</span>
    </span>
  </a>`;
}

/** The top of the Maps place's pages (places.ts): the map search and the pp calculator. */
export const mapsHead = (ctx: Ctx, current: 'maps' | 'calculator', top: Pick<PlaceTop, 'how' | 'tools'> = {}): Safe => placeTop(ctx, {
  ...top, label: ctx.t('Maps'), title: current === 'maps' ? ctx.t('Search maps') : ctx.t('pp calculator'),
  tabs: [
    { href: '/maps', label: ctx.t('Search maps'), active: current === 'maps' },
    { href: '/calculator', label: ctx.t('pp calculator'), active: current === 'calculator' },
  ],
});
