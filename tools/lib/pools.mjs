// Tournament map pools (pools.json), for the site's tournament organisers to build a pool from: the maps osu!catch
// tournaments have played, how often and with which mods, and the pools of the tournaments themselves. From the bot's
// Hill/tournament-maps.json (osu! Tournament Rating's data, which King of the hill picks its maps from; the bot's
// Docs/tournaments-contract.md §5), with the titles the exporter already has. No DOM, no osu! calls.
//
// The bot's file is { refreshed, maps: [{ osuId, setId, sr, srHR?, srDT?, ruleset, tournaments, games, topMods: [{ mod,
// percentage }] }], pools?: { "<o!TR tournament id>": { name, maps: [{ osuId, setId, sr, ruleset, games, mods: { NM: 3 } }] } },
// convertPools: the same without `ruleset`, with the converts only }. `pools` is read when the bot writes one (with a
// tournament in it), `convertPools` until then.

import { isoTime } from './build.mjs';

/** A tournament is listed when this many of its maps are in the file. */
export const MIN_POOL = 5;
/** The mods a map's games are counted under, in the order ties go; a game with any other mod is free mod's. */
const MODS = ['NM', 'HD', 'HR', 'DT'];
const FREE = 'FM';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const osuId = v => (Number.isSafeInteger(v) && v > 0 ? v : null);
const count = v => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
const round = (n, places = 0) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10 ** places) / 10 ** places : null);
const time = iso => {
  const t = typeof iso === 'string' ? isoTime(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};
const text = (v, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
/** A share of a map's games, as a whole percentage. */
const percent = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
/** The map's own ruleset (0 osu!standard, 2 catch) when the entry says, else null. */
const rulesetOf = e => (Number.isSafeInteger(e?.ruleset) ? e.ruleset : null);

/** A pool entry's games by mod: [NM, HD, HR, DT, every other mod]. */
function modGames(mods) {
  const games = [0, 0, 0, 0, 0];
  for (const [mod, n] of Object.entries(isObject(mods) ? mods : {})) games[MODS.includes(mod) ? MODS.indexOf(mod) : MODS.length] += count(n);
  return games;
}

/** The mod most of an entry's games were played with: NM, HD, HR, DT or FM, the first of them when tied. */
const topMod = games => [...MODS, FREE][games.indexOf(Math.max(...games))];

/**
 * pools.json, or null when the bot has no tournament maps (then there's no file):
 *
 *   { stamp, maps: [[id, set, artist, title, version, mapper, stars, starsHR, starsDT, bpm, length, tournaments, games,
 *     [nm, hd, hr, dt], convert, players]], tournaments: [[id, name, [[map, mod]]]], banned: [id] }
 *
 * `stamp` is when the bot last refreshed its file (unix seconds; 0 when it doesn't say).
 *
 * `maps`, by id: every map of the bot's `maps` that a tournament played (`tournaments` or `games` above 0) and every
 * other map a pool names, as long as `metaOf(id)` has its title (a beatmap as the bot's cache holds one, or null) and
 * it isn't banned. `stars` is the bot's catch star rating, `starsHR` and `starsDT` the same with Hard Rock and Double
 * Time (null until the bot works them out); `bpm` and `length` (seconds) are the beatmap's. `tournaments` and `games`
 * are how many tournaments played it and how many games in all; [nm, hd, hr, dt] the percentage of those games with each
 * mod. For a map only a pool names, these are counted from the pools: the pools naming it, their games on it, and
 * each mod's share of them. `convert` is 1 for an osu!standard map; `players` is `playersOn(id)`, how many players
 * here have a score on it.
 *
 * `tournaments`, by name: each tournament's maps that are in `maps`, in the bot's order, each with the mod most of its
 * games there were played with (NM, HD, HR or DT, in that order when tied; any other mod counts as FM). A tournament
 * with fewer than MIN_POOL of them is left out.
 *
 * `banned`: every beatmap id on the bot's banned list, ascending.
 */
export function poolsBlock({ data, metaOf, banned = new Set(), playersOn = () => 0 }) {
  if (!isObject(data)) return null;

  // The bot's own row per map (the first, if it lists one twice).
  const listed = new Map();
  for (const m of Array.isArray(data.maps) ? data.maps : []) {
    const id = osuId(m?.osuId);
    if (id && !listed.has(id)) listed.set(id, m);
  }
  const played = m => count(m.tournaments) > 0 || count(m.games) > 0;

  // The tournaments' pools: `pools` once the bot writes one, the converts' pools until then.
  const full = isObject(data.pools) && Object.keys(data.pools).length > 0;
  const source = full ? data.pools : isObject(data.convertPools) ? data.convertPools : {};
  const pools = [];
  const named = new Map(); // map id → { first, tournaments, games, mods }: what the pools say about it
  const taken = new Set();
  for (const [key, t] of Object.entries(source)) {
    const id = osuId(Number(key));
    if (!id || taken.has(id) || !isObject(t)) continue;
    taken.add(id);
    const entries = [];
    const seen = new Set();
    for (const e of Array.isArray(t.maps) ? t.maps : []) {
      const map = osuId(e?.osuId);
      if (!map || seen.has(map)) continue;
      seen.add(map);
      const games = modGames(e.mods);
      entries.push([map, topMod(games)]);
      const all = named.get(map) ?? named.set(map, { first: e, tournaments: 0, games: 0, mods: [0, 0, 0, 0, 0] }).get(map);
      all.tournaments++;
      all.games += count(e.games);
      games.forEach((n, i) => { all.mods[i] += n; });
    }
    pools.push([id, text(t.name) ?? `#${id}`, entries]);
  }

  const rows = new Map();
  const add = (id, entry, tournaments, games, mods, convert) => {
    const raw = banned.has(id) ? null : metaOf(id);
    if (!raw) return;
    rows.set(id, [
      id, raw.beatmapset_id || osuId(entry.setId) || 0, raw.artist || '', raw.title || '', raw.version || '', raw.creator || '',
      round(entry.sr, 2) ?? 0, round(entry.srHR, 2), round(entry.srDT, 2), raw.bpm ?? 0, raw.hit_length ?? 0,
      tournaments, games, mods, convert, playersOn(id),
    ]);
  };
  for (const [id, m] of listed) {
    if (!played(m)) continue;
    const top = Array.isArray(m.topMods) ? m.topMods : [];
    add(id, m, count(m.tournaments), count(m.games), MODS.map(mod => percent(top.find(x => x?.mod === mod)?.percentage)), rulesetOf(m) === 0 ? 1 : 0);
  }
  for (const [id, all] of named) {
    // A map the bot lists without a tournament or a game keeps its star ratings from there.
    const own = listed.get(id);
    if (own && played(own)) continue;
    const total = all.mods.reduce((sum, n) => sum + n, 0);
    const ruleset = rulesetOf(own) ?? rulesetOf(all.first) ?? (full ? 2 : 0);
    add(id, own ?? all.first, all.tournaments, all.games, MODS.map((_, i) => (total ? Math.round((all.mods[i] * 100) / total) : 0)), ruleset === 0 ? 1 : 0);
  }

  return {
    stamp: time(data.refreshed) ?? 0,
    maps: [...rows.values()].sort((a, b) => a[0] - b[0]),
    tournaments: pools.map(([id, name, entries]) => [id, name, entries.filter(([map]) => rows.has(map))])
      .filter(t => t[2].length >= MIN_POOL)
      .sort((a, b) => a[1].localeCompare(b[1]) || a[0] - b[0]),
    banned: [...banned].filter(id => Number.isSafeInteger(id) && id > 0).sort((a, b) => a - b),
  };
}
