// The wall: every ranked osu!catch map as one tile, in bands by the year it was ranked. A map somebody in Portugal has
// passed is a glazed tile; one nobody has is a bare gap, and each gap is that map: point at it for its name, click it
// to open it. A band fills top to bottom, left to right, so its bare corner is what's left of that year.
//
// Drawn on a canvas from completion.json, on the home page's panel and the Completion tab's. Its colours are the
// theme's (--wall-on, --wall-on-2, --wall-off, read where it sits), so it draws again when the theme changes, and when
// its width does. It always fills its height (--wall-h in site.css): the tiles stretch a little to end on the last
// pixel, so the space kept for it before it's drawn is the space it takes.

import type { Ctx } from '../kernel/ctx.ts';
import type { Completion, LeftRow } from '../views/completion.ts';
import { go, reducedMotion } from './ui.ts';

export interface WallOptions {
  /** Called with a year when its band or its label is picked (and null when the year showing is picked again). */
  onYear?: ((year: number | null) => void) | null;
  /** The year listed now: its label is pressed. */
  chosen?: number | null;
  /** Whether it glazes in, left to right, the first time it's drawn. */
  animate?: boolean;
}

interface Band {
  /** The year ranked; null for the maps with no date. */
  year: number | null;
  /** The first year of several early ones folded into one band. */
  from?: number;
  total: number;
  cleared: number;
  gaps: LeftRow[];
  col: number;
  cols: number;
}

const yearOf = (day: number | null | undefined) => (day == null ? null : new Date(day * 86400000).getUTCFullYear());

let tip: HTMLElement | null = null;
/** The one floating label that follows the pointer over a wall. */
function tipBox(): HTMLElement {
  if (!tip?.isConnected) {
    tip = document.createElement('div');
    tip.className = 'wall-tip';
    tip.hidden = true;
    document.body.append(tip);
  }
  return tip;
}

/**
 * Draws the wall into `host` (a .wall element) and keeps it drawn: again when the host's width or the theme changes,
 * until the host leaves the page. Returns `set(opts)`, which draws it again with other options (the year chosen).
 */
export function wall(host: HTMLElement, ctx: Ctx, goal: Completion, options: WallOptions = {}): { set(next: WallOptions): void } {
  let opts = options;
  let width = 0;
  const draw = (animate: boolean) => { width = Math.floor(host.clientWidth); paint(host, ctx, goal, { ...opts, animate }); };
  draw(opts.animate ?? true);
  const resized = new ResizeObserver(() => {
    if (!host.isConnected) return stop();
    if (Math.floor(host.clientWidth) !== width) draw(false);
  });
  const themed = (e: Event) => {
    if (!host.isConnected) return stop();
    if ((e as CustomEvent<{ key: string }>).detail?.key === 'theme') draw(false);
  };
  function stop(): void {
    resized.disconnect();
    window.removeEventListener('ptctb:pref', themed);
  }
  resized.observe(host);
  window.addEventListener('ptctb:pref', themed);
  return { set(next) { opts = { ...opts, ...next }; draw(false); } };
}

