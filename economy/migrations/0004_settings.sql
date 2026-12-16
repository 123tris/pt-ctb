-- Settings on the osu! account (economy/store.js explains the table): where the bot's map links open, the score-card style
-- and the bot's receipt DMs, written by the site's Settings page and by the bot's ack.
--
-- Run ONCE against the live database, before or after deploying the code that needs it:
--   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0004_settings.sql
-- Running it twice changes nothing. If it's skipped, the code makes the table on its first request (economy/store.js,
-- ensureSchema).

CREATE TABLE IF NOT EXISTS settings (
  osu_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (osu_id, key)) WITHOUT ROWID;
