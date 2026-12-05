-- Usage dashboard reads (usage/dashboard.js): the overview reads the anonymous daily rollup for every finished day, and
-- each query reads only the kind of row it's about. Before this, one 30-day overview read about 700,000 rows.
--
-- Run ONCE against the live database, before deploying the code that needs it (SETUP-HOSTING.md, "Usage counts"):
--   npx wrangler d1 execute ptctb-usage --remote --file=usage/migrations/0004_reads.sql
-- Try it on a local copy first by leaving out --remote. Running it again changes nothing.
-- The deployed code creates the two indexes on its first request if this was skipped (usage/store.js, ensureSchema),
-- but only this fills in the profiles and maps viewed on days rolled up before it ('_obj' rows).
--
-- Cost, once: reads every event a few times and writes one index row per event and per rollup row, plus the '_obj'
-- rows: about 61,000 rows written on a copy of the data on 6 December 2026 (48,569 events, 10,002 rollup rows, 889
-- '_obj' rows), of the free plan's 100,000 a day. Run it early in a UTC day. From then on each event costs one more row
-- written (store.js, ROWS_PER_EVENT).

-- The dashboard's queries for one kind of event read only those events.
CREATE INDEX IF NOT EXISTS events_by_kind ON events (env, kind, day);
-- The same for the rollup, whose key starts with the day.
CREATE INDEX IF NOT EXISTS rollup_by_kind ON rollup (env, kind, day);

-- Which profiles and maps were viewed, for the days already rolled up (store.js, maintain, adds them from now on).
INSERT OR IGNORE INTO rollup (day, env, kind, name, detail, n, visits, total)
  SELECT day, env, '_obj', obj, '', COUNT(*), COUNT(DISTINCT visitor), NULL
  FROM events
  WHERE env IN ('prod', 'dev', 'preview') AND kind = 'view' AND obj != ''
    AND day <= (SELECT MAX(day) FROM rollup WHERE day < date('now'))
  GROUP BY day, env, obj;
