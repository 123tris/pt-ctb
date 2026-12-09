// Community challenges: the rules and the scoring, with no DOM, no database and no fetch, so the endpoints
// (challenges/api.js), the creator's preview in the browser (web/src/views/challenge-new.mount.ts) and the tests all
// score a challenge with the same code.
//
// A challenge is a list of maps, points for the grade of your best play on each, and a target: the first players to
// reach it win the prizes, in the order they got there. What a creator may set is LIMITS; parseChallenge() checks it.

/** The grades a creator gives points for, worst first. S covers S and silver S; SS both SS. */
export const GRADES = ['D', 'C', 'B', 'A', 'S', 'SS'];
/** The Discord original: C is 1 point, B is 2, A and better 3. */
export const DEFAULT_POINTS = { D: 0, C: 1, B: 2, A: 3, S: 3, SS: 3 };

export const LIMITS = {
  maps: 30, // each is a file the standings read (challenges/data.js)
  title: 60,
  note: 300,
  prizeText: 60,
  places: 3,
  gradePoints: 100,
  days: [7, 14, 30, 60, 90],
  defaultDays: 30,
  openAtOnce: 2, // a creator's challenges open (or waiting for the bot) at once
  perDay: 5, // a creator's new challenges per Lisbon day
  minPrize: 50, // bananas, per place
  maxPrize: 1_000_000,
  fee: 2000, // bananas to post a challenge, on top of its prizes: the bot keeps it (challenges/store.js)
};

/** osu!'s grade letters (X and XH are SS, SH is a silver S) as a key of a challenge's points, or null. */
export const gradeKey = grade => ({ X: 'SS', XH: 'SS', S: 'S', SH: 'S', A: 'A', B: 'B', C: 'C', D: 'D', SS: 'SS' })[grade] ?? null;

/** The most a map can give. */
export const bestPoints = points => Math.max(0, ...GRADES.map(g => points?.[g] ?? 0));
/** The most a challenge can give: every map at its best grade. */
export const maxPoints = (points, maps) => bestPoints(points) * maps;

// ---- Reading what a creator typed ------------------------------------------------------------------------------------

const MAP_ID = /^\d{1,10}$/;

/**
 * One map from what someone pasted: an osu! link ("…/beatmapsets/1148570#fruits/2397952", "…/beatmaps/2397952",
 * "…/b/2397952"), this site's ("…/map/2397952") or a bare beatmap id. Returns [beatmapId, setId or null], null for
 * something that names no map, or 'mode' for a taiko or mania difficulty.
 */
export function mapFrom(token) {
  const s = String(token).trim().replace(/^<|>$/g, '');
  if (MAP_ID.test(s)) return [Number(s), null];
  const set = /\/beatmapsets\/(\d{1,10})(?:\/|#|\?|$)/.exec(s);
  const hash = /#(osu|taiko|fruits|mania)\/(\d{1,10})/.exec(s);
  if (hash) return hash[1] === 'taiko' || hash[1] === 'mania' ? 'mode' : [Number(hash[2]), set ? Number(set[1]) : null];
  const plain = /\/(?:beatmaps|b|map)\/(\d{1,10})(?:\b|$)/.exec(s);
  return plain ? [Number(plain[1]), null] : null;
}

/**
 * The maps in what someone pasted, in the order given, each once: { maps: [[beatmapId, setId or null]], bad: [links
 * that name no map], wrongMode: [links to taiko or mania difficulties], skipped: lines with words and no map }.
 *
 * A whole Discord post can be pasted: links are read wherever they are, and a bare number is a beatmap id only on a
 * line of nothing but ids and links ("2397952, 3677233"), so "The first to 50 points" names no map.
 */
export function parseMaps(text) {
  const maps = [], bad = [], wrongMode = [];
  const seen = new Set();
  let skipped = 0;
  for (const row of String(text ?? '').split(/\r?\n/)) {
    const tokens = row.split(/[\s,;]+/).filter(token => token && !/^[-*•·]+$/.test(token));
    if (!tokens.length) continue;
    // A link has an address or one of osu!'s map paths in it: "A/S" in a sentence is neither.
    const isLink = token => /^<?https?:\/\/|ppy\.sh\/|\/(?:beatmapsets|beatmaps|b|map)\/\d|#(?:osu|taiko|fruits|mania)\/\d/i.test(token);
    const onlyMaps = tokens.every(token => isLink(token) || MAP_ID.test(token));
    let named = false;
    for (const token of tokens) {
      if (!isLink(token) && !onlyMaps) continue;
      named = true;
      const found = mapFrom(token);
      if (found === 'mode') wrongMode.push(token);
      else if (!found) bad.push(token);
      else if (!seen.has(found[0])) { seen.add(found[0]); maps.push(found); }
    }
    if (!named) skipped++;
  }
  return { maps, bad, wrongMode, skipped };
}

/** Plain one-line text (no markup or control characters), `max` characters at most, or null. As economy/store.js line(). */
const line = (v, max) => {
  if (typeof v !== 'string') return null;
  const clean = v.replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);
  return clean || null;
};
const whole = (v, min, max) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : null);

/**
 * Checks a challenge as the creator's form sends it and rebuilds it field by field (anything else is dropped):
 * { title, note?, maps: [[beatmapId, setId?]], points: { D, C, B, A, S, SS }, target, fresh, days, prizes: [{ kind:
 * 'bananas', amount } | { kind: 'text', text }] }. Returns { challenge } (with `stake`, the bananas its prizes add up
 * to) or { error }.
 */
