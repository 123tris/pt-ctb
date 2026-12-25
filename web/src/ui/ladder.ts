// The Dan course's 19 glyphs (0 to 10, then Aleph to Shin) as the site's own mark, as assets/js/core/ladder.js draws
// them: the home page's ladder and a profile's "jersey number". A player's passes are the core pack's `dan` column, bit
// i for stage i.

import { html, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { DAN_STAGES } from '../kernel/model.ts';
import { avatarSrc, type Players } from './players.ts';
import { danName } from './events.ts';
import { coverUrl } from './maps.ts';

/** The highest stage a player has passed, or -1. */
export const highestDan = (players: Players, row: number): number => 31 - Math.clz32(players.dan[row]);

/** How many stages a player has passed. */
export function danPasses(players: Players, row: number): number {
  let n = 0;
  for (let mask = players.dan[row]; mask; mask &= mask - 1) n++;
  return n;
}

/**
 * The Dan packs' pictures: each is four portraits side by side, and two stages share one, so the picture runs on from
 * stage to stage. By set: its first stage, and where each portrait is across the picture (percent), clear of the number
 * drawn on it.
 */
const DAN_PACKS: readonly [set: number, first: number, portraits: readonly (readonly [number, number])[]][] = [
  [783099, 0, [[3, 15.5], [30, 42.5], [84, 96.5], [84, 96.5]]],
  [885149, 6, [[3, 15.5], [31, 43.5], [57, 69.5], [85, 97.5]]],
  [884597, 13, [[4, 16.5], [30, 42.5], [57.5, 70], [84, 96.5]]],
];

/**
 * A stage's half of its portrait as a background: the picture (whole, or its wide middle in two lighter sizes, for places
 * that show less of it), how wide to draw it (percent) and where it starts.
 */
export function danArt(stage: number): { url: string; wide: string; small: string; size: number; x: number } {
  const [set, first, portraits] = DAN_PACKS.findLast(pack => stage >= pack[1])!;
  const k = stage - first, [from, to] = portraits[Math.floor(k / 2) % 4], width = (to - from) / 2;
  return { url: coverUrl(set, 'fullsize'), wide: coverUrl(set, 'cover@2x'), small: coverUrl(set, 'cover'), size: 10000 / width, x: (from + (k % 2) * width) / (100 - width) * 100 };
}

/** A profile's highest Dan as a big numeral, a window onto that Dan pack's own art; nothing for players with no pass. */
export function jersey(ctx: Ctx, players: Players, row: number): Safe | '' {
  const i = highestDan(players, row);
  if (i < 0) return '';
  const art = danArt(i);
  return html`<a class="jersey${i > 10 ? ' jersey-he' : ''}" href="/challenges/dan?stage=${i}" title="${ctx.t('Highest Dan passed: {dan}', { dan: danName(ctx, i) })}">
    <span class="jersey-glyph" aria-hidden="true" style="background-image:url('${art.wide}');background-size:${(art.size / 2.2).toFixed(0)}% auto;background-position:${art.x.toFixed(1)}% 22%">${DAN_STAGES[i].glyph}</span>
    <span class="jersey-label">${danName(ctx, i)}</span>
  </a>`;
}

/** Who stands on each stage: the players whose highest it is (rows of the pack), most Dan points first. */
export function standing(players: Players): Map<number, number[]> {
  const on = new Map<number, number[]>();
  for (let row = 0; row < players.rows; row++) {
    const top = highestDan(players, row);
    if (top >= 0) on.set(top, [...(on.get(top) ?? []), row]);
  }
  for (const rows of on.values()) rows.sort((a, b) => players.danScore[b] - players.danScore[a]);
  return on;
}

/**
 * The Dan course as a staircase: a step a stage, each a piece of its pack's art, with everyone standing on the highest
 * they've passed. A step nobody has reached is dark, its letter gold. On the Dan page a step is a button that opens its
 * stage (`picked` is the open one) and the faces are links; `mini` is Home's, a picture of it all inside one link, with
 * the step `mine` marked.
 */
export function stairs(ctx: Ctx, players: Players, counts: readonly number[], { picked = -1, mini = false, mine = -1 } = {}): Safe {
  const { fmt } = ctx;
  const on = standing(players);
  return html`<ol class="stairs${mini ? ' mini' : ''}">${DAN_STAGES.map(({ index: i, glyph }) => {
    const here = on.get(i) ?? [], art = danArt(i);
    const step = html`<span class="stair-art" style="${mini ? html`--art:url('${art.small}')` : html`--art:url('${art.url}');--art-wide:url('${art.wide}')`};--w:${art.size.toFixed(1)}%;--x:${art.x.toFixed(2)}%"></span><span class="stair-glyph">${glyph}</span>`;
    const face = (row: number) => {
      const name = players.name.at(row), px = mini ? 22 : 44;
      const img = html`<img ${avatarSrc(ctx, players, row, px)} alt="${mini ? '' : name}" title="${name}" width="${px}" height="${px}" loading="lazy" decoding="async" data-hide-broken>`;
      return mini ? img : html`<a href="/player/${players.id[row]}">${img}</a>`;
    };
    const passed = !mini ? '' : html` title="${danName(ctx, i)}: ${counts[i] ? ctx.t('passed by {players}', { players: fmt.plural(counts[i], 'player') }) : ctx.t('nobody yet')}${i === mine ? ` ${ctx.t('(your highest)')}` : ''}"`;
    return html`<li${i === mine ? html` class="mine"` : ''}${passed} style="--i:${i}">${here.length ? html`<div class="stair-crowd${here.length < 4 ? ' few' : ''}">${here.map(face)}</div>` : ''}${mini
      ? html`<span class="stair${counts[i] ? '' : ' unreached'}">${step}</span>`
      : html`<button class="stair${counts[i] ? '' : ' unreached'}" type="button" data-stage="${i}" aria-pressed="${String(i === picked)}" aria-label="${danName(ctx, i)}, ${fmt.plural(counts[i], 'pass', 'passes')}">${step}</button>`}</li>`;
  })}</ol>`;
}

/** How many players have passed each stage, by stage index. */
export function passCounts(players: Players): number[] {
  const counts = DAN_STAGES.map(() => 0);
  for (let row = 0; row < players.rows; row++) {
    for (let mask = players.dan[row], i = 0; mask; mask >>>= 1, i++) if (mask & 1) counts[i]++;
  }
  return counts;
}

/** The index of the highest stage anyone has passed, or -1. */
export const topStage = (counts: readonly number[]): number => counts.findLastIndex(n => n > 0);

/**
 * Home's staircase, one link to the Dan course. `mine` is the highest stage of whoever is signed in (-1 for nobody),
 * whose step gets a mark.
 */
export function ladderBand(ctx: Ctx, players: Players, counts: readonly number[], { mine = -1 } = {}): Safe {
  const { t, fmt } = ctx;
  const top = topStage(counts);
  const passed = counts.filter(Boolean).length;
  const vars = { passed: fmt.num(passed), total: fmt.num(DAN_STAGES.length), dan: top >= 0 ? danName(ctx, top) : '' };
  const label = top >= 0 ? t('The Dan course: {passed} of {total} stages passed in Portugal, the highest being the {dan}', vars)
    : t('The Dan course: {passed} of {total} stages passed in Portugal', vars);
  return html`<a class="ladder" href="/challenges/dan" aria-label="${label}">${stairs(ctx, players, counts, { mini: true, mine })}</a>`;
}
