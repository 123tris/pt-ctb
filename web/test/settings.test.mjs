// node --test web/test/settings.test.mjs
// The Settings page (/settings): its route, the view drawn in Node in both languages for each state it shows, and the
// browser's settings underneath it, in a stand-in browser: the language's "Same as my browser" (client/i18n.ts
// setLang), the song previews' volume (client/preview.ts), and the theme and motion (client/ui.ts, with index.html's
// first scripts).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { firstData } from '../src/routes.ts';
import { manifestsFor } from '../edge/inline.ts';
import { PAGE_MODULES, match, pageKey } from '../src/pages.ts';
import { render, title, percent } from '../src/views/settings.ts';
import { PT } from '../../assets/js/core/pt.js';

const ctxFor = (lang, me = null) => {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => 1_800_000_000 }), now: () => 1_800_000_000, data: 'https://data.example/', me };
};
const en = ctxFor('en');
const pt = ctxFor('pt');

/** The top bar's players with one in them (client/players.ts's columns), without avatar thumbnails. */
const PLAYERS = {
  rows: 1, id: [3821475], name: { at: () => 'Tris' }, avatar64: { at: () => '' }, avatar128: { at: () => '' }, colour: [0], colourUntil: [0],
};
const DATA = {
  mapLinks: 'ptcatch', lang: null, theme: 'classic', browserLang: 'en', volume: 0.5, motion: null, deviceReduced: false, account: null, signInHere: true, block: '',
};
const page = (ctx, data = {}) => String(render(ctx, { ...DATA, ...data }));
/** A group's markup (the browser's settings, the account), by id. */
const group = (html, id) => html.match(new RegExp(`<section class="section settings-group" id="${id}">([\\s\\S]*?)</section>\\s*(?:<section class="section settings-group"|$)`))?.[1] ?? '';
/** A setting's markup (a fieldset, or a section for the slider and usage counting), by id. */
const setting = (html, id) => html.match(new RegExp(`<(fieldset|section) class="setting" id="${id}"[^>]*>([\\s\\S]*?)</\\1>`))?.[2] ?? '';
/** A radio group's choices: value, label (its text) and whether it's checked. */
const choices = (html, name) => [...html.matchAll(new RegExp(`<input type="radio" name="${name}" value="([^"]+)" data-track="[^"]*"( checked)?><span class="btn btn-small"><span>(.*?)</span></span></label>`, 'g'))]
  .map(([, value, checked, label]) => `${value}:${label.replace(/<[^>]+>/g, '')}${checked ? ':on' : ''}`);
/** A radio group's names in the usage counts (data-track), in order. */
const tracked = (html, name) => [...html.matchAll(new RegExp(`name="${name}" value="[^"]+" data-track="([^"]*)"`, 'g'))].map(m => m[1]);

test('the route: the new client’s only, text only, and its own page in the usage counts', () => {
  assert.deepEqual(PAGE_MODULES.settings, { entry: 'settings' });
  assert.ok(fs.existsSync(new URL('../src/entries/settings.ts', import.meta.url)));
  assert.deepEqual(firstData('/settings'), { packs: [], json: [] });
  assert.deepEqual(manifestsFor('/settings'), { packs: false, meta: false });
  assert.equal(firstData('/settings/x'), null);
  assert.equal(match('settings/x'), null);
  assert.equal(pageKey(match('settings'), 'settings', {}), 'settings');
});

