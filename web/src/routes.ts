// The pages the new client draws, and the data each one's first view needs: what the edge puts in the page
// (edge/inline.ts), so the browser fetches it while it reads the page. Every other page is the old app's. A page's
// entry (entries/) decides the rest, such as a tab that isn't ported yet.

import { duelFile } from './kernel/model.ts';
import { PLAYER_TONES, SET_TONES } from './ui/tone.ts';

/** What a page's first view loads: packs (packs.json names) and JSON files (meta.json names). */
export interface First {
  packs: string[];
  json: string[];
}

/** The pack with every player and board, which nearly every page needs (names, avatars, colours). */
export const CORE = 'packs/core.ptcb';

/** The pack with every map with Portuguese plays: the Maps page's list and search. */
export const SEARCH = 'packs/search.ptcb';

/** The yearly ranked boards (the Ranked tab's /rankings/ranked/:year). */
export const YEARS = 'packs/years.ptcb';

/** The Leaderboards tabs that add a JSON file to the core pack (the others are the core pack alone). */
const BOARD_JSON: Record<string, string> = { mods: 'modrankings.json', plays: 'topplays.json', kings: 'records.json' };

/** The ranking history's days since the file in the repo was made, which the export adds. */
export const RANKING_DAYS = 'ranking-days.json';

/** What the home page shows beyond the players: a small JSON file the engine writes with the packs. */
export const HOME = 'packs/home.json';

/** A player's pack, all their plays and the maps they're on. */
export const playerPack = (id: number | string) => `packs/player/${id}.ptcb`;

/** The map bucket a map's details and board are in (assets/js/core/data.js mapEntry). */
export const mapBucket = (id: number) => `maps/${id % 128}.json`;

/** The Challenges tabs that add a JSON file of their own to challenges.json and bounties.json. */
const TAB_JSON: Record<string, string> = {
  week: SET_TONES, dan: 'dan.json', hill: 'hill.json', duels: 'duels.json', bounties: 'economy.json', completion: 'completion.json',
};

/** The Challenges tabs with no file of their own. */
const TABS_WITHOUT_JSON = new Set(['targets', 'community']);

/** The JSON a Challenges tab's first view needs (no tab, or an unknown one, shows Completion). */
const challengesJson = (tab: string | undefined) => {
  const shown = tab && (Object.hasOwn(TAB_JSON, tab) || TABS_WITHOUT_JSON.has(tab)) ? tab : 'completion';
  return ['challenges.json', 'bounties.json', ...(Object.hasOwn(TAB_JSON, shown) ? [TAB_JSON[shown]] : [])];
};

/**
 * Each ported page: its address (as assets/js/core/routes.js writes it, as a pattern) and its first data, from the
 * match and the address's query.
 */
