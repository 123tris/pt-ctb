// The ranking history's browser half (/history): the slider, the date field, the changes' buttons, Play and the chart
// all pick the day, which moves the ranking (only the rows that changed are drawn again), the picked player's place and
// the chart's line. The day, the player and what the chart shows are kept in the address.

import type { Ctx } from '../kernel/ctx.ts';
import { announce, scrollBehavior, writeQuery } from '../client/ui.ts';
import { setPressed } from '../client/dom.ts';
import { changeFrom, dateOf, dayOf, playFrom, within, type Kind } from '../ui/ranking-history.ts';
import { historyChart } from './history-chart.mount.ts';
import { dateText, dayText, dayTile, legend, playerStats, queryOf, rankingRows, share, type Data, type State } from './history.ts';

/** How long the day has to stay put before it goes in the address: browsers refuse a page that changes it too often. */
const SETTLED_MS = 300;

export function mount(root: HTMLElement, ctx: Ctx, data: Data, start: State): void {
  const { t } = ctx;
  const { tl } = data;
  const state = { ...start };
  const find = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const page = find('rh');
  const title = find('rh-title'), status = find('rh-status');
  const slider = find<HTMLInputElement>('rh-slider'), date = find<HTMLInputElement>('rh-date');
  const previous = find('rh-prev'), next = find('rh-next'), play = find('rh-play');
  const stats = find('rh-stats'), key = find('rh-legend');

  const address = location.pathname;
  const write = () => {
    // The visitor may have opened another page since, which this one's query has no place on.
    if (!page.isConnected || location.pathname !== address) return;
    const { query, defaults } = queryOf(data, state);
    writeQuery(query, defaults);
  };
  let settling = 0;
  const settle = () => {
    clearTimeout(settling);
    settling = window.setTimeout(write, SETTLED_MS);
  };

  const body = page.querySelector('.rh-table tbody')!;
  const drawn = rankingRows(ctx, data, state).map(String);
  // Each player's avatar is one element that moves with them: a new one would blink every time they change places.
  const avatars = new Map<string, Element>();
  body.querySelectorAll('img').forEach(img => avatars.set(img.getAttribute('src')!, img));
  const drawRows = () => rankingRows(ctx, data, state).map(String).forEach((row, i) => {
    if (row === drawn[i]) return;
    drawn[i] = row;
    const made = document.createElement('template');
    made.innerHTML = row;
    const img = made.content.querySelector('img');
    const src = img?.getAttribute('src') ?? '';
    if (img && avatars.has(src)) img.replaceWith(avatars.get(src)!);
    else if (img) avatars.set(src, img);
    body.children[i].replaceWith(made.content);
  });

  /** The page for the state's day. */
  const drawDay = () => {
    const { day } = state;
    const text = dayText(ctx, data, day);
    title.textContent = text.title;
    status.textContent = text.status;
    slider.value = String(day);
    slider.setAttribute('aria-valuetext', dateText(ctx, day));
    slider.parentElement!.style.setProperty('--hi', share(tl, day));
    if (date.value !== dateOf(day)) date.value = dateOf(day);
    previous.setAttribute('aria-disabled', String(day <= tl.first));
    next.setAttribute('aria-disabled', String(day >= tl.last));
    drawRows();
    stats.querySelector('.rh-then')!.outerHTML = String(dayTile(ctx, data, state));
    chart.mark();
  };

  // ---- Playing ----

  let frame = 0;
  const stop = () => {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    play.textContent = t('Play|start');
    settle();
  };
  const playOn = () => {
    let at = state.day >= tl.last ? tl.first : state.day;
    let before = performance.now();
    play.textContent = t('Pause');
    const tick = (now: number) => {
      if (!page.isConnected) return;
      // A frame that took long (the tab was in the background) doesn't skip ahead.
      at = playFrom(tl, at, Math.min(100, now - before) / 1000);
      before = now;
      state.day = Math.floor(at);
      drawDay();
      if (at >= tl.last) stop();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };

  /** Shows a day picked by anything but the slider, which says its own. */
  const go = (day: number) => {
    stop();
    state.day = within(tl, day);
    drawDay();
    settle();
    announce(`${title.textContent}. ${status.textContent}`);
  };

  const chart = historyChart(ctx, data, find('rh-plot'), state, go);
  drawDay();
  write();

  slider.addEventListener('input', () => {
    stop();
    state.day = Number(slider.value);
    drawDay();
    settle();
  });
  previous.addEventListener('click', () => go(changeFrom(tl, state.day, -1)));
  next.addEventListener('click', () => go(changeFrom(tl, state.day, 1)));
  play.addEventListener('click', () => { if (frame) go(state.day); else playOn(); });
  // A year being typed passes through dates like 0201-10-15: only a day the history has moves it, and the field goes
  // back to the day on the page once it's left.
  date.addEventListener('change', () => {
    const day = dayOf(date.value);
    if (day >= tl.first && day <= tl.last) go(day);
  });
  date.addEventListener('blur', () => { date.value = dateOf(state.day); });

  find<HTMLSelectElement>('rh-player').addEventListener('change', e => {
    state.player = Number((e.target as HTMLSelectElement).value);
    drawRows();
    stats.innerHTML = String(playerStats(ctx, data, state));
    key.innerHTML = String(legend(ctx, data, state));
    chart.draw();
    settle();
  });
  find('rh-kind').addEventListener('click', e => {
    const kind = (e.target as Element).closest<HTMLElement>('[data-chart]')?.dataset.chart as Kind | undefined;
    if (!kind) return;
    state.chart = kind;
    setPressed(root, 'chart', kind);
    key.innerHTML = String(legend(ctx, data, state));
    chart.draw();
    settle();
  });

  page.addEventListener('click', e => {
    const target = e.target as Element;
    // A date in "Who was #1" shows its ranking up here; opened in a new tab, it's the page's address for that day.
    const day = target.closest<HTMLElement>('a[data-day]')?.dataset.day;
    if (day && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) {
      e.preventDefault();
      go(Number(day));
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
      title.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }
    if (target.closest('#rh-all')) {
      const rest = page.querySelectorAll<HTMLElement>('.rh-tables tr[hidden]');
      rest.forEach(row => { row.hidden = false; });
      // The button goes with its job done: the focus moves on to what it showed.
      target.closest('p')!.remove();
      for (const row of rest) if (row.querySelector('a')) { row.querySelector('a')!.focus(); break; }
    }
  });
}
