// The site's public data, as the pages want it, straight from where ptcatch.com reads it. Files are asked for once per
// visit; tools/lib/build.mjs writes the raw shapes, and everything past this module works with named fields.

const SOURCE = 'https://data.ptcatch.com/';

const once = make => { let kept = null; return () => (kept ??= make().catch(err => { kept = null; throw err; })); };
const get = async (address, options) => {
  const res = await fetch(address, options);
  if (!res.ok) throw Object.assign(new Error(`${address}: ${res.status}`), { status: res.status });
  return res.json();
};

/** Every data file's hash, which is part of its address: a file's address never gets other content. */
let hashes = {};
const address = name => SOURCE + name.replace(/\.(\w+)$/, `.${hashes[name]}.$1`);
const manifest = async asked => {
  const m = (await asked) ?? (await get(`${SOURCE}meta.json`, { cache: 'no-cache' }));
  hashes = m.files;
  return m;
};
/** What the site's data says about itself. index.html asks for it before any code has loaded. */
export const meta = once(() => { const early = globalThis.laranjaMeta; globalThis.laranjaMeta = null; return manifest(early); });

const files = new Map();

/** A data file, once. A failure is forgotten, so "Try again" can. */
export function load(name) {
  if (!files.has(name)) {
    const asked = (async () => {
      await meta();
      try {
        return await get(address(name));
      } catch (err) {
        // A file replaced while this tab was open is gone after a day: look up its new address.
        if (err.status !== 404) throw err;
        await manifest();
        return get(address(name));
      }
    })();
    files.set(name, asked);
    asked.catch(() => files.delete(name));
  }
  return files.get(name);
}

/** One of the files worked out from the map boards when this was built (made.mjs). */
const made = name => get(`/made/${name}`);

// ---- Boards --------------------------------------------------------------------------------------------------------

export const CATS = ['r', 'c', 'u'];
export const CAT = { r: 'Ranked', c: 'Converts', u: 'Loved' };
export const PP = { r: 'pp', c: 'cv', u: 'ul' };

// ---- Players --------------------------------------------------------------------------------------------------------

export const players = once(async () => {
  const list = await load('players.json');
  const byId = new Map(list.map(p => [p.id, p]));
  const board = Object.fromEntries(CATS.map(c => [c, list.filter(p => p.rank[c]).sort((a, b) => a.rank[c] - b.rank[c])]));
  return { list, byId, board, name: id => byId.get(id)?.name ?? `Player ${id}` };
});
export const avatar = (id, size = 64) => { const name = `avatars/${id}-${size}.webp`; return hashes[name] ? address(name) : `https://a.ppy.sh/${id}`; };

/** pp gained over the last `days` days, per player and board: { id: { r, c, u } }. */
export const gains = once(async () => {
  const h = await load('history.json'), last = h.days.length - 1, key = { c: 1, u: 2, r: 3 };
  const span = (id, days) => {
    const rows = h.series[id];
    if (!rows?.length) return null;
    const then = [...rows].reverse().find(r => r[0] <= last - days) ?? rows[0], now = rows.at(-1);
    return Object.fromEntries(CATS.map(c => [c, (now[key[c]] ?? 0) - (then[key[c]] ?? now[key[c]] ?? 0)]));
  };
  return { days: h.days, series: h.series, key, over: span };
});

// ---- Maps ------------------------------------------------------------------------------------------------------------

/** A map's 17-field tuple with names. */
export const mapOf = (id, t) => t && ({
  id: Number(id), artist: t[0] ?? '', title: t[1] ?? `Map ${id}`, ver: t[2] ?? '', set: t[3], stars: t[4] ?? 0, ar: t[5], cs: t[6], od: t[7], hp: t[8],
  bpm: t[9], len: t[10], combo: t[11], status: t[12], mode: t[13], mapper: t[14] ?? '', rankedAt: t[15] ?? null, day: t[15] ? Math.floor(t[15] / 86400) : null,
});
/** A board row: [user, map, pp, acc, combo, miss, mods, grade, score, time, hits, id]. */
export const playOf = r => ({ user: r[0], map: r[1], pp: r[2], acc: r[3], combo: r[4], miss: r[5], mods: r[6], grade: r[7], score: r[8], time: r[9], hits: r[10], ref: r[11] });

