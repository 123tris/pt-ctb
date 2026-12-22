# Experiments

<https://dev.ptcatch.com> is where people can try another design for the site, or for a part of it, with the site's live
data. Each one is a folder here. `shown.json` names the one dev shows in place of the site.

| Experiment | What it tries | Where it stands |
|---|---|---|
| [laranja](laranja/README.md) | The whole site again, around one question: which map do I play next? | On dev since 22 December 2026, to hear what people think. Nothing decided. |

## The rule

**An experiment on dev is still an experiment, and doesn't go to `main` as it is.** That goes for merging `dev` into
`main` too. These are prototypes: they leave out most of what the site has, starting with Portuguese. One that wins is
rebuilt in `web/` on a branch off `main`, and its folder here goes.

Two checks stand behind it, in case someone forgets:

- The release build stops when it finds `experiments/` on `main`, and ptcatch.com stays as it was
  (`tools/lib/experiments.mjs`).
- The pre-push hook refuses a push that would put the folder on `main` (`tools/git-hooks/pre-push`, which says how to
  turn it on).

## Changing what dev shows

Commit to `dev` and push; dev.ptcatch.com follows about a minute later.

- **The site itself again:** `{ "shown": null }` in `shown.json`. The folders can stay.
- **Another experiment:** its name in `shown.json`.
- **A new one:** a folder with a `build.mjs` that exports `build({ root, dist, signIn })` and fills `dist/` with
  everything Cloudflare Pages serves, and a row in the table above. [Laranja's](laranja/build.mjs) is one to start from.
  Four things it owes its visitors:
  - every page says it's an experiment, with a way to the same page on ptcatch.com and to say what they think;
  - the site's own `_headers`, through `unlisted()` (`tools/lib/headers.mjs`), so it's as secure as the site and stays out
    of search engines;
  - file names that change with their content, because browsers keep JS and CSS for hours;
  - `/auth/*` left to the site's Functions, if it has "Sign in with osu!".

To see the build before pushing it (from the repo's root, in PowerShell):

```powershell
$env:CF_PAGES_BRANCH='dev'; npm run build
npx wrangler pages dev dist
```
