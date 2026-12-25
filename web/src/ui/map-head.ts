// The top of a map's page and of the map of the week: the map's own art from edge to edge, turned down so its name can
// stand on it, and under it the map's figures. The page's greys have the art's colour too (ui/tone.ts).

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { M } from '../kernel/model.ts';
import { coverUrl, mapText, osuGame, osuMap, previewButton, type MapMeta } from './maps.ts';

export interface MapHead {
  id: number;
  meta: MapMeta;
  /** The line over the name: its category, stars and badges. */
  kind: Value;
  /** Where the name goes: osu! on a map's own page, the map's page anywhere else. */
  href: string;
  /** h1 on a map's own page, h2 where the page has a name of its own. */
  level?: 1 | 2;
  /** After osu!direct. */
  ways?: Value;
}

/** The art of a page's head: osu!'s wide cover, in the size the screen needs. */
export const wideArt = (set: number | null | undefined, cls: string): Safe | '' => (set
  ? html`<img class="${cls}" src="${coverUrl(set, 'cover@2x')}" srcset="${coverUrl(set, 'cover')} 900w, ${coverUrl(set, 'cover@2x')} 1800w" sizes="max(100vw, 1224px)" alt="" width="1800" height="500" decoding="async" data-hide-broken>`
  : '');

/** The way into the game with a mouse, and to the map on osu! with a finger, which has no game to open. */
export const osuWays = ({ t }: Ctx, id: number): Safe =>
  html`<a class="btn btn-primary with-mouse" href="${osuGame(id)}" title="${t('Opens this difficulty in the osu! game (on stable, downloading it through osu!direct needs supporter)')}">osu!direct</a>
    <a class="btn btn-primary with-touch" href="${osuMap(id)}" target="_blank" rel="noopener">${t('View on osu!')}</a>`;

/** "camellia [Extra], mapped by Kyuare"; for a map known only by its id, that there are no details. */
export const mapByline = ({ t, th }: Ctx, meta: MapMeta): Safe => (meta?.[M.TITLE] && meta[M.TITLE] !== 'Unknown'
  ? th('{map}, mapped by {mapper}', { map: html`<b>${meta[M.ARTIST]} [${meta[M.VERSION]}]</b>`, mapper: meta[M.CREATOR] })
  : html`${t('No map details')}`);

export function mapHead(ctx: Ctx, { id, meta, kind, href, level = 1, ways = '' }: MapHead): Safe {
  const { t } = ctx;
  const { title } = mapText(ctx, id, meta);
  const known = meta?.[M.TITLE] && meta[M.TITLE] !== 'Unknown';
  const away = href.startsWith('https:');
  const name = html`<a class="title-link" href="${href}"${away ? html` target="_blank" rel="noopener" title="${t('{name} on osu!', { name: title })}"` : ''}>${known ? meta[M.TITLE] : title}</a>`;
  return html`<section class="map-head">
    ${wideArt(meta?.[M.SET], 'map-head-art')}
    <div class="map-head-in">
      <div class="map-head-text">
        <div class="map-kind">${kind}</div>
        ${level === 1 ? html`<h1>${name}</h1>` : html`<h2>${name}</h2>`}
        <p class="map-by">${mapByline(ctx, meta)}</p>
      </div>
      <div class="map-ways">${previewButton(ctx, meta?.[M.SET])}${osuWays(ctx, id)}${ways}</div>
    </div>
  </section>`;
}

/** A row of figures with what each is over it. */
export const figures = (list: readonly (readonly [Value, Value])[]): Safe =>
  html`<dl class="figures">${list.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`;

/** A map's own figures: its length, tempo and settings. */
export const mapFigures = ({ t, fmt }: Ctx, meta: NonNullable<MapMeta>): [string, string][] => [
  [t('Length'), fmt.duration(meta[M.LENGTH])], ['BPM', fmt.num(meta[M.BPM])],
  ...(meta[M.MAX_COMBO] ? [[t('Combo'), `${fmt.num(meta[M.MAX_COMBO])}x`] as [string, string]] : []),
  ['CS', fmt.num(meta[M.CS], 1)], ['AR', fmt.num(meta[M.AR], 1)], ['HP', fmt.num(meta[M.HP], 1)],
];
