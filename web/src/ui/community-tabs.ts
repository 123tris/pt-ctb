// The top of the Community place's pages (places.ts): the events feed's views (/activity, ?view=plays and ?view=week)
// and the ranking history (/history).

import type { Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { placeTop, type PlaceTop } from './page.ts';

export type CommunityTab = 'events' | 'plays' | 'week' | 'history';

/** `week` is whether "This week" has anything to show: the bot's recap (ui/weekly.ts hasWeekly). */
export function communityHead(ctx: Ctx, current: CommunityTab, { week = true, ...top }: Pick<PlaceTop, 'how' | 'tools'> & { week?: boolean } = {}): Safe {
  const { t } = ctx;
  const names = { events: t('Events'), plays: t('Recent plays'), week: t('This week'), history: t('Ranking history') };
  const tab = (key: CommunityTab, href: string) => ({ href, label: names[key], active: key === current });
  return placeTop(ctx, {
    ...top, title: `${names[current]} · ${t('Community')}`, label: t('Community'),
    tabs: [
      tab('events', '/activity'),
      tab('plays', '/activity?view=plays'),
      ...(week ? [tab('week', '/activity?view=week')] : []),
      tab('history', '/history'),
    ],
  });
}