export function parseChallenge(body) {
  const b = body && typeof body === 'object' ? body : {};
  const title = line(b.title, LIMITS.title);
  if (!title || title.length < 3) return { error: 'Give the challenge a title of 3 characters or more.' };
  const note = b.note === undefined || b.note === null || b.note === '' ? null : line(b.note, LIMITS.note);

  const seen = new Set();
  const maps = [];
  for (const m of Array.isArray(b.maps) ? b.maps : []) {
    const [id, set] = Array.isArray(m) ? m : [m, null];
    if (whole(id, 1, 1e10 - 1) === null) return { error: 'Each map is a beatmap id.' };
    if (seen.has(id)) continue;
    seen.add(id);
    maps.push([id, whole(set, 1, 1e10 - 1)]);
  }
  if (!maps.length) return { error: 'Add at least one map.' };
  if (maps.length > LIMITS.maps) return { error: `A challenge has ${LIMITS.maps} maps at most.` };

  const points = {};
  for (const g of GRADES) {
    const p = b.points?.[g] === undefined ? DEFAULT_POINTS[g] : whole(b.points[g], 0, LIMITS.gradePoints);
    if (p === null) return { error: `Points for a grade are whole numbers from 0 to ${LIMITS.gradePoints}.` };
    points[g] = p;
  }
  if (bestPoints(points) === 0) return { error: 'At least one grade has to give points.' };
  const most = maxPoints(points, maps.length);
  const target = whole(b.target, 1, most);
  if (target === null) return { error: `The target is between 1 and ${most}, the most these maps can give.` };

  const days = LIMITS.days.includes(b.days) ? b.days : null;
  if (!days) return { error: `A challenge runs ${LIMITS.days.slice(0, -1).join(', ')} or ${LIMITS.days.at(-1)} days.` };

  const prizes = [];
  for (const p of Array.isArray(b.prizes) ? b.prizes : []) {
    if (p?.kind === 'bananas') {
      const amount = whole(p.amount, LIMITS.minPrize, LIMITS.maxPrize);
      if (amount === null) return { error: `A banana prize is ${LIMITS.minPrize} or more.` };
      prizes.push({ kind: 'bananas', amount });
    } else if (p?.kind === 'text') {
      const text = line(p.text, LIMITS.prizeText);
      if (!text) return { error: 'Say what each prize is.' };
      prizes.push({ kind: 'text', text });
    } else return { error: 'A prize is bananas or something you’ll hand over yourself.' };
  }
  if (!prizes.length) return { error: 'Add a prize for first place.' };
  if (prizes.length > LIMITS.places) return { error: `A challenge has ${LIMITS.places} prizes at most.` };
  const stake = prizes.reduce((n, p) => n + (p.kind === 'bananas' ? p.amount : 0), 0);
  return { challenge: { title, note, maps, points, target, fresh: b.fresh === true, days, prizes, stake } };
}

// ---- Scoring ---------------------------------------------------------------------------------------------------------

/**
 * Where everyone stands. `boards` is { [beatmapId]: [[osuId, grade, time]] }, each player's best play on that map
 * (challenges/data.js); a play counts when it was set from `since` to `until` (unix seconds; null for no bound), and a
 * player with two plays on a map is given the one worth more, then the earlier.
 *
 * Returns one row per player with a counted play: { id, points, played (maps with a counted play), at (when their
 * points reached the target, taking their plays oldest first; null while they haven't), last (their latest counted
 * play), grades: [grade key or null, in the maps' order] }. Finishers come first, earliest first; then most points, the
 * earlier last play first.
 *
 * @param {{ maps: (number | null)[][], points: Record<string, number>, target: number, since?: number | null, until?: number | null }} challenge
 * @param {Record<string, [number, string, number][]>} boards
 */
export function standings({ maps, points, target, since = null, until = null }, boards) {
  const rows = new Map();
  maps.forEach(([mapId], i) => {
    const best = new Map(); // osu! id → [points, time, grade key]
    for (const [uid, grade, time] of boards?.[mapId] ?? []) {
      const key = gradeKey(grade);
      if (!key || !Number.isFinite(time) || (since !== null && time < since) || (until !== null && time > until)) continue;
      const p = points[key] ?? 0;
      const had = best.get(uid);
      if (!had || p > had[0] || (p === had[0] && time < had[1])) best.set(uid, [p, time, key]);
    }
    for (const [uid, [p, time, key]] of best) {
      let row = rows.get(uid);
      if (!row) rows.set(uid, row = { id: uid, points: 0, played: 0, at: null, last: 0, grades: maps.map(() => null), plays: [] });
      row.grades[i] = key;
      row.points += p;
      row.played++;
      row.last = Math.max(row.last, time);
      if (p > 0) row.plays.push([time, p]);
    }
  });
  const out = [...rows.values()].map(({ plays, ...row }) => {
    let sum = 0;
    for (const [time, p] of plays.sort((a, b) => a[0] - b[0])) {
      sum += p;
      if (sum >= target) { row.at = time; break; }
    }
    return row;
  });
  return out.sort((a, b) => (a.at === null) - (b.at === null) || (a.at ?? 0) - (b.at ?? 0) || b.points - a.points || a.last - b.last || a.id - b.id);
}

/**
 * The winners there are now: the ones already recorded (`winners`: [{ place, id, at, points }], which never change),
 * then each finisher in `rows` who isn't one yet, earliest first, in the next free place, while prizes last (`places`:
 * Infinity when there's a prize for everyone) and `most` new ones at a time. The creator never takes a prize from
 * their own challenge.
 */
export function withNewWinners(rows, { winners = [], places, creator, most = Infinity }) {
  const out = [...winners];
  const have = new Set(out.map(w => w.id));
  for (const row of rows) {
    if (out.length >= places || out.length - winners.length >= most) break;
    if (row.at === null || row.id === creator || have.has(row.id)) continue;
    have.add(row.id);
    out.push({ place: out.length + 1, id: row.id, at: row.at, points: row.points });
  }
  return out;
}
