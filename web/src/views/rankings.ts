// The Converts, Loved and Ranked leaderboards (/rankings/converts|loved|ranked), from the core pack alone. The same
// page as assets/js/pages/rankings.js draws, which still draws the Mods, Top plays and Star kings tabs. The Ranked
// tab's boards by year ranked (/rankings/ranked/:year) are ranked-years.ts.
//
// render() is pure: the whole page, already filtered by the address's ?q=, ?legends= and ?region=, so the first paint
// is final and the edge can send it as it is. The browser-only part (the filter box, the checkbox, the region) is
// rankings.mount.ts.
//
// ?region=porto cuts a board down to one region's players (ui/regions.ts), placed 1, 2, 3 among themselves. Regions
// come from the site's own endpoint, so render() takes them as an argument: without them the board is whole.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack, YearsPack } from '../gen/packs.ts';
import { placeTop, empty, emptyFiltered, resultCount, dataTable, col, rankCol, rankPlace, chipGroup, type PlaceTop } from '../ui/page.ts';
import { playerLink, ppTotal, officialPp, isInactiveOnOsu, isInactive, isLegend, legendTag, inactiveTag, standing, statusTag, type Players } from '../ui/players.ts';
import { regionFilter, regionName, regionParam, type Regions } from '../ui/regions.ts';

export type Cat = 'c' | 'u' | 'r';
/** The boards this view draws, by their address. */
export const BOARD_CAT = { converts: 'c', loved: 'u', ranked: 'r' } as const;
export type Slug = keyof typeof BOARD_CAT;
/** Every tab on the page, in order. */
export const SLUGS = ['converts', 'loved', 'ranked', 'mods', 'plays', 'kings'] as const;
export type Tab = typeof SLUGS[number];

export interface State {
  slug: Slug;
  /** The filter box's text. */
  q: string;
  /** Show inactive players (unticked: ?legends=0). */
  legends: boolean;
  /** A player's id from a profile's rank link (?at=): their row is marked and scrolled to. */
  at: number | null;
  /** The region the board is cut down to (?region=, a code from regions/regions.js), or '' for everyone. */
  region: string;
}

export const readState = (slug: Slug, query: Record<string, string | undefined>): State =>
  ({ slug, q: query.q || '', legends: query.legends !== '0', at: Number(query.at) || null, region: regionParam(query.region) });

const labels = (ctx: Ctx): Record<Tab, { label: string; board: string }> => ({
  converts: { label: ctx.t('Converts'), board: ctx.t('Converts leaderboard') },
  loved: { label: ctx.t('Loved'), board: ctx.t('Loved & Unranked leaderboard') },
  ranked: { label: ctx.t('Ranked'), board: ctx.t('Ranked (official) leaderboard') },
  mods: { label: ctx.t('Mods'), board: ctx.t('By mods leaderboard') },
  plays: { label: ctx.t('Top plays'), board: ctx.t('Top plays') },
  kings: { label: ctx.t('Star kings'), board: ctx.t('Star kings leaderboard') },
});

/** The page's title: the board's name, and the region it's cut down to. */
export const title = (ctx: Ctx, slug: Tab, region = '') => (region ? `${labels(ctx)[slug].board}: ${regionName(ctx, region)}` : labels(ctx)[slug].board);

/** A tab's address: the boards that can be cut down to a region keep the one picked. */
export const tabHref = (slug: Tab, region = ''): string => `/rankings/${slug}${region && slug in BOARD_CAT ? `?region=${region}` : ''}`;

/**
 * The top of the Leaderboards place's pages (places.ts), the same on every board and on Records (views/records.ts),
 * which is its last tab. `region`: the one a board is cut down to.
 */
export const head = (ctx: Ctx, slug: Tab | 'records', { region = '', ...top }: Pick<PlaceTop, 'title' | 'how' | 'tools'> & { region?: string }): Safe => placeTop(ctx, {
  ...top, label: ctx.t('Leaderboard type'),
  tabs: [
    ...SLUGS.map(s => ({ href: tabHref(s, region), label: labels(ctx)[s].label, active: s === slug })),
    { href: '/records', label: ctx.t('Records'), active: slug === 'records' },
  ],
});

