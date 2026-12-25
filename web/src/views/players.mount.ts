// The players page's browser half (players.ts draws it): the search box, the sort, the region and the pager, kept in
// the address (the header search's "all results" link fills in ?q=).
//
// paginate() takes over the list, so it draws the first page again as it starts: the same markup, before the browser
// has painted, in exchange for the old page's paging (focus, scroll and the spoken page number) as it was.
//
// Players' regions come from the site's own endpoint (client/regions.ts), after the list unless the visit has read
// them already: the cards and the region filter are drawn again with them when they arrive.

import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import type { Regions } from '../ui/regions.ts';
import type { ToneFile } from '../ui/tone.ts';
import { PAGE_SIZE, visibleRows, countText, noMatch, cards, playersRegionFilter, type Sort, type State } from './players.ts';
import { paginate } from '../client/dom.ts';
import { announce, writeQuery } from '../client/ui.ts';
import { loadRegions } from '../client/regions.ts';

/** `given`: the regions render() drew with (null: none yet). */
export function mount(root: HTMLElement, ctx: Ctx, core: CorePack, state: State, given: Regions | null = null, tones: ToneFile | null = null, isCurrent: () => boolean = () => true): void {
  const q = root.querySelector<HTMLInputElement>('#q')!;
  const sort = root.querySelector<HTMLSelectElement>('#sort')!;
  const slot = root.querySelector<HTMLElement>('#region-slot');
  const count = root.querySelector('#count')!;
  const list = root.querySelector<HTMLElement>('#list')!;
  let page = state.page;
  let regions = given;
  let region = state.region;
  const save = () => writeQuery({ q: q.value.trim(), sort: sort.value, region, page: page + 1 }, { sort: 'cv', page: 1 });
  const visible = () => visibleRows(core, q.value, sort.value as Sort, region, regions);
  let items = visible();
  const showCount = () => {
    count.textContent = countText(ctx, core, items.length);
    announce(count.textContent);
  };
  const redraw = paginate(ctx, list, items, slice => cards(ctx, core, slice, { sort: sort.value as Sort, regions, tones }), PAGE_SIZE, {
    page,
    onPage: p => { page = p; save(); },
    empty: () => noMatch(ctx, q.value, regions ? region : ''),
  });
  const refilter = () => { items = visible(); redraw(items); showCount(); };
  let timer: ReturnType<typeof setTimeout> | undefined;
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refilter, 200); });
  sort.addEventListener('change', refilter);
  slot?.addEventListener('change', e => {
    region = (e.target as HTMLSelectElement).value;
    refilter();
  });
  list.addEventListener('click', e => {
    if (!(e.target as Element).closest('[data-clear]')) return;
    q.value = '';
    region = '';
    const select = slot?.querySelector('select');
    if (select) select.value = '';
    refilter();
    q.focus();
  });

  // The players' regions, once the site has said them, when that's news to what was drawn: the filter, and the cards
  // again with each player's region, on the page the visitor is on.
  loadRegions().then(next => {
    if (!isCurrent() || !slot || next === regions) return;
    regions = next;
    const picking = slot.contains(document.activeElement);
    slot.innerHTML = String(playersRegionFilter(ctx, core, region, regions));
    if (picking) slot.querySelector('select')?.focus();
    items = visible();
    redraw(items, true);
    count.textContent = countText(ctx, core, items.length);
  });
}