test('the page: this browser’s settings, Map links first, then the osu! account; each setting a heading, its control and at most one note', () => {
  for (const [ctx, heading] of [[en, 'Settings'], [pt, PT.Settings]]) {
    const html = page(ctx);
    assert.equal(title(ctx), heading);
    // No intro under the H1.
    assert.match(html, new RegExp(`<header class="page-head">\\s*<h1>${heading}</h1>\\s*</header>\\s*<section class="section settings-group" id="browser">`));
    assert.deepEqual([...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map(m => m[1]), [ctx.t('In this browser'), ctx.t('osu! account')]);
    const browser = group(html, 'browser');
    const ids = [...browser.matchAll(/<(?:fieldset|section) class="setting" id="([\w-]+)"/g)].map(m => m[1]);
    assert.deepEqual(ids, ['map-links', 'language', 'theme', 'previews', 'motion', 'counting']);
    for (const id of ids) {
      const body = setting(html, id);
      assert.equal([...body.matchAll(/<h3[ >]/g)].length, 1, id);
      assert.ok([...body.matchAll(/<p class="small faint"/g)].length <= 1, `${id}: one note at most`);
    }
    // Everything but usage counting (which says what it did itself) has its "Saved.", which screen readers hear
    // through the live region instead.
    for (const id of ['map-links', 'language', 'theme', 'previews', 'motion']) {
      assert.match(setting(html, id), new RegExp(`<h3 id="${id}-h">[^<]+</h3><span class="saved" aria-hidden="true">${ctx.t('Saved.')}</span>`), id);
    }
    assert.doesNotMatch(setting(html, 'counting'), /class="saved"/);
    assert.match(group(html, 'account'), /^\s*<h2>/);
  }
  assert.match(page(pt), /<h3 id="map-links-h">Links de mapas<\/h3>[\s\S]*<h3 id="language-h">Idioma<\/h3>[\s\S]*<h3 id="theme-h">Tema<\/h3>[\s\S]*<h3 id="previews-h">Excertos das músicas<\/h3>[\s\S]*<h3 id="motion-h">Movimento<\/h3>[\s\S]*<h3>Contagem de utilização<\/h3>[\s\S]*<h2>Conta do osu!<\/h2>/);
});

test('a choice is a radio group drawn as the toggle buttons: one name, one checked, counted by its English name', () => {
  const html = page(pt, { lang: 'pt', mapLinks: 'osu', motion: 'reduce' });
  for (const [id, name, track] of [['map-links', 'map-links', ['PT Catch', 'osu!']], ['language', 'language', ['English', 'Português', 'Same as my browser']], ['theme', 'theme', ['Classic', 'Tile']], ['motion', 'motion', ['Follow my device', 'Reduce']]]) {
    const body = setting(html, id);
    assert.match(html, new RegExp(`<fieldset class="setting" id="${id}"[^>]*>\\s*<legend><h3 id="${id}-h">`), `${id}: a fieldset named by its legend`);
    assert.equal(body.match(/ checked>/g)?.length, 1, `${id}: one checked`);
    assert.deepEqual(tracked(body, name), track, `${id}: in English, in Portuguese too`);
    assert.doesNotMatch(body, /aria-pressed/);
  }
});

test('map links: PT Catch by default, osu! once chosen, with what always opens on osu!', () => {
  const links = setting(page(en), 'map-links');
  assert.deepEqual(choices(links, 'map-links'), ['ptcatch:PT Catch:on', 'osu:osu!']);
  assert.deepEqual(choices(setting(page(en, { mapLinks: 'osu' }), 'map-links'), 'map-links'), ['ptcatch:PT Catch', 'osu:osu!:on']);
  // The group's name is the heading and the label beside the choices.
  assert.match(page(en), /<fieldset class="setting" id="map-links" aria-labelledby="map-links-h map-links-on">/);
  assert.match(links, /<div class="choices">\s*<span class="chips-label" id="map-links-on" aria-hidden="true">Open on<\/span>/);
  assert.match(links, /<p class="small faint">A map this site has nothing on always opens on osu!\. [^<]*<span class="kbd">!maplinks<\/span>/);
  // The choices only ask: the server sets the cookie (settings.mount.ts posts to /maplinks/<choice>).
  assert.doesNotMatch(links, /href=/);
  assert.match(setting(page(pt), 'map-links'), /Abrir no<\/span>[\s\S]*no telemóvel, escreve <span class="kbd">!maplinks<\/span>/);
});

test('language: each named in itself, or the browser’s, saying which that is now', () => {
  assert.deepEqual(choices(setting(page(en), 'language'), 'language'), ['en:English', 'pt:Português', 'auto:Same as my browser (English):on']);
  assert.deepEqual(choices(setting(page(en, { lang: 'pt', browserLang: 'pt' }), 'language'), 'language'), ['en:English', 'pt:Português:on', 'auto:Same as my browser (Português)']);
  assert.deepEqual(choices(setting(page(pt, { lang: 'en' }), 'language'), 'language'), ['en:English:on', 'pt:Português', 'auto:Igual ao meu browser (English)']);
  // Each language's name is marked as that language, the browser's too.
  const html = setting(page(pt, { browserLang: 'en' }), 'language');
  assert.match(html, /value="en" data-track="English"><span class="btn btn-small"><span><span lang="en">English<\/span>/);
  assert.match(html, /value="pt" data-track="Português"><span class="btn btn-small"><span><span lang="pt-PT">Português<\/span>/);
  assert.match(html, /Igual ao meu browser \(<span lang="en">English<\/span>\)/);
});

test('the theme: Classic unless Tile is picked, with a line on what each is', () => {
  assert.deepEqual(choices(setting(page(en), 'theme'), 'theme'), ['classic:Classic:on', 'tile:Tile']);
  assert.deepEqual(choices(setting(page(en, { theme: 'tile' }), 'theme'), 'theme'), ['classic:Classic', 'tile:Tile:on']);
  assert.deepEqual(choices(setting(page(pt, { theme: 'tile' }), 'theme'), 'theme'), ['classic:Clássico', 'tile:Azulejo:on']);
  assert.match(setting(page(en), 'theme'), /<p class="small faint">Classic is [^<]+ Tile is [^<]+<\/p>/);
  assert.match(setting(page(pt), 'theme'), /<p class="small faint">O Clássico é [^<]+ O Azulejo é [^<]+<\/p>/);
});

test('song previews: the volume on the slider, read out as a share or Off, and a Listen to hear it', () => {
  const half = setting(page(en), 'previews');
  assert.match(half, /<label class="chips-label" for="preview-volume">Volume<\/label>/);
  assert.match(half, /<div class="range range-one" style="--hi:50%">/);
  assert.match(half, /<input type="range" id="preview-volume" min="0" max="100" step="5" value="50" aria-valuetext="50%">/);
  // The slider says its value; the readout is for the eye.
  assert.match(half, /<span class="range-out on" id="preview-volume-out" aria-hidden="true">50%<\/span>/);
  // Listen waits for the map of the week's set (settings.mount.ts): no data-preview, so client/preview.ts leaves it.
  assert.match(half, /<button class="btn btn-small preview-btn" type="button" id="preview-try" aria-pressed="false" title="[^"]+" disabled>Listen<\/button>/);
  assert.doesNotMatch(half, /data-preview/);
  const loud = setting(page(en, { volume: 0.85 }), 'previews');
  assert.match(loud, /style="--hi:85%"[\s\S]*value="85"[\s\S]*>85%</);
  assert.match(setting(page(en, { volume: 0 }), 'previews'), /value="0" aria-valuetext="Off">[\s\S]*aria-hidden="true">Off</);
  assert.match(setting(page(pt, { volume: 0 }), 'previews'), /aria-valuetext="Desligado"/);
  assert.equal(percent(en, 5), '5%');
  assert.equal(percent(pt, 100), '100%');
});

test('motion: the device’s by default, saying what it asks for now, or Reduce', () => {
  assert.deepEqual(choices(setting(page(en), 'motion'), 'motion'), ['device:Follow my device (normal):on', 'reduce:Reduce']);
  assert.deepEqual(choices(setting(page(en, { deviceReduced: true }), 'motion'), 'motion'), ['device:Follow my device (reduced):on', 'reduce:Reduce']);
  assert.deepEqual(choices(setting(page(pt, { motion: 'reduce', deviceReduced: true }), 'motion'), 'motion'), [`device:${PT['Follow my device (reduced)']}`, `reduce:${PT.Reduce}:on`]);
});

test('the osu! account: sign in where it works, or who you are with Sign out and the snipe shield', () => {
  const account = (html) => group(html, 'account');
  // Signed out: the You menu's sign-in button ([data-signin]), or where signing in works.
  assert.match(account(page(en)), /<p><button class="btn btn-small" type="button" data-signin>Sign in with osu!<\/button><\/p>/);
  assert.match(account(page(en, { signInHere: false })), /<span class="faint small">Signing in works on ptcatch\.com\.<\/span>/);
  assert.doesNotMatch(account(page(en)), /data-signout|id="shield"/);

  // Signed in, no wallet: the player and Sign out.
  const me = ctxFor('en', 3821475);
  const plain = account(page(me, { account: { players: PLAYERS, row: 0, shield: null } }));
  assert.match(plain, /<a class="player" href="\/player\/3821475"><img class="avatar avatar-md" src="https:\/\/a\.ppy\.sh\/3821475"[^>]*><span class="">Tris<\/span><\/a>\s*<button class="btn btn-small" type="button" data-signout>Sign out<\/button>/);
  assert.doesNotMatch(plain, /id="shield"/);

  // With a signed-in wallet: the shield as the profile draws it, a switch that says On or Off.
  const shielded = account(page(me, { account: { players: PLAYERS, row: 0, shield: true } }));
  assert.match(shielded, /<button class="btn btn-small" type="button" id="shield" role="switch" aria-checked="true" aria-describedby="shield-note" data-track="Snipe shield">Snipe shield<span class="switch-state" aria-hidden="true">On<\/span><\/button>/);
  assert.match(shielded, /<p class="small faint" id="shield-note" aria-live="polite">The shield keeps snipe bounties/);
  assert.match(account(page(me, { account: { players: PLAYERS, row: 0, shield: false } })), /id="shield" role="switch" aria-checked="false"[^>]*>Snipe shield<span class="switch-state" aria-hidden="true">Off</);

  // Players that can't be read (or a player not on them): still signed in, still a way out.
  const unknown = account(page(me, { account: { players: null, row: -1, shield: null } }));
  assert.match(unknown, /<span class="muted">Signed in with osu! in this browser\.<\/span>\s*<button [^>]*data-signout>/);
  assert.match(account(page(ctxFor('pt', 3821475), { account: { players: PLAYERS, row: 0, shield: false } })),
    /data-signout>Terminar sessão<[\s\S]*>Escudo anti-snipe<span class="switch-state" aria-hidden="true">Desligado</);
});

test('kept on the osu! account: score cards and receipts, and map links follow the account', () => {
  const me = ctxFor('en', 3821475);
  const signedIn = (settings) => page(me, { account: { players: PLAYERS, row: 0, shield: null, settings } });

  // Nothing chosen yet: classic cards, receipts on, as the bot has them.
  const fresh = signedIn({});
  assert.deepEqual(choices(setting(fresh, 'score-style'), 'score-style'), ['classic:Classic:on', 'bathbot:Bathbot', 'sleek:Sleek']);
  assert.match(setting(fresh, 'score-style'), /How the bot draws your score cards in Discord, as <span class="kbd">!scorestyle<\/span> sets it\./);
  assert.match(setting(fresh, 'receipts'), /<button class="btn btn-small" type="button" id="receipts-switch" role="switch" aria-checked="true"[^>]*>DMs from the bot<span class="switch-state" aria-hidden="true">On<\/span><\/button>/);
  assert.match(setting(fresh, 'map-links'), /It’s kept on your osu! account: every browser you sign in on follows it/);

  const chosen = signedIn({ scoreStyle: 'sleek', receipts: 'off', mapLinks: 'osu' });
  assert.deepEqual(choices(setting(chosen, 'score-style'), 'score-style'), ['classic:Classic', 'bathbot:Bathbot', 'sleek:Sleek:on']);
  assert.match(setting(chosen, 'receipts'), /aria-checked="false"[^>]*>DMs from the bot<span class="switch-state" aria-hidden="true">Off</);
  // Both live in the account's group, after the player.
  assert.ok(group(chosen, 'account').includes('id="score-style"') && group(chosen, 'account').includes('id="receipts"'));

  // The account's settings out of reach (no Bananas on this copy), or signed out: neither, and map links are this browser's.
  for (const html of [page(me, { account: { players: PLAYERS, row: 0, shield: null, settings: null } }), page(en)]) {
    assert.doesNotMatch(html, /id="score-style"|id="receipts"/);
    assert.match(setting(html, 'map-links'), /The choice stays in the browser it was made in/);
  }
  assert.match(String(render(ctxFor('pt', 3821475), { ...DATA, account: { players: PLAYERS, row: 0, shield: null, settings: {} } })), /Cartões de pontuação[\s\S]*Mensagens do bot<span class="switch-state" aria-hidden="true">Ligado</);
});

test('usage counting: the privacy page’s switch, under its own heading, with the way to what’s recorded', () => {
  const on = setting(page(en), 'counting');
  assert.match(on, /<h3>Usage counting<\/h3>\s*<p id="privacy-state" tabindex="-1">Usage counting is <b>on<\/b> in this browser\. <a href="\/privacy">What’s recorded<\/a><\/p>/);
  assert.deepEqual([...on.matchAll(/data-act="(\w+)"/g)].map(m => m[1]), ['off', 'erase']);
  assert.deepEqual([...setting(page(en, { block: 'optout' }), 'counting').matchAll(/data-act="(\w+)"/g)].map(m => m[1]), ['on']);
  assert.doesNotMatch(setting(page(en, { block: 'local' }), 'counting'), /data-act/);
  assert.match(setting(page(pt, { block: 'local' }), 'counting'), /Nada é registado nesta cópia do site\. <a href="\/privacy">O que é registado<\/a>/);
});

// ---- The browser's settings, in a stand-in browser -------------------------------------------------------------

/** Storage, the browser's languages, reloads and the page's <html>, on globalThis, for a module imported after. */
function browser({ storage = {}, languages = ['en-GB'], reduced = false } = {}) {
  const items = new Map(Object.entries(storage));
  const env = { items, reloads: 0, root: { dataset: {} } };
  const globals = {
    localStorage: { getItem: k => (items.has(k) ? items.get(k) : null), setItem: (k, v) => { items.set(k, String(v)); }, removeItem: k => { items.delete(k); } },
    navigator: { languages, language: languages[0] },
    location: { reload: () => { env.reloads++; } },
    window: { dispatchEvent: () => true },
    document: { documentElement: env.root, querySelector: () => null, querySelectorAll: () => [] },
    matchMedia: query => ({ matches: reduced && query === '(prefers-reduced-motion: reduce)' }),
  };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  return env;
}
let fresh = 0;
/** client/i18n.ts as a page that has just loaded in `browser()` would have it. */
const i18n = () => import(`../src/client/i18n.ts?visit=${++fresh}`);

test('the language: "Same as my browser" drops the choice, and only a change of language reloads', async () => {
  // Portuguese picked, the browser English: back to the browser's is a reload into English.
  let env = browser({ storage: { 'ptctb:lang': '"pt"' }, languages: ['en-GB'] });
  let m = await i18n();
  assert.equal(m.lang, 'pt');
  assert.equal(m.savedLang(), 'pt');
  assert.equal(m.browserLanguage(), 'en');
  // What Settings asks before it picks one: the language each choice shows, so whether the page reloads.
  assert.deepEqual(['auto', 'en', 'pt'].map(m.langShownBy), ['en', 'en', 'pt']);
  m.setLang('auto');
  assert.equal(env.items.has('ptctb:lang'), false);
  assert.equal(env.reloads, 1);
  assert.equal(m.savedLang(), null);

  // Nothing picked, the browser Portuguese: the browser's is what shows, so nothing reloads.
  env = browser({ languages: ['pt-PT', 'en'] });
  m = await i18n();
  assert.equal(m.lang, 'pt');
  assert.equal(m.savedLang(), null);
  assert.equal(m.browserLanguage(), 'pt');
  assert.equal(m.langShownBy('auto'), m.lang);
  m.setLang('auto');
  assert.equal(env.reloads, 0);
  // Picking the language that shows keeps it for good, without a reload; picking the other reloads.
  m.setLang('pt');
  assert.equal(env.items.get('ptctb:lang'), '"pt"');
  assert.equal(env.reloads, 0);
  m.setLang('en');
  assert.equal(env.items.get('ptctb:lang'), '"en"');
  assert.equal(env.reloads, 1);
  // Anything else is no language.
  m.setLang('fr');
  m.setLang('');
  assert.equal(env.items.get('ptctb:lang'), '"en"');
  assert.equal(env.reloads, 1);

  // A choice that isn't a language is none.
  browser({ storage: { 'ptctb:lang': '"fr"' }, languages: ['pt-BR'] });
  m = await i18n();
  assert.equal(m.savedLang(), null);
  assert.equal(m.lang, 'pt');
  for (const [asked, want] of [['pt', 'pt'], ['PT-pt', 'pt'], ['pt-BR', 'pt'], ['en-US', 'en'], ['es', 'en'], ['', 'en'], ['ptx', 'en']]) {
    assert.equal(m.browserLang(asked), want, asked);
  }
});

test('song previews play at the volume kept, half until one is picked', async () => {
  const env = browser();
  const { DEFAULT_VOLUME, volumeOf, previewVolume, setPreviewVolume, hearVolume } = await import('../src/client/preview.ts');
  assert.equal(DEFAULT_VOLUME, 0.5);
  assert.equal(previewVolume(), 0.5);
  for (const [kept, volume] of [[0.25, 0.25], [0, 0], [1, 1], [1.5, 1], [-1, 0], ['0.3', 0.5], [null, 0.5], [Number.NaN, 0.5], [undefined, 0.5]]) {
    assert.equal(volumeOf(kept), volume, String(kept));
  }
  setPreviewVolume(0.8);
  assert.equal(env.items.get('ptctb:previewVolume'), '0.8');
  assert.equal(previewVolume(), 0.8);
  // The slider moving: heard (by a clip playing, none here), not kept.
  hearVolume(0.2);
  assert.equal(previewVolume(), 0.8);
  setPreviewVolume(7);
  assert.equal(previewVolume(), 1);
  env.items.set('ptctb:previewVolume', '"loud"');
  assert.equal(previewVolume(), 0.5);
});

test('motion: Reduce goes on the page and in reducedMotion(), as index.html puts it there before the first paint', async () => {
  const env = browser();
  const { motionSetting, setMotion, reducedMotion, scrollBehavior } = await import('../src/client/ui.ts');
  assert.equal(motionSetting(), null);
  assert.equal(reducedMotion(), false);
  assert.equal(scrollBehavior(), 'smooth');
  setMotion('reduce');
  assert.equal(motionSetting(), 'reduce');
  assert.equal(env.root.dataset.motion, 'reduce');
  assert.equal(reducedMotion(), true);
  assert.equal(scrollBehavior(), 'auto');
  // index.html's first script reads the same thing setMotion() keeps.
  const index = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const boot = index.match(/<script>\s*\/\/ Motion picked on \/settings[\s\S]*?<\/script>/)?.[0] ?? '';
  assert.ok(boot.includes(`localStorage.getItem('ptctb:motion') === '${env.items.get('ptctb:motion')}'`), 'index.html reads what setMotion keeps');
  assert.ok(index.indexOf(boot) < index.indexOf('<link rel="stylesheet"'), 'before the styles, so before the first paint');
  setMotion(null);
  assert.equal(motionSetting(), null);
  assert.equal('motion' in env.root.dataset, false);
  assert.equal(reducedMotion(), false);
  // The device's own setting counts whatever is picked here.
  browser({ reduced: true });
  assert.equal(reducedMotion(), true);
});

test('the theme: Tile goes on the page and is kept, as index.html puts it there before the first paint', async () => {
  const env = browser();
  const { themeSetting, setTheme, showTheme } = await import('../src/client/ui.ts');
  assert.equal(themeSetting(), 'classic');
  setTheme('tile');
  assert.equal(themeSetting(), 'tile');
  assert.equal(env.root.dataset.theme, 'tile');
  // index.html's first script reads the same thing setTheme() keeps, and an address can pick a theme for somebody.
  const index = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const boot = index.match(/<script>\s*\/\/ Motion picked on \/settings[\s\S]*?<\/script>/)?.[0] ?? '';
  assert.ok(boot.includes(`localStorage.getItem('ptctb:theme') === '${env.items.get('ptctb:theme')}'`), 'index.html reads what setTheme keeps');
  assert.match(boot, /get\('theme'\)[\s\S]*asked === 'tile' \|\| asked === 'classic'/);
  // Classic is nothing on the page and nothing kept: the styles as they stand.
  setTheme('classic');
  assert.equal(themeSetting(), 'classic');
  assert.equal('theme' in env.root.dataset, false);
  assert.equal(env.items.get('ptctb:theme'), 'null');
  // Showing a theme doesn't keep it.
  showTheme('tile');
  assert.equal(env.root.dataset.theme, 'tile');
  assert.equal(themeSetting(), 'classic');
  // The styles: Tile is one more sheet after the site's own, every rule of it under [data-theme='tile'].
  assert.ok(index.indexOf('href="assets/css/site.css"') < index.indexOf('href="assets/css/tile.css"'), 'tile.css after site.css');
  const tile = fs.readFileSync(new URL('../../assets/css/tile.css', import.meta.url), 'utf8');
  assert.match(tile, /^:root\[data-theme='tile'\] \{/m);
});

test('the styles: a choice’s ✓ and a switch’s pressed look, kept out of what screen readers hear', () => {
  const css = fs.readFileSync(new URL('../../assets/css/site.css', import.meta.url), 'utf8');
  assert.match(css, /\.btn\[aria-pressed='true'\], \.choice input:checked \+ \.btn, \.btn\[role='switch'\]\[aria-checked='true'\] \{/);
  assert.match(css, /\.choice input:checked \+ \.btn::before \{ content: '✓'; content: '✓' \/ ''; \}/);
  assert.match(css, /\.choice input:focus-visible \+ \.btn \{ outline: 2px solid var\(--accent\)/);
  // "Saved." goes without a fade where motion is reduced, the device's way and Settings' (DESIGN.md §7).
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.saved \{ transition: none; \} \}\s*html\[data-motion='reduce'\] \.saved \{ transition: none; \}/);
});
