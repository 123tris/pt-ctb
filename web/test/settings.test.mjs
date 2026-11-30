// node --test web/test/settings.test.mjs
// The Settings page (/settings): its route, the view drawn in Node in both languages for each state it shows, and the
// browser's settings underneath it, in a stand-in browser: the language's "Same as my browser" (client/i18n.ts
// setLang), the song previews' volume (client/preview.ts) and motion (client/ui.ts, with index.html's first script).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { firstData } from '../src/routes.ts';
import { manifestsFor } from '../edge/inline.ts';
import { PAGE_MODULES, match, pageKey } from '../src/pages.ts';
import { render, title } from '../src/views/settings.ts';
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
const DATA = { mapLinks: 'ptcatch', lang: null, volume: 0.5, motion: null, account: null, signInHere: true, block: '' };
const page = (ctx, data = {}) => String(render(ctx, { ...DATA, ...data }));
/** A section's markup, by id. */
const section = (html, id) => html.match(new RegExp(`<section class="section setting" id="${id}">([\\s\\S]*?)</section>`))?.[1] ?? '';
/** The choices in a section: value, label and whether it's pressed. */
const choices = (html, attr) => [...html.matchAll(new RegExp(`data-${attr}="([^"]+)"[^>]*aria-pressed="(true|false)">([^<]*)<`, 'g'))]
  .map(([, value, pressed, label]) => `${value}:${label}${pressed === 'true' ? ':on' : ''}`);

test('the route: the new client’s only, text only, and its own page in the usage counts', () => {
  assert.deepEqual(PAGE_MODULES.settings, { entry: 'settings' });
  assert.ok(fs.existsSync(new URL('../src/entries/settings.ts', import.meta.url)));
  assert.deepEqual(firstData('/settings'), { packs: [], json: [] });
  assert.deepEqual(manifestsFor('/settings'), { packs: false, meta: false });
  assert.equal(firstData('/settings/x'), null);
  assert.equal(match('settings/x'), null);
  assert.equal(pageKey(match('settings'), 'settings', {}), 'settings');
});

test('the page: a heading and six sections, each a heading, its control and at most one note', () => {
  for (const [ctx, heading] of [[en, 'Settings'], [pt, PT.Settings]]) {
    const html = page(ctx);
    assert.equal(title(ctx), heading);
    // No intro under the H1.
    assert.match(html, new RegExp(`<header class="page-head">\\s*<h1>${heading}</h1>\\s*</header>`));
    const ids = [...html.matchAll(/<section class="section setting" id="([\w-]+)">/g)].map(m => m[1]);
    assert.deepEqual(ids, ['map-links', 'language', 'previews', 'motion', 'account', 'counting']);
    for (const id of ids) {
      const body = section(html, id);
      assert.equal([...body.matchAll(/<h2[ >]/g)].length, 1, id);
      assert.ok([...body.matchAll(/<p class="small faint"/g)].length <= 1, `${id}: one note at most`);
    }
  }
  assert.match(page(pt), /<h2 id="language-h">Idioma<\/h2>[\s\S]*<h2>Excertos das músicas<\/h2>[\s\S]*<h2 id="motion-h">Movimento<\/h2>[\s\S]*<h2>Conta do osu!<\/h2>[\s\S]*<h2>Contagem de utilização<\/h2>/);
});

test('map links: PT Catch by default, osu! once chosen, with what always opens on osu!', () => {
  const links = section(page(en), 'map-links');
  assert.deepEqual(choices(links, 'links'), ['ptcatch:PT Catch:on', 'osu:osu!']);
  assert.deepEqual(choices(section(page(en, { mapLinks: 'osu' }), 'map-links'), 'links'), ['ptcatch:PT Catch', 'osu:osu!:on']);
  // A group named by the heading and the label beside the buttons.
  assert.match(links, /<div class="btn-row" role="group" aria-labelledby="map-links-h map-links-on">\s*<span class="chips-label" id="map-links-on" aria-hidden="true">Open on<\/span>/);
  assert.match(links, /<p class="small faint">A map this site has nothing on always opens on osu!\. [^<]*<span class="kbd">!maplinks<\/span>/);
  // The buttons only ask: the server sets the cookie (settings.mount.ts goes to /maplinks/<choice>).
  assert.doesNotMatch(links, /href=/);
  assert.match(section(page(pt), 'map-links'), /Abrir no<\/span>[\s\S]*no telemóvel, escreve <span class="kbd">!maplinks<\/span>/);
});

test('language: each named in itself, or the browser’s, which is pressed while none is picked', () => {
  assert.deepEqual(choices(section(page(en), 'language'), 'language'), ['en:English', 'pt:Português', 'auto:Same as my browser:on']);
  assert.deepEqual(choices(section(page(en, { lang: 'pt' }), 'language'), 'language'), ['en:English', 'pt:Português:on', 'auto:Same as my browser']);
  assert.deepEqual(choices(section(page(pt, { lang: 'en' }), 'language'), 'language'), ['en:English:on', 'pt:Português', `auto:${PT['Same as my browser']}`]);
  assert.match(page(en), /data-language="en" lang="en" aria-pressed/);
  assert.match(page(en), /data-language="pt" lang="pt-PT" aria-pressed/);
});

