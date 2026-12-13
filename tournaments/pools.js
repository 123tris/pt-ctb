// A tournament round's map pool, the pure part: slots and their names, dealing maps into them from the catch
// tournament maps (pools.json, which the exporters write from the bot's o!TR list), and the check a pool has to pass.
// The browser deals with this (the pool builder draws from pools.json itself, so a reroll costs no request), and the
// endpoints check a saved pool with the same rules (tournaments/api.js). No DOM, no fetches, no clock.
//
// A pool's slots are named by the mod they're played with and a number: NM1…, HD1…, HR1…, DT1…, FM1… (free mod), and
// TB, the tiebreaker, played nomod when both teams are one point from winning. Every map is played with No Fail.
//
// pools.json: { stamp, maps: [tuple], tournaments: [[id, name, [[beatmapId, mod]]]], banned: [beatmapId] }, a map's
// tuple being [id, set, artist, title, version, mapper, stars, starsHR, starsDT, bpm, length, tournaments, games,
// [nm, hd, hr, dt], convert, players] (P below; notes/data-format.md).

/** The mods a pool has slots for, in the order pools list them. */
export const SLOT_MODS = ['NM', 'HD', 'HR', 'DT', 'FM', 'TB'];

/** The preset shapes: how many slots of each mod. */
export const SHAPES = {
  small: { NM: 3, HD: 1, HR: 1, DT: 1, FM: 0, TB: 1 },
  standard: { NM: 4, HD: 2, HR: 2, DT: 2, FM: 0, TB: 1 },
  large: { NM: 5, HD: 3, HR: 3, DT: 3, FM: 0, TB: 1 },
};

export const POOL_LIMITS = {
  perMod: 6, // slots of one mod at most
  starsMin: 1, starsMax: 10, // the band's own limits
  bandMin: 0.3, // the band is at least this wide
  longestMin: 60, // a "longest map" setting can't be shorter than a minute
  dealShortest: 60, // the dealer leaves out anything under a minute as played (a pasted map may be shorter)
};

/** A pool.json map tuple's indices. */
export const P = {
  ID: 0, SET: 1, ARTIST: 2, TITLE: 3, VERSION: 4, MAPPER: 5, STARS: 6, STARS_HR: 7, STARS_DT: 8, BPM: 9, LENGTH: 10,
  TOURNAMENTS: 11, GAMES: 12, SHARES: 13, CONVERT: 14, PLAYERS: 15,
};
/** Where each mod's share of a map's tournament games is in its SHARES. */
const SHARE = { NM: 0, HD: 1, HR: 2, DT: 3 };

const SLOT = /^(?:(NM|HD|HR|DT|FM)([1-9])|TB)$/;
export const isSlot = v => typeof v === 'string' && SLOT.test(v);

/** The mod a slot is played with ('NM' for the tiebreaker). */
export const modOf = slot => (slot === 'TB' ? 'NM' : slot.slice(0, 2));
/** The group a slot belongs to: its mod, or 'TB'. */
export const groupOf = slot => (slot === 'TB' ? 'TB' : slot.slice(0, 2));

/** Counts as the builder keeps them, from anything: whole numbers inside the limits, 0 for what's missing. */
export function cleanCounts(counts) {
  const out = {};
  for (const mod of SLOT_MODS) {
    const n = Math.trunc(Number(counts?.[mod]));
    out[mod] = Number.isFinite(n) ? Math.max(0, Math.min(mod === 'TB' ? 1 : POOL_LIMITS.perMod, n)) : 0;
  }
  return out;
}

/** The slots a shape has, in order: ['NM1', 'NM2', …, 'TB']. */
export const slotsOf = counts => SLOT_MODS.flatMap(mod => (mod === 'TB'
  ? (counts?.TB > 0 ? ['TB'] : [])
  : Array.from({ length: Math.max(0, counts?.[mod] ?? 0) }, (_, i) => `${mod}${i + 1}`)));

/** A pool's slots in the order pools list them, whatever order they came in. */
export const inSlotOrder = pool => [...pool].sort((a, b) => SLOT_MODS.indexOf(groupOf(a.slot)) - SLOT_MODS.indexOf(groupOf(b.slot)) || a.slot.localeCompare(b.slot));

/** The slots a match can use besides the tiebreaker: the picks before a decider, and each team's bans. */
export const slotsNeeded = (bestOf, bans) => Math.max(0, bestOf - 1) + 2 * Math.max(0, bans);