/** A board's filters on the tabs' line: the search box, whatever goes between (`more`: the region), and the inactive players' checkbox (`inactive`: what it does, '' for none). */
export const boardTools = (ctx: Ctx, { total, q, legends, inactive, more = '' }: { total: number; q: string; legends: boolean; inactive: string; more?: Value }): Safe => html`
      <input class="input" type="search" id="filter" placeholder="${total ? ctx.t('Search {n} players', { n: ctx.fmt.num(total) }) : ctx.t('Search players…')}" aria-label="${ctx.t('Search this leaderboard')}" value="${q}">
      ${more}
      ${inactive ? html`<label title="${inactive}"><input type="checkbox" id="legends" aria-label="${inactive}" ${legends ? 'checked' : ''}> ${ctx.t('Inactive|players')}</label>` : ''}`;

/** The current year (UTC, as the boards by year count a map's ranked date): where "By year ranked" goes. */
export const thisYear = (ctx: Ctx): number => new Date(ctx.now() * 1000).getUTCFullYear();

/** A year's board on the Ranked tab. */
export const yearHref = (year: number) => `/rankings/ranked/${year}`;

/**
 * The Ranked tab's switch: the official board or the boards by year ranked (`year` null: the official one), and on
 * those, which year, newest first (the year asked for is listed even when it has no board yet). The official board
 * doesn't load the years pack, so it shows only the switch.
 */
export function rankedSwitch(ctx: Ctx, years: YearsPack | null, year: number | null): Safe {
  const { t } = ctx;
  const list = years ? [...years.years.year] : [];
  if (year !== null && !list.includes(year)) list.push(year);
  list.sort((a, b) => b - a);
  return html`${chipGroup(t('Leaderboard'), 'ranked-view', [['official', t('Official')], ['years', t('By year ranked')]], year === null ? 'official' : 'years')}
    ${year !== null ? html`<select class="select" id="ranked-year" aria-label="${t('Year ranked')}">${list.map(y =>
      html`<option value="${y}" ${y === year ? raw('selected') : ''}>${y}</option>`)}</select>` : ''}`;
}

/** The board's rows in players, best first. */
export function boardRows(core: CorePack, cat: Cat): Uint16Array {
  return (cat === 'c' ? core.boardC : cat === 'u' ? core.boardU : core.boardR).row;
}

/**
 * How a board marks an inactive player: greyed out, and tagged "legend" or "inactive". On the official board only
 * being inactive on osu! counts.
 */
export function greyed(ctx: Ctx, players: Players, row: number, official: boolean): boolean {
  return official ? isInactiveOnOsu(players, row) : isInactive(ctx, players, row);
}

export function tag(ctx: Ctx, players: Players, row: number, official: boolean): Safe | '' {
  if (!official) return statusTag(ctx, players, row);
  return isLegend(ctx, players, row) ? legendTag(ctx) : isInactiveOnOsu(players, row) ? inactiveTag(ctx, players, row) : '';
}

/** Whether anyone keeps official pp while inactive on osu! (they're on the Ranked board, greyed out). */
function hasInactiveOnOsu(players: Players): boolean {
  for (let row = 0; row < players.rows; row++) if (isInactiveOnOsu(players, row) && players.pp[row] > 0) return true;
  return false;
}

/** A board cut down to one region: each of the board's rows' place among the region's players (0: not from there). */
export interface RegionCut {
  code: string;
  /** By the board's order: 1 for the region's best, 2 for its next; 0 for a player from elsewhere. */
  place: Uint16Array;
  /** How many of the board's players are from the region. */
  size: number;
}

/** The board cut down to `code`, or null for the whole board (no region asked for, or none to go by). */
export function regionCut(core: CorePack, cat: Cat, code: string, regions: Regions | null): RegionCut | null {
  if (!code || !regions) return null;
  const rows = boardRows(core, cat);
  const place = new Uint16Array(rows.length);
  let size = 0;
  for (let i = 0; i < rows.length; i++) if (regions.get(core.players.id[rows[i]]) === code) place[i] = ++size;
  return { code, place, size };
}

/** How many of a board's players are from each region, for the filter's list. */
export function boardRegionCounts(core: CorePack, cat: Cat, regions: Regions): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of boardRows(core, cat)) {
    const code = regions.get(core.players.id[row]);
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return counts;
}

/** The region filter for a board (the select #region), or '' when there's nothing to pick from. */
export const boardRegionFilter = (ctx: Ctx, core: CorePack, cat: Cat, region: string, regions: Regions | null): Safe | '' =>
  (regions ? regionFilter(ctx, 'region', region, boardRegionCounts(core, cat, regions)) : '');

