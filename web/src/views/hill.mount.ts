// The King of the hill tab's browser half: the season picker (chips, or a select past five seasons) redraws the crown
// table, kept in the address. ?at=crowns opens the tab scrolled to the crown table, once: the address drops it.

import type { Ctx } from '../kernel/ctx.ts';
import type { Players } from '../ui/players.ts';
import { announce, writeQuery } from '../client/ui.ts';
import { setPressed } from '../client/dom.ts';
import { countText, crownTable, seasonTitles, tableRows, type Hill, type State } from './hill.ts';

export function mount(panel: HTMLElement, ctx: Ctx, hill: Hill, players: Players, start: State): void {
  let { scope } = start;
  const save = () => writeQuery({ season: scope }, { season: 'all' });
  const titles = panel.querySelector<HTMLElement>('#hill-titles')!;
  const table = panel.querySelector<HTMLElement>('#hill-table')!;
  const count = panel.querySelector<HTMLElement>('#hill-count')!;
  const draw = () => {
    const season = hill.seasons.find(s => s.id === scope) ?? null;
    const rows = tableRows(hill, scope);
    titles.innerHTML = String(season ? seasonTitles(ctx, season, players) : '');
    table.innerHTML = String(crownTable(ctx, rows, season, players));
    count.textContent = countText(ctx, rows);
    setPressed(panel, 'scope', scope);
    save();
    announce(count.textContent || ctx.t('No crowns yet.'));
  };
  panel.querySelector('#hill-scope')?.addEventListener('change', e => { scope = (e.target as HTMLSelectElement).value; draw(); });
  panel.querySelector('#hill-scopes')?.addEventListener('click', e => {
    const chip = (e.target as Element).closest<HTMLElement>('[data-scope]');
    if (chip) { scope = chip.dataset.scope!; draw(); }
  });
  // An unknown season in the address goes, as the old page's first draw did.
  save();
  if (start.crowns) panel.querySelector('#hill-crowns')?.scrollIntoView({ block: 'start', behavior: 'instant' });
}