// ---- A map as a slot plays it ---------------------------------------------------------------------------------------

// What Hard Rock and Double Time do to a catch map's stars, roughly, for the maps whose real rating with the mod the
// bot hasn't worked out yet. A slot filled from an estimate says so (`approx`), and the endpoints replace it with
// osu!'s own number where they can.
const HR_ESTIMATE = 1.15;
const DT_ESTIMATE = 1.4;
const two = n => Math.round(n * 100) / 100;

/** A map's stars with a slot's mod on: { stars, approx }. Hidden and free mod play at the map's own rating. */
export function starsWith(tuple, mod) {
  const stars = Number(tuple[P.STARS]) || 0;
  if (mod === 'HR') return Number.isFinite(tuple[P.STARS_HR]) && tuple[P.STARS_HR] > 0 ? { stars: tuple[P.STARS_HR], approx: false } : { stars: two(stars * HR_ESTIMATE), approx: true };
  if (mod === 'DT') return Number.isFinite(tuple[P.STARS_DT]) && tuple[P.STARS_DT] > 0 ? { stars: tuple[P.STARS_DT], approx: false } : { stars: two(stars * DT_ESTIMATE), approx: true };
  return { stars, approx: false };
}
/** A map's length in seconds as a mod plays it. */
export const lengthWith = (seconds, mod) => (mod === 'DT' ? Math.round(seconds / 1.5) : seconds);
/** A map's BPM as a mod plays it. */
export const bpmWith = (bpm, mod) => (mod === 'DT' ? Math.round(bpm * 1.5) : Math.round(bpm));

/**
 * A pool slot holding a map: what the pool's table shows and what a saved pool keeps.
 * { slot, mod, map, set, artist, title, version, mapper, stars, approx, length, bpm, convert, from, kept, games, tournaments }
 */
export function slotFrom(tuple, slot, { from = 'deal', kept = false } = {}) {
  const mod = modOf(slot);
  const { stars, approx } = starsWith(tuple, mod);
  return {
    slot, mod, map: tuple[P.ID], set: tuple[P.SET], artist: tuple[P.ARTIST] ?? '', title: tuple[P.TITLE] ?? '', version: tuple[P.VERSION] ?? '',
    mapper: tuple[P.MAPPER] ?? '', stars, approx, length: lengthWith(tuple[P.LENGTH] ?? 0, mod), bpm: bpmWith(tuple[P.BPM] ?? 0, mod),
    convert: Boolean(tuple[P.CONVERT]), from, kept, games: tuple[P.GAMES] ?? 0, tournaments: tuple[P.TOURNAMENTS] ?? 0,
  };
}

// ---- Dealing ----------------------------------------------------------------------------------------------------------

/** How much a map suits a slot: more for a map those tournaments mostly played with the slot's mod, and for one more of them used. */
function weightOf(tuple, group, rules, band) {
  const shares = Array.isArray(tuple[P.SHARES]) ? tuple[P.SHARES] : [0, 0, 0, 0];
  // The tiebreaker and a free-mod slot take a map whatever it was played with.
  const share = group in SHARE ? (shares[SHARE[group]] ?? 0) / 100 : 0.5;
  let w = (0.15 + share) * (1 + Math.log2(1 + (tuple[P.TOURNAMENTS] ?? 0)));
  if (rules.preferFresh) w /= 1 + (tuple[P.PLAYERS] ?? 0);
  // The tiebreaker leans to the top of the stars.
  if (group === 'TB' && band[1] > band[0]) w *= 0.2 + ((tuple[P.STARS] - band[0]) / (band[1] - band[0])) ** 2;
  return w;
}

/**
 * The maps a slot could take, as tuples: inside the stars with the slot's mod on, a minute or more and no longer than
 * the limit as played,
 * a convert only when allowed, and (for one past tournament) only what it played with that mod.
 *   data   pools.json
 *   rules  { stars: [min, max], longest (seconds or null), converts, source: 'otr' | 'one' | 'ranked', tournament }
 */