/** A row's place: in the region the board is cut down to, else on the board. */
export function rankText(core: CorePack, cat: Cat, i: number, cut: RegionCut | null): number {
  if (cut) return cut.place[i];
  const row = boardRows(core, cat)[i];
  return cat === 'r' ? i + 1 : (cat === 'c' ? core.players.rankC : core.players.rankU)[row];
}

/** Which of the board's rows the filter leaves, as a mask over `rows` (1 shown). */
export function visible(ctx: Ctx, core: CorePack, cat: Cat, q: string, legends: boolean, cut: RegionCut | null = null): Uint8Array {
  const rows = boardRows(core, cat);
  const players = core.players;
  const needle = q.trim().toLowerCase();
  const shown = new Uint8Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    shown[i] = (cut && !cut.place[i]) || (needle && !players.name.at(row).toLowerCase().includes(needle)) || (!legends && greyed(ctx, players, row, cat === 'r')) ? 0 : 1;
  }
  return shown;
}

/**
 * How many the filter leaves, for the line over the board (`note`: nothing when that's all of them, as the search box
 * says how many there are) and to be read out (`count`), and, when it leaves nobody, what to say instead of the table.
 * `total` is how many the board has, or the region it's cut down to (`cut`).
 */
export function filterNote(ctx: Ctx, total: number, shown: number, q: string, cut: RegionCut | null = null): { count: string; note: string; empty: Safe | '' } {
  const query = q.trim();
  const of = cut ? cut.size : total;
  const count = of ? resultCount(ctx, shown, of, 'player') : '';
  return {
    count, note: cut || shown < of ? count : '',
    empty: total && !shown
      ? emptyFiltered(ctx, cut && !cut.size ? ctx.t('Nobody on this leaderboard is from {region} yet.', { region: regionName(ctx, cut.code) })
        : query ? ctx.t('No player on this leaderboard matches “{q}”.', { q: query }) : ctx.t('Nobody here is active right now.'))
      : '',
  };
}

/**
 * The board's rows from `from` to before `to`, filtered by `shown`. On phones only rank, player and pp stay; the other
 * numbers move under the name.
 */
export function boardBody(ctx: Ctx, core: CorePack, state: State, shown: Uint8Array, from: number, to: number, cut: RegionCut | null = null): Safe[] {
  const { t, fmt } = ctx;
  const cat = BOARD_CAT[state.slug];
  const players = core.players;
  const rows = boardRows(core, cat);
  const official = cat === 'r';
  const pp = cat === 'c' ? players.cv : players.ul;
  const count = cat === 'c' ? players.countC : cat === 'u' ? players.countU : players.countR;
  const firsts = cat === 'c' ? players.firstsC : cat === 'u' ? players.firstsU : players.firstsR;
  const noRank = html`<span class="faint" title="${t('Inactive on osu!, so no global or country rank')}">—</span>`;
  const body: Safe[] = [];
  for (let i = from; i < Math.min(to, rows.length); i++) {
    const row = rows[i];
    const id = players.id[row];
    const offOsu = official && isInactiveOnOsu(players, row);
    const grey = greyed(ctx, players, row, official);
    const mark = tag(ctx, players, row, official);
    const cls = [id === ctx.me ? 'me' : '', id === state.at ? 'target' : '', grey ? 'inactive' : '', shown[i] ? '' : 'hidden'].filter(Boolean).join(' ');
    const seen = players.ppSeen[row];
    const sub = official
      ? (offOsu
        ? `${t('Inactive on osu!')} · ${players.ppSource[row] === 3 ? t('pp estimated from their plays') : seen ? t('pp last seen {date}', { date: fmt.date(seen) }) : t('last known pp')}`
        : `${t('{rank} global', { rank: fmt.rank(players.global[row]) })} · ${fmt.acc(players.acc[row] / 100)}`)
      : `${fmt.plural(count[row], 'score')} · ${fmt.plural(firsts[row], '#1', '#1s')}`;
    const last = players.last[row];
    body.push(html`<tr${cls ? html` class="${cls}"` : ''} data-i="${i}" data-name="${players.name.at(row).toLowerCase()}">
        <td class="rank">${rankPlace(rankText(core, cat, i, cut))}</td>
        <td class="cell-player">${playerLink(ctx, players, row)}${mark ? html` ${mark}` : ''}
          <span class="cell-sub">${sub}</span></td>
        <td class="num">${official ? officialPp(ctx, players, row) : ppTotal(ctx, pp[row] / 100)}</td>
        ${official
          ? html`<td class="num col-opt">${offOsu ? noRank : fmt.rank(players.global[row])}</td><td class="num col-opt">${offOsu ? noRank : fmt.rank(players.country[row])}</td><td class="num col-opt">${fmt.acc(players.acc[row] / 100)}</td><td class="num col-opt">${fmt.num(players.level[row] / 100, 0)}</td>`
          : html`<td class="num col-opt">${fmt.num(count[row])}</td><td class="num col-opt">${fmt.num(firsts[row])}</td><td class="num when col-opt">${last ? fmt.ago(last) : '—'}</td>`}
      </tr>`);
  }
  return body;
}

