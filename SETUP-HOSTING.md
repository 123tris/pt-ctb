# Hosting: ptcatch.com (release) and dev.ptcatch.com (development)

The site is on **Cloudflare Pages**, built from this repo on every push. Each of two long-lived branches has its own
address:

| Branch | Address | What it is |
|---|---|---|
| `main` | <https://ptcatch.com> | The release site. |
| `dev` | <https://dev.ptcatch.com> | Where people try things out, hidden from search engines: the design experiment `experiments/shown.json` names or, when it names none, the site as it is on `dev`, with a gold **DEV** tag in the top bar. |

Both read the same live data from **<https://data.ptcatch.com>**, an R2 bucket that `publish.ps1` updates every 15
minutes without a git commit or a Pages build (see "Data on R2").

"Sign in with osu!" runs as two small **Pages Functions** on each site's own address (`/auth/login`,
`/auth/callback`). They exist because osu!'s OAuth needs a client secret, which a static page can't hold.

The old address keeps working. GitHub Pages stays on and, once `leaveGithub` is on, forwards
`https://123tris.github.io/pt-ctb/#/…` to the same page on `https://ptcatch.com`. It always forwards to the release site, never to
dev. Visitors sign in again there: sign-ins are per address. The bot's `/verify` page, `https://123tris.github.io/pt-ctb-verify/`,
is a different repo and **must stay exactly where it is**. Moving it would mean changing the bot's osu! app and config
too.

Everything here is on the free plan. Pages gives 500 builds a month, used only by code pushes now that the data lives on
R2. Static traffic is unlimited. Functions get 100,000 requests a day, and one sign-in uses two. R2's free tier and the
caps that keep publishing far inside it are in "Data on R2".

## How it fits together

| File | Role |
|---|---|
| `tools/build-site.mjs` | The Pages build command. See below. |
| `_headers` | Security headers (CSP, HSTS, no framing…; `connect-src` allows `https://data.ptcatch.com`) and caching: images for a week, JS/CSS revalidated. |
| `publish.ps1`, `tools/r2-sync.mjs`, `tools/lib/r2*.mjs` | Export and upload the data to R2, within hard free-tier caps. See "Data on R2". |
| `functions/[[path]].js`, `embed/embed.js` | Every page address (`/player/123`, `/rankings/plays`…) gets index.html with that page's link preview in its `<head>`, so links posted on Discord show what the page is. Crawlers get the player's or map's name and numbers from the data (a few cached fetches); visitors get the page's fixed text with no fetch. It also puts the page's data hashes in the HTML (`web/edge/inline.ts`), so nothing waits for `meta.json`. An address that is neither a page nor a file answers 404 with index.html, where the app says so and offers the search; `404.html` is what anything but a browser opening a page gets. The build's `dist/_routes.json` keeps `/assets/*` and `/404.html` off Functions, so only page loads (the front page included) count against the free 100,000 Function requests a day. |
| `functions/auth/*.js`, `signin/oauth.js` | The sign-in endpoints. Both sites share one osu! app through the release site's callback, with a two-site allowlist. Stateless: no cookies, no database, no signing key. The osu! token is revoked straight away. |
| `assets/js/config.js` | `production` and `development` (the two addresses), `data` (`https://data.ptcatch.com/`) and `leaveGithub` are edited by hand. `home`, `signIn` and `env` are filled in by the build, per branch. |
| `assets/js/moved.js` | The forwarding from github.io to `production` (the github.io copy runs the old app; the new one has the same in `web/src/client/moved.ts`). |
| `.node-version` | Pins Node 22 for the Pages build, so it doesn't depend on Cloudflare's default. |

`tools/build-site.mjs` copies only `index.html`, `404.html`, `_headers` and `assets/` into `dist/` (about 45 files), so
`tools/`, scripts and docs are never served, and the data isn't part of a build at all. Those are whole folders, so new pages, modules, images or fonts under
`assets/` come along by themselves. It also fills in the CSP hashes for inline scripts and checks Pages' limits (20,000
files, 25 MiB per file). It then reads Cloudflare's `CF_PAGES_BRANCH` and layers per-branch settings over `config.js`,
in `dist/` only:

| | `main` | `dev` (and any other preview branch) |
|---|---|---|
| `home` | `https://ptcatch.com` | `https://dev.ptcatch.com` (other branches: none, so no sign-in) |
| Data | `https://data.ptcatch.com` | the same |
| Headers | as `_headers` | adds `X-Robots-Tag: noindex` |
| Look | as is | `<html data-env="dev">`: gold line and **DEV** tag in the top bar |
| Sign-in | on, unless the Production `SIGN_IN` is `0` | on, unless the Preview `SIGN_IN` is `0`; it signs in through ptcatch.com, so it needs no keys of its own |

To try a branch's build locally:
- PowerShell: `$env:CF_PAGES_BRANCH='dev'; npm run build`
- Git Bash: `CF_PAGES_BRANCH=dev npm run build`

Without the variable, `npm run build` leaves `config.js` exactly as the repo has it.

While `dev` shows an experiment, the experiment's own `build.mjs` fills `dist/` instead of all this
(`tools/lib/experiments.mjs`).

## Branches and workflow

- **Work happens on short branches off `main`**: `git switch -c <name> origin/main`.
- **Release** means merging such a branch into `main` and pushing, for example from the main checkout described below:
  `git pull`, `git merge <name>`, `git push`. A GitHub pull request works too. ptcatch.com updates a minute later.
- **`dev` is for trying things out**, design experiments above all. Push `dev` and dev.ptcatch.com updates about a minute
  later. `experiments/README.md` on `dev` says how to show one, and how to get the site back there.
- **`dev` isn't merged into `main`.** An experiment stays one, however finished it looks on dev, and isn't released as it
  is. The release build stops when it finds `experiments/` on `main`, and the pre-push hook refuses the push before that.
- **Data isn't in git.** `publish.ps1` uploads it to R2 and runs only on `main`, so the data always comes from the
  released exporter. Both sites read it at runtime, so it's always current on both without any merging. Merge `main`
  back into `dev` whenever you want hotfixes made on main.
