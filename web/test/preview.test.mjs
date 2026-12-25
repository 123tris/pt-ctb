// node --test web/test/preview.test.mjs
// Song previews (ui/maps.ts, client/preview.ts plays them): osu!'s clip by set, and the button on a map's page, drawn in
// Node without an export (the map is a tuple made here; nobody has played it). Then the button's states as
// client/preview.ts sets them, in a stand-in browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { M, STATUS } from '../src/kernel/model.ts';
import { previewButton, previewUrl } from '../src/ui/maps.ts';
import { render } from '../src/views/map.ts';
import { PT } from '../../assets/js/core/pt.js';

const NOW = 1_763_400_000;
const ctxFor = lang => {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => NOW }), now: () => NOW, data: 'https://data.example/', me: null };
};

/** A ranked map's tuple (M): set 1, the first one osu! has. */
const meta = (set = 1) => {
  const m = [];
  Object.assign(m, {
    [M.ARTIST]: 'Kenji Ninuma', [M.TITLE]: 'DISCO★PRINCE', [M.VERSION]: 'Normal', [M.SET]: set, [M.STARS]: 2.41,
    [M.AR]: 6, [M.CS]: 4, [M.OD]: 6, [M.HP]: 6, [M.BPM]: 119.99, [M.LENGTH]: 142, [M.MAX_COMBO]: 314,
    [M.STATUS]: STATUS.RANKED, [M.MODE]: 0, [M.CREATOR]: 'peppy', [M.RANKED_AT]: null, [M.UPDATED_AT]: null,
  });
  return m;
};
const page = (lang, m) => String(render(ctxFor(lang), { id: 75, core: { players: {} }, entry: null, meta: m, diffs: null, bounties: null, site: {} }));

test('the clip is osu!’s own, by set (an .mp3 address that serves Ogg Vorbis)', () => {
  assert.equal(previewUrl(1), 'https://b.ppy.sh/preview/1.mp3');
});

test('the play button names its set, says what it does and starts at rest; no set, no button', () => {
  const en = String(previewButton(ctxFor('en'), 123));
  assert.match(en, /^<button class="play-btn" type="button" data-preview="123" aria-pressed="false" aria-label="Listen" title="Plays osu!’s 10-second preview of the song"><svg [^>]*aria-hidden="true">.*<\/svg><\/button>$/);
  for (const part of ['play-rim', 'play-sign', 'play-stop']) assert.ok(en.includes(`class="${part}"`), part);
  assert.match(String(previewButton(ctxFor('pt'), 123)), /aria-label="Ouvir" title="Toca o excerto de 10 segundos da música, do osu!">/);
  assert.equal(previewButton(ctxFor('en'), 0), '');
  assert.equal(previewButton(ctxFor('en'), null), '');
  assert.equal(previewButton(ctxFor('en'), undefined), '');
});

