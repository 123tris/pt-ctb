// The frame around every page: the bar, the tabs on a phone, quick search, "To play", and what the buttons inside
// pages do.

import { html, raw } from './html.js';
import * as fmt from './fmt.js';
import * as audio from './audio.js';
import { goal, mapById, meta, players, rangeOf } from './data.js';
import { applyTheme, isKept, isNight, keep, on, setMe, setTheme, state, write } from './state.js';
import { backFromOsu, canSignIn, signIn } from './signin.js';
import { face, icon, logo } from './parts.js';
import { keepLabel, known } from './mapview.js';
import { createPalette } from './palette.js';
import { toPlay, unkeep } from './toplay.js';
import { go, reload, start } from './router.js';

const $ = sel => document.querySelector(sel);
const top = $('.top'), tabs = $('.tabs'), panel = $('.panel'), toastEl = $('.toast');

const NAV = [['Maps', '/maps', 'maps'], ['Challenges', '/challenges', 'crown'], ['Rankings', '/rankings', 'ranks'], ['Activity', '/activity', 'feed']];
let section = null;

// ---- The bar -------------------------------------------------------------------------------------------------------------

async function drawBar() {
  const P = await players().catch(() => null), me = P?.byId.get(state.me);
  const theme = (value, label) => html`<label><input type="radio" name="theme" value="${value}"${state.theme === value ? raw(' checked') : ''}><span>${label}</span></label>`;
  top.innerHTML = String(html`<div class="top-in">
    <a class="brand" href="/" aria-label="PT Catch experiment, home">${logo(30)}<span>PT Catch<small>experiment</small></span></a>
    <nav class="nav" aria-label="Main">${NAV.map(([label, href]) => html`<a href="${href}">${label}</a>`)}<i class="nav-mark" hidden></i></nav>
    <button class="find" type="button" data-find aria-label="Find a map or player">${icon('search')}<span>Find a map or player</span><kbd>/</kbd></button>
    <button class="round to-play" type="button" data-panel></button>
    <button class="me" type="button" popovertarget="you-menu" aria-label="${me ? `${me.name}: profile and settings` : 'Sign in and settings'}">${me ? face(me.id, 32) : html`<span class="btn quiet small">Sign in</span>`}</button>
    <div class="menu" id="you-menu" popover>
      ${me ? html`<a class="menu-me" href="/player/${me.id}">${face(me.id, 40)}<span><b>${me.name}</b><small>Your profile</small></span></a>`
        : html`<p>Signing in brings your own range, your place on every board and the #1s within reach.</p>${canSignIn ? html`<button class="btn main" type="button" data-signin>Sign in with osu!</button>` : ''}`}
      <label class="as">${me ? 'See the site as' : 'Or see the site as'}<select data-as><option value="">${me ? 'Someone signed out' : 'Pick a player'}</option>${P?.list.map(p => html`<option value="${p.id}"${p.id === state.me ? raw(' selected') : ''}>${p.name}</option>`)}</select><small class="menu-note">Everything here is public, so anyone can look as any player.</small></label>
      <fieldset><legend>Theme</legend><div class="seg">${theme('system', 'System')}${theme('night', 'Night')}${theme('day', 'Day')}</div></fieldset>
      ${me ? html`<button class="btn quiet" type="button" data-signout>Sign out</button>` : ''}
    </div></div>`);
  drawKept();
  mark();
}

function drawTabs() {
  tabs.innerHTML = String([['Home', '/', 'home'], ...NAV].map(([label, href, ic]) => html`<a href="${href}">${icon(ic, 22)}<span>${label}</span></a>`).join(''));
}

function drawKept() {
  const b = top.querySelector('[data-panel]'), n = state.keep.length;
  if (!b) return;
  b.setAttribute('aria-label', n ? `To play: ${fmt.plural(n, 'map')}` : 'To play: nothing yet');
  b.title = 'To play';
  b.innerHTML = String(html`${icon('bowl', 22)}${n ? html`<b>${n}</b>` : ''}`);
}

/** Marks where you are, in the bar and the tabs; the little bowl slides there. */
function mark() {
  for (const a of document.querySelectorAll('.nav a, .tabs a')) {
    if (a.getAttribute('href') === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const a = top.querySelector('.nav a[aria-current]'), i = top.querySelector('.nav-mark');
  if (!i) return;
  i.hidden = !a;
  if (!a) { delete i.dataset.on; return; }
  // It slides from page to page, but the first time it's simply there.
  if (!i.dataset.on) { i.style.transition = 'none'; requestAnimationFrame(() => { i.style.transition = ''; }); }
  i.dataset.on = '1';
  i.style.width = `${a.offsetWidth}px`;
  i.style.transform = `translateX(${a.offsetLeft}px)`;
}

const foot = () => {
  $('.foot').innerHTML = String(html`<div class="wrap foot-in">
    <p><a class="brand" href="/" aria-label="PT Catch, home">${logo(24)}<span>PT Catch</span></a></p>
    <nav aria-label="More"><a href="https://ptcatch.com/" data-there>The real site</a><a href="https://discord.gg/RJVxHvNmUR" target="_blank" rel="noopener">Say what you think</a><a href="/elsewhere">Games, records and the rest</a><button type="button" data-theme-next>${isNight() ? 'Day theme' : 'Night theme'}</button></nav>
    <p class="foot-when"></p></div>`);
  there();
  meta().then(m => { const el = $('.foot-when'); if (el) el.textContent = `Data from ${fmt.dayMonth(m.generatedAt)}, ${fmt.clock(m.generatedAt)}. Not an official osu! site.`; }, () => {});
};

/** The links to ptcatch.com lead to the page being looked at here: both have the same addresses for them. */
function there() {
  const page = section === null || section === '' ? '/' : location.pathname;
  for (const a of document.querySelectorAll('[data-there]')) a.href = `https://ptcatch.com${page}`;
}

// ---- A word at the bottom of the screen --------------------------------------------------------------------------------------

let toastTimer = 0;
function toast(text, undo) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = String(html`<span>${text}</span>${undo ? html`<button type="button">Undo</button>` : ''}`);
  toastEl.querySelector('button')?.addEventListener('click', () => { undo(); toastEl.classList.remove('on'); });
  toastEl.classList.add('on');
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), Math.max(undo ? 6000 : 3600, text.length * 65));
}

