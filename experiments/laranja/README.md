# Laranja

ptcatch.com made again from scratch, around one question: which map do I play next? It's an **experiment** on
dev.ptcatch.com, there to hear what people think, and not the next version of the site
([the rule](../README.md#the-rule)).

The idea: Portugal has a goal, a clear on every ranked osu!catch map. Home shows the maps still left as fruit in the air,
and the bowl under them picks the stars you play. Every page leads to a map, and every map to the game.

## What's real, and what isn't

- **The data is real and live**, read from data.ptcatch.com like the site's. Three small files are worked out from the
  map boards at every build (`made.mjs`), and `js/data.js` brings them up to date from the live files. For who holds each
  #1 that's the activity feed, which goes back about twelve days: after two weeks without a build a few in "Take a #1"
  go stale, and any push to `dev` sets them right.
- **"Sign in with osu!" is the site's own.** Looking as any other player works without it, as everything shown is public.
- **"To play" stays in the browser.** On the real site it would follow the sign-in from phone to PC.
- **Left out:** Portuguese, games, Top 10, records, tournaments, duels, Bananas, the shop, settings and regions, link
  previews on Discord, and automated tests. Addresses it doesn't have lead to the same one on ptcatch.com.

## Running it

`node experiments/laranja/serve.mjs`, then <http://127.0.0.1:8150/>. It serves the source files as they are, so an edit
shows on the next reload. Only a build has the sign-in and the security headers: try one before pushing
([how](../README.md#changing-what-dev-shows)).

## If it wins

It gets rebuilt in `web/`. What that has to add, beyond the list of what's left out:

- the export writes what `made.mjs` works out: who holds each #1, every ranked map, and cleared maps by stars;
- "To play" gets a place on the server.
