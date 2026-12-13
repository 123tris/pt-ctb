-- Tournaments: brackets of 1v1, 2v2 or 3v3 matches that players organise, each match run by the bot as a duel.
-- tournaments/store.js explains the tables and their columns. Their bananas need nothing new: the posting fee and the
-- prize money, entry fees, refunds and prizes are rows in `requests` with kinds tournament.open, tournament.enter,
-- tournament.refund and tournament.pay. map_attributes keeps what the osu! API said of a map (tournaments/data.js).
--
-- Run ONCE against the live database, before or after deploying the code that needs it:
--   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0006_tournaments.sql
-- Try it on a local copy first by leaving out --remote. Running it twice changes nothing.
-- The deployed code makes the same tables on its first request if this was skipped (tournaments/store.js, ensureSchema).

CREATE TABLE IF NOT EXISTS tournaments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, creator INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL, bracket TEXT NOT NULL, places INTEGER NOT NULL, third INTEGER NOT NULL DEFAULT 0, seeding TEXT NOT NULL,
  mode TEXT NOT NULL, rank_limit INTEGER, close INTEGER, fee INTEGER NOT NULL DEFAULT 0, prize INTEGER NOT NULL DEFAULT 0,
  split INTEGER NOT NULL DEFAULT 1, extra TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, reason TEXT, request TEXT,
  seeds TEXT NOT NULL DEFAULT '[]', team_seq INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, sent INTEGER, opened INTEGER,
  drawn INTEGER, ended INTEGER, standings TEXT, brief TEXT NOT NULL DEFAULT '{}', rev INTEGER NOT NULL DEFAULT 0, token TEXT);
CREATE INDEX IF NOT EXISTS tournaments_by_status ON tournaments (status, id);
CREATE INDEX IF NOT EXISTS tournaments_by_creator ON tournaments (creator, id);
CREATE TABLE IF NOT EXISTS tournament_rounds (
  tournament INTEGER NOT NULL, n INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', covers TEXT NOT NULL DEFAULT '[]', first TEXT, last TEXT,
  best_of INTEGER NOT NULL, bans INTEGER NOT NULL DEFAULT 0, maps TEXT, ready INTEGER NOT NULL DEFAULT 0, show TEXT NOT NULL DEFAULT 'before',
  shown INTEGER, rolled TEXT, rules TEXT, PRIMARY KEY (tournament, n)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS tournament_pool_maps (
  tournament INTEGER NOT NULL, round INTEGER NOT NULL, slot TEXT NOT NULL, mod TEXT NOT NULL, map INTEGER NOT NULL, set_id INTEGER,
  stars REAL, approx INTEGER NOT NULL DEFAULT 0, length INTEGER, bpm INTEGER, convert INTEGER NOT NULL DEFAULT 0, artist TEXT, title TEXT,
  version TEXT, mapper TEXT, src TEXT NOT NULL DEFAULT 'own', kept INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0,
  events INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tournament, round, slot)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS tournament_teams (
  tournament INTEGER NOT NULL, id INTEGER NOT NULL, name TEXT NOT NULL, captain INTEGER NOT NULL, seed INTEGER, status TEXT NOT NULL,
  place INTEGER, complete INTEGER, created INTEGER NOT NULL, PRIMARY KEY (tournament, id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS tournament_players (
  tournament INTEGER NOT NULL, osu_id INTEGER NOT NULL, team INTEGER, status TEXT NOT NULL, request TEXT, held INTEGER NOT NULL DEFAULT 0,
  reason TEXT, at INTEGER NOT NULL, PRIMARY KEY (tournament, osu_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tournament_players_by_player ON tournament_players (osu_id, tournament);
CREATE INDEX IF NOT EXISTS tournament_players_paying ON tournament_players (request) WHERE status = 'paying';
CREATE TABLE IF NOT EXISTS tournament_invites (
  tournament INTEGER NOT NULL, team INTEGER NOT NULL, osu_id INTEGER NOT NULL, inviter INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (tournament, team, osu_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tournament_invites_by_player ON tournament_invites (osu_id, tournament);
CREATE TABLE IF NOT EXISTS tournament_matches (
  tournament INTEGER NOT NULL, n INTEGER NOT NULL, br TEXT NOT NULL, pos INTEGER NOT NULL, round INTEGER, team0 INTEGER, team1 INTEGER,
  feed0 TEXT, feed1 TEXT, status TEXT NOT NULL, time INTEGER, prop_by INTEGER, prop_time INTEGER, duel INTEGER, mp INTEGER,
  points0 INTEGER, points1 INTEGER, won INTEGER, reason TEXT, live TEXT, gone INTEGER, PRIMARY KEY (tournament, n)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tournament_matches_by_time ON tournament_matches (status, time);
CREATE TABLE IF NOT EXISTS map_attributes (
  map INTEGER NOT NULL, mods TEXT NOT NULL DEFAULT '', stars REAL, info TEXT, at INTEGER NOT NULL, PRIMARY KEY (map, mods)) WITHOUT ROWID;
