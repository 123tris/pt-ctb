#!/usr/bin/env node
// Gives players their starting region from osu!world (https://osuworld.octo.moe/, regions/osuworld.js): reads who it
// has in each of its seven regions of Portugal and writes them to the site's database with the likeliest region here
// (the Algarve is Faro, its Lisbon area is Lisboa, the North is Porto…) and source 'osuworld'. A player who has picked a region on
// Settings, or "none", is never changed (regions/store.js), so this is safe to run again whenever: it adds the players
// osu!world has gained and follows the ones who moved there.
//
//   node tools/regions-seed.mjs                   what osu!world has, and how many of them are on the site: changes nothing
//   node tools/regions-seed.mjs --out seed.sql    the same, and the import as SQL for the live database:
//                                                   npx wrangler d1 execute ptctb-economy --remote --file=seed.sql
//   node tools/regions-seed.mjs --local           into the local database of `npm run serve -- --economy`
//
// About 70 requests to osu!world, a third of a second apart.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OSUWORLD_REGIONS, osuWorldRegions, seedSql } from '../regions/osuworld.js';
import { regionName } from '../regions/regions.js';
import { IMPORT_SQL, TABLE_SQL, importRegions } from '../regions/store.js';
import { ptPlayers } from '../top10/data.js';

const args = process.argv.slice(2);
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
if (args.includes('--out') && (!out || out.startsWith('--'))) {
  console.error('--out needs a file name.');
  process.exit(1);
}

const fetchJson = async url => {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'regions-seed' } });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}.`);
  return res.json();
};
const regions = await osuWorldRegions(fetchJson, { pause: () => new Promise(done => setTimeout(done, 350)) });

// Who of them is on the site, to say how many profiles will show a region (the rest get one if they ever join).
const onSite = await ptPlayers({}).catch(() => null);
const ids = Object.keys(regions).map(Number);
for (const [theirs, ours] of OSUWORLD_REGIONS) {
  const here = ids.filter(id => regions[id] === ours);
  console.log(`${theirs} → ${regionName(ours)}: ${here.length} on osu!world${onSite ? `, ${here.filter(id => onSite.has(id)).length} of them on the site` : ''}`);
}
console.log(`${ids.length} players in all${onSite ? `, ${ids.filter(id => onSite.has(id)).length} on the site` : ' (the site’s players couldn’t be read)'}.`);

const now = Math.floor(Date.now() / 1000);
if (out) {
  fs.writeFileSync(out, seedSql(regions, now, { tableSql: TABLE_SQL, importSql: IMPORT_SQL }));
  console.log(`Wrote ${out}. To import it: npx wrangler d1 execute ptctb-economy --remote --file=${out}`);
}
if (args.includes('--local')) {
  const { sqliteD1 } = await import('./lib/d1-sqlite.mjs');
  const file = path.join(os.tmpdir(), 'ptctb-economy-local.sqlite');
  console.log(`${await importRegions(sqliteD1(file), regions, 'osuworld', now)} rows written to ${file}.`);
}
if (!out && !args.includes('--local')) console.log('Nothing was changed. --out <file> writes the import as SQL; --local imports into the local database.');
