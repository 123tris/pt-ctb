// The Maps page (/maps): every map with Portuguese plays, as osu!'s song select. The map picked fills the page with its
// art, with its figures, the way to play it and the Portuguese board on the left; the maps are the list on the right,
// searched, sorted and filtered by category and stars, from the search pack, with the #1s' names from the core pack.
// "Nobody yet" lists the ranked maps the community still has to clear, from completion.json.
//
// On a narrow screen the list is the page, and the map tapped opens in place.
//
// render() is pure: the page for the address's ?q=, ?cat=, ?stars= (or an old ?diff=), ?sort= and ?map= (or an old
// ?page=), with the first of the list, so the first paint is the page. The search is ui/map-search.ts; the browser half
// (the keys, the list turning, the map's board, which comes from its bucket) is maps.mount.ts.

import { html, raw, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import { S, M, CAT, STATUS, modString } from '../kernel/model.ts';
import { chipGroup, emptyFiltered, rankPlace, resultCount } from '../ui/page.ts';
import { coverUrl, previewButton, starColor, starsBadge } from '../ui/maps.ts';
import { figures, mapFigures, osuWays, wideArt } from '../ui/map-head.ts';
import { catChip, modsBadges, type Cat } from '../ui/scores.ts';
import { playerLinkId, playerName, ppCell, rowOf } from '../ui/players.ts';
import { parseStars, inStars, isAnyStars, starsLabel, starBar } from '../ui/star-range.ts';
import { findMaps, CAT_OF, type MapIndex, type MapQuery, type MapSort, type MapCat } from '../ui/map-search.ts';
import type { ToneFile } from '../ui/tone.ts';
import type { MapEntry } from './map.ts';
import type { Completion } from './completion.ts';

export interface Data {
  core: CorePack;
  /** The search pack's index (ui/map-search.ts mapIndex), made once per pack; null while it's still on its way. */
  index: MapIndex | null;
  /**
   * maps-top.json, for a first visit's first page: the default view's top rows ([id, set, artist, title, version, stars,
   * category, players, #1's id]) and how many maps there are. The search pack is about 850 KB brotli; this is 43 KB.
   */
  top?: TopMaps | null;
  /** completion.json, for "Nobody yet"; loaded when it's asked for. */
  goal?: Completion | null;
  /** The covers' colours, for the page's greys. */
  tones?: ToneFile | null;
}

export interface TopMaps {
  total: number;
  rows: [number, number, string, string, string, number, string, number, number | null][];
}

/** What the list shows: a category, every map (''), or the ranked maps nobody here has passed ('o'). */
export type Kind = MapCat | 'o';

export interface State extends Omit<MapQuery, 'cat'> {
  cat: Kind;
  /** The map picked in the address (?map=). */
  map: number | null;
  /** Where the list starts without one, from an old address's ?page=. */
  from: number;
}

/** A map of the list. */
export interface Song {
  id: number;
  set: number;
  artist: string;
  title: string;
  version: string;
  stars: number;
  cat: Cat;
  players: number;
  /** Who has the #1, where someone does. */
  top: number | null;
  mapper?: string;
}

/** A map of the list by reference: its row in the search pack (or in maps-top.json), or -1 - its row in `left`. */
export type Ref = number;

const SORTS: readonly MapSort[] = ['players', 'stars', 'easy', 'new'];
const KINDS: readonly Kind[] = ['', 'o', 'c', 'u', 'r'];
/** An old address's page of results. */
const OLD_PAGE = 50;
/** How many of the first maps render() draws: more than a tall screen holds. */
export const DRAWN = 14;
/** How many the list has on a narrow screen before "Show more". */
export const PHONE_ROWS = 40;
/** The board beside the list: as many places as fit under the map's figures. */
export const BOARD_ROWS = 7;

const sortLabels = (ctx: Ctx): Record<MapSort, string> =>
  ({ players: ctx.t('Most players'), stars: ctx.t('Most stars'), easy: ctx.t('Fewest stars'), new: ctx.t('Newest (by id)') });
const kindLabels = (ctx: Ctx): Record<Kind, string> =>
  ({ '': ctx.t('All|categories'), o: ctx.t('Nobody yet'), c: ctx.t('Converts'), u: ctx.t('Loved'), r: ctx.t('Ranked') });

/** Search, sort, filters and map from the address: anything unknown is the default. */
export function readState(query: Record<string, string | undefined>): State {
  const id = Number(query.map);
  return {
    q: query.q || '',
    cat: KINDS.find(k => k === query.cat) ?? '',
    // Old links filtered by difficulty name (?diff=platter); parseStars reads those as that name's star band.
    stars: parseStars(query),
    sort: SORTS.find(k => k === query.sort) ?? 'players',
    map: Number.isSafeInteger(id) && id > 0 ? id : null,
    from: Math.max(0, Math.floor(Number(query.page) || 1) - 1) * OLD_PAGE,
  };
}

/** The address shows the default view's first maps, which maps-top.json has without the search pack. */
export const isTopView = (state: State, top: TopMaps): boolean => !state.q.trim() && !state.cat && isAnyStars(state.stars)
  && state.sort === 'players' && (state.map === null ? state.from < top.rows.length : top.rows.some(r => r[0] === state.map));

/** The map a reference stands for. */
export function songOf({ index, top, goal }: Data, ref: Ref): Song {
  if (ref < 0) {
    const [id, set, version, stars] = goal!.left[-1 - ref];
    const [artist = '', title = ''] = goal!.sets[set] ?? [];
    return { id, set, artist, title, version, stars, cat: CAT.RANKED as Cat, players: 0, top: null };
  }
  if (!index) {
    const [id, set, artist, title, version, stars, cat, players, topId] = top!.rows[ref];
    return { id, set, artist, title, version, stars, cat: cat as Cat, players, top: topId };
  }
  const { sets, maps, tops } = index.pack;
  const set = maps.set[ref];
  return {
    id: maps.id[ref], set: sets.set[set], artist: sets.artist.at(set), title: sets.title.at(set), version: maps.version.at(ref),
    stars: index.stars[ref], cat: CAT_OF[maps.cat[ref]] as Cat, players: maps.players[ref], top: tops.id[maps.top[ref]], mapper: sets.mapper.at(set),
  };
}

/** The ranked maps nobody here has passed that match, in the sort's order ("Most players" is osu!'s most played). */
function findLeft(goal: Completion, { q, stars, sort }: State): Ref[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const by: Record<MapSort, (a: Completion['left'][number], b: Completion['left'][number]) => number> = {
    players: (a, b) => b[5] - a[5], stars: (a, b) => b[3] - a[3], easy: (a, b) => a[3] - b[3], new: (a, b) => b[0] - a[0],
  };
  const found: Ref[] = [];
  goal.left.forEach((r, i) => {
    if (!inStars(r[3], stars)) return;
    const text = words.length ? `${(goal.sets[r[1]] ?? []).join(' ')} ${r[2]} ${r[0]}`.toLowerCase() : '';
    if (words.every(w => text.includes(w))) found.push(-1 - i);
  });
  return found.sort((a, b) => by[sort](goal.left[-1 - a], goal.left[-1 - b]) || b - a);
}

/** The maps the search and filters leave, in the sort's order. */
export function findSongs(data: Data, state: State): Ref[] {
  if (state.cat === 'o') return data.goal ? findLeft(data.goal, state) : [];
  // Without the index yet, the default view's first maps from maps-top.json: the same maps, in the same order.
  if (!data.index) return data.top!.rows.map((_, i) => i);
  return findMaps(data.index, { ...state, cat: state.cat });
}

/** A set's difficulties that are in the list's data, easiest first. */
export function siblings(data: Data, ref: Ref): Ref[] {
  const id = data.index && ref >= 0 ? data.index.pack.maps.set[ref] : -1;
  const found = [ref];
  if (id >= 0) {
    const { set } = data.index!.pack.maps;
    // The pack has a set's maps side by side.
    for (let i = ref - 1; i >= 0 && set[i] === id; i--) found.push(i);
    for (let i = ref + 1; i < set.length && set[i] === id; i++) found.push(i);
  } else if (ref < 0) {
    const { left } = data.goal!, own = left[-1 - ref][1];
    left.forEach((r, i) => { if (r[1] === own && -1 - i !== ref) found.push(-1 - i); });
  }
  return found.sort((a, b) => songOf(data, a).stars - songOf(data, b).stars);
}

/** Where the list starts: at the address's map, or its old page. */
export function startAt(data: Data, list: readonly Ref[], state: State): number {
  if (state.map === null) return Math.max(0, Math.min(list.length - 1, state.from));
  return Math.max(0, list.findIndex(ref => songOf(data, ref).id === state.map));
}

/** "12 of 54,908 maps", or "54,908 maps" for every map. */
export function countText(ctx: Ctx, data: Data, list: readonly Ref[], state: State): string {
  if (state.cat === 'o') return resultCount(ctx, list.length, data.goal?.left.length ?? 0, 'map');
  return data.index ? resultCount(ctx, list.length, data.index.pack.maps.rows, 'map') : ctx.fmt.plural(data.top!.total, 'map');
}

/** What the search and filters are, for the empty state: “cookie” · Ranked · 4★+. */
function describe(ctx: Ctx, query: State): string {
  const q = query.q.trim();
  return [q && `“${q}”`, query.cat && kindLabels(ctx)[query.cat], !isAnyStars(query.stars) && starsLabel(ctx, query.stars)]
    .filter(Boolean).join(' · ');
}

/** What to say when nothing matches, with the way back. */
export function noMaps(ctx: Ctx, query: State): Safe {
  const filters = describe(ctx, query);
  return emptyFiltered(ctx, filters ? ctx.t('No maps match {filters}.', { filters }) : ctx.t('No maps match these filters.'));
}

const nameOf = (ctx: Ctx, song: Song): string => song.title || ctx.t('Map #{id}', { id: song.id });

/** One map of the list. `picked` also says how many have played it and who has the #1. */
export function songPanel(ctx: Ctx, data: Data, ref: Ref, picked: boolean): Safe {
  const { t, th, fmt } = ctx;
  const song = songOf(data, ref);
  const players = data.core.players;
  const said = !song.players ? t('Nobody here has passed it')
    : song.top !== null && rowOf(players, song.top) >= 0
      ? th('{players}, #1 {name}', { players: fmt.plural(song.players, 'player'), name: playerName(players, song.top) })
      : fmt.plural(song.players, 'player');
  return html`<li class="song${picked ? ' picked' : ''}" data-ref="${ref}" style="--star:${starColor(song.stars)}"><a href="/map/${song.id}"${picked ? raw(' aria-current="true"') : ''}>
    <span class="song-art">${song.set ? html`<img src="${coverUrl(song.set, 'card')}" alt="" loading="lazy" decoding="async" data-hide-broken>` : ''}</span>
    <span class="song-text"><b>${nameOf(ctx, song)}</b><span>★ ${fmt.num(song.stars, 2)} ${song.title ? song.version : t('No map details')}</span><span class="song-said">${said}</span></span>
  </a></li>`;
}

/** The places of the map's Portuguese board that fit beside the list, once its bucket is in; their room until then. */
function songBoard(ctx: Ctx, data: Data, song: Song, entry: MapEntry | null | undefined, rows: number): Safe {
  const { t, fmt } = ctx;
  if (entry === undefined ? !song.players : !entry?.s.length) {
    const ranked = entry ? entry.m?.[M.STATUS] === STATUS.RANKED : song.cat === CAT.RANKED;
    const goal = data.goal;
    return html`<div class="song-board"><h3>${ranked ? t('Nobody in Portugal has passed this map.') : t('No Portuguese player has a score on this map yet. Why not be the first?')}</h3>
      ${ranked && goal ? html`<p>${t('It’s one of the last {n} to clear.', { n: fmt.num(goal.total - goal.cleared) })}</p>` : ''}</div>`;
  }
  const byPp = song.cat === CAT.LOVED && !entry?.banned;
  const count = entry?.s.length ?? song.players;
  return html`<div class="song-board">
    <header><h3>${t('Portuguese leaderboard')}</h3><a href="/map/${song.id}">${count > rows ? t('All {n} players', { n: fmt.num(count) }) : t('Map page')}</a></header>
    <ol style="--rows:${Math.min(count, rows)}">${entry?.s.slice(0, rows).map(([id, ...s], i) => html`<li${id === ctx.me ? raw(' class="me"') : ''}>${rankPlace(i + 1)}${playerLinkId(ctx, data.core.players, id, 'sm')}<span>${modString(s[S.MODS]) === 'NM' ? '' : modsBadges(s[S.MODS])}</span><span class="song-acc">${fmt.acc(s[S.ACC])}</span><b>${byPp ? html`${ppCell(ctx, s[S.PP])} pp` : fmt.num(s[S.SCORE])}</b></li>`) ?? ''}</ol>
  </div>`;
}

/**
 * The map picked: its name on its art, its set's difficulties, its figures, the ways to play it and its board. `entry` is
 * its bucket's, undefined while that's on its way: everything the list knows is drawn at once, in the same places.
 */
export function songPane(ctx: Ctx, data: Data, ref: Ref, entry: MapEntry | null | undefined, rows = BOARD_ROWS): Safe {
  const { t, th } = ctx;
  const song = songOf(data, ref);
  const mapper = song.mapper || entry?.m?.[M.CREATOR];
  const diffs = siblings(data, ref);
  // Six of a big set, around this one: ← and → go on to the rest.
  const at = Math.max(0, Math.min(diffs.length - 6, diffs.indexOf(ref) - 3));
  const meta = entry?.m;
  const blank = [t('Length'), 'BPM', t('Combo'), 'CS', 'AR', 'HP'].map(label => [label, '–'] as const);
  return html`
    ${wideArt(song.set, 'song-wide')}
    <div class="map-kind">${catChip(ctx, song.cat)}${starsBadge(ctx, song.stars)}</div>
    <h2>${nameOf(ctx, song)}</h2>
    <p class="map-by">${song.title ? (mapper ? th('{map}, mapped by {mapper}', { map: html`<b>${song.artist}</b>`, mapper }) : html`<b>${song.artist}</b>`) : t('No map details')}</p>
    <div class="song-diffs" role="group" aria-label="${t('Difficulties')}">${diffs.slice(at, at + 6).map(d => {
      const v = songOf(data, d);
      return html`<button class="diff" type="button" data-diff="${d}" aria-pressed="${String(d === ref)}">${starsBadge(ctx, v.stars)}<span>${v.version || `#${v.id}`}</span></button>`;
    })}</div>
    ${figures(meta ? mapFigures(ctx, meta) : blank)}
    <div class="map-ways">${previewButton(ctx, song.set)}${osuWays(ctx, song.id)}<a class="btn" href="/calculator?map=${song.id}">${t('Calculate pp')}</a></div>
    ${songBoard(ctx, data, song, entry, rows)}`;
}

export function render(ctx: Ctx, data: Data, state: State): Safe {
  const { t, fmt } = ctx;
  const labels = sortLabels(ctx);
  const kinds = kindLabels(ctx);
  const list = findSongs(data, state);
  const at = startAt(data, list, state);
  const total = data.index ? data.index.pack.maps.rows : data.top?.total ?? 0;
  return html`<div class="songs" id="songs">
    <h1 class="sr-only">${t('Search maps')}</h1>
    <p class="sr-only">${t('{n} maps with Portuguese plays. Search by artist, title, difficulty or map id; every map has its own Portuguese leaderboard.', { n: fmt.num(total) })}</p>
    <div class="songs-art" id="art" aria-hidden="true"></div>
    <section class="songs-map" id="map" aria-label="${t('Map')}">${list.length ? songPane(ctx, data, list[at], undefined) : ''}</section>
    <section class="songs-side" aria-label="${t('Maps')}">
      <div class="songs-find">
        <div class="songs-line">
          <input class="input" type="search" id="q" placeholder="${t('Artist, title, difficulty or id…')}" value="${state.q}" aria-label="${t('Search maps')}" autocomplete="off">
          <select class="select" id="sort" aria-label="${t('Sort')}">${SORTS.map(k => html`<option value="${k}" ${k === state.sort ? raw('selected') : ''}>${labels[k]}</option>`)}</select>
        </div>
        <div class="songs-line">${starBar(ctx, state.stars)}<p class="result-count" id="count">${countText(ctx, data, list, state)}</p></div>
        <div class="songs-line"><div class="swipe" id="cats">${chipGroup(t('Category'), 'cat', KINDS.map(k => [k, kinds[k]]), state.cat)}</div><a class="songs-calc" href="/calculator">${t('pp calculator')}</a></div>
      </div>
      <div class="songs-list" id="list"><ol>${list.slice(at, at + DRAWN).map((ref, i) => songPanel(ctx, data, ref, i === 0))}</ol>${list.length ? '' : noMaps(ctx, state)}</div>
      <p class="songs-more"><button class="btn" type="button" id="more">${t('Show {n} more', { n: PHONE_ROWS })}</button></p>
    </section>
    <p class="songs-keys" aria-hidden="true"><span><kbd>↑ ↓</kbd>${t('choose')}</span><span><kbd>← →</kbd>${t('difficulty')}</span><span><kbd>Enter</kbd>${t('map page')}</span><span><kbd>F2</kbd>${t('random')}</span></p>
  </div>`;
}
