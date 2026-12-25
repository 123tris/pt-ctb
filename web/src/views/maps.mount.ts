// The Maps page's browser half (maps.ts draws it): song select. The wheel, the arrow keys and a click turn the list; the
// map picked fills the page with its art, gives the page's greys its colour, and its board comes in from its bucket once
// the list rests on it. The list has tens of thousands of maps and draws the ones on screen: each is placed by its
// distance from the middle (place()). On a narrow screen the list is an ordinary one that grows by "Show more", and the
// map tapped opens in place.
//
// Search, sort, filters and the map live in the address, so Back from a map returns to it.

import type { Ctx } from '../kernel/ctx.ts';
import { ANY_STARS, formatStars, type StarRange } from '../ui/star-range.ts';
import { mapText, type MapIndex, type MapSort } from '../ui/map-search.ts';
import { coverUrl } from '../ui/maps.ts';
import { readTones } from '../ui/tone.ts';
import { mapBucket } from '../routes.ts';
import { PHONE_ROWS, countText, findSongs, noMaps, siblings, songOf, songPane, songPanel, startAt, type Data, type Kind, type Ref, type State } from './maps.ts';
import type { Bucket } from './map.ts';
import type { Completion } from './completion.ts';
import { store } from '../client/boot.ts';
import { setPressed } from '../client/dom.ts';
import { bindStarBar } from '../client/star-bar.ts';
import { stopPreview } from '../client/preview.ts';
import { wearTone } from '../client/tones.ts';
import { announce, go, reducedMotion, writeQuery } from '../client/ui.ts';

export interface MountOptions {
  /** The address has an old ?diff= or ?page=, to rewrite as what it now means. */
  rewrite: boolean;
  /** Whether this page is still the one open (the router's isCurrent). */
  isCurrent(): boolean;
  /** The search pack's index, for a page drawn from maps-top.json before it was in. */
  coming?: Promise<MapIndex> | null;
}

/** A map's height in the list with the gap under it, and how much further the picked one pushes its neighbours. */
const STEP = 68, PUSH = 18;
/** How long the list rests on a map before its art and board are fetched. */
const REST_MS = 160;

