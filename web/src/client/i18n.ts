// The visitor's language, as assets/js/core/i18n.js chooses it: the one picked with the EN / PT buttons or on Settings
// (kept in this browser), else Portuguese when the browser asks for it, else English. Switching reloads the page, so
// everything is drawn in one language from the start. The strings are kernel/i18n.ts's, over assets/js/core/pt.js for
// Portuguese: the bundle keeps that file as an import of it (tools/web-build.mjs), and only Portuguese visitors load
// it.

import { makeText, LANGS, AUTO_LANG, type Lang, type Table, type Text } from '../kernel/i18n.ts';

const KEY = 'ptctb:lang';

/** The language for what the browser asks for first (`asked`, navigator.languages[0]): Portuguese, or else English. */
export const browserLang = (asked: string): Lang => (/^pt\b/i.test(asked) ? 'pt' : 'en');

/** What this browser asks for first, read each time. */
const asked = (): string => navigator.languages?.[0] ?? navigator.language ?? '';

/** The language the browser's own would be now ("Same as my browser" on Settings). */
export const browserLanguage = (): Lang => browserLang(asked());

/** The language picked in this browser, or null when none is (the browser's decides). */
export function savedLang(): Lang | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (typeof saved === 'string' && Object.hasOwn(LANGS, saved)) return saved as Lang;
  } catch { /* private mode */ }
  return null;
}

/** 'en' or 'pt'. */
export const lang: Lang = savedLang() ?? browserLang(asked());
/** The <html lang> value: 'en' or 'pt-PT'. */
export const htmlLang = lang === 'pt' ? 'pt-PT' : 'en';

/** The Portuguese strings, keyed by the English. */
export const portuguese = (): Promise<Table> => import('../../../assets/js/core/pt.js').then(m => m.PT as unknown as Table);

let table: Table | null = null;
let current: Text = makeText(lang);
let loading: Promise<Text> | null = null;

/**
 * The strings in the visitor's language, loaded once. The app waits for them before it draws anything, as the old app
 * waited for pt.js; should pt.js fail to load, the site shows in English rather than not at all.
 */
export function loadText(): Promise<Text> {
  loading ??= (lang === 'pt' ? portuguese().catch(() => ({})) : Promise.resolve({})).then(t => {
    table = t;
    current = makeText(lang, t);
    return current;
  });
  return loading;
}

/** The strings, for the browser's code (pages take theirs from their Ctx): English until loadText() is done. */
export const text = (): Text => current;

/**
 * Keeps the choice in this browser: 'en' or 'pt', or AUTO_LANG ('auto') to drop it and follow the browser's language.
 * The page reloads when that changes the language it's in; otherwise only the choice is kept.
 */
export function setLang(next: string): void {
  if (next !== AUTO_LANG && !Object.hasOwn(LANGS, next)) return;
  try {
    if (next === AUTO_LANG) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* private mode: this page only */ }
  if (langShownBy(next) !== lang) location.reload();
}

/** The language a choice for setLang() shows: Settings knows from it whether picking it reloads the page. */
export const langShownBy = (next: string): string => (next === AUTO_LANG ? browserLanguage() : next);

let reverse: Map<string, string> | null = null;

/**
 * The English a translated text came from, for the usage counts (client/track.ts), so "Mostrar mais" and "Show more"
 * count as one button. Text that isn't a whole table entry comes back as it is.
 */
export function english(s: string): string {
  if (lang === 'en' || !table) return s;
  reverse ??= new Map(Object.entries(table).filter((e): e is [string, string] => typeof e[1] === 'string').map(([k, v]) => [v, k.split('|')[0]]));
  return reverse.get(s.trim()) ?? s;
}
