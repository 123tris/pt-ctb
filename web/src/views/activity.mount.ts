// Community's feed, its browser half: the kind chips redraw the feed (kept in the address, the count announced), and
// "Show more" adds the next events in place.

import type { Ctx } from '../kernel/ctx.ts';
import { announce, writeQuery } from '../client/ui.ts';
import { setPressed } from '../client/dom.ts';
import { daysOf } from '../ui/feed.ts';
import { resultCount } from '../ui/page.ts';
import { feed, feedItems, moreLabel, shownEvents, stepEnd, type Data, type State } from './activity.ts';

export function mount(root: HTMLElement, ctx: Ctx, data: Data, start: State): void {
  if (start.view !== 'events') return;
  const list = root.querySelector<HTMLElement>('#list')!;
  const count = root.querySelector<HTMLElement>('#count')!;
  let kind = start.kind;

  /** Wires the "Show more" button of the feed that's drawn. */
  const wireMore = () => {
    const days = daysOf(shownEvents(ctx, data, kind));
    const box = list.querySelector('.feed-days');
    const more = list.querySelector<HTMLElement>('.feed-more');
    const button = more?.querySelector('button');
    if (!box || !more || !button) return;
    let shown = stepEnd(days, 0);
    const of = kind;
    button.addEventListener('click', () => {
      const to = stepEnd(days, shown);
      box.insertAdjacentHTML('beforeend', String(feedItems(ctx, days.slice(shown, to), data, of)));
      shown = to;
      more.hidden = shown >= days.length;
      button.textContent = moreLabel(ctx, days, shown);
      // The button goes once everything is shown: keep keyboard focus on the page instead of losing it.
      if (more.hidden) box.lastElementChild?.querySelector<HTMLElement>('.feed-text a')?.focus();
    });
  };

  const draw = ({ speak = false } = {}) => {
    setPressed(root, 'kind', kind);
    const events = shownEvents(ctx, data, kind);
    list.innerHTML = String(feed(ctx, data, kind));
    wireMore();
    count.textContent = resultCount(ctx, events.length, data.activity.events.length, 'event');
    if (speak) announce(count.textContent);
    writeQuery({ kind });
  };
  root.querySelector('#kinds')!.addEventListener('click', e => {
    const button = (e.target as Element).closest<HTMLElement>('[data-kind]');
    if (!button) return;
    kind = button.dataset.kind!;
    draw({ speak: true });
  });
  wireMore();
  writeQuery({ kind });
}