- **Exporter changes** (new fields in the data) can't be seen on dev.ptcatch.com before release, since both sites show
  the released exporter's data. Preview them locally: `.\publish.ps1 -NoUpload` (or `npm run export`), then
  `npm run serve -- --local-data`.

**Two checkouts.** You'll usually work on `dev`, but the scheduled publish needs `main`, so give it a folder of its own.
Wait until nobody has uncommitted work in `C:\Repos\pt-ctb`, then run these from that folder:

```powershell
git switch dev
git worktree add ..\pt-ctb-release main
..\pt-ctb-release\install-publish-task.ps1    # re-points the scheduled publish at the main checkout
```

`publish.ps1` pulls before it exports, so a release pushed from elsewhere is used from the next run. If the folders
already hold different branches, skip `git switch`.

## Data on R2

| | |
|---|---|
| Bucket `ptcatch-data` | Western Europe, Standard storage. Public only through the custom domain **data.ptcatch.com** (r2.dev off). CORS policy: GET/HEAD from any origin (`*`). |
| Bucket `ptcatch-state` | Private. The exporter's memory (`state.json`, the 15 MB map-title cache `beatmaps.json`, the avatar check record `avatars.json`, the colours read from avatars and covers `tones.json`) and publish's own ledger `r2.json`. |
| Cache Rule (zone ptcatch.com) | "Cache site data (data.ptcatch.com)": URI Full wildcard `https://data.ptcatch.com/*` → Eligible for cache, Edge TTL "use cache-control header if present, bypass cache if not", Browser TTL "Respect origin TTL". Without it Cloudflare doesn't cache `.json`, and every visitor's request would be an R2 read. |
| Response Header Transform Rule (zone ptcatch.com) | "Data: CORS for any origin, no Vary": URI Full wildcard `https://data.ptcatch.com/*` → Set static `Access-Control-Allow-Origin: *`, Remove `Vary`. |
| API token `ptcatch-publish` | Account API token, Object Read & Write, these two buckets only. Its keys are user environment variables `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, set with `tools/set-r2-keys.ps1` (hidden input, never in the repo). |

**How a file is stored.** Every data file goes up under a name with the hash of its content, e.g.
`players/1.<hash>.json` (`assets/js/core/data-name.js`). A name never gets different content, so files are cached for a
year (`public, max-age=31536000, immutable`) and a new export can never be mixed up with an old one. `meta.json` is
the one fixed name: browsers always revalidate it, and Cloudflare's edge keeps it for 60 s (`max-age=0, s-maxage=60`).
The data is JSON apart from the players' avatar thumbnails, `avatars/{id}-64.webp` and `-128.webp` (`image/webp`), which
the exporter makes from osu!'s avatars with sharp (`tools/lib/avatars.mjs`; run `npm install` once in the publishing
checkout) and re-checks once a day.
**CORS is the same for everyone.** Every answer from data.ptcatch.com says `Access-Control-Allow-Origin: *`, with no
`Vary`. Browsers keep one cached copy per address whichever site asked for it: a per-site answer (R2's own CORS, which
also leaves the header out when there's no `Origin`) would let a copy cached for ptcatch.com fail CORS on
dev.ptcatch.com. The immutable files would stay that way for a year. The data is public and fetched without
credentials, so `*` is safe, and the transform rule applies it to cached answers and 304s too.

**A publish run** (`publish.ps1`, every 15 minutes from the scheduled task):
1. `node tools/r2-sync.mjs restore` fills in a missing `data/` or `state/` from R2 (a fresh checkout); otherwise it
   sends nothing.
2. The export runs.
3. `node tools/r2-sync.mjs upload` checks the export (every file `meta.json` names is there and matches its hash), then
   uploads the new files, then `meta.json` last, so the manifest never points at a missing file. Then it deletes files
   no manifest has named for 24 hours, keeping them that long for open tabs. Changed `state/` files go to the private
   bucket. If anything fails before `meta.json`, the site keeps the previous data.

An unchanged run costs 3 Class A operations: two lists and the ledger.

**Free-tier guards** (`tools/lib/r2-budget.mjs`). R2's free tier per month is 1,000,000 Class A operations (lists,
uploads), 10,000,000 Class B (reads) and 10 GB of storage; deletes are free. Every request publish sends is counted
first, in `state/r2.json`, which is also kept in the private bucket. A request that would pass a cap is never sent:

| Cap | Value | Share of the free tier |
|---|---|---|
| Class A per month | 500,000 | 50% |
| Class A per day (UTC) | 16,000 | 500,000 / 31, so one bad day can't use up the month |
| Uploads per run | 900 | a full upload is ~710 files (~490 data, ~220 avatar thumbnails) |
| Class B per month (publish's own reads) | 1,000,000 | 10% |
| Storage | 2 GiB | 20% (today ~51 MiB) |

A run that would pass one sends nothing and fails with **R2 SAFETY CAP**, exit code 3. The site keeps its data, and
publishing resumes when the day or month (UTC) rolls over. Visitors' reads aren't counted by publish; the Cache Rule
keeps them off R2 except on cache misses. Expected use: about 8,600 Class A a month for unchanged runs, plus one per
changed file, so roughly 60,000–125,000 a month at 20–40 changed files per run (6–12% of the free tier). Class B stays
well under 1,000,000. Check where things stand with:

```powershell
node tools/r2-sync.mjs status
```

**Billing alert.** In the R2 overview, **Add Budget Alert** (e.g. $1) emails you if any billable usage ever appears.
Nothing configured here is a paid feature: Standard storage class, no event notifications, no data access logs, no
Local Uploads.

**Rolling back to data in git.**
1. On `dev`, revert the commit that moved the data to R2 and release it. The site then reads `data/` from Pages again.
2. Put a fresh `data/` and `state/` into the main checkout with `node tools/r2-sync.mjs restore`, run before the
   revert lands, or simply with the next export.
3. Run `.\install-publish-task.ps1 -EveryHours 4`. It's the old script's parameter, available again after the revert.

The buckets can stay: they cost nothing while unused.

## Status

Done:
- The Pages project `pt-ctb` (GitHub `123tris/pt-ctb`, production branch `main`, build command
  `node tools/build-site.mjs`, output `dist`).
- `ptcatch.com` and `www.ptcatch.com` as custom domains.
- The www → apex redirect rule and Always Use HTTPS.
- Step 1 below: branch control (production `main`, previews only `dev`) and `dev.ptcatch.com` on the `dev` branch.

Still to do: step 2 (the osu! app and variables) and step 3 (`leaveGithub`). The original production steps are kept
in the appendix at the end.

## 1. Set up dev.ptcatch.com

1. **Push the `dev` branch** (`git push -u origin dev`). If preview builds are still on "All non-Production
   branches", Cloudflare builds it straight away. If not, do step 2 first, then push.
2. **Build only `main` and `dev`.** In the `pt-ctb` project, open **Settings → Builds & deployments → Branch
   control**:
   - Production branch: `main`, with **automatic production branch deployments** on.
   - Preview branch: **Custom branches**, Include `dev`, Exclude empty. Branches that match neither are skipped,
     which saves build quota.
   - Save.
3. **Wait for a successful `dev` deployment**: it shows under *Deployments* with the branch `dev`. Then check that
   `https://dev.pt-ctb.pages.dev/` shows the site with the DEV tag.