/** What a board's headings sort it by. */
export type SortKey = 'pp' | 'global' | 'country' | 'acc' | 'level' | 'scores' | 'firsts' | 'last';

/**
 * A board's rows (by their order on it) sorted by one of its columns; ties keep the board's order, and a player with
 * nothing in the column (no rank on osu!, no date) goes last either way.
 */
export function sortedBoard(core: CorePack, cat: Cat, key: SortKey, descending: boolean): number[] {
  const { players } = core, rows = boardRows(core, cat);
  const column = {
    pp: null, global: players.global, country: players.country, acc: players.acc, level: players.level, last: players.last,
    scores: { c: players.countC, u: players.countU, r: players.countR }[cat], firsts: { c: players.firstsC, u: players.firstsU, r: players.firstsR }[cat],
  }[key];
  const values = Array.from(rows, (row, i): number | null => {
    if (!column) return rows.length - i;
    if (key === 'scores' || key === 'firsts') return column[row];
    return ((key === 'global' || key === 'country') && isInactiveOnOsu(players, row) ? 0 : column[row]) || null;
  });
  return Array.from(rows, (_, i) => i).sort((a, b) => {
    const [x, y] = [values[a], values[b]];
    return Number(x === null) - Number(y === null) || (x === null || y === null ? 0 : descending ? y - x : x - y) || a - b;
  });
}

/** A heading that sorts the board (rankings.mount.ts), best first: the biggest number, but the lowest rank. The board comes sorted by pp. */
const sortCol = (label: string, key: SortKey, cls = 'num col-opt'): Safe =>
  html`<th class="${cls}" scope="col" aria-sort="${key === 'pp' ? 'descending' : 'none'}"><button class="th-sort" type="button" data-sort="${key}">${label}</button></th>`;

function boardTable(ctx: Ctx, core: CorePack, state: State, shown: Uint8Array, label: string, upTo: number, cut: RegionCut | null): Safe {
  const { t } = ctx;
  const head = [rankCol(), col(t('Player')), sortCol('pp', 'pp', 'num'), ...(BOARD_CAT[state.slug] === 'r'
    ? [sortCol(t('Global'), 'global'), sortCol(t('Country'), 'country'), sortCol(t('Accuracy'), 'acc'), sortCol(t('Level'), 'level')]
    : [sortCol(t('Scores'), 'scores'), sortCol(t('#1s in PT'), 'firsts'), sortCol(t('Last played'), 'last')])];
  return dataTable(label, head, boardBody(ctx, core, state, shown, 0, upTo, cut), shown.includes(1) ? '' : 'hidden');
}

/** Signed in and on the board (or in the region it's cut down to): your place, how far the next player up is, and the way to your row. */
export function youLine(ctx: Ctx, core: CorePack, cat: Cat, cut: RegionCut | null): Safe | '' {
  const { t, th, fmt } = ctx;
  const { players } = core, board = boardRows(core, cat);
  const at = ctx.me === null ? null
    : standing(players, cut ? board.filter((_, i) => cut.place[i]) : board, { c: players.cv, u: players.ul, r: players.pp }[cat], ctx.me);
  if (!at) return '';
  const rank = html`<b>#${fmt.num(at.rank)}</b>`;
  const vars = at.other === null ? null : { rank, pp: fmt.num(at.pp), name: html`<a href="/player/${players.id[at.other]}">${players.name.at(at.other)}</a>` };
  return html`<p class="you-line">${!vars ? th('You’re {rank}.', { rank }) : at.rank > 1 ? th('You’re {rank}, {pp} pp behind {name}.', vars) : th('You’re {rank}, {pp} pp ahead of {name}.', vars)}
    <button class="link-button" type="button" data-jump>${t('Go to your row')}</button></p>`;
}

