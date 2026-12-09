// Players' regions in markup: where in Portugal a player says they're from (regions/regions.js has the list, and the
// site's own endpoints keep each player's: regions/api.js). Pure; client/regions.ts reads and changes them.
//
// A page gets everyone's regions as a map from osu! id to region code, or null where the site has none to show (a copy
// without the endpoints, or before they've answered): then it draws as it did before there were regions.

import { html, raw, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { ISLANDS, REGION_CODES, isRegion, regionName as nameIn } from '../../../regions/regions.js';
import type { Players } from './players.ts';

/** Each player's region by osu! id: only those who picked one. */
export type Regions = ReadonlyMap<number, string>;

export { REGION_CODES, isRegion };

/** A region's name in the page's language. */
export const regionName = (ctx: Pick<Ctx, 'lang'>, code: string): string => nameIn(code, ctx.lang);

/** A region from an address's ?region=, or '' for none (anything that isn't on the list). */
export const regionParam = (value: string | undefined): string => (isRegion(value) ? value! : '');

/** A player's region by their row, or '' when they picked none. */
export const regionOf = (regions: Regions | null, players: Players, row: number): string => regions?.get(players.id[row]) ?? '';

/** How many of the site's players picked each region (a region nobody picked isn't in it). */
export function regionCounts(regions: Regions, players: Players): Map<string, number> {
  const counts = new Map<string, number>();
  for (let row = 0; row < players.rows; row++) {
    const code = regions.get(players.id[row]);
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return counts;
}

/** A region's board on the leaderboards: where its name links. */
export const regionHref = (code: string, board = 'converts'): string => `/rankings/${board}?region=${code}`;

/** A player's region as a link to its leaderboard, for a profile's line. */
export const regionLink = (ctx: Ctx, code: string): Safe =>
  html`<a class="region-link" href="${regionHref(code)}" title="${ctx.t('{region} leaderboard', { region: regionName(ctx, code) })}">${regionName(ctx, code)}</a>`;

const option = (ctx: Ctx, code: string, current: string, count?: number): Safe =>
  html`<option value="${code}"${code === current ? raw(' selected') : ''}>${regionName(ctx, code)}${count === undefined ? '' : ` (${ctx.fmt.num(count)})`}</option>`;

/**
 * Every region as a picker's options, the districts and the autonomous regions apart, under `none` (the choice for no
 * region: "Not set").
 */
export function regionOptions(ctx: Ctx, current: string, none: string): Safe {
  const { t } = ctx;
  const districts = REGION_CODES.filter(code => !ISLANDS.includes(code));
  return html`<option value=""${current ? '' : raw(' selected')}>${none}</option>
    <optgroup label="${t('Districts')}">${districts.map(code => option(ctx, code, current))}</optgroup>
    <optgroup label="${t('Autonomous regions')}">${ISLANDS.map(code => option(ctx, code, current))}</optgroup>`;
}

/**
 * A list's filter by region (`id` is the select's): "All regions", then each region with players in `counts` (how many
 * of the list's players are from each), and the current one whoever is from there. '' when nobody is from anywhere
 * and no region is asked for: a filter with nothing to pick.
 */
export function regionFilter(ctx: Ctx, id: string, current: string, counts: ReadonlyMap<string, number>): Safe | '' {
  const listed = REGION_CODES.filter(code => counts.has(code) || code === current);
  if (!listed.length) return '';
  return html`<select class="select" id="${id}" aria-label="${ctx.t('Region')}">
      <option value=""${current ? '' : raw(' selected')}>${ctx.t('All regions')}</option>
      ${listed.map(code => option(ctx, code, current, counts.get(code) ?? 0))}
    </select>`;
}
