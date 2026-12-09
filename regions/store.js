// Storage for players' regions, in the ECONOMY database next to Bananas (the one D1 database the signed-in endpoints
// already have):
//
//   player_regions  one row per osu! id with a region: its code (regions/regions.js), when it was last changed, and
//                   `source`, who said so: 'player' (they picked it on Settings) or 'osuworld' (their starting region,
//                   taken from their osu!world profile: regions/osuworld.js). A player's own word is final: a row of
//                   theirs is never changed by an import, and one who picks "none" keeps a row with region '', so
//                   the next import doesn't bring the region back.
//
// A region is what a player says about themself, and public: the profile shows it. Nothing else is kept with it.
// Free plan: reading everyone's is one row per player with one (a few hundred at most), and a change is one row
// written, or none when it's what they had.

import { isRegion } from './regions.js';

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS player_regions (osu_id INTEGER PRIMARY KEY, region TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'player', updated INTEGER NOT NULL)",
];
/** The table as one statement, for the import's SQL (regions/osuworld.js), which may run before any request has. */
export const TABLE_SQL = SCHEMA[0];

const ready = new WeakMap();
/**
 * Creates the table on first use, once per worker instance. economy/migrations/0005_regions.sql has the same, to run by
 * hand; this is the safety net, as in economy/store.js.
 */
export function ensureSchema(db) {
  if (!ready.has(db)) ready.set(db, db.batch(SCHEMA.map(sql => db.prepare(sql))).catch(e => { ready.delete(db); throw e; }));
  return ready.get(db);
}

const nowSec = () => Math.floor(Date.now() / 1000);

/**
 * Everyone's region, { regions: { [osu id]: code }, imported: [osu id] }: `imported` lists those whose region is
 * still the one osu!world gave them. A code that's no longer on the list is left out, as is a player who picked none.
 */
export async function all(db) {
  await ensureSchema(db);
  const { results } = await db.prepare('SELECT osu_id, region, source FROM player_regions').all();
  const regions = {};
  const imported = [];
  for (const row of results) {
    if (!isRegion(row.region)) continue;
    regions[row.osu_id] = row.region;
    if (row.source !== 'player') imported.push(row.osu_id);
  }
  return { regions, imported };
}

/** A player's region, or null when they picked none (or one that's no longer on the list). */
export async function read(db, osuId) {
  await ensureSchema(db);
  const row = await db.prepare('SELECT region FROM player_regions WHERE osu_id = ?').bind(osuId).first();
  return row && isRegion(row.region) ? row.region : null;
}

/**
 * Keeps the region a player picked (a code on the list, or null for none), as their own word from now on. Picking
 * what's already theirs writes nothing.
 */
export async function write(db, osuId, region, now = nowSec()) {
  await ensureSchema(db);
  await db.prepare(`INSERT INTO player_regions (osu_id, region, source, updated) VALUES (?1, ?2, 'player', ?3)
    ON CONFLICT (osu_id) DO UPDATE SET region = excluded.region, source = 'player', updated = excluded.updated
    WHERE region != excluded.region OR source != 'player'`)
    .bind(osuId, region ?? '', now).run();
}

/**
 * The statement that gives a player (?1) their starting region (?2) from an import (?3, at ?4): a new row, or a change
 * to the one the same import made before. A row that is the player's own is left as it is.
 */
export const IMPORT_SQL = 'INSERT INTO player_regions (osu_id, region, source, updated) VALUES (?1, ?2, ?3, ?4) '
  + 'ON CONFLICT (osu_id) DO UPDATE SET region = excluded.region, updated = excluded.updated '
  + 'WHERE source = excluded.source AND region != excluded.region';

/**
 * Gives players their starting region from `source` ('osuworld'): `regions` is { [osu id]: code }. A player with a
 * row of their own (a pick, or "none") keeps it; one imported before follows the source when it has changed. Returns
 * how many rows were written.
 */
export async function importRegions(db, regions, source, now = nowSec()) {
  await ensureSchema(db);
  const rows = Object.entries(regions).filter(([id, code]) => Number.isSafeInteger(Number(id)) && Number(id) > 0 && isRegion(code));
  let written = 0;
  // Well inside D1's limit on statements per batch.
  for (let i = 0; i < rows.length; i += 50) {
    const out = await db.batch(rows.slice(i, i + 50).map(([id, code]) => db.prepare(IMPORT_SQL).bind(Number(id), code, source, now)));
    written += out.reduce((n, result) => n + (result?.meta?.changes ?? 0), 0);
  }
  return written;
}
