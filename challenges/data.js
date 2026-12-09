// What a community challenge reads from the site's exported data (R2, or DATA_URL where a test or local run sets one):
// each of its maps' Portuguese board, for the grades. Never the osu! API.
//
// A map's board is in its bucket (maps/<id % 128>.json: { [beatmapId]: { m: map tuple, c: category, s: [[osuId,
// ...score tuple]] } }, one play per player). A bucket is about 170 KB and has a hundred other maps in it, so it is
// never parsed whole: the map's entry is cut out of the text and only that is. And it is never read twice: each map's
// board is kept in the challenge's row with the hash its bucket had (meta.json's `files`), so a new export costs one
// fetch per bucket that changed, usually none. A cold challenge of 30 maps would be 30 fetches and megabytes of text
// in one request, which the free plan's 10 ms of CPU won't carry, so one call reads BUCKETS_PER_CALL at most and says
// how many are left; the page asks again until there are none (challenges/api.js).

import { hashedName } from '../assets/js/core/data-name.js';
import { M, S } from '../assets/js/core/model.js';
import { baseOf, metaOf } from '../top10/data.js';

export const BUCKETS_PER_CALL = 8;

export const bucketOf = id => `maps/${id % 128}.json`;

/** The JSON object that starts at text[start] ('{'), as text: strings and nesting are stepped over. Null when it doesn't close. */
function objectAt(text, start) {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/**
 * A map's entry in its bucket's text, parsed, or null when the bucket has none (nobody here has played it). A quote
 * inside a title is written \", so the key's own quotes can only be a key's.
 */
export function entryIn(text, id) {
  const key = `"${id}":{`;
  const at = text.indexOf(key);
  if (at === -1) return null;
  const slice = objectAt(text, at + key.length - 1);
  try { return slice ? JSON.parse(slice) : null; } catch { return null; }
}

/**
 * What a challenge keeps of a map's entry: `m`, the map as [artist, title, version, set, stars, creator] (null for a
 * map nobody here has played), and `s`, its board as [[osuId, grade, time]].
 */
export function boardOf(entry) {
  const m = Array.isArray(entry?.m) ? [M.ARTIST, M.TITLE, M.VERSION, M.SET, M.STARS, M.CREATOR].map(i => entry.m[i] ?? null) : null;
  const s = (Array.isArray(entry?.s) ? entry.s : [])
    .filter(row => Array.isArray(row) && Number.isSafeInteger(row[0]) && typeof row[1 + S.GRADE] === 'string' && Number.isFinite(row[1 + S.TIME]))
    .map(row => [row[0], row[1 + S.GRADE], row[1 + S.TIME]]);
  return { m, s };
}

async function bucketText(base, path, hash) {
  const url = String(new URL(hash ? hashedName(path, hash) : path, base));
  // A hashed name never changes: the edge keeps it. One subrequest, where the Cache API would be three.
  const res = await fetch(url, { cf: hash ? { cacheTtl: 86400, cacheEverything: true } : { cacheTtl: 60 } });
  if (res.status === 404) return '';
  if (!res.ok) throw new Error(`${path} answered HTTP ${res.status}.`);
  return res.text();
}

/**
 * The boards of `maps` ([[beatmapId, …]]) as the data has them now. `kept` is what the challenge had ({ [beatmapId]:
 * { h, m, s } }): a board whose bucket still has the hash `h` is reused, the others are read again, `budget` buckets
 * at most. Returns { boards, stamp (when the data was made, unix seconds), left (buckets still to read: the boards of
 * their maps are the kept ones, or missing) }. Throws when the data can't be read.
 */
export async function loadBoards(env, maps, kept = {}, budget = BUCKETS_PER_CALL) {
  const base = baseOf(env);
  const meta = await metaOf(base);
  const boards = {};
  const stale = new Map(); // bucket → { hash, ids }
  for (const [id] of maps) {
    const path = bucketOf(id);
    // Data from before hashed names lists no files: its buckets go by their plain names, and by the export's time.
    const hash = meta.files ? meta.files[path] ?? null : undefined;
    const version = hash === undefined ? `@${meta.generatedAt}` : hash ?? '';
    const had = kept?.[id];
    if (had && had.h === version) { boards[id] = had; continue; }
    if (hash === null) { boards[id] = { h: '', m: had?.m ?? null, s: [] }; continue; } // no such bucket: no plays
    if (!stale.has(path)) stale.set(path, { hash, version, ids: [] });
    stale.get(path).ids.push(id);
  }
  const todo = [...stale].slice(0, Math.max(0, budget));
  await Promise.all(todo.map(async ([path, { hash, version, ids }]) => {
    const text = await bucketText(base, path, hash);
    for (const id of ids) {
      const board = boardOf(entryIn(text, id));
      // A map nobody has played has no entry: what was known of it (nothing, usually) stays.
      boards[id] = { h: version, m: board.m ?? kept?.[id]?.m ?? null, s: board.s };
    }
  }));
  for (const [, { ids }] of [...stale].slice(todo.length)) for (const id of ids) if (kept?.[id]) boards[id] = kept[id];
  return { boards, stamp: Number(meta.generatedAt) || 0, left: stale.size - todo.length };
}