4. **Add the domain.** Open **Custom domains → Set up a custom domain**, enter `dev.ptcatch.com`, then **Continue →
   Activate domain**.
5. **Point it at the dev branch.** Go to **ptcatch.com → DNS → Records** and edit the `CNAME` named `dev`. Change its
   target from `pt-ctb.pages.dev` to **`dev.pt-ctb.pages.dev`** and keep it **Proxied** (orange cloud). Cloudflare
   only routes a custom domain to a branch through a proxied record; otherwise it serves production.
6. **Let dev read the data.** The CORS header that lets dev.ptcatch.com read ptcatch.com's data comes with the next
   `main` build, after this repo change is on `main`. Until then dev.ptcatch.com shows "Couldn't load…". Any push to
   `main`, or the next publish, fixes it. You can also **Retry deployment** on the latest production deployment.

DNS records when everything is done:

| Type | Name | Target | Proxy |
|---|---|---|---|
| CNAME | `ptcatch.com` (`@`) | `pt-ctb.pages.dev` | Proxied |
| CNAME | `www` | `pt-ctb.pages.dev` | Proxied (redirected to the apex by the rule) |
| CNAME | `dev` | `dev.pt-ctb.pages.dev` | Proxied |

**Check:**
- `https://dev.ptcatch.com/` shows the gold DEV tag and real data.
- `curl -sI https://dev.ptcatch.com/ | grep -i x-robots` prints `x-robots-tag: noindex`.
- `https://ptcatch.com/` has no DEV tag and no noindex.

## 2. Sign-in: one osu! app for both sites

An osu! app has exactly one callback URL, and osu! only accepts a `redirect_uri` that matches it exactly. So both
sites use **one app, whose callback is the release site's**. A sign-in started on dev.ptcatch.com goes through
ptcatch.com and comes back:

```
dev.ptcatch.com/auth/login ─► ptcatch.com/auth/login?site=https://dev.ptcatch.com ─► osu! (state d.…)
─► ptcatch.com/auth/callback ─► https://dev.ptcatch.com/#signin?…
```

- **The allowlist (`signin/oauth.js`):** sign-ins can only return to `CONFIG.production` and `CONFIG.development`.
  Any other `site=` is refused before osu! is involved. A callback marked for an unknown site stays on ptcatch.com.
- **The state:** the visitor's one-time value carries a letter for its site. The site still accepts an answer only if
  that value matches the one it stored. Changing the letter could at most send an answer to the other of our two
  sites, which never stored that value and throws it away.
- **The keys live in Production only.** The dev site's `/auth/login` just hands over to ptcatch.com, so the Preview
  environment needs no osu! keys.

Steps:

1. **Create a NEW osu! OAuth app** (not the bot's) at <https://osu.ppy.sh/home/account/edit#oauth> → **New OAuth
   Application**:
   - Name: `PT-CTB site sign-in`.
   - Callback URL: `https://ptcatch.com/auth/callback`, exactly.
   - Register it, then open **Edit** to see the Client ID and *Show client secret*.
2. In the `pt-ctb` project, open **Settings → Variables and Secrets**. For the **Production** environment add:
   - Type **Secret**, `OSU_CLIENT_ID`: the Client ID.
   - Type **Secret**, `OSU_CLIENT_SECRET`: the Client Secret. It also signs the 30-day session token Bananas uses
     (`signin/session.js`), so changing it signs everyone out.
3. The **Preview** environment needs nothing: no osu! keys. The button shows on both builds unless `SIGN_IN` (Text) is
   `0` there.
4. Variables only reach new deployments. Open **Deployments** and use **⋯ → Retry deployment** on the latest
   production deployment and the latest `dev` deployment.
5. **Check:**
   - `https://ptcatch.com/auth/login?state=check0123456789abcdef` lands on osu!'s Authorise page for *PT-CTB site
     sign-in*.
   - `https://ptcatch.com/auth/login?site=https://evil.example&state=check0123456789abcdef` says "Sign-in only
     works on https://ptcatch.com and https://dev.ptcatch.com."
   - On `https://ptcatch.com` and on `https://dev.ptcatch.com` (hard refresh): **Sign in** → **Authorise** brings
     you back to the same page on the same site, signed in.

No other signing key is needed. To switch sign-in off on one site, set that environment's `SIGN_IN` to `0` and rebuild it.

## 3. Forward the old address

Once you're happy with `https://ptcatch.com`, set `leaveGithub: true` in `assets/js/config.js` on `main`, then commit
and push. **Keep GitHub Pages switched on** for this repo, because it now serves the forwarding. It always goes to
`production`, so dev settings can never send anyone to dev.

**Check:** `https://123tris.github.io/pt-ctb/#/dan` ends up at `https://ptcatch.com/challenges/dan`. If you had picked "This is
me" on the old site, it's still picked on the new one.

## 4. Usage counts and your dashboard (/stats)

The site counts how it's used, per visitor (a random id in the browser) and, when the visitor said who they are, per
osu! player (`web/src/client/track.ts` → `functions/api/hit.js` → `usage/store.js`; `/privacy` explains it to
visitors), and `https://ptcatch.com/stats` shows it to you only: Overview, People, Health, and one page per player. Until the steps below are done, the site sends the counts but they
are dropped (the endpoint answers "no-database"), and `/stats` says what's missing.

1. **Storage & Databases → D1 SQL Database → Create.** Name it `ptctb-usage`, with location hint Western Europe. There's
   no table to create: the site makes it on the first visit.
2. **Workers & Pages → pt-ctb → Settings → Bindings → Add → D1 database.** Variable name `USAGE`, database
   `ptctb-usage`. Do this for **Production**, then switch to **Preview** and do it again (dev.ptcatch.com is a preview
   build). Both use the same database; the dashboard keeps the sites apart.
3. **Settings → Variables and Secrets → Add → Secret.** Name `STATS_PASSWORD`, value a long password of your own (a
   password manager's generated one is ideal). Add it to Production (and to Preview if you want `dev.ptcatch.com/stats`
   too).
4. **Deployments → Retry deployment** on the latest `main` (and `dev`) build, so the bindings take effect.

**Check:** open `https://ptcatch.com/stats`. The browser asks for a user name and password: any user name, and the
`STATS_PASSWORD`. Then press **Don't count this browser** at the bottom, so your own visits stay out of the numbers. Do
that once on each browser and site (ptcatch.com and dev.ptcatch.com separately).

Free-plan limits: D1 allows 100,000 written rows and 5 million read rows a day. One visit writes about 80–100 rows
(about 25 events at 3 rows each, plus the session and visitor rows), and `usage/store.js` stops at 8,000 events, an
estimated 45,000 rows written, or 1,500 events from one IP address a day. The Overview reads the anonymous daily totals
for finished days and raw events only for today (a 30-day Overview reads about 10,000 rows); People reads only the
session and visitor rows (about 1,400 for 90 days); Health and a person's page read up to 2 rows per event in their
range. A view that would pass 2 million reads in a day isn't run.
Each page is kept in Cloudflare's cache for an hour, so opening it again or reloading reads nothing; **Refresh** under
the title builds it again.

**Export as JSON**, at the top of every view, downloads the data behind Overview, People and Health for the chosen site
and range as one file (from a person's page, with that person's too). It reads about three times what one view does.
The file holds visitor and player ids, which the database only keeps 180 days, so delete it once you're done with it.

**Upgrading the usage database to version 2 (per-visitor counts)**, once, before the release that brings it:

1. `npx wrangler d1 execute ptctb-usage --local --file=usage/migrations/0002_people.sql` tries it on a local copy.
2. `npx wrangler d1 execute ptctb-usage --remote --file=usage/migrations/0002_people.sql` runs it on the real database.
   It adds columns and empty tables and rewrites no rows, so it costs almost nothing. Run twice, the ALTERs fail with
   "duplicate column name", which is harmless. If it's skipped, the code makes the same changes on its first request.
3. Release as usual. `/auth/callback` now adds a signed `proof` to sign-ins (`signin/proof.js`, keyed by
   `OSU_CLIENT_SECRET`), so the dashboard marks osu! sign-ins on ptcatch.com as **verified**; nothing new to set up. Only signed-in players
   are linked: rows from before may still say **claimed** (the old "This is me", which the site no longer has).
4. Check `/stats?view=people` after a visit of your own, then press **Don't count this browser** again (the old switch
   still works, but your browser now also has a visitor id).

**Telling the old app from the new one (`usage/migrations/0003_app.sql`)**, once, before the release that brings it:
the same two commands with `0003_app.sql`. It adds the `app` column (`new`, `fallback` when an old page stood in,
empty for the old app), which the Health view's comparison reads. Skipped, the code adds it on its first request.

**Cheaper dashboard reads (`usage/migrations/0004_reads.sql`)**, once, before the release that brings it: the same two
commands with `0004_reads.sql`. It adds two indexes, so each query reads only its kind of row, and fills in the
profiles and maps viewed on days already rolled up. It costs about one written row per event kept and per rollup row
(about 61,000 in December 2026, of 100,000 a day), so run it early in a UTC day. Skipped, the code
creates the indexes on its first request, but "Most-viewed profiles and maps" then starts empty for past days.

**Session paths for the People view (`usage/migrations/0005_paths.sql`)**, once, before the release that brings it: the
same two commands with `0005_paths.sql`. It adds `sessions.pages` (the pages each session opened, in order) and fills it
in for past sessions from their events, about one written row per session. Run twice, the ALTER fails with "duplicate
column name", which is harmless. Skipped, the code adds the column on its first request, but the funnels, "which page
comes next" and what players open then only cover sessions from the release on.

`npm run serve -- --usage` runs the usage Functions locally over SQLite (dashboard at `/stats`, password `local`).
`CONFIG.analyticsConsent` in `assets/js/config.js` turns on a consent question (`'identity'` or `'all'`); it's off.

## 5. Bananas 🍌: the database, the daily seed and the bot's key

The bot is the bank (`CURRENCY-DESIGN.md` in the bot's repo). The site only keeps what the bot can't see: who signed
in (which collects their pouch), the paying daily game, and players' spending requests, in a second D1 database the bot
pulls every 15 minutes (`economy/store.js`, `economy/api.js`, `functions/api/{daily,wallet,economy}/*`). Until these
steps are done, `/api/*` for Bananas answers 503 and the site shows no spending buttons; the wallets still show once
the bot writes `Economy/wallets.json` and you export.

1. **Create the database**, from the repo (logged in with `npx wrangler login`):
   ```
   npx wrangler d1 create ptctb-economy --location weur
   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0001_economy.sql
   ```
   Or in the dashboard: **Storage & Databases → D1 SQL Database → Create**, name `ptctb-economy`, location hint
   Western Europe; then open it → **Console** and paste the file's statements. If the migration is skipped, the code
   makes the same tables on its first request.
2. **Bind it, Production only:** **Workers & Pages → pt-ctb → Settings → Bindings → Add → D1 database**, variable name
   `ECONOMY`, database `ptctb-economy`. Leave Preview without it: dev.ptcatch.com can't check session tokens (it has
   no `OSU_CLIENT_SECRET`), so there the paying daily falls back to the free one,
   spending answers "Bananas aren’t set up on this copy of the site", and the bot only pulls the release site.
