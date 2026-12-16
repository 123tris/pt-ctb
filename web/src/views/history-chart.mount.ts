// The ranking history's chart in the browser (/history): drawn at its box's width (ui/ranking-chart.ts), again for
// another width, player or kind, with two lines over it: the chosen day's, and the one being read under the mouse, a
// finger or the arrow keys, whose bubble lists that day's ranking. A click, or Enter, makes that the chosen day.

import type { Ctx } from '../kernel/ctx.ts';
import { announce } from '../client/ui.ts';
import { dayMark, plotOf, rankingChart, type Plot } from '../ui/ranking-chart.ts';
import { chartValue, linesOf, rankingOn, within, type Kind, type Line } from '../ui/ranking-history.ts';
import { chartLabel, chartSentence, chartTip, type Data, type State } from './history.ts';

/** How many days an arrow key moves the line being read, and Page Up or Page Down. */
const STEPS: Readonly<Record<string, number>> = { ArrowLeft: -30, ArrowRight: 30, PageDown: -365, PageUp: 365, Home: -Infinity, End: Infinity };

export interface HistoryChart {
  /** Draws it again, for the state's player and kind. */
  draw(): void;
  /** Moves the chosen day's line to the state's day. */
  mark(): void;
}

/** The chart in `box`, following `state` (the page's own, which changes); `pick` chooses a day. */
export function historyChart(ctx: Ctx, data: Data, box: HTMLElement, state: Readonly<State>, pick: (day: number) => void): HistoryChart {
  const { tl } = data;
  let plot: Plot | null = null;
  /** The day being read, while one is. */
  let reading: number | null = null;

  const picture = document.createElement('div');
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  tip.style.top = '4px';
  box.append(picture, tip);

  const lines = new Map<Kind, Map<number, Line>>();
  const linesNow = () => {
    let all = lines.get(state.chart);
    if (!all) lines.set(state.chart, all = linesOf(tl, state.chart));
    return all;
  };

  /** Puts a line at `day` in one of the chart's two groups, with a dot where the picked player's own line is. */
  const line = (group: string, day: number, cls: string) => {
    const { rows } = rankingOn(tl, day);
    const i = rows.findIndex(([id]) => id === state.player);
    box.querySelector(`.${group}`)!.innerHTML = dayMark(plot!, day, i < 0 ? null : chartValue(rows[i], i + 1, state.chart), cls);
  };
  const mark = () => { if (plot) line('rh-mark', state.day, 'rh-chosen'); };
  const hide = () => {
    if (reading === null) return;
    reading = null;
    tip.hidden = true;
    box.querySelector('.chart-hover')!.innerHTML = '';
  };
  const read = (day: number) => {
    if (!plot) return;
    reading = within(tl, day);
    line('chart-hover', reading, 'chart-guide');
    tip.innerHTML = String(chartTip(ctx, data, reading, state.player));
    tip.hidden = false;
    // Beside the line: on its right, or on its left where there's no room.
    const x = plot.x(reading);
    tip.style.left = `${Math.max(0, x + 12 + tip.offsetWidth > plot.width ? x - 12 - tip.offsetWidth : x + 12)}px`;
  };

  const draw = () => {
    const width = box.clientWidth;
    if (!width) return;
    hide();
    plot = plotOf(tl, state.chart, width);
    picture.innerHTML = String(rankingChart(ctx, tl, linesNow(), plot, state.player, chartLabel(ctx, data, state)));
    mark();
  };

  const dayUnder = (e: MouseEvent) => plot!.dayAt(e.clientX - box.getBoundingClientRect().left);
  picture.addEventListener('pointermove', e => read(dayUnder(e)));
  picture.addEventListener('pointerdown', e => read(dayUnder(e)));
  picture.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
  picture.addEventListener('focusout', hide);
  picture.addEventListener('click', e => pick(dayUnder(e)));
  picture.addEventListener('keydown', e => {
    const from = reading ?? state.day;
    if (e.key === 'Escape') return hide();
    if (e.key === 'Enter' || e.key === ' ') pick(from);
    else if (Object.hasOwn(STEPS, e.key)) {
      read(from + STEPS[e.key]);
      announce(chartSentence(ctx, data, reading!, state.player));
    } else return;
    e.preventDefault();
  });

  // It also fires once the page is gone (the box then has no size), which is when to stop.
  const resized = new ResizeObserver(() => {
    if (!box.isConnected) resized.disconnect();
    else if (box.clientWidth !== plot?.width) draw();
  });
  resized.observe(box);
  draw();
  return { draw, mark };
}
