// dev.ptcatch.com is where people try design experiments. An experiment is a folder in experiments/, on the dev branch
// only, and experiments/shown.json names the one dev shows in place of the site (null: the site). experiments/README.md
// has the whole story.
//
// Being on dev doesn't make one the next version of the site: an experiment must not go to main as it is. So no build but
// dev's shows one, a release build that finds the folder stops (ptcatch.com then stays as it was), and the pre-push hook
// (tools/git-hooks/pre-push) doesn't let the folder be pushed to main in the first place.

import fs from 'node:fs';
import path from 'node:path';

/**
 * The experiment a build shows, or null for the site itself. `branch` is Cloudflare's CF_PAGES_BRANCH ('' in a plain
 * local build) and `onPages` whether it's Cloudflare that builds, as a local trial of main's build changes nothing.
 */
export function experimentFor({ root, branch, onPages }) {
  const folder = path.join(root, 'experiments');
  if (!fs.existsSync(folder)) return null;
  if (branch === 'main' && onPages) {
    throw new Error('experiments/ is on main. What it holds is being tried out on dev.ptcatch.com and must not be released as it is, '
      + 'so this build stops and ptcatch.com stays as it was. Take experiments/ off main (it stays on dev) and push again.');
  }
  if (branch !== 'dev') return null;
  const { shown } = JSON.parse(fs.readFileSync(path.join(folder, 'shown.json'), 'utf8'));
  if (shown && !fs.existsSync(path.join(folder, shown, 'build.mjs'))) throw new Error(`experiments/shown.json names "${shown}", but there is no experiments/${shown}/build.mjs.`);
  return shown || null;
}
