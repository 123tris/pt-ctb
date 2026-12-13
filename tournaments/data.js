// What tournaments read from outside the database: the site's exported data (R2, or DATA_URL where a test or a local
// run sets one) and, for a map the data doesn't know, the osu! API.
//
//   playersOf   players.json: who is a PT player, with their name, their ranked pp and their rank in Portugal, in one
//               read (top10/data.js ptPlayers keeps only the names).
//   ladderOf    duels.json's ladder: each player's 1v1 duel rating, for seeding by rating.
//   mapsFor     a map as a pools.json tuple (tournaments/pools.js P): cut out of pools.json, the catch tournament maps
//               the exporters publish; else asked of osu! (GET /api/v2/beatmaps/{id}), which also gives the star rating
//               with Hard Rock and Double Time (POST …/attributes) where pools.json has none. Everything osu! answers
//               is kept in the database (map_attributes), so a map is asked about once.
//
// Every file but meta.json has its content's hash in its name and never changes: the latest of each is kept in the
// worker's memory. pools.json is a couple of megabytes, so it is never parsed whole: a map's tuple is found in the text
// and only that is parsed, as challenges/data.js does with a map's bucket.

import { hashedName } from '../assets/js/core/data-name.js';
import { baseOf, metaOf } from '../top10/data.js';
import { OsuUnavailable, osuConfigured } from '../top10/osu.js';
import { P } from './pools.js';

/** osu! API calls one request makes at most: the free plan allows 50 subrequests, and the data's files are some. */
export const OSU_CALLS = 30;
/** How long "osu! has no such map" and "it isn't ranked" are believed: a map can be ranked tomorrow. */
const NO_FOR = 86400;

const files = new Map(); // path → { url, value }: the latest of each data file
const found = new Map(); // pools.json's address → Map beatmap id → tuple or null
const tokens = new Map(); // client id → { token, until }

/** Forgets what's kept in memory (for tests, which swap the data out). */
export function forgetTournamentData() {
  files.clear();
  found.clear();
  tokens.clear();
}

/** A data file read with `read(text or null)`: null when the data has no such file. Throws when it can't be fetched. */
async function fileOf(env, path, read) {
  const base = baseOf(env);
  const hash = (await metaOf(base)).files?.[path];
  const url = String(new URL(hash ? hashedName(path, hash) : path, base));
  const had = files.get(path);
  if (hash && had?.url === url) return had.value;
  const res = await fetch(url, { cf: hash ? { cacheTtl: 86400, cacheEverything: true } : { cacheTtl: 60 } });
  if (res.status !== 404 && !res.ok) throw new Error(`${path} answered HTTP ${res.status}.`);
  const value = read(res.status === 404 ? null : await res.text(), url);
  files.set(path, { url, value });
  return value;
}

/** The PT players: Map osu! id → { name, pp (ranked), rank (in Portugal, or null) }. Throws when the data can't be read. */
export const playersOf = env => fileOf(env, 'players.json', text => {
  const list = text ? JSON.parse(text) : [];
  return new Map((Array.isArray(list) ? list : list.players ?? []).filter(p => Number.isSafeInteger(p?.id)).map(p => [p.id, {
    name: typeof p.name === 'string' ? p.name : '', pp: Number(p.pp) || 0, rank: Number.isSafeInteger(p.country) && p.country > 0 ? p.country : null,
  }]));
});

/** The JSON array that starts at text[start] ('['), as text: strings and nesting are stepped over. Null when it doesn't close. */
function arrayAt(text, start) {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/** A top-level array of a data file's text, by its key, parsed; [] when it isn't there. */
function listIn(text, key) {
  const at = text ? text.indexOf(`"${key}":[`) : -1;
  if (at === -1) return [];
  try { return JSON.parse(arrayAt(text, at + key.length + 3)) ?? []; } catch { return []; }
}

/** The duel ladder: Map osu! id → rating, for the players with a ranked duel. Throws when the data can't be read. */
export const ladderOf = env => fileOf(env, 'duels.json', text => new Map(listIn(text, 'ladder')
  .filter(row => Number.isSafeInteger(row?.u) && Number.isFinite(row?.r)).map(row => [row.u, row.r])));

/** pools.json as text ('' when the data has none yet). */
const poolsText = env => fileOf(env, 'pools.json', (text, url) => ({ text: text ?? '', url }));

/**
 * A map's tuple in pools.json's text, parsed, or null when it isn't one of its maps. Tuples start "[<id>,<set>,"; so
 * do a few other arrays (a tournament's [beatmap, mod] pairs, the banned list), which don't parse as a map's.
 */
export function tupleIn(text, id) {
  const needle = `[${id},`;
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    const slice = arrayAt(text, at);
    let tuple;
    try { tuple = slice && JSON.parse(slice); } catch { continue; }
    if (Array.isArray(tuple) && tuple.length > P.LENGTH && tuple[P.ID] === id && Number.isSafeInteger(tuple[P.SET]) && typeof tuple[P.ARTIST] === 'string') return tuple;
  }
  return null;
}