function paint(host: HTMLElement, ctx: Ctx, goal: Completion, { onYear = null, chosen = null, animate = true }: WallOptions): void {
  const { t, fmt } = ctx;
  const width = Math.floor(host.clientWidth);
  const own = getComputedStyle(host);
  const height = parseInt(own.getPropertyValue('--wall-h'), 10) || 220;
  if (!width || !goal.total) return;

  const bands: Band[] = (goal.years ?? []).filter(y => y[1] > 0).map(([year, total, cleared]) => ({ year, total, cleared, gaps: [], col: 0, cols: 0 }));
  const byYear = new Map(bands.map(b => [b.year, b]));
  const undated: LeftRow[] = [];
  for (const row of goal.left) (byYear.get(yearOf(row[4]))?.gaps ?? undated).push(row);
  // Maps with no ranked date (and all of them, in data from before the years) are only in the totals: one last band.
  const dated = bands.reduce((n, b) => n + b.total, 0), datedCleared = bands.reduce((n, b) => n + b.cleared, 0);
  if (goal.total > dated) bands.push({ year: null, total: goal.total - dated, cleared: Math.max(0, goal.cleared - datedCleared), gaps: undated, col: 0, cols: 0 });

  const narrow = width < 560;
  // The first years are a few dozen maps each: a column apiece, each ending short, and more so on a phone, where the
  // wall is tall. They fold into one band, so the wall starts with a solid edge.
  let early = 0, sum = 0;
  while (early < bands.length && bands[early].year && sum + bands[early].total < goal.total * (narrow ? 0.06 : 0.01)) sum += bands[early++].total;
  if (early > 1) {
    const folded = bands.splice(0, early);
    bands.unshift({ year: folded[folded.length - 1].year, from: folded[0].year!, total: sum, cleared: folded.reduce((n, b) => n + b.cleared, 0), gaps: folded.flatMap(b => b.gaps), col: 0, cols: 0 });
  }
  const span = (b: Band) => (b.from ? `${b.from}–${b.year}` : String(b.year));
  const between = narrow ? 0 : 1;                     // columns left empty between bands
  // The widest tile whose wall still fits the height; its rows then stretch to fill it.
  let pitch = 2, rows = 1;
  for (let p = 9; p >= 2; p--) {
    const cols = Math.floor(width / p);
    let r = 1;
    while (bands.reduce((n, b) => n + Math.ceil(b.total / r), 0) + between * (bands.length - 1) > cols) r++;
    if (r * p <= height || p === 2) { pitch = p; rows = r; break; }
  }
  let x = 0;
  for (const b of bands) { b.col = x; b.cols = Math.ceil(b.total / rows); x += b.cols + between; }
  const usedCols = x - between;
  const tall = Math.max(height, rows * 2);
  const top = (row: number) => Math.round((row * tall) / rows);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.width = usedCols * pitch * dpr;
  canvas.height = tall * dpr;
  canvas.style.width = `${usedCols * pitch}px`;
  canvas.style.height = `${tall}px`;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', t('The wall: {cleared} of {total} ranked maps cleared. By year ranked: {years}.', {
    cleared: fmt.num(goal.cleared), total: fmt.num(goal.total), years: bands.filter(b => b.year).map(b => `${span(b)} ${fmt.num(b.cleared)}/${fmt.num(b.total)}`).join(', '),
  }));
  const g = canvas.getContext('2d')!;
  g.scale(dpr, dpr);
  const tone = (name: string) => own.getPropertyValue(name).trim();
  const on = tone('--wall-on'), on2 = tone('--wall-on-2') || on, off = tone('--wall-off');
  const joint = pitch > 2 ? 1 : 0.5;
  for (const b of bands) {
    for (let i = 0; i < b.total; i++) {
      const cx = b.col + Math.floor(i / rows), cy = i % rows;
      // The lattice: a second tone along the diagonals, as a tile pattern runs across a wall.
      g.fillStyle = i >= b.cleared ? off : ((cx + cy) % 8 === 0 || (cx - cy) % 8 === 0) ? on2 : on;
      g.fillRect(cx * pitch, top(cy), pitch - joint, top(cy + 1) - top(cy) - joint);
    }
  }

  // The years along the foot: a year with maps left is a button that lists them.
  const axis = document.createElement('div');
  axis.className = 'wall-axis';
  let lastEnd = -99;
  for (const b of bands) {
    if (!b.year) continue;
    const centre = (b.col + b.cols / 2) * pitch;
    if (centre - 16 < lastEnd) continue;            // no room beside the last label
    lastEnd = centre + (b.from ? 28 : 16);
    const left = b.total - b.cleared;
    const pick = Boolean(onYear) && left > 0 && !b.from;
    const el = document.createElement(pick ? 'button' : 'span');
    const short = `’${String(b.year).slice(2)}`;
    el.textContent = b.from ? `${narrow ? `’${String(b.from).slice(2)}` : b.from}–${String(b.year).slice(2)}` : narrow ? short : String(b.year);
    el.style.left = `${centre}px`;
    if (el instanceof HTMLButtonElement) {
      el.type = 'button';
      el.title = t('{year}: {n} left', { year: b.year, n: fmt.num(left) });
      el.setAttribute('aria-label', el.title);
      el.setAttribute('aria-pressed', String(b.year === chosen));
      el.addEventListener('click', () => onYear!(b.year === chosen ? null : b.year));
    }
    axis.append(el);
  }

  // Pointing at the wall: which tile, and so which map or which year.
  const box = tipBox();
  const at = (e: MouseEvent): { b: Band; row: LeftRow | null } | null => {
    const rect = canvas.getBoundingClientRect();
    const cx = Math.floor((e.clientX - rect.left) / pitch), y = e.clientY - rect.top;
    const b = bands.find(band => cx >= band.col && cx < band.col + band.cols);
    if (!b || y < 0 || y >= tall) return null;
    const i = (cx - b.col) * rows + Math.min(rows - 1, Math.floor((y * rows) / tall));
    if (i >= b.total) return null;
    return { b, row: i >= b.cleared ? b.gaps[i - b.cleared] ?? null : null };
  };
  const picks = (b: Band) => Boolean(onYear) && Boolean(b.year) && !b.from && b.total > b.cleared;
  const hide = () => { box.hidden = true; canvas.style.cursor = 'default'; };
  canvas.addEventListener('mousemove', e => {
    const hit = at(e);
    if (!hit) return hide();
    const { b, row } = hit;
    box.textContent = '';
    if (row) {
      const named = goal.sets[row[1]];
      const title = document.createElement('b');
      title.textContent = named ? `${named[0]} - ${named[1]}` : t('Map #{id}', { id: row[0] });
      box.append(title, `[${row[2]}] · ${fmt.num(row[3], 2)}★ · ${t('not cleared yet')}`);
    } else {
      const figures = { cleared: fmt.num(b.cleared), total: fmt.num(b.total) };
      box.textContent = b.year ? t('{years}: {cleared} of {total} cleared', { years: span(b), ...figures }) : t('No ranked date: {cleared} of {total} cleared', figures);
    }
    box.hidden = false;
    box.style.left = `${Math.max(8, Math.min(window.innerWidth - box.offsetWidth - 8, e.clientX + 14))}px`;
    box.style.top = `${e.clientY + 18}px`;
    canvas.style.cursor = row || picks(b) ? 'pointer' : 'default';
  });
  canvas.addEventListener('mouseleave', hide);
  canvas.addEventListener('click', e => {
    const hit = at(e);
    if (!hit) return;
    hide();
    if (hit.row) go(`/map/${hit.row[0]}`);
    else if (picks(hit.b)) onYear!(hit.b.year === chosen ? null : hit.b.year);
  });

  host.replaceChildren(canvas, axis);
  // It glazes once, left to right, starting with the first frame the browser draws.
  if (animate && !reducedMotion()) {
    requestAnimationFrame(() => canvas.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 700, easing: 'cubic-bezier(.2,.7,.2,1)' }));
  }
}