3. **Secrets, Production:** **Settings → Variables and Secrets → Add → Secret**:
   - `DAILY_SEED`: a long random string (e.g. `node -e "console.log(crypto.randomBytes(32).toString('base64url'))"`).
     It picks each day's map for the paying daily game; changing it changes today's map only if nobody has asked for
     it yet (the day's round is kept once picked).
   - `ECONOMY_INBOX_KEY`: another long random string. Give the same value to the bot as its `Economy:InboxKey`
     user-secret (`dotnet user-secrets set "Economy:InboxKey" "<value>"` in the bot's project).
   - `OSU_CLIENT_ID` and `OSU_CLIENT_SECRET` are the ones from §2; check they're there.
4. **Deployments → Retry deployment** on the latest `main` build, so the binding and secrets take effect.
5. **Check:**
   - `curl -s https://ptcatch.com/api/economy/inbox` answers 401 "Only the bot reads the inbox".
   - `curl -s -H "Authorization: Bearer <ECONOMY_INBOX_KEY>" https://ptcatch.com/api/economy/inbox` answers
     `{"cursor":"0.0.0","events":[]}` (or your own sign-in once you've signed in).
   - Signed in on ptcatch.com, **Games → Guess the map** says "Signed in: solving pays…".

**The bot ↔ site contract** is `bananas-contract.md` (with the bot's design). In short: the bot calls
`GET /api/economy/inbox` (no `since`: everything after the cursor it last acked; `next`: when it looks next, unix
seconds, kept as its clock for `GET /api/clock`, the footer and the request lists) and answers with `POST
/api/economy/ack` `{ cursor, results, settings }` (`settings`: what players changed in Discord, `[{ osuId, key, value }]`);
it fetches `https://data.ptcatch.com/unlocks.json` once a day, which `tools/r2-sync.mjs` keeps under that plain name as
well as the hashed one.

**Settings on the osu! account** (`economy/migrations/0004_settings.sql`): where the bot's map links open, the score-card
style and the bot's receipt DMs, which the Settings page keeps in the `settings` table and passes to the bot as
`settings.set` requests. Once, before or after the release that brings it (the code also makes the table on its first
request if you skip it):
```
npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0004_settings.sql
```

Free-plan cost: a sign-in writes 1–2 rows, a daily guess 1–2, a request 2, an ack one per result plus a few clean-ups;
the bot's pull reads only what's new. A hundred active players is a few hundred rows a day against D1's 100,000, and
96 pulls plus a few hundred player calls a day against Functions' 100,000. The cover proxy fetches one image per player
per day from osu!'s CDN (no API calls).

`npm run serve -- --local-data --economy` runs all of it locally over SQLite, with a stand-in for osu! that asks which
player to sign in as (seed, inbox key and session secret are all `local`).

### The admin panel (`/admin`, bananas-contract.md §8)

Admins change the bot's live settings and do admin work from the site. Like spending, every change is a request in the
same D1 inbox (kinds `admin.*`), which the bot checks against its own admin list and applies or refuses within 15
minutes; the site only queues them (`POST /api/admin/request`, `GET /api/admin/requests`). The page reads `admin.json`,
which the export makes from the bot's `Admin/panel.json` (`tools/lib/admin.mjs`; no file, no settings on the page).

1. **Add the `code` column** to the requests table, once (the code also adds it on its first request if you skip it):
   ```
   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0002_admin.sql
   ```
2. **Optional, Production:** **Settings → Variables and Secrets → Add → Text** `ADMIN_OSU_IDS`, comma-separated osu!
   ids. Unset, it's Tris (3821475) and DemiGod Yoxide (6205809). Keep it the same as the bot's `Admin:OsuIds`: the bot
   refuses anyone not on its own list with `not_admin` anyway. Retry the deployment after changing it.
3. **Check:** signed in as an admin on ptcatch.com, the You menu has **Admin**; signed in as anyone else,
   `/admin` says "Admins only".

Locally, `--economy` lists the admins first in the sign-in stand-in, and with `--local-data` and no `data/admin.json`
of its own serves `tools/admin-sample.json` (made-up values for all 86 settings and a short log) as `admin.json`.

## 6. Top 10 of the year: tables, replays, a mock season and past editions

The yearly Top 10 vote (`TOP10-DESIGN.md` in the bot's repo): ballots, write-ups, the score showcase, thanks and the
results, in the same `ptctb-economy` database (`top10/`, `functions/api/top10/*`; every endpoint is listed at the top of
`top10/api.js`). Payouts go to the bot through the same inbox, as `top10.payout` and `top10.thanks` requests. The
season's dates are in `top10/season.js` (2026: voting 1–31 December, the reveal on 2 January at 12:00 Lisbon).

1. **The tables**, once (the code also makes them on its first request if you skip it):
   ```
   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0003_top10.sql
   ```
2. **Replay uploads (Production).** The showcase stores uploaded `.osr` files in the data bucket, as
   `replays/<sha256>.osr`, served from `https://data.ptcatch.com/replays/…`.
   - **Workers & Pages → pt-ctb → Settings → Bindings → Add → R2 bucket:** variable name `REPLAYS`, bucket
     `ptcatch-data`, **Production**.
   - **Retry deployment** on the latest `main` build.
   - Without it, only uploads answer 503.
   - **Before the first upload, publish must run with `tools/r2-sync.mjs` from this change.** Older versions retire
     every object the export doesn't name and delete it a day later. The new one never touches `replays/`
     (`KEPT_PREFIXES`).
3. **The osu! check** of a showcased score uses the sign-in app's `OSU_CLIENT_ID` and `OSU_CLIENT_SECRET` (§2): one
   call per submission, never on a read. Nothing new to set up on Production. Without `OSU_CLIENT_ID` (dev), a score
   is checked against the exported data instead.
4. **A mock season on dev.ptcatch.com (Preview).** Preview has no database or session secret (§5), so:
   - **Make a separate dev database.** Never bind `ptctb-economy` to Preview: the bot pays whatever is in its inbox.
     ```
     npx wrangler d1 create ptctb-economy-dev --location weur
     npx wrangler d1 execute ptctb-economy-dev --remote --file=economy/migrations/0001_economy.sql
     npx wrangler d1 execute ptctb-economy-dev --remote --file=economy/migrations/0002_admin.sql
     npx wrangler d1 execute ptctb-economy-dev --remote --file=economy/migrations/0003_top10.sql
     npx wrangler d1 execute ptctb-economy-dev --remote --file=economy/migrations/0004_challenges.sql
     npx wrangler d1 execute ptctb-economy-dev --remote --file=economy/migrations/0004_settings.sql
     npx wrangler d1 execute ptctb-economy-dev --remote --file=economy/migrations/0005_regions.sql
     ```
   - **Settings → Bindings, Preview:** D1 database, variable name `ECONOMY`, database `ptctb-economy-dev`.
   - **Settings → Variables and Secrets, Preview:**
     - `OSU_CLIENT_SECRET` (Secret), the **same value as Production**. dev's sign-ins get their token from ptcatch.com's
       callback, so dev needs the same key to check it. The trade-off: the dev deployment can then make tokens that
       production accepts too.
     - `TOP10_SEASON` (Text), a season around now, for example
       `{"year":2026,"opens":"2026-11-20T00:00:00Z","closes":"2026-11-26T23:59:59Z","reveal":"2026-11-28T12:00:00Z","thanksUntil":"2026-11-30T23:59:59Z"}`.
       A value that doesn't parse, or has its dates out of order, is ignored.
     - Optional: `OSU_CLIENT_ID` (dev then asks osu! about scores too), and `ADMIN_OSU_IDS`.
   - **Leave `REPLAYS` off Preview** unless you need to test uploads. Uploads then answer 503 and everything else works.
     If you bind `ptcatch-data` there, mock replays land in the real bucket's `replays/` until you delete them by hand.
   - **Retry deployment** on the latest `dev` build.
   - **Before the real season,** remove `TOP10_SEASON` from Preview, or leave it: Production never has it.
5. **Past editions (2020–2025)**, once `top10/history/*.json` has landed and `ALIASES.md` is checked:
   ```
   node top10/import-past.mjs
   node top10/import-past.mjs --sql
   ```
   - The first command checks the files and prints each edition's ranking.
   - The second writes `top10-past.sql` to the temp folder and prints the `wrangler d1 execute … --remote` command that
     loads it. Run that command. The editions are then served at `/api/top10/results?year=2020` … `2025` (2024 is
     "2023–24").
   - Run both again after correcting a file; it replaces those years. The edge keeps each year's results for up to a
     day.
6. **Check:**
   - `curl -s https://ptcatch.com/api/top10` answers `{"season":{…,"phase":"before"},"turnout":0,…}`.
   - `curl -s "https://ptcatch.com/api/top10/results?year=2025"` answers 2025's ranking once the past editions are
     loaded.

**Locally,** `npm run serve -- --local-data --economy` runs the Top 10's endpoints too.
- Uploaded replays go to a temp folder.
- There's no osu! API locally: scores are checked against the data.
- Set `TOP10_SEASON` in the shell for a season that's open now; `tools/serve.mjs` has an example.

## 7. Community challenges: the table, and switching them on once the bot takes them

The challenges players make for each other (`/challenges/community`, `/challenge/:id`, `/challenge/new`): a list of
maps, points for your grade on each, a target, and prizes for the first to reach it. They live in the same
`ptctb-economy` database (`challenges/`, `functions/api/challenges/*`; every endpoint is listed at the top of
`challenges/api.js`). Standings are worked out from the map files on `data.ptcatch.com` when a challenge's page is
read, so nothing runs on a schedule. Needs what Bananas need (§5: the `ECONOMY` binding and `OSU_CLIENT_SECRET`);
without them the pages say challenges aren't set up.

Posting a challenge costs 2,000 bananas (`LIMITS.fee` in `challenges/score.js`), whatever its prizes are, so every
challenge goes through the bot: until step 2 is done the pages are there, but no challenge can be made and the list is
empty.

The site's own challenges are in `challenges/house.js`: no fee, no stake, an end date instead of a number of days, and
optionally a prize for everyone who reaches the target after the places are gone. The house pays their prizes. Each
is made the first time the endpoints are read after step 2, and never again (cancelling one is for good). The first is
the grade race from Discord: 23 maps, first to 50 points, 5,000 / 2,500 / 1,000 bananas and 500 for everyone else,
until the end of June 2027.

1. **The table**, once (the code also makes it on its first request if you skip it):
   ```
   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0004_challenges.sql
   ```
2. **Switching them on**, only once the bot knows the three requests below. Until then leave this off: a challenge
   would sit in the inbox and be refused, and the house's prizes would have nobody to pay them.
   - **Settings → Variables and Secrets → Add (Production):** `CHALLENGE_BANANAS` = `1` (Text), then **Retry
     deployment**. The creator's form opens, and the house challenges appear.
   - The bot gets these through the same inbox as every other request (`challenges/store.js` has the contract):
     - `challenge.create { challengeId, stake, fee, title }`, from the creator: take `stake + fee` from their wallet,
       hold `stake` for the challenge and keep `fee` (it never comes back; `stake` is 0 when the prizes aren't
       bananas). Accepting opens the challenge; refusing (not enough bananas) takes nothing and leaves it closed, with
       the bot's reason shown.
     - `challenge.payout { challengeId, place, amount, title }`, to a winner: pay `amount` out of what's held. With
       `house: true` nothing is held: it's a house challenge, and the bot pays it as it pays the Top 10's.
     - `challenge.refund { challengeId, amount, title }`, to the creator: give back what nobody won (it ended, or was
       cancelled). For a stake the bot refused or never took, this is a no-op.
   - The site never asks for more than the stake across a player's challenge's payouts and refund; the bot should
     hold it to that anyway. A house payout has no such bound: its amounts are the ones in `challenges/house.js`.
3. **Optional: prizes paid without a page view.** A challenge settles when its page is read. For prizes
   to be paid even when nobody looks, the bot can call `POST /api/challenges/settle` with its inbox key after each
   export; it settles the few challenges whose standings are oldest and answers `{ ok, settled }`.
4. **Check:**
   - `curl -s https://ptcatch.com/api/challenges` answers `{"bananas":false,"challenges":[]}` before step 2, and
     `"bananas":true` with the grade race in `challenges` after it.

**Locally,** `npm run serve -- --local-data --economy` runs these endpoints too, switched on
(`CHALLENGE_BANANAS=0` in the shell turns them off). There's no bot locally: accept a challenge by hand through
`/api/economy/inbox` and `/api/economy/ack` with the key `local`, as for any other request.

## 8. Players' regions: the table, and starting regions from osu!world

Where in Portugal each player is from (Settings, profiles, the leaderboards' region filter, the regions board on
Records). One table in the same `ptctb-economy` database (`regions/`, `functions/api/regions/*`). Needs what Bananas
need (§5: the `ECONOMY` binding and `OSU_CLIENT_SECRET`); without them the site simply shows no regions. The bot has
no part in it.

1. **The table**, once (the code also makes it on its first request if you skip it):
   ```
   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0005_regions.sql
   ```
2. **Starting regions from osu!world**, whenever you like, and again later to pick up new players:
   ```
   node tools/regions-seed.mjs
   node tools/regions-seed.mjs --out seed.sql
   npx wrangler d1 execute ptctb-economy --remote --file=seed.sql
   ```
   - The first command only reads osu!world and prints what it found: players per region, and how many of them are on
     this site.
   - The second writes the import as SQL; the third runs it.
   - osu!world's Algarve (Faro), Açores and Madeira are a region here. Its other four regions each span several
     districts, so their players start in the most populous one: Porto, Leiria, Lisboa and Santarém
     (`OSUWORLD_REGIONS` in `regions/osuworld.js`). Settings tells them where it came from and to change it if wrong.
   - Running it again is safe. It never changes a region a player picked or cleared on Settings, and a player who
     moved on osu!world moves here only while their region is still the imported one.
   - osu!world's API is undocumented. If it changes, the command stops with an error and writes nothing.
3. **Check:** `curl -s https://ptcatch.com/api/regions` answers `{"regions":{…},"imported":[…]}`.

**Locally,** `npm run serve -- --local-data --economy` runs these endpoints too, and
`node tools/regions-seed.mjs --local` imports into its database.

## 9. Tournaments: the tables, and switching their bananas on once the bot takes them

Brackets players make for each other (`/tournaments`, `tournaments/`, `functions/api/tournaments/**`): 1v1, 2v2 or
3v3, single or double elimination, map pools per round, matches the bot referees in osu! lobbies. Marked Experimental
on the site. Same `ptctb-economy` database and the same needs as Bananas (§5). The bot's side is
`Docs/tournaments-contract.md` in the bot's repo.

1. **The tables**, once, before the release that brings them (the code also makes them on its first request):
   ```
   npx wrangler d1 execute ptctb-economy --remote --file=economy/migrations/0006_tournaments.sql
   ```
2. **Matches.** A tournament's matches are played only when the bot runs with `Duels:Tournaments` on (it's off by
   default). Until then players can create, publish and fill tournaments, but nobody's lobby opens.
3. **Bananas** (the posting fee, entry fees and the prize pool) stay off until `TOURNAMENT_BANANAS` = `1` (Text) is
   set under **Settings → Variables and Secrets (Production)**, then **Retry deployment**. Set it only once the bot
   takes `tournament.open`, `tournament.enter`, `tournament.refund` and `tournament.pay`. Without it the form has
   no fee or prize fields to fill and tournaments are free.
4. **Check:** `curl -s https://ptcatch.com/api/tournaments` answers `{"now":…,"bananas":false,"tournaments":[],"you":null}`.

**Locally,** `npm run serve -- --local-data --economy` runs these endpoints too, bananas on
(`TOURNAMENT_BANANAS=0` in the shell turns them off). Play the bot by hand through `/api/economy/inbox`,
`/api/economy/ack` and `/api/tournaments/{due,result,live}` with the key `local`.

## 10. The status page (`/admin?tab=status`): limits, databases, the bot and the data

The admin panel's **Status** tab is the owner's overview: what needs looking at first, then how close the account is to
the free plan's limits, the databases, the bot, the data, visitors, players, the Top 10 and the setup
(`status/api.js`, `status/cloudflare.js`, `functions/api/admin/status.js`, `web/src/views/admin-status*.ts`). Like the
rest of `/admin`, only the admins of §5 get it: anyone else gets "Admins only", and `GET /api/admin/status` answers 401
(signed out) or 403 (not an admin) with no figures. It shows which bindings and secrets are set, never their values.

Without anything new, it shows what the site can read itself: each D1 database's size and tables, the bot's last
pull and the requests waiting for it, the data's last change (`meta.json`), visitors and errors from the usage counts,
players, the Top 10, and the domain's registration (from RDAP). Cloudflare's own figures for the whole account need an
API token:

1. **Create the token.** In Cloudflare's dashboard, **My Profile → API Tokens → Create Token → Create Custom Token**:
   - Name: `ptcatch status page (read only)`.
   - Permissions, all three **Account** and **Read**:
     - **Account Analytics**: Functions and Workers requests, D1 rows read and written and sizes, R2 storage and
       operations, with 30 days of history (the GraphQL Analytics API).
     - **D1**: the databases' names.
     - **Cloudflare Pages**: this month's builds and the last deploys.
   - Account Resources: **Include** your account only.
   - **Continue to summary → Create Token**, and copy it: it's shown once.
2. **Find the account id:** it's in the dashboard's address (`dash.cloudflare.com/<account id>/…`), and in the right
   column of **Workers & Pages**.
3. **Workers & Pages → pt-ctb → Settings → Variables and Secrets, Production:**
   - Type **Secret**, `CF_API_TOKEN`: the token.
   - Type **Text**, `CF_ACCOUNT_ID`: the account id.
   - Only if the Pages project isn't called `pt-ctb`: Text `CF_PAGES_PROJECT` with its name.

   Preview needs none of them. Add them there too only if you want the same figures on dev.ptcatch.com, whose status
   tab works once Preview has `OSU_CLIENT_SECRET` (§6), to know who's signed in.
4. **Deployments → Retry deployment** on the latest `main` build.
5. **Check:**
   - Signed in as an admin, `https://ptcatch.com/admin?tab=status` shows **Free plan limits** as meters, with the
     30-day chart under them. If the token lacks a permission, **Needs attention** names the part Cloudflare didn't
     give, for example "Pages builds (the token needs Cloudflare Pages: Read): …".
   - `curl -s https://ptcatch.com/api/admin/status` answers 401.

**What it costs:** a view writes nothing. It reads the usage counts through their indexes, and the Bananas requests
and sign-ins whole, so it reads more as their history grows; the page's footer says how many rows each view read. It
also makes 8 calls to Cloudflare's API (up to 15 when a query needs its fallback or the month has many builds), whose
answers the Function keeps for up to a minute; the API allows 300 analytics queries per 5 minutes. Cloudflare's
analytics are sampled and a few minutes behind: close to what counts, not exact. Cloudflare's own dashboard stays the
reference for billing.

**What lands in Needs attention:**
- A limit at 70% (a check) or 90% (a problem), or a month on course to pass one.
- The bot not pulling for 45 minutes, or a request waiting 45 minutes while it does.
- The data unchanged for a day, or the usage counts stopped at their own daily cap.
- Flagged Top 10 write-ups, or results not finalized once voting has closed.
- The domain running out within 60 days (a problem within 30).
- A failed deploy.
- A binding or secret the release site needs that isn't set.
- Anything that couldn't be read.

The thresholds are at the top of `web/src/views/admin-status.ts`.

**Locally,** `npm run serve -- --local-data --economy --usage` shows the tab: sign in as an admin in the stand-in. Add
`--cf-sample` for made-up Cloudflare figures, or set `CF_ACCOUNT_ID` and `CF_API_TOKEN` in the shell to read the real
ones.

## Day to day

**Local previews:**
- `npm run serve` serves the repo root at <http://localhost:8080/>, reading the live data from data.ptcatch.com. Add
  `-- --local-data` to read a local export in `data/` instead. Use it for everyday work; it has no sign-in and no
  `_headers`.
- `npm run build` writes `dist/`, exactly what Pages publishes. Set `CF_PAGES_BRANCH` to try a branch's build.
- `npx wrangler pages dev dist` runs `dist/` with the `/auth` Functions and the headers, as on Cloudflare.
- `npm test` runs the sign-in tests.

**Troubleshooting sign-in:**

| Symptom | Cause |
|---|---|
| osu! says the redirect URI is invalid | The app's Callback URL isn't exactly `<site>/auth/callback`. |
| "Sign-in is not configured yet" | A Production key is missing, or there was no new production deployment after adding it. |
| "osu! didn't confirm who you are" | Wrong client secret, or osu! is down. |
| "That sign-in had expired…" | More than 15 minutes on osu!'s page, or the browser's storage was cleared mid-way. |
| No Sign in button | `SIGN_IN` is `0` for that environment, or you're not on that build's `home` address (e.g. `*.pages.dev`). |

**Other tasks:**
- **Rotating an osu! secret:** on osu!, use *Edit → Reset client secret*. Update the variable, then **Retry
  deployment**.
- **Testing sign-in locally without real keys:** `npm test` covers the flow against a fake osu!. For a browser round
  trip, work in a scratch copy of the repo:
  1. Set `production: 'http://localhost:8788'` and `development: 'http://localhost:8789'` in its `config.js`.
  2. Build with `CF_PAGES_BRANCH=main SIGN_IN=1` into one folder and with `CF_PAGES_BRANCH=dev SIGN_IN=1` into
     another.
  3. Serve the main build on port 8788:
     `npx wrangler pages dev <main build> --port 8788 --binding OSU_CLIENT_ID=1 --binding OSU_CLIENT_SECRET=x --binding OSU_URL=<fake osu! URL>`.
  4. Serve the dev build on port 8789 with no bindings.

  `OSU_URL` exists only for tests.
- **The plain `pages.dev` addresses:** `pt-ctb.pages.dev` and `dev.pt-ctb.pages.dev` stay reachable as plain copies,
  without a sign-in button. Cloudflare's Pages docs describe a Bulk Redirect if you want them sent to the custom
  domains.

## Appendix: the production setup (already done)

1. **Workers & Pages → Create → Pages → Import an existing Git repository.** Install the Cloudflare GitHub app for
   `123tris/pt-ctb` only. Use these settings:
   - Project `pt-ctb`.
   - Production branch `main`.
   - Framework **None**.
   - Build command `node tools/build-site.mjs`.
   - Output `dist`.
   - Root directory empty.
2. **Custom domains:** add `ptcatch.com` and `www.ptcatch.com` with **Set up a custom domain → Activate domain**.
   Pages creates the proxied CNAMEs. Creating them by hand first gives error 522.
3. **Rules → Redirect Rules → Create rule:**
   - Hostname equals `www.ptcatch.com`.
   - Dynamic redirect to `concat("https://ptcatch.com", http.request.uri.path)`.
   - 301, with the query string preserved.
4. **SSL/TLS → Edge Certificates → Always Use HTTPS:** on.
