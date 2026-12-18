// The ranking history's chart (/history): the pp, or the position, of everyone who has been in the top 10, with one
// player picked out. It's drawn at the width it's shown in: charts.ts scales one drawing to fit, which would leave
// all those years of days unreadable on a phone. So the page comes without it, and views/history-chart.mount.ts draws
// it once it's there (and again for another width, player or kind), with the chosen day's line and the hover on the same
// plot.

import { html, raw, escape, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { dateOf, dayOf, inactiveSpans, isRange, within, type Kind, type Line, type Timeline } from './ranking-history.ts';

/** The chart's size in CSS pixels, and where a day and a value are in it. */
export interface Plot {
  kind: Kind;
  width: number;
  height: number;
  x(day: number): number;
  y(value: number): number;
  /** The day at a distance from the chart's left edge, kept within the history. */
  dayAt(x: number): number;
}

const PAD = { l: 48, r: 10, t: 10, b: 26 };
/** Under this width (a phone) the chart is lower, and names every other year and every other pp line. */
const NARROW = 600;
const PP_STEP = 2500;

/** The highest pp in the history, rounded up to the line above it. */
const ceilings = new WeakMap<Timeline, number>();
function ceiling(tl: Timeline): number {
  let top = ceilings.get(tl);
  if (!top) {
    top = 0;
    for (const [, , rows] of tl.history.frames) for (const [, pp] of rows) top = Math.max(top, isRange(pp) ? pp[1] ?? 0 : pp);
    ceilings.set(tl, top = Math.ceil(top / PP_STEP) * PP_STEP);
  }
  return top;
}

export function plotOf(tl: Timeline, kind: Kind, width: number): Plot {
  const height = width < NARROW ? 280 : 360;
  const [w, h] = [width - PAD.l - PAD.r, height - PAD.t - PAD.b];
  const days = tl.last - tl.first;
  const top = ceiling(tl);
  return {
    kind,
    width,
    height,
    x: day => PAD.l + ((day - tl.first) / days) * w,
    // By position, ten rows with #1 on top; by pp, from 0 up.
    y: value => PAD.t + (kind === 'position' ? (value - 0.5) / 10 : 1 - value / top) * h,
    dayAt: x => within(tl, Math.round(tl.first + ((x - PAD.l) / w) * days)),
  };
}

const at = (n: number) => n.toFixed(1);

/** A line's read (or estimated) stretches as a path, without the points less than half a pixel from the one before. */
function path(line: Line | undefined, plot: Plot, estimated: boolean): string {
  let d = '';
  for (const stretch of line?.stretches ?? []) {
    if (stretch.estimated !== estimated) continue;
    const end = stretch.points.length - 1;
    let drawnX = 0, drawnY = 0;
    stretch.points.forEach(([day, value], i) => {
      const x = plot.x(day), y = plot.y(value);
      if (i && i < end && x - drawnX < 0.5 && Math.abs(y - drawnY) < 0.5) return;
      d += `${i ? 'L' : 'M'}${at(x)} ${at(y)}`;
      [drawnX, drawnY] = [x, y];
    });
  }
  return d;
}

const dots = (line: Line | undefined, plot: Plot, r: number) => (line?.dots ?? []).map(p =>
  `<circle class="rh-dot${p.estimated ? ' rh-dot-est' : ''}" cx="${at(plot.x(p.day))}" cy="${at(plot.y(p.value))}" r="${r}"/>`).join('');

/** The ranges around a line as closed shapes. One day's alone is a bar: the shape has an outline too (site.css). */
const bands = (line: Line | undefined, plot: Plot) => (line?.bands ?? []).map(band => {
  const edge = (end: 1 | 2) => band.map(p => `${at(plot.x(p[0]))} ${at(plot.y(p[end]))}`);
  return `M${[...edge(2), ...edge(1).reverse()].join('L')}Z`;
}).join('');

/** Half the width of a year's name. */
const YEAR_HALF = 16;

/** The grid: a line per 2,500 pp or per position, each year's name, and the days osu! recalculated everyone's pp. */
function grid(ctx: Ctx, tl: Timeline, plot: Plot): string {
  const { fmt } = ctx;
  const narrow = plot.width < NARROW;
  const right = plot.width - PAD.r, bottom = plot.height - PAD.b;
  const line = (value: number, label: string) => `<line class="grid-line" x1="${PAD.l}" x2="${right}" y1="${at(plot.y(value))}" y2="${at(plot.y(value))}"/>`
    + `<text x="${PAD.l - 8}" y="${at(plot.y(value) + 4)}" text-anchor="end">${escape(label)}</text>`;
  let out = '';
  if (plot.kind === 'pp') for (let pp = 0; pp <= ceiling(tl); pp += narrow ? 2 * PP_STEP : PP_STEP) out += line(pp, fmt.num(pp));
  else for (let position = 1; position <= 10; position++) out += line(position, `#${position}`);

  // Counted from the last year back, so the latest has its name whichever are left out. One just begun is at the right
  // edge, where its name is kept inside the chart.
  for (let year = Number(dateOf(tl.last).slice(0, 4)); dayOf(`${year}-01-01`) >= tl.first; year -= narrow ? 2 : 1)
    out += `<text x="${at(Math.min(plot.x(dayOf(`${year}-01-01`)), plot.width - YEAR_HALF))}" y="${plot.height - 8}" text-anchor="middle">${year}</text>`;
  if (plot.kind === 'pp') {
    for (const day of tl.history.recalc) out += `<line class="rh-recalc" x1="${at(plot.x(dayOf(day)))}" x2="${at(plot.x(dayOf(day)))}" y1="${PAD.t}" y2="${bottom}"/>`;
  }
  return out;
}

/**
 * The time the picked player was in the top 10 but inactive (ranking-history.ts inactiveSpans), shaded from top to
 * bottom: from the first of those days to the end of the last, and at least a pixel wide.
 */
function inactive(tl: Timeline, plot: Plot, player: number): string {
  const height = plot.height - PAD.t - PAD.b;
  return inactiveSpans(tl, player).map(([from, to]) => {
    const x = plot.x(from);
    return `<rect x="${at(x)}" y="${PAD.t}" width="${at(Math.max(1, plot.x(to + 1) - x))}" height="${at(height)}"/>`;
  }).join('');
}

/**
 * The chart: everyone's line muted, the picked player's over them in the accent, what's estimated dashed, and a band
 * over the range their pp was in where that's all that's known. Behind them, shading where the picked player hardly
 * played. `label` is its text alternative. The last two groups are the chosen day's line and the hover's, which
 * views/history-chart.mount.ts moves.
 */
export function rankingChart(ctx: Ctx, tl: Timeline, lines: ReadonlyMap<number, Line>, plot: Plot, player: number, label: string): Safe {
  const others = [...lines].filter(([id]) => id !== player).map(([, line]) => line);
  const mine = lines.get(player);
  const all = (estimated: boolean) => others.map(line => path(line, plot, estimated)).join('');
  // A wide line in the page's colour under the picked one keeps it apart from the lines it crosses.
  return html`<svg class="chart rh-chart" viewBox="0 0 ${plot.width} ${plot.height}" role="img" tabindex="0" aria-label="${label}">${raw(
    `<g class="rh-idle">${inactive(tl, plot, player)}</g>${grid(ctx, tl, plot)}
    <g class="rh-others"><path class="line line-dashed" d="${all(true)}"/><path class="line" d="${all(false)}"/>${others.map(line => dots(line, plot, 2.5)).join('')}</g>
    <path class="rh-band" d="${bands(mine, plot)}"/>
    <g class="rh-edge"><path class="line" d="${path(mine, plot, true)}"/><path class="line" d="${path(mine, plot, false)}"/></g>
    <g class="rh-picked"><path class="line line-dashed" d="${path(mine, plot, true)}"/><path class="line" d="${path(mine, plot, false)}"/>${dots(mine, plot, 4)}</g>
    <g class="rh-mark"></g><g class="chart-hover"></g>`)}</svg>`;
}

/** A line down the chart at a day, with a dot where the picked player is then (`value` null: nowhere on the chart). */
export function dayMark(plot: Plot, day: number, value: number | null, cls: string): string {
  const x = at(plot.x(day));
  return `<line class="${cls}" x1="${x}" x2="${x}" y1="${PAD.t}" y2="${plot.height - PAD.b}"/>`
    + (value === null ? '' : `<circle class="rh-here" cx="${x}" cy="${at(plot.y(value))}" r="4"/>`);
}