// ---- "To play" -------------------------------------------------------------------------------------------------------------------

const drawPanel = async () => { panel.innerHTML = `<div class="panel-in">${await toPlay()}</div>`; };
async function openPanel() { await drawPanel(); panel.showModal(); }

on('keep', () => {
  drawKept();
  for (const b of document.querySelectorAll('[data-keep]')) { const id = Number(b.dataset.keep); b.setAttribute('aria-pressed', String(isKept(id))); b.innerHTML = String(keepLabel(id)); }
  if (panel.open) drawPanel();
});
on('me', () => { drawBar(); reload(); });
on('theme', foot);

async function toggleKept(id, opened = false) {
  if (isKept(id) && !opened) { const undo = unkeep(id); return toast('Taken off To play.', undo); }
  const it = known.get(id) ?? { map: (await mapById(id))?.map, why: 'play' };
  if (!it.map) return;
  keep(it.map, it.why, opened);
  top.querySelector('[data-panel]')?.animate([{ transform: 'none' }, { transform: 'translateY(3px)' }, { transform: 'none' }], { duration: 220, easing: 'ease-out' });
  toast(opened ? 'Opening in osu!. It stays in To play until your play shows up.' : 'In To play. It ticks itself off once your play shows up.');
}

// ---- What the buttons do -------------------------------------------------------------------------------------------------------------

