// The leaderboards' browser half (rankings.ts draws them): the rest of the board's rows after the first paint, the filter
// box, the inactive-players checkbox and the region, applied to the rows by their order on the board (data-i) and kept in
// the address, the headings that sort it, and the way to your own row.
//
// Players' regions come from the site's own endpoint (client/regions.ts), after the board unless the visit has read
// them already: the region filter goes into its slot when they arrive. A region cuts the board down to its players and
// numbers them among themselves, so picking one rewrites the rank cells in place.

import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import type { Regions } from '../ui/regions.ts';
import { BOARD_CAT, FIRST_ROWS, boardBody, boardRegionFilter, boardRows, visible, filterNote, rankText, regionCut, sortedBoard, tabHref, title, youLine, type SortKey, type State, type Tab } from './rankings.ts';
import { rankPlace } from '../ui/page.ts';
import { announce, scrollBehavior, setTitle, writeQuery } from '../client/ui.ts';
import { addInFrames } from '../client/dom.ts';
import { loadRegions } from '../client/regions.ts';
import { wireRankedSwitch } from './ranked-years.mount.ts';

/**
 * `drawn`: how many of the board's rows render() drew; the rest are added here, a batch per frame. `given`: the
 * regions render() drew with (null: none yet).
 */
export function mount(root: HTMLElement, ctx: Ctx, core: CorePack, state: State, drawn = Infinity, given: Regions | null = null, isCurrent: () => boolean = () => true): void {
  const board = root.querySelector('#board')!;
  const filter = root.querySelector<HTMLInputElement>('#filter')!;
  const legends = root.querySelector<HTMLInputElement>('#legends');
  const slot = root.querySelector<HTMLElement>('#region-slot');
  const count = root.querySelector('#count')!;
  const you = root.querySelector<HTMLElement>('#you-slot')!;
  const emptyEl = root.querySelector('#board-empty')!;
  const wrap = board.querySelector('.table-wrap');
  const tbody = board.querySelector('tbody');
  const cat = BOARD_CAT[state.slug];
  const total = boardRows(core, cat).length;
  const legendsOn = () => legends?.checked ?? true;
  if (state.slug === 'ranked') wireRankedSwitch(root, ctx);

  let regions = given;
  let region = state.region;
  let cut = regionCut(core, cat, region, regions);
  const shownNow = () => visible(ctx, core, cat, filter.value, legendsOn(), cut);

  const saveQuery = () => writeQuery({ q: filter.value.trim(), legends: legends && !legends.checked ? '0' : '', region });
  /** The last count, to be read out once typing stops. */
  let said = '';
  const apply = ({ speak = false } = {}) => {
    const shown = shownNow();
    let n = 0;
    for (const s of shown) n += s;
    board.querySelectorAll<HTMLElement>('tbody tr').forEach(tr => tr.classList.toggle('hidden', !shown[Number(tr.dataset.i)]));
    const note = filterNote(ctx, total, n, filter.value, cut);
    count.textContent = note.note;
    // A filter that matches nobody says so (with the way back) instead of leaving a table of headers.
    wrap?.classList.toggle('hidden', total > 0 && !n);
    emptyEl.innerHTML = String(note.empty);
    said = note.count;
    if (speak) announce(said);
  };

  /** The board cut down to `code` ('' for all of it): the rows' places, the tabs' addresses and the page's title. */
  const showRegion = (code: string, { speak = false } = {}) => {
    region = code;
    cut = regionCut(core, cat, region, regions);
    board.querySelectorAll<HTMLElement>('tbody tr').forEach(tr => {
      const i = Number(tr.dataset.i);
      const cell = tr.querySelector('.rank');
      if (cell) cell.innerHTML = String(rankPlace(rankText(core, cat, i, cut)));
    });
    root.querySelectorAll<HTMLAnchorElement>('.tabs a').forEach(a => {
      const tab = a.pathname.split('/')[2] as Tab;
      a.href = tabHref(tab, cut ? region : '');
    });
    you.innerHTML = String(youLine(ctx, core, cat, cut));
    const name = title(ctx, state.slug, cut ? region : '');
    setTitle(name);
    root.querySelector('h1')!.textContent = name;
    apply({ speak });
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  filter.addEventListener('input', () => {
    apply();
    clearTimeout(timer);
    timer = setTimeout(() => {
      saveQuery();
      announce(said);
    }, 400);
  });
  legends?.addEventListener('change', () => {
    apply({ speak: true });
    saveQuery();
  });
  slot?.addEventListener('change', e => {
    showRegion((e.target as HTMLSelectElement).value, { speak: true });
    saveQuery();
  });
  emptyEl.addEventListener('click', e => {
    if (!(e.target as Element).closest('[data-clear]')) return;
    filter.value = '';
    if (legends) legends.checked = true;
    const select = slot?.querySelector('select');
    if (select) select.value = '';
    showRegion('', { speak: true });
    saveQuery();
    filter.focus();
  });

  // A heading sorts the rows by its column, best first; again, the other way round. The rank column keeps the board's own
  // ranks, so a board by #1s still says where each player stands by pp.
  let sort: { key: SortKey; descending: boolean } = { key: 'pp', descending: true };
  const order = () => {
    const rows = new Map([...tbody!.children].map(tr => [Number((tr as HTMLElement).dataset.i), tr]));
    tbody!.append(...sortedBoard(core, cat, sort.key, sort.descending).flatMap(i => rows.get(i) ?? []));
  };
  board.querySelector('thead')?.addEventListener('click', e => {
    const button = (e.target as Element).closest<HTMLElement>('[data-sort]');
    if (!button || !tbody) return;
    const key = button.dataset.sort as SortKey;
    // Best first is the biggest number, but the lowest rank.
    sort = { key, descending: sort.key === key ? !sort.descending : key !== 'global' && key !== 'country' };
    board.querySelectorAll('th[aria-sort]').forEach(th => th.setAttribute('aria-sort', !th.contains(button) ? 'none' : sort.descending ? 'descending' : 'ascending'));
    order();
    announce(ctx.t('Sorted by {column}', { column: button.textContent ?? '' }));
  });

  // "Go to your row": a filter that hides it goes first.
  you.addEventListener('click', e => {
    if (!(e.target as Element).closest('[data-jump]')) return;
    const row = board.querySelector<HTMLElement>('tr.me');
    if (row?.classList.contains('hidden')) {
      filter.value = '';
      if (legends) legends.checked = true;
      apply();
      saveQuery();
    }
    row?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    row?.querySelector('a')?.focus({ preventScroll: true });
  });

  // ?at=<player id> (a profile's rank links here): bring that player's row into view.
  board.querySelector('tr.target:not(.hidden)')?.scrollIntoView({ block: 'center' });

  // The rest of the board, filtered and numbered as the boxes are when each batch goes in.
  if (tbody && drawn < total) {
    addInFrames(tbody, drawn, total, FIRST_ROWS, (from, to) => boardBody(ctx, core, state, shownNow(), from, to, cut).join(''),
      () => { if (sort.key !== 'pp' || !sort.descending) order(); });
  }

  // The players' regions, once the site has said them, when that's news to what was drawn: the filter, and the board
  // cut down to the address's region if it waited for them.
  loadRegions().then(next => {
    if (!isCurrent() || !slot || next === regions) return;
    regions = next;
    const picking = slot.contains(document.activeElement);
    slot.innerHTML = String(boardRegionFilter(ctx, core, cat, region, regions));
    if (picking) slot.querySelector('select')?.focus();
    if (region) showRegion(region);
  });
}
