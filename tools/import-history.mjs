#!/usr/bin/env node
// Takes a new copy of the ranking history (/history: Portugal's osu!catch top 10, day by day) into the site:
//
//   node tools/import-history.mjs <file>     e.g. …\Portugal History Ranking Scraper\data\timeline.json
//
// It checks the file first (tools/lib/ranking-history.mjs) and, when anything is wrong, says what and changes nothing.
// A good one becomes assets/ranking-history/timeline.json, and web/src/gen/ranking-history.ts gets its address, which
// has the content's hash in it, so visitors never see an old copy. Then it says what's different from the file before.
// Run npm test and commit both files; the page shows the new data from the next deploy.
//
// The folder isn't called data/, which .gitignore keeps out of the repo (the bot's export).

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { problemsIn, report } from './lib/ranking-history.mjs';
import { EXPLAINED_SOURCES } from '../web/src/ui/ranking-history.ts';

const FILE = 'assets/ranking-history/timeline.json';
const MODULE = 'web/src/gen/ranking-history.ts';
/** How many of a bad file's problems are listed: one mistake often repeats through every frame. */
const LISTED = 20;

/** The file's address on the site: its path, and the hash of what's in it. */
export const addressOf = text => `/${FILE}?v=${crypto.createHash('sha256').update(text).digest('hex').slice(0, 10)}`;

const moduleText = address => `// Written by tools/import-history.mjs with the file it copied in. Don't edit it: run the script again.

/** The ranking history's file, under an address that changes with its content (_headers lets browsers keep it). */
export const RANKING_HISTORY = '${address}';
`;

/**
 * Checks `text` (the new file) and, if it's good, writes it and its address under `root`. Returns the problems, which
 * stop it, or what to say about it.
 */
export function importHistory(text, root) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { problems: [`It isn’t JSON: ${e.message}`], lines: [] };
  }
  const problems = problemsIn(data);
  if (problems.length) return { problems, lines: [] };

  const file = path.join(root, FILE);
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  // One line without spaces, however the file came: the same data is always the same bytes, and has no line endings
  // for git to change between Windows and the build.
  const compact = JSON.stringify(data);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, compact);
  fs.mkdirSync(path.dirname(path.join(root, MODULE)), { recursive: true });
  fs.writeFileSync(path.join(root, MODULE), moduleText(addressOf(compact)));
  return { problems, lines: [...(old === compact ? ['The same data as before.'] : []), ...report(old && JSON.parse(old), data, EXPLAINED_SOURCES)] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const from = process.argv[2];
  if (!from || !fs.existsSync(from)) {
    console.error(from ? `There’s no file ${from}.` : 'Which file? node tools/import-history.mjs <timeline.json>');
    process.exit(1);
  }
  const { problems, lines } = importHistory(fs.readFileSync(from, 'utf8'), path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
  if (problems.length) {
    console.error(`${from} isn’t fit for the site, so nothing was changed:\n${problems.slice(0, LISTED).map(p => `  ${p}`).join('\n')}${problems.length > LISTED ? `\n  and ${problems.length - LISTED} more` : ''}`);
    process.exit(1);
  }
  console.log(`${FILE} and ${MODULE} are up to date:\n${lines.map(l => `  ${l}`).join('\n')}\n\nNext: npm test, then commit both files.`);
}