export function candidates(data, slot, rules) {
  const mod = modOf(slot);
  const group = groupOf(slot);
  const [min, max] = rules.stars;
  let allowed = null;
  if (rules.source === 'one') {
    const t = (data.tournaments ?? []).find(x => x[0] === rules.tournament);
    // A free-mod slot and the tiebreaker take anything the tournament played; a mod's slot, what it played with it.
    allowed = new Set((t?.[2] ?? []).filter(([, played]) => group === 'TB' || group === 'FM' || played === group).map(([id]) => id));
  }
  return (data.maps ?? []).filter(tuple => {
    if (allowed && !allowed.has(tuple[P.ID])) return false;
    if (tuple[P.CONVERT] && !rules.converts) return false;
    const { stars } = starsWith(tuple, mod);
    if (stars < min || stars > max) return false;
    const length = lengthWith(tuple[P.LENGTH] ?? 0, mod);
    if (length < POOL_LIMITS.dealShortest) return false;
    if (rules.longest && length > rules.longest) return false;
    return true;
  });
}

/**
 * Deals maps into a shape's slots.
 *   data    pools.json (or the same layout made from other maps)
 *   counts  how many slots of each mod
 *   rules   as candidates() reads them, plus preferFresh
 *   keep    slots to leave as they are: [{ slot, map, set, … }] (a kept slot the shape no longer has is dropped)
 *   only    deal just these slots (a reroll); the others come back as `pool` had them
 *   pool    the pool so far (for `only`)
 *   avoid   beatmap sets not to deal: earlier rounds' (their other difficulties included)
 *   rand    () → [0, 1)
 * Returns the slots in order: [{ slot, …slotFrom() }], with { slot, map: null } where nothing fits.
 *
 * @param {any} data
 * @param {{ counts: any, rules: any, keep?: any[], only?: string[] | null, pool?: any[], avoid?: number[], rand?: () => number }} how
 */
export function deal(data, { counts, rules, keep = [], only = null, pool = [], avoid = [], rand = Math.random }) {
  const slots = slotsOf(counts);
  const kept = new Map(keep.filter(s => s?.map).map(s => [s.slot, s]));
  const before = new Map(pool.filter(s => s?.map).map(s => [s.slot, s]));
  const out = new Map();
  for (const slot of slots) {
    if (kept.has(slot)) out.set(slot, kept.get(slot));
    else if (only && !only.includes(slot) && before.has(slot)) out.set(slot, before.get(slot));
  }
  const usedSets = new Set([...avoid, ...[...out.values()].map(s => s.set)]);
  // A reroll doesn't hand back the map it's replacing.
  const notAgain = new Set(only ? only.map(slot => before.get(slot)?.map).filter(Boolean) : []);
  for (const slot of slots) {
    // An unselected empty slot must not use up a map the requested slot could take.
    if (out.has(slot) || (only && !only.includes(slot))) continue;
    const group = groupOf(slot);
    const options = candidates(data, slot, rules).filter(t => !usedSets.has(t[P.SET]) && !notAgain.has(t[P.ID]));
    // With nothing else left, a reroll may hand the same map back rather than empty the slot.
    const list = options.length ? options : candidates(data, slot, rules).filter(t => !usedSets.has(t[P.SET]));
    if (!list.length) continue;
    const weights = list.map(t => weightOf(t, group, rules, rules.stars));
    let at = rand() * weights.reduce((a, b) => a + b, 0);
    let pick = list.length - 1;
    for (let i = 0; i < list.length; i++) { at -= weights[i]; if (at <= 0) { pick = i; break; } }
    const chosen = slotFrom(list[pick], slot);
    usedSets.add(chosen.set);
    out.set(slot, chosen);
  }
  return slots.map(slot => out.get(slot) ?? { slot, mod: modOf(slot), map: null });
}

// ---- The check ----------------------------------------------------------------------------------------------------------

/**
 * What a pool has to pass before it can be saved, as a list the builder shows with ✓ and ✕:
 *   filled    every slot has a map                                   { have, of }
 *   size      enough slots for the format (slotsNeeded)              { have, need }
 *   tb        there's a tiebreaker
 *   stars     every map is inside the stars with its mod on          { off: [{ slot, stars }], min, max }
 *   length    no map is longer than the limit as played              { off: [slot], longest }   (left out with no limit)
 *   twice     no map, or two difficulties of one, is in it twice     { off: [slot] }
 *   earlier   none is in an earlier round's pool, nor its sibling    { off: [slot] }            (left out for round 1)
 *   playable  every map is one the bot can put up                    { off: [slot] }
 *
 *   pool     [{ slot, map, set, stars, length, … } | { slot, map: null }]
 *   counts   the shape
 *   rules    { stars: [min, max], longest }
 *   format   { bestOf, bans }
 *   earlier  beatmap sets in earlier rounds' pools, or null for the first round
 *   banned   beatmap ids the bot won't play
 *   unknown  slots whose map couldn't be found or isn't an osu!catch-playable ranked map (the endpoints say which)
 *
 * @param {any[]} pool
 * @param {{ counts: any, rules: any, format: { bestOf: number, bans: number }, earlier?: number[] | null, banned?: number[], unknown?: string[] }} about
 */