/** The maps the bot won't play, from pools.json's text. */
export const bannedIn = text => listIn(text, 'banned').filter(Number.isSafeInteger);

// ---- The osu! API ---------------------------------------------------------------------------------------------------
// With the site's own osu! app and a client-credentials token, as top10/osu.js does for the score showcase (whose
// calls aren't these: a beatmap, and its difficulty with a mod on).

const API_VERSION = '20240529';
const osu = env => env.OSU_URL || 'https://osu.ppy.sh'; // OSU_URL only exists so tests can point at a fake osu!

/** The app's token, asked for once however many calls want it at the same moment. */
function appToken(env, now) {
  if (!osuConfigured(env)) return Promise.reject(new OsuUnavailable('The site’s osu! app isn’t set up here.'));
  const client = String(env.OSU_CLIENT_ID);
  const kept = tokens.get(client);
  if (kept?.asking) return kept.asking;
  if (kept && kept.until - 60 > now) return Promise.resolve(kept.token);
  const asking = newToken(env, now).catch(e => { tokens.delete(client); throw e; });
  tokens.set(client, { asking });
  return asking;
}

async function newToken(env, now) {
  let res;
  try {
    res = await fetch(new URL('/oauth/token', osu(env)), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: String(env.OSU_CLIENT_ID), client_secret: env.OSU_CLIENT_SECRET, grant_type: 'client_credentials', scope: 'public' }),
    });
  } catch (e) {
    throw new OsuUnavailable(`osu!’s token: ${e?.message}`);
  }
  const body = res.ok ? await res.json().catch(() => null) : null;
  if (typeof body?.access_token !== 'string') throw new OsuUnavailable(`osu!’s token: HTTP ${res.status}`);
  tokens.set(String(env.OSU_CLIENT_ID), { token: body.access_token, until: now + (Number(body.expires_in) > 0 ? Number(body.expires_in) : 3600) });
  return body.access_token;
}

