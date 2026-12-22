// What this browser remembers between visits: who you are here (signin.js, or anyone picked in the You menu), the theme,
// the stars picked last, the maps to play, and when it was last here.

const KEY = 'laranja:';
export const read = (name, otherwise) => {
  try {
    const kept = localStorage.getItem(KEY + name);
    return kept === null ? otherwise : JSON.parse(kept);
  } catch { return otherwise; }
};
export const write = (name, value) => {
  try {
    if (value === undefined) localStorage.removeItem(KEY + name);
    else localStorage.setItem(KEY + name, JSON.stringify(value));
  } catch { /* A browser that keeps nothing still works for the visit. */ }
};

const heard = new Map();
/** Calls `fn` whenever `what` changes; returns what stops it. */
export function on(what, fn) {
  if (!heard.has(what)) heard.set(what, new Set());
  heard.get(what).add(fn);
  return () => heard.get(what).delete(fn);
}
const tell = what => { for (const fn of heard.get(what) ?? []) fn(); };

const now = () => Math.floor(Date.now() / 1000);

export const state = {
  /** The id of the player this is seen as, or null. */
  me: read('me', null),
  /** 'system', 'night' or 'day'. */
  theme: read('theme', 'system'),
  /** The stars picked last: [from, to], null for all of them, undefined until the bowl has been moved. */
  range: read('range', undefined),
  /** Maps to play: [{ id, set, artist, title, ver, stars, len, why, at, opened }], newest first. */
  keep: read('keep', []),
  /** The last visit before this one. */
  since: null,
};

// The visit before this one: kept for the whole tab, so moving around the site doesn't use up what's new.
try {
  const inTab = sessionStorage.getItem(KEY + 'since');
  state.since = inTab ? Number(inTab) : read('seen', now() - 3 * 86400);
  sessionStorage.setItem(KEY + 'since', String(state.since));
} catch { state.since = now() - 3 * 86400; }
addEventListener('pagehide', () => write('seen', now()));

export function setMe(id) {
  state.me = id;
  write('me', id);
  setRange(undefined);
  tell('me');
}
export function setTheme(theme) {
  state.theme = theme;
  write('theme', theme);
  applyTheme();
  tell('theme');
}
export function setRange(range) {
  state.range = range;
  write('range', range);
}

const dark = matchMedia('(prefers-color-scheme: dark)');
export const isNight = () => state.theme === 'night' || (state.theme === 'system' && dark.matches);
export function applyTheme() {
  document.documentElement.dataset.theme = isNight() ? 'night' : 'day';
}
dark.addEventListener('change', applyTheme);

// ---- Maps to play ------------------------------------------------------------------------------------------------------

export const isKept = id => state.keep.some(m => m.id === id);
const setKeep = list => { state.keep = list; write('keep', list); tell('keep'); };
/** `why`: 'left' (nobody here has cleared it), 'snipe' (someone else has the #1) or 'play'. */
export function keep(map, why, opened = false) {
  const { id, set, artist, title, ver, stars, len } = map, had = state.keep.find(m => m.id === id);
  setKeep([{ id, set, artist, title, ver, stars, len, why, at: had?.at ?? now(), opened: opened ? now() : had?.opened ?? null }, ...state.keep.filter(m => m.id !== id)]);
}
export const drop = id => setKeep(state.keep.filter(m => m.id !== id));
export const restore = list => setKeep(list);
