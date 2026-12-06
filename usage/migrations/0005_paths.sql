-- Usage dashboard: each session row keeps the pages it opened, in order (sessions.pages, usage/store.js pathOf), so the
-- People view reads one row per session instead of every event of its range (usage/insights.js, peopleReport).
--
-- Run ONCE against the live database, before deploying the code that needs it (SETUP-HOSTING.md, "Usage counts"):
--   npx wrangler d1 execute ptctb-usage --remote --file=usage/migrations/0005_paths.sql
-- Try it on a local copy first by leaving out --remote. A second run fails at the ALTER with "duplicate column name";
-- the column is there, so that's harmless.
-- If this is skipped, the deployed code adds the column on its first request, but sessions from before it have no
-- pages: the funnels, "which page comes next" and what players open then only cover sessions from the release on.
--
-- Cost, once: reads the page views and finished games of the last 180 days and writes one row per session that has any
-- (625 of 682 sessions on a copy of the data on 6 December 2026).

ALTER TABLE sessions ADD COLUMN pages TEXT NOT NULL DEFAULT '';

-- The same lines pathOf writes: 'name', 'name<tab>obj' for a page about a player or map, 'game:name' for a game.
UPDATE sessions SET pages = substr(p.pages, 1, 4000)
FROM (
  SELECT sid, group_concat(CASE WHEN kind = 'game' THEN 'game:' || name WHEN obj != '' THEN name || char(9) || obj ELSE name END,
    char(10) ORDER BY ts, rowid) AS pages
  FROM events
  WHERE env IN ('prod', 'dev', 'preview') AND kind IN ('view', 'game') AND sid != ''
  GROUP BY sid
) AS p
WHERE sessions.sid = p.sid AND sessions.pages = '';