export function checkPool(pool, { counts, rules, format, earlier = null, banned = [], unknown = [] }) {
  const slots = slotsOf(counts);
  const bySlot = new Map(pool.filter(s => s?.map).map(s => [s.slot, s]));
  const filled = slots.filter(slot => bySlot.has(slot));
  const maps = filled.map(slot => bySlot.get(slot));
  const [min, max] = rules.stars;
  const need = slotsNeeded(format.bestOf, format.bans);
  const other = slots.filter(slot => slot !== 'TB').length;
  const offStars = maps.filter(s => s.stars < min - 1e-9 || s.stars > max + 1e-9).map(s => ({ slot: s.slot, stars: s.stars }));
  const offLength = rules.longest ? maps.filter(s => s.length > rules.longest).map(s => s.slot) : [];
  const seenMap = new Set(), seenSet = new Set(), twice = [];
  for (const s of maps) {
    if (seenMap.has(s.map) || seenSet.has(s.set)) twice.push(s.slot);
    seenMap.add(s.map); seenSet.add(s.set);
  }
  const before = earlier ? new Set(earlier) : null;
  const bad = new Set([...unknown, ...maps.filter(s => banned.includes(s.map)).map(s => s.slot)]);
  return [
    { code: 'filled', ok: slots.length > 0 && filled.length === slots.length, have: filled.length, of: slots.length },
    { code: 'size', ok: other >= need, have: other, need },
    { code: 'tb', ok: slots.includes('TB') },
    { code: 'stars', ok: !offStars.length, off: offStars, min, max },
    ...(rules.longest ? [{ code: 'length', ok: !offLength.length, off: offLength, longest: rules.longest }] : []),
    { code: 'twice', ok: !twice.length, off: twice },
    ...(before ? [{ code: 'earlier', ok: !maps.some(s => before.has(s.set)), off: maps.filter(s => before.has(s.set)).map(s => s.slot) }] : []),
    { code: 'playable', ok: !bad.size, off: [...bad] },
  ];
}

/** Whether a pool passes its check. */
export const poolPasses = checks => checks.every(c => c.ok);

// ---- Pasting ----------------------------------------------------------------------------------------------------------

/**
 * A pasted pool, one map a line: an optional slot, then an osu! link or a beatmap id ("NM1 https://osu.ppy.sh/
 * beatmapsets/1#fruits/2", "HD2 | 3920486", "https://osu.ppy.sh/b/2"). Returns { maps: [{ slot or null, map }],
 * skipped: lines that named no map }. A set link with no difficulty names no map.
 */
export function parsePool(text) {
  const maps = [];
  let skipped = 0;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const slot = /^[\s|:\-–—[\](]*((?:NM|HD|HR|DT|FM)[1-9]|TB)\b/i.exec(trimmed)?.[1]?.toUpperCase() ?? null;
    const rest = slot ? trimmed.slice(trimmed.toUpperCase().indexOf(slot) + slot.length) : trimmed;
    const id = /osu\.ppy\.sh\/beatmapsets\/\d+#(?:osu|fruits|taiko|mania)\/(\d{1,9})/i.exec(rest)?.[1]
      ?? /osu\.ppy\.sh\/(?:b|beatmaps)\/(\d{1,9})/i.exec(rest)?.[1]
      ?? (/osu\.ppy\.sh/i.test(rest) ? null : /(?:^|[\s|:,;])(\d{2,9})(?:$|[\s|,;])/.exec(` ${rest} `)?.[1]);
    if (id && Number(id) > 0) maps.push({ slot, map: Number(id) });
    else skipped++;
  }
  return { maps, skipped };
}

/** A pool as lines to paste into Discord: "NM1 · Artist - Title [Version] · ★ 5.80 · https://osu.ppy.sh/b/<id>". */
export const poolText = pool => inSlotOrder(pool.filter(s => s?.map)).map(s => `${s.slot} · ${s.artist} - ${s.title} [${s.version}] · ★ ${s.stars.toFixed(2)} · https://osu.ppy.sh/b/${s.map}`).join('\n');