/** One call on the API (a POST when there's a body): the JSON, or null for a 404. Throws OsuUnavailable otherwise. */
async function ask(env, path, now, body) {
  const token = await appToken(env, now);
  let res;
  try {
    res = await fetch(new URL(path, osu(env)), {
      method: body ? 'POST' : 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'x-api-version': API_VERSION, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (e) {
    throw new OsuUnavailable(`osu!: ${e?.message}`);
  }
  if (res.status === 404) return null;
  if (res.status === 401) tokens.delete(String(env.OSU_CLIENT_ID));
  if (!res.ok) throw new OsuUnavailable(`osu! answered HTTP ${res.status}`);
  const answer = await res.json().catch(() => null);
  if (!answer || typeof answer !== 'object') throw new OsuUnavailable('osu! answered something that isn’t JSON');
  return answer;
}

const two = n => Math.round(n * 100) / 100;
const positive = v => (Number.isFinite(v) && v > 0 ? v : null);
const RANKED = ['ranked', 'approved', 'loved'];

/**
 * A beatmap as osu! describes it, as what's kept of it: { tuple } in pools.json's layout (no star rating yet for a
 * convert, whose own is osu!standard's), or { why }: 'not_found', 'mode' (taiko, mania) or 'unranked'.
 */
export function mapFromApi(b) {
  if (!b || !Number.isSafeInteger(b.id)) return { why: 'not_found' };
  if (b.mode !== 'fruits' && b.mode !== 'osu') return { why: 'mode' };
  if (!RANKED.includes(b.status)) return { why: 'unranked' };
  const set = b.beatmapset ?? {};
  const convert = b.mode === 'osu';
  return {
    tuple: [
      b.id, Number(b.beatmapset_id ?? set.id) || 0, String(set.artist ?? ''), String(set.title ?? ''), String(b.version ?? ''), String(set.creator ?? ''),
      convert ? null : two(Number(b.difficulty_rating) || 0), null, null, Number(b.bpm) || 0, Math.round(Number(b.total_length) || 0), 0, 0, [0, 0, 0, 0], convert ? 1 : 0, 0,
    ],
  };
}

/** Where each mod's star rating is in a tuple; '' is the map's own (asked for only when it's a convert). */
const STARS_AT = { '': P.STARS, HR: P.STARS_HR, DT: P.STARS_DT };

/**
 * Maps as pools.json tuples, for a pool's slots.
 *   wants   [{ id, mods: ['HR', 'DT'] (the star ratings wanted besides the map's own) }]
 * Returns { maps: Map id → { tuple, why }, banned }: `tuple` null with `why` 'not_found', 'mode' or 'unranked' for a
 * map that can't be in a pool, or with `why` null when osu! couldn't be asked just now. A tuple's Hard Rock and Double
 * Time ratings stay null where neither the data nor osu! gave one (pools.js starsWith then estimates). Asks osu! at
 * most `budget` times, and keeps what it said. Throws when the site's data can't be read.
 */
export async function mapsFor(env, db, wants, now, budget = OSU_CALLS) {
  const pools = await poolsText(env);
  if (!found.has(pools.url)) { found.clear(); found.set(pools.url, new Map()); }
  const known = found.get(pools.url);
  const out = new Map();
  for (const { id } of wants) {
    if (!known.has(id)) known.set(id, tupleIn(pools.text, id));
    const tuple = known.get(id);
    out.set(id, { tuple: tuple ? [...tuple] : null, why: null, own: Boolean(tuple) });
  }
  const missing = want => { const t = out.get(want.id).tuple; return !t ? [''] : ['', ...want.mods].filter(mod => positive(t[STARS_AT[mod]]) === null); };
  const ids = wants.filter(want => missing(want).length).map(want => want.id);
  if (!ids.length) return { maps: out, banned: bannedIn(pools.text) };

  // What osu! said before.
  const { results } = await db.prepare('SELECT map, mods, stars, info, at FROM map_attributes WHERE map IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(ids)).all();
  const cached = new Map(results.map(r => [`${r.map}:${r.mods}`, r]));
  const fresh = [];
  const keep = (map, mods, stars, info) => fresh.push([map, mods, stars, info ? JSON.stringify(info) : null]);
  let left = budget;
  const call = (path, body) => { if (left-- <= 0) throw new OsuUnavailable('Enough of osu! for one request.'); return ask(env, path, now, body); };

  // The maps the data doesn't have: what they are.
  await Promise.all(wants.filter(want => !out.get(want.id).tuple).map(async ({ id }) => {
    const entry = out.get(id);
    const row = cached.get(`${id}:`);
    let info = null;
    try { info = row?.info ? JSON.parse(row.info) : null; } catch { /* asked again */ }
    if (info?.why && info.why !== 'mode' && row.at < now - NO_FOR) info = null;
    if (!info) {
      try { info = mapFromApi(await call(`/api/v2/beatmaps/${id}`)); } catch (e) { if (e instanceof OsuUnavailable) return; throw e; }
      keep(id, '', info.tuple?.[P.STARS] ?? null, info);
    }
    if (info.tuple) entry.tuple = [...info.tuple]; else entry.why = info.why;
  }));

  // Star ratings: a convert's own in osu!catch, and with the mods the slots play.
  await Promise.all(wants.flatMap(want => (out.get(want.id).tuple ? missing(want).map(mod => [want.id, mod]) : [])).map(async ([id, mod]) => {
    const { tuple, own } = out.get(id);
    const row = cached.get(`${id}:${mod}`);
    let stars = positive(row?.stars);
    if (stars === null) {
      try {
        const answer = await call(`/api/v2/beatmaps/${id}/attributes`, { mods: mod ? [mod] : [], ruleset: 'fruits' });
        stars = positive(Number(answer?.attributes?.star_rating));
      } catch (e) { if (e instanceof OsuUnavailable) return; throw e; }
      if (stars === null) return;
      stars = two(stars);
      // A map of the data's has no row of its own: its rating with a mod is a row by itself.
      keep(id, mod, stars, mod === '' && !own ? { tuple: Object.assign([...tuple], { [P.STARS]: stars }) } : null);
    }
    tuple[STARS_AT[mod]] = stars;
  }));

  // A convert whose own osu!catch rating couldn't be had isn't a map a pool can check.
  for (const entry of out.values()) if (entry.tuple && positive(entry.tuple[P.STARS]) === null) entry.tuple = null;
  if (fresh.length) {
    await db.prepare(`INSERT OR REPLACE INTO map_attributes (map, mods, stars, info, at)
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), ?2 FROM json_each(?1)`)
      .bind(JSON.stringify(fresh), now).run();
  }
  return { maps: out, banned: bannedIn(pools.text) };
}
