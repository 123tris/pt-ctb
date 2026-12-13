// The Duels tab's browser half: the ladder's pages, and the latest duels' filters (by kind, and by size when the list
// has a team duel) and pages, kept in the address. A new filter starts again from the first page. paginate() takes
// over each list, so it draws the page shown again as it starts: the same markup, before the browser has painted the
// first.

import type { Ctx } from '../kernel/ctx.ts';
import type { Players } from '../ui/players.ts';
import type { DuelsFile } from '../ui/duels.ts';
import { announce, writeQuery } from '../client/ui.ts';
import { paginate, setPressed } from '../client/dom.ts';
import { DUELS_PAGE, LADDER_PAGE, countText, duelRows, ladderTable, noneOfKind, shownDuels, type Kind, type Size, type State } from './duels.ts';

export function mount(panel: HTMLElement, ctx: Ctx, duels: DuelsFile, players: Players, start: State): void {
  const ladder = panel.querySelector<HTMLElement>('#duel-ladder');
  if (ladder) paginate(ctx, ladder, duels.ladder, slice => ladderTable(ctx, slice, players), LADDER_PAGE);
  if (!duels.recent.length) return;

  const chips = panel.querySelector<HTMLElement>('#duel-kinds')!;
  const count = panel.querySelector<HTMLElement>('#duel-count')!;
  const list = panel.querySelector<HTMLElement>('#duel-list')!;
  let kind: Kind = start.kind;
  let size: Size = start.size;
  let page = start.page;
  let items = shownDuels(ctx, duels, { kind, size });

  const save = () => writeQuery({ duels: kind, size, page: page + 1 }, { duels: 'all', size: 'all', page: 1 });
  const redraw = paginate(ctx, list, items, slice => duelRows(ctx, players, slice), DUELS_PAGE, {
    page,
    onPage: p => { page = p; save(); },
    empty: () => noneOfKind(ctx),
  });
  const refilter = () => {
    items = shownDuels(ctx, duels, { kind, size });
    setPressed(chips, 'duels', kind);
    setPressed(chips, 'size', size);
    redraw(items);
    count.textContent = countText(ctx, duels, items);
    announce(count.textContent);
  };
  chips.addEventListener('click', e => {
    const chip = (e.target as Element).closest<HTMLElement>('[data-duels], [data-size]');
    if (!chip) return;
    if (chip.dataset.duels) kind = chip.dataset.duels as Kind;
    else size = chip.dataset.size as Size;
    refilter();
  });
  list.addEventListener('click', e => {
    if ((e.target as Element).closest('[data-clear]')) { kind = 'all'; size = 'all'; refilter(); }
  });
}
