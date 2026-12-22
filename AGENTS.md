# Working on ptcatch.com

## What dev shows is an experiment

dev.ptcatch.com, built from the `dev` branch, is where people try design experiments. Each is a prototype in
`experiments/<name>/`, and `experiments/shown.json` names the one dev shows in place of the site. It is still an
experiment when it's deployed, looks finished and people like it. It becomes the site only when the owner says so, and
then by being rebuilt in `web/` on a branch off `main`, with the prototype as the reference.

- **`experiments/` stays on `dev`, off `main`.** So start work and releases from `origin/main`, and take single commits
  from `dev` instead of merging it. The pre-push hook and the release build both refuse the folder on `main`: when one
  does, take the folder out of the branch and leave the check as it is.
- Before you add, change, show or take down an experiment, read `experiments/README.md` on `dev`.
