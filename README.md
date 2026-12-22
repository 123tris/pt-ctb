# PT-CTB

*The site of Portugal's osu!catch community:* leaderboards, profiles, the Dan course, challenges, games and records,
built from the data the [PT-CTB Discord bot](https://github.com/123tris/PT-CTB-Discord-Bot) collects.

It is a static site served by Cloudflare Pages at <https://ptcatch.com>, which builds it from this repo on every push
(the new client is bundled with esbuild, the build's one dependency). The old GitHub Pages address forwards there. Pages
are in English, or in European Portuguese for visitors who pick PT in the header (`web/src/client/i18n.ts`; the
strings are in `assets/js/core/pt.js`).

## How it works

```
PT-CTB-Bot-Data (private)  ──engine/ (C#)──►  data/*.json, data/packs/  ──publish.ps1 (R2)──►  https://data.ptcatch.com
                                                     site code  ──Cloudflare Pages──►  https://ptcatch.com (reads the data)
```

The site has been rebuilt for speed beside the old one: a new TypeScript client (`web/`, [web/README.md](web/README.md))
reads binary packs the engine writes and draws every page, and the header, menus, search and sign-in around them. The
old client (`assets/js`) is kept as the fallback: where the new one can't load (the github.io copy, served from the
repo as it is) and for data without packs.

- The data engine (`engine/`, C#) reads the bot's private data folder (`../PT-CTB-Bot-Data` by default) and writes
  the public JSON under `data/`. `tools/export.mjs` writes the same files in Node: it's the original, and the two are
  kept identical (`npm run engine:parity`). Only home-country players' public osu! data is exported: usernames, scores
  and profile stats. Discord ids, the verification log and per-user settings are never read.
- `--fetch-titles` looks up maps the bot's cache only knows by id on the osu! API, using the bot's own osu! app
  (`OSU_CLIENT_ID`/`OSU_CLIENT_SECRET`, or the bot's user-secrets). Results are cached in `state/beatmaps.json`, so
  each map is fetched once.
- `state/state.json` remembers the previous export, which is how the activity feed spots overtakes and pp milestones,
  and which map was picked for each week's challenge. `data/history.json` keeps one pp point per player per day.
- Files are only rewritten when their content changes, and `publish.ps1` uploads only new files to R2 (under
  content-hashed names, `meta.json` last), so an export with nothing new sends nothing. `data/` and `state/` aren't in
  git; R2 keeps them (state in a private bucket), and `publish.ps1` restores them into a fresh checkout.

`assets/js/core/model.js` defines the data shapes (score and beatmap tuples, categories, mods, the catch pp formula)
and is imported by both the exporter and the pages, so the two can't drift apart.

## Pages

| Route | What |
|---|---|
| `/` | Home: top 5s, map of the week, latest activity, how to join |
| `/rankings/{converts,loved,ranked,mods,plays}` | Leaderboards, osupepe-style mod rankings, and the country's top plays (by source and mod). Converts, Loved and Ranked take `?region={code}`: one region's players, ranked among themselves |
| `/rankings/ranked/{year}` | The Ranked tab by year ranked: pp from plays on the maps ranked (or approved) that year alone, catch maps and converts alike, each map's best-pp play weighted as osu! does (no bonus pp). From the years pack (`engine/…/Export/Build.Years.cs`) |
| `/players`, `/player/{id}/{tab}` | Player list (the header search's "all results", not in the nav; `?region={code}` for one region's players) and profiles (scores, Dan, pp history, the player's region) |
| `/maps`, `/map/{id}` | Map search and per-map Portuguese leaderboards |
| `/activity`, `/activity?view={plays,week}` | Community: snipes, top plays, Dan passes, overtakes (`?kind=` for one kind); recent plays; the bot's weekly recap |
| `/history` | Community's Ranking history: Portugal's osu!catch top 10 on any day over the years (`?date=`), one player followed over the years (`?player=`, `?chart=position`), who was #1 and the days in the top 10. From a file in the repo, and the days since then from the export (below) |
| `/challenges/{week,dan,targets}` | This week (map of the week); the Dan course (`?stage={n}`; old `/dan` links redirect here); snipe targets (vulnerable #1s, bounties, one-player maps, unclaimed) |
| `/challenges/duels`, `/duel/{id}` | Duels: rated 1v1s played in osu! lobbies (the ladder, duels being played, the latest results), and each duel round by round, the link the bot posts with a result. Only once the bot writes `Duels/` |
| `/challenges/community`, `/challenge/{id}`, `/challenge/new` | Community challenges: point races players make for each other (a list of maps, points for your grade on each, prizes for the first to reach the target: bananas the bot holds, or something the creator hands over, like osu! supporter). Posting one costs 2,000 bananas; the site's own (`challenges/house.js`) are free and paid by the house. The list, each challenge's standings, and the creator's form. From the site's endpoints (`challenges/`), not the export |
| `/glossary` | pp, converts, grades, mods and the community's words, for newcomers |
| `/games/{guess,higher-lower}` | Guess the map from its cover; higher or lower |
| `/calculator` | Catch pp calculator and "what if" pp gain |
| `/compare/{a}/{b}` | Head to head |
| `/records` | Records and community stats, with the regions board (players, official pp and best player per region) |
| `/rankings/kings` | King of each whole-star range (10★ and above combined), with separate catch and convert boards; tied totals share the title. `?stars=6&src=converts` is one range's full board: everyone with a #1 there, ties sharing a rank |
| `/recap/{id}/{year}` | A player's year in review |
| `/commands`, `/verify` | Bot commands (with where the bot's map links open in this browser), how `/verify` works |
| `/settings` | This browser's settings: where the bot's map links open, the language, song preview volume, motion, the osu! sign-in (with your region and the snipe shield) and usage counting |
| `/b/{map id}`, `/maplinks/{osu,ptcatch}` | Not pages: the map links the bot posts, and the switch for where they open (below) |

Filters, sort and page are kept in the address's query (e.g. `/maps?q=freedom&cat=r&page=2`), so Back and shared links
restore them. Old `#/…` addresses still work: the site turns them into the path. Every page address gets index.html from
`functions/[[path]].js`, with the page's own title, description and picture in its `<head>` (`embed/embed.js`), so a
link posted on Discord previews that page: a player's rank and pp, a map's stars and #1, a leaderboard's description.

The bot links maps as `/b/{map id}` rather than osu!'s address, and whoever clicks decides where those go
(`functions/b/[id].js`, code in `maplinks/maplinks.js`): the map's page here by default, or osu!'s page for it once they
choose that. Discord doesn't say who clicked, so the choice is the browser's `maplinks` cookie, set by
`/maplinks/{osu,ptcatch}`: followed as a link from the map page the first time a bot link lands there, or from the
bot's `!maplinks` (which lands on Settings' map links, saying it's saved), and asked with a POST by the Settings page,
which stays where it is. A map the site has nothing on (no plays, no challenge running on it) always goes to osu!.

### The ranking history's data

`/history` draws one file, `assets/ranking-history/timeline.json` (about 40 KB compressed), which is in the repo and
loaded on that page only. It's made in another project, "Portugal History Ranking Scraper", out of archived rankings and
profiles. To take a new copy of it:

```powershell
node tools/import-history.mjs "<the project>\data\timeline.json"
npm test
```

Then commit the two files it wrote, the data and its address (`web/src/gen/ranking-history.ts`). The address has the
content's hash in it, so nobody is shown an old copy, and the new data is live with the next deploy. The script checks
the file first: if anything in it would mislead or break the page, it says what and changes nothing. It also says what
is different from the file before, and when the page's own words about the sources need another look.
`tools/lib/ranking-history.mjs` describes the format.

The `monthly_plays.json` beside the timeline (each player's plays a month, from their osu! profile, all modes together)
goes in with it, as of the timeline's last day: the page marks a player inactive in any month with under 100 plays
(`ACTIVE_PLAYS` in `web/src/ui/ranking-history.ts`), and in the month the counts end in, under its share of 100 so far.
Without that file nobody is marked, and the script says so. Another file can be named after the timeline.

From 17 December 2026 on, the export adds each day itself (`ranking-days.json`, with the rest of the data on R2; its
record is in `state/state.json`), so the history goes on without a commit or a deploy. A day's ranking is the last
complete one the bot read from osu! that UTC day: ten places, each held by one player. Today's shows as soon as it's read,
and changes until midnight UTC. A finished day without a complete reading gets the players in order of the pp they had
then, marked as estimated; a day the bot read nothing has the ranking before it, held for up to 14 days.
`tools/lib/ranking-days.mjs` has the rules, and the engine the same ones (`Export/Build.RankingDays.cs`). The page adds
only the days after the file's last one: a newer file takes over the days it has, with nothing to change in the export.

## Running it

```powershell
npm run export            # node --max-old-space-size=4096 tools/export.mjs
npm run serve             # http://localhost:8080/ (live data; add -- --local-data for data/, or -- --local-data <export folder>)
npm run build             # dist/: what Cloudflare Pages publishes (tools/build-site.mjs, with the web client)
npm test                  # all tests
npm run typecheck         # the web client's TypeScript
npm run perf              # where page loads spend their time, against perf/budgets.json (tools/perf.mjs; once: npx playwright install chromium)
node tools/i18n-check.mjs   # Portuguese strings that are missing or no longer used
.\publish.ps1             # on main only: export (with --fetch-titles), upload what changed to R2
.\install-publish-task.ps1   # run publish.ps1 every 15 minutes
node tools/r2-sync.mjs status   # R2 usage against the free-tier caps
npm run engine:parity     # the C# engine against tools/export.mjs, byte for byte (engine/README.md)
.\publish.ps1 -Node       # publish with the Node exporter instead of the C# engine
```

`engine/` is the site's data engine in C# (.NET 10), which `publish.ps1` exports with: the same export as
`tools/export.mjs`, byte for byte, about 4x faster. It's the first step of the performance rebuild; [engine/README.md](engine/README.md) says how it's laid out and
how it's kept in step with the Node exporter.

Needs Node 18+. Settings that aren't data (the Discord invite link, the site's addresses) live in
`assets/js/config.js`; the per-branch ones are filled in by the build.

## Branches, hosting and "Sign in with osu!"

`main` is the release site, <https://ptcatch.com>, and `dev` is <https://dev.ptcatch.com>, where people try things out:
design experiments above all (`experiments/` on `dev`), one at a time in place of the site. Cloudflare Pages builds both
on every push. Work happens on branches off `main` and is released by merging them into `main`. `dev` isn't merged into
`main`: an experiment stays one, however finished it looks there ([AGENTS.md](AGENTS.md)). Both read the same data from
<https://data.ptcatch.com> (Cloudflare R2), which publish.ps1 updates from `main` only, with hard caps that keep it
inside R2's free tier.

Cloudflare Pages publishes only what `tools/build-site.mjs` copies to `dist/` (the pages, `assets/` and `_headers`),
so `tools/` and the scripts stay private. The same script applies each branch's settings:
address, DEV marker and noindex on dev, sign-in (on unless the `SIGN_IN` build variable is `0`). `_headers` sets the security and
cache headers.
`functions/auth/` (code in `signin/oauth.js`) runs osu!'s OAuth on the site's own address, because the exchange
needs a client secret a static page can't hold. Visitors get back their osu! id and name and a 30-day session
token (`signin/session.js`). That sign-in is the only way the site knows who "you" are (highlighted rows, the You
menu) and what Bananas 🍌, the community's play money, runs on:
`functions/api/{daily,wallet,economy}/` (code in `economy/`) run the paying daily game and queue spending requests in
D1 for the bot, which is the bank and pulls them every 15 minutes. The setup steps (Pages project, domains, branches, R2 data, osu! apps, secrets) are in
[SETUP-HOSTING.md](SETUP-HOSTING.md).

**Regions.** A signed-in player can say where in Portugal they're from on Settings: one of the 18 districts, Açores
or Madeira (`regions/regions.js` is the whole list; edit it there). It shows on their profile, filters the Converts,
Loved and Ranked leaderboards and the players list, and feeds the regions board on Records. The site keeps it, in the
Bananas database (`regions/`, `functions/api/regions/`: `GET /api/regions` is everyone's, `PUT /api/regions/mine` sets
yours), so the export and the bot know nothing about it, and pages never wait for it: they draw without regions and
add them when the answer comes. Starting regions come from [osu!world](https://osuworld.octo.moe/), where players
place themselves (`tools/regions-seed.mjs`, `regions/osuworld.js`). osu!world splits Portugal into 7 larger regions.
Three are a region here too (Algarve is Faro; Açores; Madeira); a player in one of the other four starts in its most
populous district (North: Porto, Central: Leiria, Lisbon area: Lisboa, Alentejo: Santarém), a guess they can correct
on Settings. An import never changes a region its player picked or cleared here.
