// The colour each player's avatar and each map's cover is mostly made of, published with the data: player-tones.json and
// set-tones.json. A map's page and a player's profile take that colour for their greys (web/src/ui/tone.ts); without one
// they keep the site's own. osu! doesn't let a page read its pictures' pixels, so it has to be worked out here.
//
// A tone is one of 24 hues at one of three strengths, or none for a picture that's mostly grey: a number from 0 to 72,
// kept as one character. The avatars are the thumbnails the export has already made (avatars.mjs), so they cost nothing.
// The covers are osu!'s smallest (150×104, about 11 KB) from assets.ppy.sh, its image CDN and not its API: each set once,
// never again, and no more than MAX_COVERS an export, the maps people open most first. Until a set's turn comes its page
// has no colour of its own. Used by tools/export.mjs; the engine's copy is engine/src/PtCatch.Engine/Osu/Tones.cs.

import { decodeMapsSearch } from '../../assets/js/core/maps-search.js';

export const MAX_COVERS = 150;
const FETCH_TIMEOUT_MS = 15_000;
const PARALLEL = 4;
/** After this many failures in a run osu!'s CDN is left alone until the next one. */
const MAX_FAILED = 8;
const GRID = 32;

const linear = Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

/** The tone of an RGBA picture, from 32×32 of its pixels: the hue the most colour falls on, and how strong it is there. */
export function toneOf(rgba, width, height) {
  const weight = new Float64Array(24), strength = new Float64Array(24);
  let all = 0;
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const at = (Math.floor(((y + 0.5) * height) / GRID) * width + Math.floor(((x + 0.5) * width) / GRID)) * 4;
      if (rgba[at + 3] < 128) continue;
      const r = linear[rgba[at]], g = linear[rgba[at + 1]], b = linear[rgba[at + 2]];
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      const light = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
      const u = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, v = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
      const chroma = Math.hypot(u, v);
      // Near-black, near-white and grey pixels have no hue worth counting.
      if (light <= 0.2 || light >= 0.95 || chroma <= 0.035) continue;
      const bin = Math.floor((((Math.atan2(v, u) * 180) / Math.PI + 360) % 360) / 15) % 24;
      weight[bin] += chroma;
      strength[bin] += chroma * chroma;
      all += chroma;
    }
  }
  if (all < 5.5) return 0;
  let best = 0, most = -1;
  for (let k = 0; k < 24; k++) {
    const near = weight[(k + 23) % 24] * 0.6 + weight[k] + weight[(k + 1) % 24] * 0.6;
    if (near > most) { best = k; most = near; }
  }
  const mean = weight[best] > 0 ? strength[best] / weight[best] : 0;
  return 1 + best * 3 + (mean < 0.06 ? 0 : mean < 0.1 ? 1 : 2);
}

/** Tones by id as a file: the ids as steps from the one before, and a character each. */
export function packTones(tones) {
  const ids = Object.keys(tones).map(Number).sort((a, b) => a - b);
  return { ids: ids.map((id, i) => id - (i ? ids[i - 1] : 0)), tones: ids.map(id => String.fromCharCode(48 + tones[id])).join('') };
}

/**
 * Every set the site shows, once, in the order its cover's colour is read: the challenges' and the hill's maps, then the
 * maps with the most players here.
 */
export const setsForTones = files => [...new Set([
  ...[files['challenges.json'], files['hill.json']].flatMap(f => Object.values(f?.maps ?? {}).map(m => m?.[3])),
  ...files['maps-top.json'].rows.map(r => r[1]), ...decodeMapsSearch(files['maps-search.json']).map(r => r[1]),
])].filter(set => set > 0);

/** sharp's decoder: a picture's bytes to its RGBA pixels, an animated one's first frame. */
export async function sharpPixels() {
  const { default: sharp } = await import('sharp');
  return async input => {
    const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  };
}

/**
 * Brings the tones up to date. `avatars` is [id, a hash of the thumbnail, its bytes] for each player, `sets` the set ids
 * in the order to fetch them, `state` the previous run's { players: { id: [hash, tone] }, sets: { id: tone } }. Without
 * `pixels` (no sharp, or --offline) only what the state knows is kept. Returns { players, sets, state, stats }, never
 * throwing for a picture: one that can't be had is tried again next time, and a set without a cover has no tone.
 */
export async function updateTones({ avatars, sets, state = {}, pixels, fetchImpl = fetch, log = () => {} }) {
  const stats = { avatars: 0, covers: 0, failed: 0, left: 0 };
  const read = async input => { const p = await pixels(input); return toneOf(p.data, p.width, p.height); };
  const players = {}, knownPlayers = {};
  for (const [id, hash, bytes] of avatars) {
    let entry = state.players?.[id];
    if (pixels && entry?.[0] !== hash) {
      try { entry = [hash, await read(bytes)]; stats.avatars++; } catch (e) { log(`  avatar ${id} has no colour: ${e.message}`); }
    }
    if (!entry) continue;
    knownPlayers[id] = entry;
    players[id] = entry[1];
  }

  const known = { ...state.sets };
  const due = sets.filter(id => !(id in known));
  const batch = pixels ? due.slice(0, MAX_COVERS) : [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < batch.length && stats.failed < MAX_FAILED) {
      const id = batch[cursor++];
      try {
        const res = await fetchImpl(`https://assets.ppy.sh/beatmaps/${id}/covers/list.jpg`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (res.status === 404 || res.status === 403) known[id] = 0;
        else if (!res.ok) throw new Error(`HTTP ${res.status}`);
        else known[id] = await read(Buffer.from(await res.arrayBuffer()));
        stats.covers++;
      } catch (e) {
        log(`  cover ${id}: ${e.message} (tried again next time)`);
        stats.failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, batch.length) }, worker));
  stats.left = due.filter(id => !(id in known)).length;
  const shown = {};
  for (const id of sets) if (id in known) shown[id] = known[id];
  return { players, sets: shown, state: { players: knownPlayers, sets: known }, stats };
}
