// The star bar's events (ui/star-range.ts starBar() draws it): a press picks one star's maps, a drag a run of them, and
// pressing the only one lit gives every map back.

import type { Ctx } from '../kernel/ctx.ts';
import { ANY_STARS, BAR_STEPS, barRange, barShows, barWords, type StarRange } from '../ui/star-range.ts';

export interface StarBar {
  /** Sets the bar from outside (e.g. "Clear filters"), without calling onChange. */
  set(range: StarRange): void;
}

export function bindStarBar(root: ParentNode, ctx: Ctx, initial: StarRange, onChange: (range: StarRange) => void): StarBar {
  const bar = root.querySelector<HTMLElement>('#stars')!, out = root.querySelector<HTMLElement>('#stars-out')!;
  let stars = initial, from = -1;
  const draw = () => {
    bar.querySelectorAll<HTMLElement>('[data-star]').forEach(b => b.setAttribute('aria-pressed', String(barShows(stars, Number(b.dataset.star)))));
    out.textContent = barWords(ctx, stars);
  };
  const change = (range: StarRange) => {
    if (range[0] === stars[0] && range[1] === stars[1]) return;
    stars = range;
    draw();
    onChange(stars);
  };
  /** One star's maps, or every map when it's the only one lit. */
  const only = (i: number): boolean => {
    const one = barRange(i, i), again = stars[0] === one[0] && stars[1] === one[1];
    change(again ? ANY_STARS : one);
    return !again;
  };
  /** The star under the pointer, wherever it has gone: the bar follows it past its ends. */
  const at = (e: PointerEvent) => {
    const { left, width } = bar.getBoundingClientRect();
    return Math.max(0, Math.min(BAR_STEPS - 1, Math.floor((e.clientX - left) / width * BAR_STEPS)));
  };
  bar.addEventListener('pointerdown', e => {
    if (e.button) return;
    const i = at(e);
    if (!only(i)) return;
    from = i;
    bar.setPointerCapture(e.pointerId);
  });
  bar.addEventListener('pointermove', e => {
    if (from < 0) return;
    const i = at(e);
    change(barRange(Math.min(from, i), Math.max(from, i)));
  });
  const end = () => { from = -1; };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
  // The keyboard's press (a pointer's has been handled as it went down).
  bar.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-star]');
    if (b && e.detail === 0) only(Number(b.dataset.star));
  });
  return { set: range => { stars = range; draw(); } };
}