test('song previews: the volume on the slider and read out, as a share', () => {
  const half = section(page(en), 'previews');
  assert.match(half, /<label class="chips-label" for="preview-volume">Volume<\/label>/);
  assert.match(half, /<div class="range range-one" style="--hi:50%">/);
  assert.match(half, /<input type="range" id="preview-volume" min="0" max="100" step="5" value="50" aria-valuetext="50%">/);
  assert.match(half, /<span class="range-out on" id="preview-volume-out">50%<\/span>/);
  const loud = section(page(en, { volume: 0.85 }), 'previews');
  assert.match(loud, /style="--hi:85%"[\s\S]*value="85"[\s\S]*>85%</);
  assert.match(section(page(en, { volume: 0 }), 'previews'), /value="0" aria-valuetext="0%"/);
});

test('motion: the device’s by default, or Reduce', () => {
  assert.deepEqual(choices(section(page(en), 'motion'), 'motion-pick'), ['device:Follow my device:on', 'reduce:Reduce']);
  assert.deepEqual(choices(section(page(pt, { motion: 'reduce' }), 'motion'), 'motion-pick'), [`device:${PT['Follow my device']}`, `reduce:${PT.Reduce}:on`]);
});

test('the osu! account: sign in where it works, or who you are with Sign out and the snipe shield', () => {
  // Signed out: the You menu's sign-in button ([data-signin]), or where signing in works.
  assert.match(section(page(en), 'account'), /<p><button class="btn btn-small" type="button" data-signin>Sign in with osu!<\/button><\/p>/);
  assert.match(section(page(en, { signInHere: false }), 'account'), /<span class="faint small">Signing in works on ptcatch\.com\.<\/span>/);
  assert.doesNotMatch(section(page(en), 'account'), /data-signout|id="shield"/);

  // Signed in, no wallet: the player and Sign out.
  const me = ctxFor('en', 3821475);
  const plain = section(page(me, { account: { players: PLAYERS, row: 0, shield: null } }), 'account');
  assert.match(plain, /<a class="player" href="\/player\/3821475"><img class="avatar avatar-md" src="https:\/\/a\.ppy\.sh\/3821475"[^>]*><span class="">Tris<\/span><\/a>\s*<button class="btn btn-small" type="button" data-signout>Sign out<\/button>/);
  assert.doesNotMatch(plain, /id="shield"/);

  // With a signed-in wallet: the shield as the profile draws it, pressed while it's on.
  const shielded = section(page(me, { account: { players: PLAYERS, row: 0, shield: true } }), 'account');
  assert.match(shielded, /<button class="btn btn-small" type="button" id="shield" aria-pressed="true" aria-describedby="shield-note">Snipe shield<\/button>/);
  assert.match(shielded, /<p class="small faint" id="shield-note" aria-live="polite">The shield keeps snipe bounties/);
  assert.match(section(page(me, { account: { players: PLAYERS, row: 0, shield: false } }), 'account'), /id="shield" aria-pressed="false"/);

  // Players that can't be read (or a player not on them): still signed in, still a way out.
  const unknown = section(page(me, { account: { players: null, row: -1, shield: null } }), 'account');
  assert.match(unknown, /<span class="muted">Signed in with osu! in this browser\.<\/span>\s*<button [^>]*data-signout>/);
  assert.match(section(page(ctxFor('pt', 3821475), { account: { players: PLAYERS, row: 0, shield: false } }), 'account'),
    /data-signout>Terminar sessão<[\s\S]*>Escudo anti-snipe</);
});

test('usage counting: the privacy page’s switch, under its own heading, with the way to what’s recorded', () => {
  const on = section(page(en), 'counting');
  assert.match(on, /<h2>Usage counting<\/h2>\s*<p id="privacy-state">Usage counting is <b>on<\/b> in this browser\. <a href="\/privacy">What’s recorded<\/a><\/p>/);
  assert.deepEqual([...on.matchAll(/data-act="(\w+)"/g)].map(m => m[1]), ['off', 'erase']);
  assert.deepEqual([...section(page(en, { block: 'optout' }), 'counting').matchAll(/data-act="(\w+)"/g)].map(m => m[1]), ['on']);
  assert.doesNotMatch(section(page(en, { block: 'local' }), 'counting'), /data-act/);
  assert.match(section(page(pt, { block: 'local' }), 'counting'), /Nada é registado nesta cópia do site\. <a href="\/privacy">O que é registado<\/a>/);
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
    document: { documentElement: env.root },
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
  m.setLang('auto');
  assert.equal(env.items.has('ptctb:lang'), false);
  assert.equal(env.reloads, 1);
  assert.equal(m.savedLang(), null);

  // Nothing picked, the browser Portuguese: the browser's is what shows, so nothing reloads.
  env = browser({ languages: ['pt-PT', 'en'] });
  m = await i18n();
  assert.equal(m.lang, 'pt');
  assert.equal(m.savedLang(), null);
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
  const { DEFAULT_VOLUME, volumeOf, previewVolume, setPreviewVolume } = await import('../src/client/preview.ts');
  assert.equal(DEFAULT_VOLUME, 0.5);
  assert.equal(previewVolume(), 0.5);
  for (const [kept, volume] of [[0.25, 0.25], [0, 0], [1, 1], [1.5, 1], [-1, 0], ['0.3', 0.5], [null, 0.5], [Number.NaN, 0.5], [undefined, 0.5]]) {
    assert.equal(volumeOf(kept), volume, String(kept));
  }
  setPreviewVolume(0.8);
  assert.equal(env.items.get('ptctb:previewVolume'), '0.8');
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
