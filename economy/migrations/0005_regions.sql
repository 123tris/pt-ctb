-- Players' regions: where in Portugal each player says they're from (regions/regions.js has the list). One row per
-- player with one, from their own pick on Settings or, to start with, from osu!world (node tools/regions-seed.mjs);
-- regions/store.js explains the table.
--
-- Run ONCE against the live database, before or after deploying the code that needs it:
--   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0005_regions.sql
-- Try it on a local copy first by leaving out --remote. Running it twice changes nothing.
-- The deployed code makes the same table on its first request if this was skipped (regions/store.js, ensureSchema).

CREATE TABLE IF NOT EXISTS player_regions (
  osu_id INTEGER PRIMARY KEY, region TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'player', updated INTEGER NOT NULL);