test('a map’s page has its song’s play button on the art, once, and none without the map’s details', () => {
  const html = page('en', meta(1));
  assert.equal(html.match(/data-preview="/g)?.length, 1);
  assert.match(html, /<div class="banner-art"[^>]*><button class="play-btn" type="button" data-preview="1" /);
  assert.ok(html.indexOf('data-preview="1"') < html.indexOf('osu://b/75'), 'it comes before osu!direct');
  assert.doesNotMatch(page('en', null), /data-preview/);
  assert.doesNotMatch(page('en', meta(0)), /data-preview/);
});

// ---- The button's states, in a stand-in browser ----------------------------------------------------------------

/** Settings' Listen, or the round button (named by its aria-label), as client/preview.ts sees them: attributes, classes, style and text. */
class FakeButton {
  constructor(set, { round = false } = {}) {
    this.attrs = new Map([['data-preview', String(set)], ['aria-pressed', 'false'], ...(round ? [['aria-label', 'Listen']] : [])]);
    this.dataset = { preview: String(set) };
    this.classes = new Set(['btn', 'btn-small', 'preview-btn']);
    this.classList = { add: c => this.classes.add(c), remove: c => this.classes.delete(c), contains: c => this.classes.has(c) };
    this.style = { setProperty: () => {}, removeProperty: () => {} };
    Object.assign(this, { disabled: false, isConnected: true, textContent: round ? '' : 'Listen', title: '' });
  }
  closest(selector) { return selector === 'button[data-preview]' ? this : null; }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  hasAttribute(name) { return this.attrs.has(name); }
  removeAttribute(name) { this.attrs.delete(name); }
  /** What a screen reader and the styles see: aria-pressed, aria-busy if set, and any classes beyond the button's own. */
  get state() {
    const extra = [...this.classes].filter(c => !['btn', 'btn-small', 'preview-btn'].includes(c));
    return [this.getAttribute('aria-pressed'), this.getAttribute('aria-busy'), ...extra].filter(s => s !== null).join(' ');
  }
}

/** The audio element: play() waits until the test says the clip plays, or fails. */
class FakeAudio {
  constructor() { Object.assign(this, { listeners: {}, paused: true, volume: 1, src: '', error: null }); FakeAudio.last = this; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  fire(type) { for (const fn of this.listeners[type] ?? []) fn(); }
  canPlayType() { return 'probably'; }
  play() { this.paused = false; return new Promise(() => {}); }
  pause() { this.paused = true; }
}

/** Storage, the audio, frames and the document's clicks, on globalThis, for client/preview.ts imported after. */
function browser() {
  const clicks = [];
  const globals = {
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    navigator: { languages: ['en-GB'], language: 'en-GB', onLine: true },
    document: { addEventListener: (type, fn) => { if (type === 'click') clicks.push(fn); }, documentElement: { dataset: {} } },
    window: { dispatchEvent: () => true },
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    Audio: FakeAudio,
    MediaError: { MEDIA_ERR_NETWORK: 2 },
  };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  return { click: button => { for (const fn of clicks) fn({ target: button }); } };
}

test('Listen keeps its size while the clip loads: busy is aria-busy, never the page loader’s .loading', async () => {
  const env = browser();
  const { startPreviews } = await import('../src/client/preview.ts');
  startPreviews(ctxFor('en'));
  const a = new FakeButton(1);
  const b = new FakeButton(2);

  env.click(a);
  assert.equal(a.state, 'true true', 'pressed and busy while the clip loads');
  const audio = FakeAudio.last;
  assert.equal(audio.src, previewUrl(1));
  assert.equal(audio.volume, 0.5);
  audio.fire('playing');
  assert.equal(a.state, 'true', 'playing: pressed, no longer busy');
  env.click(a);
  assert.equal(a.state, 'false', 'a second tap stops it');
  assert.equal(audio.paused, true);

  // Another button takes over while the first is still loading: the first is back at rest.
  env.click(a);
  env.click(b);
  assert.equal(a.state, 'false');
  assert.equal(b.state, 'true true');
  audio.fire('ended');
  assert.equal(b.state, 'false');

  // osu! has no clip for the set: off, saying so, and not busy.
  env.click(a);
  audio.error = { code: 4 };
  audio.fire('error');
  assert.equal(a.state, 'false');
  assert.equal(a.disabled, true);
  assert.equal(a.textContent, 'No preview');

  // The styles pulse the play sign by the same attribute, with the reduced-motion rule and its twin (DESIGN.md §7).
  const css = fs.readFileSync(new URL('../../assets/css/site.css', import.meta.url), 'utf8');
  assert.match(css, /^\.preview-btn\[aria-busy='true'\]::before \{ animation: preview-wait /m);
  assert.match(css, /^\.play-btn\[aria-busy='true'\] \.play-stop \{ animation: preview-wait /m);
  assert.match(css, /reduce\) \{ \.preview-btn\[aria-busy='true'\]::before, \.play-btn\[aria-busy='true'\] \.play-stop \{ animation: none;/);
  assert.match(css, /^html\[data-motion='reduce'\] \.preview-btn\[aria-busy='true'\]::before, html\[data-motion='reduce'\] \.play-btn\[aria-busy='true'\] \.play-stop \{ animation: none;/m);
  assert.doesNotMatch(css, /\.preview-btn\.loading/);
  assert.match(css, /^\.loading \{ display: grid;[^}]*min-height: 40vh/m, 'the page loader that a .loading button would become');
});
