// The Leaderboards' Star kings tab (/rankings/kings), as assets/js/pages/star-kings.js draws it: every star range's
// king, on catch maps and on converts, or one range's full board (?stars=6&src=converts). From records.json's kings,
// with players from the core pack. kings.mount.ts handles the range and source choices and the moves between views.

import { html, raw, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import { sharedRanks } from '../kernel/model.ts';
import { chipGroup, empty, dataTable, col, rankCol, rankPlace } from '../ui/page.ts';
import { avatarSrc, avatarUrl, nameClass, playerLinkId, rowOf, isInactive, statusTag } from '../ui/players.ts';
import { starsTag } from '../ui/maps.ts';
import { readTones, toneStyle, type ToneFile, type Tones } from '../ui/tone.ts';
import { head } from './rankings.ts';

export type Source = 'catch' | 'converts';

/** records.json `kings`: per source, each range's title holders, their #1s each, and (newer data) its full board. */
export type Kings = Record<Source, { stars: number; count: number; players: number[]; board?: [number, number][] }[]>;

export interface Data {
  core: CorePack;
  kings: Kings | null;
  /** The players' colours, for their bars. */
  tones?: ToneFile | null;
}

export interface State {
  /** One range's board (0–10), or null for every range's king. */
  stars: number | null;
  /** The range asked for in the address, even when the data has no boards to show it. */
  asked: number | null;
  source: Source;
}

const SOURCE_KEYS: Source[] = ['catch', 'converts'];
export const sourceNames = (ctx: Ctx): [Source, string][] => [['catch', ctx.t('Catch maps')], ['converts', ctx.t('Converts')]];
const mapsName = (ctx: Ctx, source: Source) => (source === 'catch' ? ctx.t('catch maps') : ctx.t('converts'));
export const starLabel = (ctx: Ctx, stars: number) => `${ctx.fmt.num(stars)}${stars === 10 ? '+' : ''}★`;
export const rangeText = (ctx: Ctx, stars: number) => (stars === 10 ? ctx.t('from {from}★ up', { from: ctx.fmt.num(10, 2) })
  : ctx.t('from {from}★ to below {to}★', { from: ctx.fmt.num(stars, 2), to: ctx.fmt.num(stars + 1, 2) }));
/** A range's board link; catch is the default source, so it stays out of the address (as writeQuery leaves it). */
export const boardHref = (stars: number | string, source: string) => `/rankings/kings?stars=${stars}${source === 'catch' ? '' : `&src=${source}`}`;

/** What a kings view shows, kept on its element so the next render can tell an in-page move from a new visit. */
export const viewKey = (stars: number | null, source: Source) => (stars === null ? 'all' : `${stars}:${source}`);

const hasBoards = (kings: Kings | null) => Boolean(kings && Object.values(kings).some(rows => rows.some(r => r.board)));

export function readState(kings: Kings | null, query: Record<string, string | undefined>): State {
  const asked = /^(?:[0-9]|10)$/.test(query.stars ?? '') ? Number(query.stars) : null;
  return { stars: hasBoards(kings) ? asked : null, asked, source: SOURCE_KEYS.includes(query.src as Source) ? query.src as Source : 'catch' };
}

/** The star badge of a range: "★ 6", "★ 10+", in the colour of its middle. */
const rangeTag = (ctx: Ctx, stars: number) => starsTag(stars === 10 ? 10 : stars + 0.5, `${ctx.fmt.num(stars)}${stars === 10 ? '+' : ''}`);

/** A king's picture, square, at the start of their bar. */
function face(ctx: Ctx, core: CorePack, id: number): Safe {
  const row = rowOf(core.players, id);
  return html`<img ${row < 0 ? html`src="${avatarUrl(id)}"` : avatarSrc(ctx, core.players, row, 54)} alt="" width="54" height="54" loading="lazy" decoding="async" data-hide-broken>`;
}

/** One title: who holds it, in their picture's colour, and how many #1s that takes, which opens the range's full board. */
function kingBar(ctx: Ctx, core: CorePack, tones: Tones, source: Source, { stars, count, players, board }: Kings[Source][number]): Safe {
  const { t, fmt } = ctx;
  const tie = players.length > 1;
  const many = html`<b>${fmt.num(count)}</b> ${tie ? t('#1s each') : t('#1s')}`;
  return html`<div class="king-bar ${tie ? 'tie' : ''} ${ctx.me !== null && players.includes(ctx.me) ? 'me' : ''}"${toneStyle(tones(players[0]))}>
    <span class="king-faces">${players.slice(0, 2).map(id => face(ctx, core, id))}</span>
    <span class="king-names"><span class="sr-only king-title">${t('King of {stars}', { stars: starLabel(ctx, stars) })}${tie ? ` (${t('Shared title')})` : ''}: </span>${players.map(id => {
      const row = rowOf(core.players, id);
      return html`<a href="/player/${id}">${row < 0 ? `#${id}` : html`<span class="${nameClass(ctx, core.players, row)}">${core.players.name.at(row)}</span>`}</a>`;
    })}</span>
    ${board ? html`<a class="king-count" href="${boardHref(stars, source)}" title="${t('Full board')}">${many}<span class="sr-only">, ${t('Full board')} ${t('of {stars} {maps}', { stars: starLabel(ctx, stars), maps: mapsName(ctx, source) })}</span></a>`
      : html`<span class="king-count">${many}</span>`}
  </div>`;
}

/** Every range's king, a row a range: on catch maps at the left, on converts at the right. Joint kings share a bar. */
function kingsBoards(ctx: Ctx, core: CorePack, kings: Kings | null, tones: Tones): Safe {
  const { t } = ctx;
  if (!kings) return empty(t('The star kings arrive with the next data update.'));
  const ranges = [...new Set(SOURCE_KEYS.flatMap(source => kings[source].map(r => r.stars)))].sort((a, b) => a - b);
  return html`<div class="king-rows">
    <div class="king-row king-head"><span></span>${sourceNames(ctx).map(([, name]) => html`<h2>${name}</h2>`)}</div>
    ${ranges.map(stars => html`<div class="king-row"><span class="king-range">${rangeTag(ctx, stars)}</span>${SOURCE_KEYS.map(source => {
      const held = kings[source].find(r => r.stars === stars);
      return held ? kingBar(ctx, core, tones, source, held) : html`<span class="king-none">${t('Nobody yet')}</span>`;
    })}</div>`)}
  </div>`;
}

/** One range's board as listed: everyone with a #1 there, most first. */
export const boardOf = (kings: Kings, stars: number, source: Source) => kings[source].find(r => r.stars === stars)?.board ?? [];

/** One range's full board, with tied counts sharing a rank. */
export function boardTable(ctx: Ctx, core: CorePack, kings: Kings, stars: number, source: Source): Safe {
  const { t, fmt } = ctx;
  const board = boardOf(kings, stars, source);
  if (!board.length) return empty(t('Nobody in PT holds a #1 on {maps} {range} yet.', { maps: mapsName(ctx, source), range: rangeText(ctx, stars) }));
  const ranks = sharedRanks(board.map(([, n]) => n));
  const label = t('{stars} {maps}: #1s in PT', { stars: starLabel(ctx, stars), maps: mapsName(ctx, source) });
  return dataTable(label, [rankCol(), col(t('Player')), col(t('#1s in PT'), 'num')], board.map(([id, n], i) => {
    const row = rowOf(core.players, id);
    const label = row < 0 ? '' : statusTag(ctx, core.players, row);
    const cls = [id === ctx.me ? 'me' : '', row >= 0 && isInactive(ctx, core.players, row) ? 'inactive' : ''].filter(Boolean).join(' ');
    return html`<tr${cls ? html` class="${cls}"` : ''}>
        <td class="rank">${rankPlace(ranks[i])}</td>
        <td class="cell-player">${playerLinkId(ctx, core.players, id)}${label ? html` ${label}` : ''}</td>
        <td class="num king-count">${fmt.num(n)}</td>
      </tr>`;
  }));
}

/** The count line over a range's board. */
export function boardCount(ctx: Ctx, kings: Kings, stars: number, source: Source): string {
  const board = boardOf(kings, stars, source);
  return board.length
    ? ctx.t('{players} with a #1 on {maps} {range}', { players: ctx.fmt.plural(board.length, 'player'), maps: mapsName(ctx, source), range: rangeText(ctx, stars) })
    : '';
}

/** The tab's title: one range's board names it. */
export const title = (ctx: Ctx, state: State) => (state.stars === null ? ctx.t('Star kings leaderboard')
  : ctx.t('{stars} {maps} · Star kings', { stars: starLabel(ctx, state.stars), maps: mapsName(ctx, state.source) }));

export function render(ctx: Ctx, { core, kings, tones }: Data, state: State): Safe {
  const { t } = ctx;
  if (state.stars === null || !kings) {
    return html`${head(ctx, 'kings', { title: title(ctx, state), how: html`<p>${t('The players holding the most #1s in PT in each star range.')}</p>
        <p>${t('Ranges use nomod catch stars: 6★ means 6.00★ to below 7.00★; 10+★ includes everything from 10.00★ up. Ranked, loved and unranked maps count. Tied totals share the title.')}</p>` })}
      ${state.asked !== null ? html`<p class="muted small">${t('The full board for each star range arrives with the next data update.')}</p>` : ''}
      <div data-kings="all">${kingsBoards(ctx, core, kings, readTones(tones))}</div>`;
  }
  // The ranges with a board in either source (and the one asked for), so switching source keeps the range.
  const ranges = [...new Set([...Object.values(kings).flatMap(rows => rows.map(r => r.stars)), state.stars])].sort((a, b) => a - b);
  return html`${head(ctx, 'kings', { title: title(ctx, state), how: html`<p>${t('Everyone holding a #1 in PT in one star range, most first. Ties share a rank.')}</p>` })}
    <div class="toolbar swipe kings-toolbar" data-kings="${viewKey(state.stars, state.source)}">
      <select class="select" id="kings-stars" aria-label="${t('Star range')}">${ranges.map(s => html`<option value="${s}" ${s === state.stars ? raw('selected') : ''}>${starLabel(ctx, s)}</option>`)}</select>
      ${chipGroup(t('Maps'), 'src', sourceNames(ctx), state.source)}
    </div>
    <p class="result-count" id="kings-count">${boardCount(ctx, kings, state.stars, state.source)}</p>
    <div id="kings-board">${boardTable(ctx, core, kings, state.stars, state.source)}</div>
    <p class="mt-3 small"><a href="/rankings/kings">${t('All star kings')}</a></p>`;
}
