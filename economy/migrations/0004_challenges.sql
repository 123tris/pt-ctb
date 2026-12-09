-- Community challenges: challenges players make for each other (a list of maps, points per grade, a target, prizes).
-- challenges/store.js explains the table and its columns. Their bananas need nothing new: the fee and the stake, the
-- prizes and the refund are rows in `requests` with kinds challenge.create, challenge.payout and challenge.refund.
--
-- Run ONCE against the live database, before or after deploying the code that needs it:
--   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0004_challenges.sql
-- Try it on a local copy first by leaving out --remote. Running it twice changes nothing.
-- The deployed code makes the same table on its first request if this was skipped (challenges/store.js, ensureSchema).

CREATE TABLE IF NOT EXISTS challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT, creator INTEGER NOT NULL, title TEXT NOT NULL, note TEXT, maps TEXT NOT NULL,
  points TEXT NOT NULL, target INTEGER NOT NULL, fresh INTEGER NOT NULL DEFAULT 0, days INTEGER NOT NULL, prizes TEXT NOT NULL,
  stake INTEGER NOT NULL DEFAULT 0, fee INTEGER NOT NULL DEFAULT 0, rest INTEGER NOT NULL DEFAULT 0, house TEXT,
  request TEXT, status TEXT NOT NULL, reason TEXT, created INTEGER NOT NULL, day TEXT NOT NULL,
  opened INTEGER, ends INTEGER, closed INTEGER, winners TEXT NOT NULL DEFAULT '[]', standings TEXT NOT NULL DEFAULT '[]',
  boards TEXT NOT NULL DEFAULT '{}', stamp INTEGER NOT NULL DEFAULT 0, complete INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 0, token TEXT);
CREATE INDEX IF NOT EXISTS challenges_by_status ON challenges (status, id);
CREATE INDEX IF NOT EXISTS challenges_by_creator ON challenges (creator, id);
CREATE UNIQUE INDEX IF NOT EXISTS challenges_by_house ON challenges (house) WHERE house IS NOT NULL;
