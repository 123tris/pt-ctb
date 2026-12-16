// The places in the top bar (index.html's nav) and which one a page address belongs to: Leaderboards, Goals,
// Challenges, Community, Top 10, Maps and Games. A place with more than one page shows them as tabs under the page's
// title (ui/page.ts placeTabs: the boards and Records, a group of Challenges' tabs, the events feed and the ranking
// history, the map search and the calculator). Settings, the shop and the help pages are in no place: they're behind
// the bar's gear.
//
// The grouping follows 90 days of usage counts (to 2026-12-11): Completion is in over half of all sessions, so the
// long-term goals have a place of their own, and Challenges keeps what runs on a clock or between players. No DOM
// here, so the app (app.ts), the page table (pages.ts) and the tests share it.

export type Place = 'leaderboards' | 'goals' | 'challenges' | 'community' | 'top10' | 'maps' | 'games';

/** The Challenges page's tabs (/challenges/:tab) under Goals: what a player works towards over months. */
export const GOAL_TABS: readonly string[] = ['completion', 'targets', 'dan'];
/** And those under Challenges: what's on this week or this month, and what players set each other. */
export const CHALLENGE_TABS: readonly string[] = ['week', 'hill', 'duels', 'bounties', 'community'];

/** The place of each page by the first part of its address; /challenges is split by its tab (placeOf). */
const BY_SECTION: Readonly<Record<string, Place>> = {
  rankings: 'leaderboards', records: 'leaderboards', players: 'leaderboards', player: 'leaderboards', recap: 'leaderboards', compare: 'leaderboards',
  duel: 'challenges', challenge: 'challenges', tournaments: 'challenges', tournament: 'challenges',
  activity: 'community', history: 'community',
  top10: 'top10',
  maps: 'maps', map: 'maps', calculator: 'maps',
  games: 'games',
};

/**
 * The place a path (with or without its leading slash, no query) is in, or null for the pages in none (home,
 * settings, the shop, help). /challenges and a tab it doesn't have show Completion, so they're Goals.
 */
export function placeOf(path: string): Place | null {
  const [section, sub] = path.replace(/^\/+/, '').split('/');
  if (section === 'challenges') return CHALLENGE_TABS.includes(sub) ? 'challenges' : 'goals';
  return BY_SECTION[section] ?? null;
}
