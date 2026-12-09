// The regions' endpoints (Pages Functions in functions/api/regions call these): where in Portugal each player says
// they're from, one of the regions in regions/regions.js. The site keeps it (regions/store.js); the bot has no part.
//
//   GET /api/regions       { regions: { [osu id]: code }, imported: [osu id] }: everyone with one. Public, as
//                          profiles show it. `imported` lists the players whose region is the starting one from
//                          osu!world (regions/osuworld.js, node tools/regions-seed.mjs), which they haven't changed.
//   PUT /api/regions/mine  a signed-in PT player. { region: code, or null for none } → { region }. Theirs from then
//                          on: no import changes it. Refusals are { error, code } with a 4xx.
//
// Needs the ECONOMY database, and OSU_CLIENT_SECRET (sessions) to change one, as Bananas do; without them these answer
// 503 and the pages show no regions.

import { sessionOf } from '../signin/session.js';
import { json } from '../economy/api.js';
import { ptPlayers } from '../top10/data.js';
import { isRegion } from './regions.js';
import * as store from './store.js';

const nowSec = () => Math.floor(Date.now() / 1000);
const refuse = (code, error, status) => json({ error, code }, status);

const NOT_HERE = 'Regions aren’t set up on this copy of the site.';

export async function list(request, env) {
  if (!env.ECONOMY) return refuse('not_here', NOT_HERE, 503);
  return json(await store.all(env.ECONOMY));
}

export async function setMine(request, env, now = nowSec()) {
  if (!env.ECONOMY || !env.OSU_CLIENT_SECRET) return refuse('not_here', NOT_HERE, 503);
  const osuId = await sessionOf(request, env, now);
  if (!osuId) return refuse('sign_in', 'Sign in with osu! first (or again: a sign-in lasts 30 days).', 401);
  const text = await request.text();
  let body = null;
  if (text.length <= 200) try { body = JSON.parse(text); } catch { /* not JSON: refused below */ }
  const region = body && typeof body === 'object' ? body.region : undefined;
  if (region !== null && !isRegion(region)) return refuse('bad_region', 'Pick one of the regions on the list, or none.', 400);
  let players;
  try { players = await ptPlayers(env); } catch { return refuse('data_unavailable', 'The site’s data couldn’t be read just now. Try again in a minute.', 503); }
  if (!players.has(osuId)) return refuse('not_pt', 'Only PT players on the site have a region: your osu! account isn’t in its list of Portuguese players.', 403);
  await store.write(env.ECONOMY, osuId, region, now);
  return json({ region });
}