document.addEventListener('click', e => {
  const hit = sel => e.target.closest(sel);
  let el;
  if ((el = hit('[data-play]'))) { e.preventDefault(); return audio.toggle(Number(el.dataset.play), () => toast('osu! has no preview of this song.')); }
  if ((el = hit('[data-keep]'))) return void toggleKept(Number(el.dataset.keep));
  if ((el = hit('[data-unkeep]'))) return toast('Taken off To play.', unkeep(Number(el.dataset.unkeep)));
  if ((el = hit('[data-open]'))) return void toggleKept(Number(el.dataset.open), true);
  if ((el = hit('[data-copy]'))) return void navigator.clipboard.writeText(`${location.origin}/map/${el.dataset.copy}`).then(() => toast('Link copied.'), () => toast('The browser wouldn’t let the link be copied.'));
  if (hit('[data-find]')) return palette.open();
  if (hit('[data-panel]')) return void openPanel();
  if (hit('[data-pick]')) return void pickOne();
  if (hit('[data-retry]')) return void reload();
  if (hit('[data-theme-next]')) return setTheme(isNight() ? 'day' : 'night');
  if (hit('[data-signin]')) return signIn();
  if (hit('[data-signout]')) return setMe(null);
  if (hit('[data-trial-close]')) { write('trial', 'closed'); document.documentElement.dataset.trial = 'closed'; return; }
  if ((el = hit('[data-close]'))) return el.closest('dialog')?.close();
  if (e.target instanceof HTMLDialogElement) return e.target.close();

  const a = hit('a[href]');
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target || a.origin !== location.origin) return;
  e.preventDefault();
  a.closest('dialog')?.close();
  if ($('#you-menu')?.matches(':popover-open')) $('#you-menu').hidePopover();
  // The cover that was picked grows into the map's own.
  const art = /^\/maps?\b/.test(a.pathname) && a.querySelector('img.cover');
  if (art && !$('.mapv-art')) art.style.viewTransitionName = 'map-art';
  audio.stop();
  go(a.href);
});

document.addEventListener('change', e => {
  if (e.target.name === 'theme') setTheme(e.target.value);
  if (e.target.matches('[data-as]')) { setMe(Number(e.target.value) || null); }
});

// The menu opens under the bar, which sits lower while the note above it is on screen.
document.addEventListener('beforetoggle', e => { if (e.target.id === 'you-menu') e.target.style.top = `${top.getBoundingClientRect().bottom + 2}px`; }, true);

// A cover or picture osu! doesn't have leaves its plain backing.
document.addEventListener('error', e => { if (e.target instanceof HTMLImageElement) e.target.classList.add('gone'); }, true);

/** One map at random from what's left, in your range when you have one. */
async function pickOne() {
  const page = new CustomEvent('pick-one', { cancelable: true });
  // A page with its own field drops one of the maps it shows.
  if (!document.dispatchEvent(page)) return;
  const g = await goal(), r = state.range === undefined && state.me ? await rangeOf(state.me).catch(() => null) : state.range;
  const from = g.left.filter(m => !r || (m.stars >= r[0] && m.stars <= r[1])), m = (from.length ? from : g.left)[Math.floor(Math.random() * (from.length || g.left.length))];
  go(`/maps?map=${m.id}`);
}

const palette = createPalette($('.palette'), {
  go,
  actions: () => [
    { label: 'Pick a map for me', run: pickOne, icon: 'maps', hay: 'pick a map for me random' },
    { label: 'To play', run: openPanel, icon: 'bowl', hay: 'to play kept saved later list' },
    { label: isNight() ? 'Day theme' : 'Night theme', run: () => setTheme(isNight() ? 'day' : 'night'), icon: isNight() ? 'day' : 'night', hay: 'day night dark light theme' },
  ],
});
document.addEventListener('keydown', e => {
  const typing = e.target.closest?.('input, select, textarea, [contenteditable]');
  if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); palette.open(); }
});

/** The last step of signing in: osu! said who this is. */
async function welcome({ error, id, name }) {
  if (error) return toast({ denied: 'Sign-in cancelled.', stale: 'That sign-in had expired. Try again.' }[error] ?? 'osu! didn’t confirm who you are. Try again in a moment.');
  const P = await players().catch(() => null);
  if (!P) return toast('Signed in, but the players didn’t load. Try again in a moment.');
  if (!P.byId.has(id)) return toast(`Signed in as ${name}, but you’re not on the Portuguese leaderboards yet, so there’s nothing of yours to show.`);
  setMe(id);
  toast(`Signed in as ${P.name(id)}.`);
}

// ---- Off we go -----------------------------------------------------------------------------------------------------------------------

const back = backFromOsu();
applyTheme();
drawTabs();
foot();
drawBar();
addEventListener('resize', mark);
document.fonts?.ready.then(mark);
start($('#main'), s => { section = s; mark(); there(); });
if (back) welcome(back);