export function mount(root: HTMLElement, ctx: Ctx, data: Data, start: State, { rewrite, isCurrent, coming }: MountOptions): void {
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const q = $<HTMLInputElement>('#q'), sort = $<HTMLSelectElement>('#sort'), count = $('#count'), more = $('.songs-more');
  const box = $('#list'), ol = $<HTMLOListElement>('#list ol'), pane = $('#map'), art = $('#art'), find = $('.songs-find');
  const narrow = matchMedia('(max-width: 940px)');
  const toneOf = readTones(data.tones);
  let state = start;
  let list = findSongs(data, state);
  let at = startAt(data, list, state);
  /** The map at the list's middle, which the wheel turns without picking another. */
  let view = at;
  /** Whether a map was picked rather than only first in the list: a narrow screen opens it, and the address has it. */
  let picked = start.map !== null && list.length > 0 && songOf(data, list[at]).id === start.map;
  let rows = PHONE_ROWS;
  let resting: ReturnType<typeof setTimeout> | undefined;
  let artOf = 0;

  const save = () => writeQuery({
    q: q.value.trim(), sort: sort.value, cat: state.cat, stars: formatStars(state.stars), map: picked && list.length ? songOf(data, list[at]).id : '',
  }, { sort: 'players' });

  // ---- The list ----
  /** How many maps fit between the filters and the middle: the list's first maps stay under the filters. */
  const above = () => (narrow.matches ? 0 : Math.max(0, Math.floor((box.clientHeight / 2 - find.offsetHeight - 60) / STEP)));
  /** Where a map stands: down the list, and leaning away from the picked one along osu!'s curve. */
  function place(li: HTMLElement, i: number): void {
    const d = i - view, push = i > at ? PUSH : i < at ? -PUSH : 0;
    li.style.setProperty('--y', `${d * STEP + push + 56}px`);
    li.style.setProperty('--x', `${(i === at ? -46 : Math.min(150, Math.abs(d) ** 1.7 * 4.4)) - d * 10.8}px`);
  }
  function turn(): void {
    const phone = narrow.matches;
    const from = phone ? 0 : Math.max(0, Math.floor(view) - 9), to = Math.min(list.length, phone ? Math.max(rows, at + 1) : Math.ceil(view) + 10);
    const had = new Map([...ol.children].map(li => [Number((li as HTMLElement).dataset.ref), li as HTMLElement]));
    let next: Element | null = ol.firstElementChild;
    for (let i = from; i < to; i++) {
      const ref = list[i];
      let li = had.get(ref);
      had.delete(ref);
      if (!li) {
        const made = document.createElement('ol');
        made.innerHTML = String(songPanel(ctx, data, ref, i === at));
        li = made.firstElementChild as HTMLElement;
      }
      li.classList.toggle('picked', i === at);
      const link = li.querySelector('a')!;
      if (i === at) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
      if (li !== next) ol.insertBefore(li, next);
      else next = li.nextElementSibling;
      if (!phone) place(li, i);
    }
    had.forEach(li => li.remove());
    more.hidden = !phone || to >= list.length;
  }

  // ---- The map ----
  const paneRoot = () => (narrow.matches ? ol.querySelector<HTMLElement>('.song-open') : pane);
  function drawArt(set: number): void {
    if (artOf === set || narrow.matches) return;
    artOf = set;
    const img = new Image();
    img.alt = '';
    img.onload = () => {
      if (artOf !== set || !isCurrent()) return;
      art.append(img);
      img.getBoundingClientRect(); // its first frame, clear, for the change to start from
      img.className = 'on';
      setTimeout(() => { while (art.children.length > 1) art.firstElementChild!.remove(); }, reducedMotion() ? 0 : 300);
    };
    // The song's whole background where osu! has one and the visitor isn't saving data, else the wide cover.
    img.onerror = () => { img.onerror = null; img.src = coverUrl(set, 'cover@2x'); };
    img.src = coverUrl(set, (navigator as { connection?: { saveData?: boolean } }).connection?.saveData ? 'cover@2x' : 'fullsize');
  }
  /** Draws the picked map: at once what the list knows, then, once the list rests, its art, board and address. */
  function show(): void {
    clearTimeout(resting);
    ol.querySelectorAll('.song-open').forEach(el => el.remove());
    ol.querySelectorAll('.opened').forEach(el => el.classList.remove('opened'));
    if (!list.length) {
      pane.innerHTML = '';
      art.innerHTML = '';
      artOf = 0;
      wearTone(null);
      return;
    }
    const ref = list[at], song = songOf(data, ref), phone = narrow.matches, boardRows = phone ? 3 : undefined;
    if (phone && !picked) return wearTone(null);
    if (phone) {
      const li = ol.querySelector<HTMLElement>(`[data-ref="${ref}"]`);
      li?.classList.add('opened');
      li?.insertAdjacentHTML('beforeend', '<div class="song-open"></div>');
    }
    const into = paneRoot();
    if (!into) return;
    into.innerHTML = String(songPane(ctx, data, ref, undefined, boardRows));
    wearTone(toneOf(song.set));
    resting = setTimeout(async () => {
      if (!isCurrent()) return;
      drawArt(song.set);
      if (picked) save();
      const bucket = await store.json<Bucket>(mapBucket(song.id)).catch(() => null);
      if (!bucket || !isCurrent() || list[at] !== ref || !into.isConnected) return;
      const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-diff]')?.dataset.diff;
      const playing = into.querySelector('.play-btn');
      into.innerHTML = String(songPane(ctx, data, ref, bucket[song.id] ?? null, boardRows));
      // The clip playing goes on with its own button, and the keyboard stays on its difficulty.
      if (playing) into.querySelector('.play-btn')?.replaceWith(playing);
      if (focused) into.querySelector<HTMLElement>(`[data-diff="${focused}"]`)?.focus();
    }, REST_MS);
  }
  function pick(i: number, { chosen = true } = {}): void {
    at = Math.max(0, Math.min(list.length - 1, i));
    view = Math.max(above(), at);
    if (chosen) picked = true;
    const onList = ol.contains(document.activeElement);
    stopPreview();
    turn();
    show();
    if (onList && !narrow.matches) ol.querySelector<HTMLElement>('.picked a')?.focus({ preventScroll: true });
  }
  /** Another difficulty of the set; one the filters leave out joins the list after this one. */
  function pickRef(ref: Ref): void {
    let i = list.indexOf(ref);
    if (i < 0) {
      list = [...list.slice(0, at + 1), ref, ...list.slice(at + 1)];
      i = at + 1;
    }
    pick(i);
  }

  // ---- The search ----
  /** The list for the filters as they are, on the map it was on if that's still in it. */
  function refilter({ quiet = false } = {}): void {
    if (!isCurrent()) return;
    const was = picked && list.length ? songOf(data, list[at]).id : null;
    state = { ...state, q: q.value, sort: sort.value as MapSort };
    if (state.cat === 'o' ? !data.goal : !data.index) return; // its data is on the way, and calls this again
    list = findSongs(data, state);
    const kept = was === null ? -1 : list.findIndex(ref => songOf(data, ref).id === was);
    picked = kept >= 0;
    rows = PHONE_ROWS;
    box.querySelector('.empty')?.remove();
    ol.replaceChildren();
    if (!list.length) box.insertAdjacentHTML('beforeend', String(noMaps(ctx, state)));
    count.textContent = countText(ctx, data, list, state);
    if (list.length) pick(Math.max(0, kept), { chosen: picked });
    else { turn(); show(); }
    if (quiet) return;
    save();
    announce(count.textContent);
  }
  async function needGoal(): Promise<void> {
    if (state.cat !== 'o' || data.goal) return;
    data = { ...data, goal: await store.json<Completion>('completion.json') };
    refilter();
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(refilter, 200);
  });
  sort.addEventListener('change', () => refilter());
  const setCat = (cat: Kind) => {
    state = { ...state, cat };
    setPressed(root, 'cat', cat);
    refilter();
    void needGoal();
  };
  const bar = bindStarBar(root, ctx, state.stars, (stars: StarRange) => {
    state = { ...state, stars };
    refilter();
  });

  root.addEventListener('click', e => {
    const target = e.target as Element;
    const chip = target.closest<HTMLElement>('[data-cat]');
    if (chip) {
      setCat(chip.dataset.cat as Kind);
      // Pressed with the mouse, it gives the keyboard back to the list: Enter opens the map, not the filter again.
      if (e.detail) chip.blur();
      return;
    }
    const diff = target.closest<HTMLElement>('[data-diff]');
    if (diff) return pickRef(Number(diff.dataset.diff));
    if (target.closest('#more')) {
      rows += PHONE_ROWS;
      return turn();
    }
    if (target.closest('[data-clear]')) {
      q.value = '';
      state = { ...state, stars: ANY_STARS };
      bar.set(ANY_STARS);
      setCat('');
      return q.focus();
    }
    // A map of the list: the first click picks it and the next opens its page. A click for a new tab is the browser's.
    const link = target.closest<HTMLAnchorElement>('.song > a');
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const i = list.indexOf(Number(link.closest<HTMLElement>('.song')!.dataset.ref));
    if (i < 0 || (i === at && !narrow.matches)) return;
    e.preventDefault();
    pick(i);
    if (narrow.matches) ol.querySelector('.opened')?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' });
  });

  // ---- Turning the list ----
  let spin = 0;
  const roll = (by: number): boolean => {
    spin += by;
    const n = Math.trunc(spin / STEP);
    if (!n) return true;
    spin -= n * STEP;
    const to = Math.max(above(), Math.min(list.length - 1, view + n));
    const moved = to !== view;
    view = to;
    turn();
    return moved;
  };
  // Past either end the page scrolls, down to its footer.
  box.addEventListener('wheel', e => {
    if (narrow.matches || e.ctrlKey) return;
    if (roll(e.deltaMode ? e.deltaY * 24 : e.deltaY)) e.preventDefault();
  }, { passive: false });
  let touch = 0;
  box.addEventListener('touchstart', e => { touch = e.touches[0].clientY; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (narrow.matches) return;
    const y = e.touches[0].clientY;
    if (roll((touch - y) * 1.5)) e.preventDefault();
    touch = y;
  }, { passive: false });

  const KEYS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 };
  const onKey = (e: KeyboardEvent) => {
    if (!isCurrent()) return window.removeEventListener('keydown', onKey);
    const el = e.target as HTMLElement;
    const inBox = el === q;
    if (narrow.matches || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !list.length && !inBox) return;
    if (!inBox && (el.closest('input, select, textarea, dialog, [role="menu"], [role="listbox"]') || el.isContentEditable)) return;
    const song = list[at];
    if (e.key in KEYS) pick(at + KEYS[e.key]);
    else if (e.key === 'F2') pick(Math.floor(Math.random() * list.length));
    else if (e.key === 'Enter' && !el.closest('a, button')) go(`/map/${songOf(data, song).id}`);
    else if (e.key === 'Escape' && inBox && q.value) {
      q.value = '';
      refilter();
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(inBox && q.value)) {
      const diffs = siblings(data, song), next = diffs[diffs.indexOf(song) + (e.key === 'ArrowRight' ? 1 : -1)];
      if (next === undefined) return;
      pickRef(next);
    } else {
      // Any other letter is the start of a search ("/" is the header's).
      if (e.key.length === 1 && e.key !== '/' && e.key !== ' ' && !inBox) q.focus();
      return;
    }
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  // Another width: the other layout, or room for more of the list.
  const onSize = () => {
    if (!isCurrent()) return window.removeEventListener('resize', onSize);
    view = Math.max(above(), view);
    ol.querySelectorAll<HTMLElement>('.song').forEach(li => { li.style.removeProperty('--x'); li.style.removeProperty('--y'); });
    turn();
    if (Boolean(ol.querySelector('.song-open')) !== (narrow.matches && picked)) show();
  };
  window.addEventListener('resize', onSize);

  // ---- The first view ----
  view = Math.max(above(), at);
  turn();
  show();
  if (picked && narrow.matches) ol.querySelector('.opened')?.scrollIntoView({ block: 'start', behavior: 'instant' });
  // Old addresses are rewritten to what they now mean.
  if (rewrite) save();
  void needGoal();

  // The text a search reads, made while the page is idle (a few tens of milliseconds), so the first word typed doesn't
  // wait for it.
  const warm = () => { if (data.index) mapText(data.index); };
  const idle = () => { if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 2000 }); else setTimeout(warm, 300); };
  if (data.index) idle();
  // Drawn from maps-top.json: every map joins the list once the pack is in, with whatever was asked for meanwhile.
  coming?.then(index => {
    if (!isCurrent()) return;
    data = { ...data, index };
    if (state.cat !== 'o') refilter({ quiet: true });
    idle();
  }, () => { /* the search pack didn't come: the first maps stay */ });
}
