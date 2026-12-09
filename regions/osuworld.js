// Players' starting regions, from osu!world (https://osuworld.octo.moe/): a community site where osu! players say which
// region of their country they're from. A player it knows starts here with that region, until they pick their own on
// Settings (regions/store.js: an import never changes a player's own row). node tools/regions-seed.mjs runs this.
//
// osu!world splits Portugal into seven regions (NUTS II: PT11 North, PT16 Central, PT17 Lisbon Metropolitan Area, PT18
// Alentejo, PT15 Algarve, PT20 Azores, PT30 Madeira), and this site into districts (regions/regions.js). Only three of
// its regions are a region here too: the Algarve is the district of Faro, and the two autonomous regions are
// themselves. A player in one of the other four could be from any of several districts, so they start with none.
//
// Its API has no documentation: these are the addresses its own pages read. A region's players come a page at a time
// per game mode, { top: [{ id, username, … }], pages }; a player is listed under each mode they have a rank in, so every
// mode is read to find them all.

export const OSUWORLD = 'https://osuworld.octo.moe/';

/** osu!world's region ids that are one region here: [its id, this site's code]. */
export const OSUWORLD_REGIONS = [['PT15', 'faro'], ['PT20', 'acores'], ['PT30', 'madeira']];

const MODES = ['fruits', 'osu', 'taiko', 'mania'];
/** Pages read per region and mode at most: far more than Portugal fills, so a reply that never ends can't loop. */
const MAX_PAGES = 200;

/**
 * Every player osu!world has in a region this site has too, as { [osu id]: region code }. `fetchJson(url)` gets a page
 * (it may throw: the import then stops, having changed nothing); `pause()` waits between requests, to go easy on a
 * site that isn't ours. A player osu!world lists in two regions (it shouldn't) keeps the first.
 */
export async function osuWorldRegions(fetchJson, { pause = async () => {}, base = OSUWORLD } = {}) {
  const regions = {};
  for (const [theirs, ours] of OSUWORLD_REGIONS) {
    for (const mode of MODES) {
      for (let page = 1, pages = 1; page <= Math.min(pages, MAX_PAGES); page++) {
        const body = await fetchJson(`${base}api/PT/${theirs}/top/${mode}?page=${page}`);
        if (!body || !Array.isArray(body.top)) throw new Error(`osu!world's answer for ${theirs} (${mode}, page ${page}) isn't a list of players.`);
        for (const player of body.top) {
          if (Number.isSafeInteger(player?.id) && player.id > 0 && !(player.id in regions)) regions[player.id] = ours;
        }
        pages = Number.isSafeInteger(body.pages) ? body.pages : 1;
        await pause();
      }
    }
  }
  return regions;
}

/**
 * The import as SQL, for `wrangler d1 execute --file` against the live database: the table if it isn't there yet, then
 * a row per player as regions/store.js importRegions() writes them. `tableSql` and `importSql` are that file's.
 */
export function seedSql(regions, now, { tableSql, importSql }) {
  const rows = Object.entries(regions).map(([id, code]) => [Number(id), String(code)])
    .filter(([id, code]) => Number.isSafeInteger(id) && id > 0 && /^[a-z]+(-[a-z]+)*$/.test(code)).sort((a, b) => a[0] - b[0]);
  const values = { 1: id => String(id), 2: (_, code) => `'${code}'`, 3: () => "'osuworld'", 4: () => String(Math.floor(now)) };
  return `${[`${tableSql};`, ...rows.map(([id, code]) => `${importSql.replace(/\?([1-4])/g, (_, n) => values[n](id, code))};`)].join('\n')}\n`;
}
