// The Community place's head (places.ts), shared by its pages: the events feed's views (/activity, ?view=plays and
// ?view=week) and the ranking history (/history). The place's name is the title, and its pages are the tabs under it.

import { html, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { pageHead, placeTabs } from './page.ts';

export type CommunityTab = 'events' | 'plays' | 'week' | 'history';

/** `week` is whether "This week" has anything to show: the bot's recap (ui/weekly.ts hasWeekly). */
export const communityHead = ({ t }: Ctx, current: CommunityTab, { week = true } = {}): Safe => html`
    ${pageHead({ title: t('Community') })}
    ${placeTabs([
      { href: '/activity', label: t('Events'), active: current === 'events' },
      { href: '/activity?view=plays', label: t('Recent plays'), active: current === 'plays' },
      ...(week ? [{ href: '/activity?view=week', label: t('This week'), active: current === 'week' }] : []),
      { href: '/history', label: t('Ranking history'), active: current === 'history' },
    ], t('Community'))}`;
