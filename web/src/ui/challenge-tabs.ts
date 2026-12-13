// The names of the Challenges page's tabs, and Tournaments' tab beside them in the Challenges place (places.ts), here
// so the tournaments list (views/tournaments.ts) shows the place's tabs without loading the Challenges page.

import { html } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { CHALLENGE_TABS } from '../places.ts';
import type { Tab } from './page.ts';
import { experimentalTag } from './tournaments.ts';

export type Slug = 'week' | 'hill' | 'duels' | 'dan' | 'targets' | 'bounties' | 'community' | 'completion';

export const challengeLabels = ({ t }: Ctx): Record<Slug, string> => ({
  week: t('This week'), hill: t('King of the hill'), duels: t('Duels'), dan: t('Dan course'), targets: t('Snipe targets'), bounties: t('Bounties'), community: t('Player-made'), completion: t('Completion'),
});

/** Tournaments' tab: the last in the Challenges place, current on /tournaments. */
export const tournamentsTab = (ctx: Ctx, active: boolean): Tab => ({ href: '/tournaments', label: html`${ctx.t('Tournaments')} ${experimentalTag(ctx)}`, active });

/** The Challenges place's tabs as the tournaments list shows them, Tournaments current. */
export const challengesPlace = (ctx: Ctx): Tab[] => {
  const names = challengeLabels(ctx);
  return [...CHALLENGE_TABS.map(slug => ({ href: `/challenges/${slug}`, label: names[slug as Slug] })), tournamentsTab(ctx, true)];
};