const ROUTES: { pattern: RegExp; first: (m: RegExpMatchArray, query: URLSearchParams) => First | null }[] = [
  { pattern: /^$/, first: () => ({ packs: [CORE, HOME], json: [] }) },
  // A Ranked board by year (/rankings/ranked/2024) adds the years pack.
  {
    pattern: /^rankings(?:\/([^/]*)(?:\/([^/]*))?)?$/,
    first: m => ({ packs: m[1] === 'ranked' && /^\d{4}$/.test(m[2] ?? '') ? [CORE, YEARS] : [CORE], json: BOARD_JSON[m[1]] ? [BOARD_JSON[m[1]], ...(m[1] === 'kings' ? [PLAYER_TONES] : [])] : [] }),
  },
  {
    pattern: /^calculator$/,
    first: (_, query) => ({ packs: [CORE], json: Number(query.get('map')) > 0 ? [mapBucket(Number(query.get('map')))] : [] }),
  },
  {
    pattern: /^compare(?:\/(\d+))?(?:\/(\d+))?$/,
    first: m => ({ packs: [CORE, ...(m[1] && m[2] ? [playerPack(m[1]), playerPack(m[2])] : [])], json: [] }),
  },
  { pattern: /^players$/, first: () => ({ packs: [CORE], json: [PLAYER_TONES] }) },
  // maps-top.json for a first visit's first page, which needn't wait for the search pack (entries/maps.ts).
  { pattern: /^maps$/, first: () => ({ packs: [CORE, SEARCH], json: ['maps-top.json', SET_TONES] }) },
  { pattern: /^activity$/, first: () => ({ packs: [CORE], json: ['activity.json', 'challenges.json'] }) },
  // The ranking history: the players, for their links, and the latest days. The rest of it comes with the site, not with
  // the data (entries/history.ts).
  { pattern: /^history$/, first: () => ({ packs: [CORE], json: [RANKING_DAYS] }) },
  { pattern: /^records$/, first: () => ({ packs: [CORE], json: ['records.json', 'economy.json'] }) },
  // The bot's list; an export without one shows the hand-written list.
  { pattern: /^commands$/, first: () => ({ packs: [], json: ['commands.json'] }) },
  // Text only: nothing to fetch, so nothing for the edge to add. Settings is this browser's own; who's signed in (the
  // players, their wallet) is the browser's to say, and the top bar loads the players for them anyway.
  { pattern: /^(?:glossary|privacy|join|settings)$/, first: () => ({ packs: [], json: [] }) },
  // A profile, every tab: the players and the player's head file (their whole file comes when a list needs it).
  // bounties.json and economy.json too, which the profile also reads, so it needn't wait for meta.json for them.
  { pattern: /^player\/(\d+)(?:\/([^/]*))?$/, first: m => ({ packs: [CORE], json: [`players/${m[1]}-head.json`, 'bounties.json', 'economy.json', PLAYER_TONES] }) },
  // A map: the players, the map's bucket with its details and board, and the open bounties (the set's file comes once
  // the bucket names it).
  { pattern: /^map\/(\d+)$/, first: m => ({ packs: [CORE], json: [mapBucket(Number(m[1])), 'bounties.json', SET_TONES] }) },
  // Challenges, every tab: the players, challenges.json and bounties.json (the tabs' figures and chips), and the tab's
  // own file. A file the data doesn't have yet (hill.json, duels.json, economy.json) is in the slice as missing, so the
  // page needn't ask meta.json. /dan is the Dan tab's old address, which the router moves there.
  { pattern: /^challenges(?:\/([^/]*))?$/, first: m => ({ packs: [CORE], json: challengesJson(m[1]) }) },
  { pattern: /^dan$/, first: () => ({ packs: [CORE], json: challengesJson('dan') }) },
  // A community challenge and the form that makes one (entries/challenge.ts): the players; the rest is the endpoints'.
  { pattern: /^challenge\/(?:new|\d+)$/, first: () => ({ packs: [CORE], json: [] }) },
  // Tournaments (entries/tournaments.ts, entries/tournament.ts): the players; the rest is the endpoints', and a played
  // match's duel file or the pool builder's maps come once the tournament says which.
  { pattern: /^tournaments$/, first: () => ({ packs: [CORE], json: [] }) },
  { pattern: /^tournament\/(?:new|\d+)(?:\/[^/]+){0,2}$/, first: () => ({ packs: [CORE], json: [] }) },
  // A duel's own page: the players and the file with its hundred duels (model.ts duelFile).
  { pattern: /^duel\/(\d+)$/, first: m => ({ packs: [CORE], json: [duelFile(Number(m[1]))] }) },
  // The games: Guess the map (daily or practice; old /games/daily links too) from quiz.json, which the paying daily
  // doesn't need but a visitor signed out does; the map quizzes from the header search's maps (search-maps.json, less
  // than half the search pack, and often cached by the search already); the hub (and any other address under /games)
  // and Higher or lower draw players.
  {
    pattern: /^games(?:\/([^/]*))?$/,
    first: m => (m[1] === 'guess' || m[1] === 'daily' ? { packs: [], json: ['quiz.json'] }
      : m[1] === 'quiz' ? { packs: [], json: ['search-maps.json'] } : { packs: [CORE], json: [] }),
  },
  // The shop: the players (the visitor's name) and the wallets. The visitor's head file isn't known here: who's signed
  // in is the browser's to say.
  { pattern: /^shop$/, first: () => ({ packs: [CORE], json: ['economy.json'] }) },
  // A year in review, any year: the players and the player's pack.
  { pattern: /^recap\/(\d+)(?:\/[^/]*)?$/, first: m => ({ packs: [CORE, playerPack(m[1])], json: [] }) },
  // The admin panel: the players, the bot's settings and log, the hill's month and the open bounties. admin.json and
  // hill.json exist only once the bot publishes them: the slice says so, and the page needn't ask meta.json.
  { pattern: /^admin$/, first: () => ({ packs: [CORE], json: ['admin.json', 'hill.json', 'bounties.json'] }) },
  // Top 10 of the year and of all time (entries/top10.ts): the season's page reads only the endpoints; a year's results
  // (views/top10-results.ts) add the players, for avatars, names and profile links; the ballots and a dossier add
  // history.json (pp on 1 January, or the career), a dossier the player's pack; the ballots and the showcase draw players.
  { pattern: /^top10$/, first: () => ({ packs: [], json: [] }) },
  { pattern: /^top10\/\d{4}(?:\/alltime)?$/, first: () => ({ packs: [CORE], json: [] }) },
  { pattern: /^top10\/vote(?:\/alltime)?$/, first: () => ({ packs: [CORE], json: ['history.json'] }) },
  { pattern: /^top10\/dossier\/(\d+)(?:\/(?:\d{4}|alltime))?$/, first: m => ({ packs: [CORE, playerPack(m[1])], json: ['history.json'] }) },
  { pattern: /^top10\/(?:ballots|plays)$/, first: () => ({ packs: [CORE], json: [] }) },
];

/** The data a page address's first view needs, or null for a page the new client doesn't draw. */
export function firstData(pathname: string, search = ''): First | null {
  const path = pathname.replace(/^\/+|\/+$/g, '');
  for (const route of ROUTES) {
    const m = path.match(route.pattern);
    if (m) return route.first(m, new URLSearchParams(search));
  }
  return null;
}