/** The checkbox for inactive players: its label, or '' on a Ranked board where nobody is inactive on osu!. */
function legendsLabel(ctx: Ctx, core: CorePack, cat: Cat): string {
  return cat !== 'r' ? ctx.t('Show inactive players') : hasInactiveOnOsu(core.players) ? ctx.t('Show players inactive on osu!') : '';
}

/** Which rows the state's filter leaves (inactive players always shown where there's no checkbox for them). */
export const shownRows = (ctx: Ctx, core: CorePack, state: State, cut: RegionCut | null = null): Uint8Array => {
  const cat = BOARD_CAT[state.slug];
  return visible(ctx, core, cat, state.q, state.legends || !legendsLabel(ctx, core, cat), cut);
};

/**
 * How many rows the first paint draws when the page is drawn in the browser: about a screen's worth, so the first frame
 * stays short (a whole board is 1,500 elements, ~50 ms of the browser's work on a desktop, four times that on a phone).
 * rankings.mount.ts adds the rest a frame at a time.
 */
export const FIRST_ROWS = 30;

/**
 * The whole page; `upTo` rows of the board (all, unless the browser adds the rest after the first paint). `regions`
 * are the players' regions when they're known: the filter by region, and the board cut down to the state's.
 */
export function render(ctx: Ctx, core: CorePack, state: State, upTo = Infinity, regions: Regions | null = null): Safe {
  const { t, fmt } = ctx;
  const cat = BOARD_CAT[state.slug];
  const names = labels(ctx);
  const players = core.players;
  const rows = boardRows(core, cat);
  const dump = core.info.dump.at(0);
  const intro = {
    converts: html`${t('osu!standard maps played in catch mode, weighted the way osu! does it.')} <a class="help-link" href="/glossary">${t('What’s pp?')}</a>`,
    loved: t('Loved, pending and graveyarded maps, with pp the bot works out from the current formula.'),
    ranked: html`${t('The official leaderboard, from each player’s osu! profile. Players inactive on osu! keep their last known pp.')}${dump
      ? html` <span class="faint">${t('Players and plays imported from the osu! data dump of {date}.', { date: dump.replaceAll('_', '-') })}</span>`
      : ''}`,
  }[state.slug];
  const footnote = {
    converts: t('Converts or specifics? Pick a side (and brace for the argument).'),
    loved: t('The higher the star rating, the better the #1. NF snipes aren’t real snipes.'),
    ranked: '',
  }[state.slug];
  const cut = regionCut(core, cat, state.region, regions);
  const shown = shownRows(ctx, core, state, cut);
  let shownCount = 0;
  for (const s of shown) shownCount += s;
  const note = filterNote(ctx, rows.length, shownCount, state.q, cut);
  const catLabel = { c: t('Converts'), u: t('Loved & Unranked'), r: t('Ranked') }[cat];

  return html`${head(ctx, state.slug, {
      title: title(ctx, state.slug, cut ? cut.code : ''), region: cut ? cut.code : '', how: html`<p>${intro}</p>`,
      // The checkbox for inactive players: on the Ranked board only when someone there is inactive on osu!.
      tools: boardTools(ctx, {
        total: rows.length, q: state.q, legends: state.legends, inactive: legendsLabel(ctx, core, cat),
        more: html`<span class="slot" id="region-slot">${boardRegionFilter(ctx, core, cat, state.region, regions)}</span>`,
      }),
    })}
    ${state.slug === 'ranked' ? html`<div class="under-tabs swipe">${rankedSwitch(ctx, null, null)}</div>` : ''}
    <div class="board-line"><p class="result-count" id="count">${note.note}</p><span class="slot" id="you-slot">${youLine(ctx, core, cat, cut)}</span></div>
    <div id="board">${rows.length ? boardTable(ctx, core, state, shown, names[state.slug].board, upTo, cut) : empty(t('Nobody is on the {board} leaderboard yet.', { board: catLabel }))}</div>
    <div id="board-empty">${note.empty}</div>
    <p class="mt-3 small"><a href="/players">${t('Browse all {n} players', { n: fmt.num(players.rows) })}</a></p>
    ${footnote ? html`<p class="mt-2 small faint">${footnote}</p>` : ''}
  `;
}