/** One map: { map, cat, board } (best first), or null when it isn't in the data. */
export async function mapById(id) {
  const row = (await load(`maps/${id % 128}.json`))[id];
  return row?.m ? { map: mapOf(id, row.m), cat: row.c, board: row.s.map(playOf) } : null;
}
/** A set's difficulties, easiest first: [{ id, ver, stars, players }]. */
export const setOf = async set => ((await load(`sets/${set % 128}.json`))[set] ?? []).map(([id, ver, stars, players]) => ({ id, ver, stars, players }));

/** What's left: every ranked catch map nobody in Portugal has cleared, plus the totals. */
export const goal = once(async () => {
  const c = await load('completion.json');
  const left = c.left.map(([id, set, ver, stars, day, plays, len]) => {
    const [artist, title] = c.sets[set] ?? ['', ''];
    return { id, set, ver, stars, day, plays, len, artist, title };
  });
  return {
    total: c.total, cleared: c.cleared, left, years: c.years, players: c.players, byId: new Map(left.map(m => [m.id, m])),
    recent: c.recent.map(([id, user, time]) => ({ user, time, map: mapOf(id, c.maps[id]) })),
    first: new Map(c.sole),
  };
});
export const pile = once(() => made('pile.json'));

/** Every ranked catch map. What's cleared is today's; how many have played one is from when this was built. */
export const catalog = once(async () => {
  const [{ sets, rows }, g] = await Promise.all([made('catalog.json'), goal()]), have = new Set(rows.map(r => r[0]));
  const all = rows.map(([id, set, ver, stars, day, len, bpm, players]) => {
    const [artist, title, mapper] = sets[set], cleared = !g.byId.has(id);
    return { id, set, ver, stars, day, len, bpm, players: Math.max(players, cleared ? 1 : 0), cleared, artist, title, mapper };
  });
  for (const m of g.left) if (!have.has(m.id)) all.push({ ...m, bpm: null, players: 0, cleared: false, mapper: '' });
  return all;
});

// ---- One player ------------------------------------------------------------------------------------------------------

/** { id, name, plays: { r, c, u } best first, all: Map(map id → play) }, each play with its map (null in `all` for the odd one the data doesn't describe). */
const people = new Map();
export function person(id) {
  if (!people.has(id)) {
    const made = (async () => {
      const f = await load(`players/${id}.json`), plays = {}, all = new Map();
      for (const c of CATS) {
        plays[c] = (f.scores[c] ?? []).map(s => {
          const play = { map: mapOf(s[0], f.maps[s[0]]), cat: c, pp: s[1], acc: s[2], combo: s[3], miss: s[4], mods: s[5], grade: s[6], score: s[7], time: s[8], place: s[10] ?? null };
          all.set(s[0], play);
          return play;
        }).filter(p => p.map);
      }
      return { id: f.id, name: f.name, plays, all, dan: new Map(f.dan ?? []), duels: f.duels ?? null };
    })();
    people.set(id, made);
    made.catch(() => people.delete(id));
  }
  return people.get(id);
}

/** The stars someone plays at: the middle half of their best 50 ranked plays (converts, when there aren't enough). */
export async function rangeOf(id) {
  const { plays } = await person(id);
  const best = (plays.r.length >= 10 ? plays.r : [...plays.r, ...plays.c]).slice(0, 50).map(p => p.map.stars).sort((a, b) => a - b);
  if (best.length < 5) return null;
  const q = f => best[Math.floor(f * (best.length - 1))];
  const lo = Math.floor(q(0.25) * 10) / 10, hi = Math.ceil(q(0.75) * 10) / 10;
  return [lo, Math.max(hi, Math.round((lo + 0.4) * 10) / 10)];
}

/**
 * What Hidden is worth on a score, at the very least: between two perfect plays, one with it and one without, 5.6% to 6%.
 * So a #1 within this of a play made without it falls to the same play with HD on.
 */
const HD_WORTH = 1.055, HD_OR_FL = 8 | 1024;
export const hdTakes = (mine, best, mods, cat) => cat !== 'u' && !(mods & HD_OR_FL) && best > mine && mine * HD_WORTH > best;

/** What a board is ordered by: pp on Loved, score on the others. */
const worth = (play, cat) => (cat === 'u' ? play.pp : play.score);

/**
 * Who holds each #1 and with what: Map(map id → [score or pp, player]). As of when this was built, then every #1 taken
 * since that the activity feed tells of (it goes back about twelve days). A #1 only ever goes up.
 */
const tops = once(async () => {
  const [f, act] = await Promise.all([made('tops.json'), load('activity.json')]), best = new Map();
  let id = 0;
  f.id.forEach((step, i) => { id += step; best.set(id, [f.best[i], f.who[f.by[i]]]); });
  for (const e of act.events) {
    if (e.k !== 'snipe' || !e.s) continue;
    const now = e.c === 'u' ? e.s[1] : e.s[7];
    if (now > (best.get(e.s[0])?.[0] ?? 0)) best.set(e.s[0], [now, e.u]);
  }
  return best;
});

/**
 * Every map where someone has a score but not the #1, nearest first. `gap` is the share of the #1's score they lack, `hd`
 * whether the same play with HD would take it. Level scores are left out: the first to set one keeps the #1.
 */
export async function snipesOf(id) {
  // One play a map: a few Loved maps are on the Converts board too, and theirs is the Loved one.
  const [{ all }, best] = await Promise.all([person(id), tops()]), behind = [...all.values()].filter(p => p.map && p.place > 1);
  // Beaten by a #1 this doesn't know yet (a map nobody else had played, say): its own board tells. There are few, and
  // the newest are the ones worth a look.
  const unsure = behind.filter(p => !(best.get(p.map.id)?.[0] >= worth(p, p.cat))).sort((a, b) => b.time - a.time);
  await Promise.all(unsure.slice(0, 8).map(async p => {
    const top = (await mapById(p.map.id).catch(() => null))?.board[0];
    if (top) best.set(p.map.id, [worth(top, p.cat), top.user]);
  }));
  return behind.filter(p => best.has(p.map.id)).map(p => {
    const [top, holder] = best.get(p.map.id), mine = worth(p, p.cat);
    return { ...p.map, cat: p.cat, place: p.place, time: p.time, mine, best: top, holder, by: top - mine, gap: top > 0 ? 1 - mine / top : 1, hd: hdTakes(mine, top, p.mods, p.cat) };
  }).filter(s => s.by > 0).sort((a, b) => a.gap - b.gap || a.stars - b.stars);
}

// ---- Search ------------------------------------------------------------------------------------------------------------

/** Maps two or more players here have played, plus everything still uncleared: [{ id, set, artist, title, ver, stars, players, hay }]. */
export const searchIndex = once(async () => {
  const [f, g] = await Promise.all([load('search-maps.json'), goal()]);
  const sets = [];
  let set = 0, id = 0, at = 0;
  for (const [step, artist, title, mapper] of f.sets) { set += step; sets.push({ set, artist, title, mapper: f.mappers[mapper] }); }
  const rows = f.id.map((step, i) => {
    id += step;
    at += f.set[i];
    const s = sets[at];
    return { id, set: s.set, artist: s.artist, title: s.title, ver: f.ver[i], stars: f.stars[i] / 100, players: f.n[i], mapper: s.mapper };
  });
  const have = new Set(rows.map(r => r.id));
  for (const m of g.left) if (!have.has(m.id)) rows.push({ ...m, players: 0, mapper: '' });
  for (const r of rows) r.hay = `${r.title} ${r.artist} ${r.ver} ${r.mapper}`.toLowerCase();
  return rows;
});
