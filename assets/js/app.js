// Path router: /player/123?tab=x → pages/player.js. index.html is the only document: Cloudflare Pages answers every
// page address with it (functions/[[path]].js, which also writes the page's link preview into it), and links between
// pages are followed here, without a reload. Old #/player/123 links still work: they're turned into the path on load.

import { html } from './core/html.js';
import { meta, NotFound } from './core/data.js';
import { loading, setTitle, enhanceTables, openSearch } from './core/ui.js';
import { NOT_FOUND, pick } from './core/lore.js';
import { startFun } from './core/fun.js';
import { initSearch } from './core/search.js';
import { initYou } from './core/you.js';
import { startTracking, trackView, trackError } from './core/track.js';
import { initConsent } from './core/consent.js';
import * as fmt from './core/fmt.js';
import { t, lang, setLang } from './core/i18n.js';
import { CONFIG } from './config.js';
import { matchPage, unmoved } from './core/routes.js';
import { here, go } from './core/ui.js';

/**
 * Each page in core/routes.js and its module. Pages under ../web/ are the new client's (web/src/entries, built by
 * tools/web-build.mjs); where that build isn't there (the github.io copy, served from the repo as it is), the old page.
 */
const LOADERS = {
  '': () => import('../web/home.js').catch(() => import('./pages/home.js')),
  'rankings/:board?/:year?': () => import('../web/rankings.js').catch(() => import('./pages/rankings.js')),
  'players': () => import('../web/players.js').catch(() => import('./pages/players.js')),
  'player/:id/:tab?': () => import('../web/player.js').catch(() => import('./pages/player.js')),
  'maps': () => import('../web/maps.js').catch(() => import('./pages/maps.js')),
  'map/:id': () => import('../web/map.js').catch(() => import('./pages/map.js')),
  'activity': () => import('../web/activity.js').catch(() => import('./pages/activity.js')),
  'challenges/:tab?': () => import('../web/challenges.js').catch(() => import('./pages/challenges.js')),
  'duel/:id': () => import('../web/duel.js').catch(() => import('./pages/duel.js')),
  'games/:game?': () => import('../web/games.js').catch(() => import('./pages/games.js')),
  'calculator': () => import('../web/calculator.js').catch(() => import('./pages/calculator.js')),
  'compare/:a?/:b?': () => import('../web/compare.js').catch(() => import('./pages/compare.js')),
  'records': () => import('../web/records.js').catch(() => import('./pages/records.js')),
  'shop': () => import('../web/shop.js').catch(() => import('./pages/shop.js')),
  'admin': () => import('../web/admin.js').catch(() => import('./pages/admin.js')),
  'recap/:id/:year?': () => import('../web/recap.js').catch(() => import('./pages/wrapped.js')),
  'commands': () => import('../web/commands.js').catch(() => import('./pages/commands.js')),
  'join': () => import('../web/join.js').catch(() => import('./pages/join.js')),
  'team': () => import('../web/team.js').catch(() => import('./pages/team.js')),
  'glossary': () => import('../web/glossary.js').catch(() => import('./pages/glossary.js')),
  'privacy': () => import('../web/privacy.js').catch(() => import('./pages/privacy.js')),
};

function match(path) {
  const found = matchPage(path);
  return found && { ...found, load: LOADERS[found.pattern] };
}

/**
 * Route params that only pick a view within a page: a profile's score list, a leaderboard (and the Ranked board's year),
 * a challenge. Changing one
 * keeps the page where it is: no scroll to the top, the old view (dimmed if the new one takes a moment) instead of the
 * loader, and focus back on the tab that was picked. The profile redraws just its list (pages/player.js); the others
 * redraw the page.
 */
const SUB_VIEWS = { 'player/:id/:tab?': ['tab'], 'rankings/:board?/:year?': ['board', 'year'], 'challenges/:tab?': ['tab'] };

/** Which page an address's path shows, the same for two paths that differ only in a sub-view. */
function pageOf(pathname) {
  const path = unmoved((pathname ?? '').replace(/^\/+/, ''));
  const found = match(path);
  const subs = found && SUB_VIEWS[found.pattern];
  if (!subs) return path;
  const rest = { ...found.params };
  for (const sub of subs) delete rest[sub];
  return `${found.pattern} ${JSON.stringify(rest)}`;
}

// Route parts that are ids, left out of the usage key so "which pages get used" doesn't split by player or map.
const ID_PARAMS = new Set(['id', 'a', 'b', 'year']);

/** The page's name for the usage counts: the route without ids, plus a sub-view kept in the query (?view, ?mode). */
function pageKey(found, path, query) {
  const parts = path.split('/').filter(Boolean);
  const keys = found.pattern.split('/').filter(Boolean);
  const name = keys.map((k, i) => (!k.startsWith(':') ? k : ID_PARAMS.has(k.slice(1).replace('?', '')) ? '' : parts[i] ?? ''))
    .filter(Boolean).join('/') || 'home';
  if (found.pattern.startsWith('compare')) return `${name}${found.params.b ? '/pair' : found.params.a ? '/one' : ''}`;
  // A Ranked board by year counts as one page whichever the year: rankings/ranked/year.
  if (found.pattern.startsWith('rankings') && found.params.board === 'ranked' && /^\d{4}$/.test(found.params.year ?? '')) return `${name}/year`;
  const extra = query.view || query.mode;
  return extra ? `${name}/${extra}` : name;
}

/** What a page is about, for the usage counts: p123 a player, m456 a map, p1|p2 a comparison (core/track.js). */
function pageObject(found) {
  const { id, a, b } = found.params;
  const n = v => /^\d{1,10}$/.test(v ?? '');
  if (/^(player|recap)\//.test(found.pattern) && n(id)) return `p${id}`;
  if (found.pattern.startsWith('map/') && n(id)) return `m${id}`;
  if (found.pattern.startsWith('compare') && n(a)) return n(b) ? `p${a}|p${b}` : `p${a}`;
  return '';
}

const root = document.getElementById('content');
let current = 0;

/**
 * Renders the page for the current hash. `newPage` (a different path, not just a new query) moves focus to the new
 * page's heading, so keyboard and screen-reader users land on it and hear it, instead of staying on the old link.
 * `newView` is a switch of sub-view on the same page (SUB_VIEWS): counted as a view, but drawn in place.
 */
async function route({ newPage = false, newView = false } = {}) {
  const ticket = ++current;
  const started = performance.now();
  let path = location.pathname.replace(/^\/+/, '');
  const search = location.search.slice(1);
  if (unmoved(path) !== path) {
    path = unmoved(path);
    history.replaceState(history.state, '', `/${path}${location.search}`);
    lastPath = location.pathname;
  }
  const query = Object.fromEntries(new URLSearchParams(search));
  const section = path.split('/')[0];

  markNav(section);
  closeMenus();

  // A page of the new client's only (Settings, Top 10) has no loader here: where that client can't load, there's no
  // such page.
  const found = match(path);
  if (!found?.load) trackView('not-found');
  if (!found?.load) return showError(t('Page not found'), `${pick(NOT_FOUND)} ${t('Try the search, or go back to the home page.')}`, { newPage, glyph: 'ש' });

  const spinner = setTimeout(() => {
    if (ticket !== current) return;
    if (newView) root.classList.add('switching');
    else root.innerHTML = String(loading());
  }, 150);
  const focused = newView && root.contains(document.activeElement);
  root.setAttribute('aria-busy', 'true');
  try {
    const page = (await found.load()).default;
    if (ticket !== current) return;
    await page(root, { params: found.params, query, isCurrent: () => ticket === current });
    if (ticket === current && newPage) focusHeading();
    // A page that redrew itself whole took the picked tab (and its focus) with it: back to the new one.
    if (ticket === current && focused && !root.contains(document.activeElement)) root.querySelector('.tabs [aria-current="page"]')?.focus({ preventScroll: true });
    // One view per page opened (a filter or sort that only changes the query isn't a new view).
    if (ticket === current && (newPage || newView || ticket === 1)) trackView(pageKey(found, path, query), { ms: performance.now() - started, obj: pageObject(found) });
  } catch (e) {
    if (ticket !== current) return;
    console.error(e);
    if (e instanceof NotFound) {
      if (section === 'player' || section === 'recap') showError(t('Never heard of them!'), t('There’s no Portuguese player with this id. They may not be tracked yet, or the link has a typo.'), { newPage, players: true });
      else if (section === 'duel') showError(t('No such duel'), t('There’s no duel with this number. It may not be in the data yet, or the link has a typo.'), { newPage });
      else showError(t('Not found'), t('There’s no data for this. The map may not be tracked yet.'), { newPage });
    }
    else {
      trackError(e, pageKey(found, path, query));
      showError(t('This page didn’t load'), t('The site couldn’t get its data: the connection may have dropped, or the data was being updated. Reload the page in a minute.'), { newPage, detail: e.message });
    }
  } finally {
    clearTimeout(spinner);
    if (ticket === current) {
      root.removeAttribute('aria-busy');
      root.classList.remove('switching');
    }
  }
}

function focusHeading() {
  const heading = root.querySelector('h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

/**
 * An error page: what went wrong, why, and what to do (DESIGN.md §8). `detail` is the technical cause, in small print for
 * bug reports; `glyph` puts a Dan glyph above it (Shin, the stage nobody has reached, for a page that isn't there).
 */
function showError(title, text, { newPage = false, players = false, glyph = '', detail = '' } = {}) {
  setTitle(title);
  root.innerHTML = String(html`<div class="empty">${glyph ? html`<div class="lost-glyph" aria-hidden="true">${glyph}</div>` : ''}<h1>${title}</h1><p>${text}</p>${detail ? html`<p class="small faint">${detail}</p>` : ''}
    <div class="btn-row justify-center">
      <button class="btn btn-primary" type="button" data-open-search>${t('Search players')}</button>
      ${players ? html`<a class="btn" href="/players">${t('Browse all players')}</a>` : ''}
      <a class="btn" href="/">${t('Go to the home page')}</a>
    </div></div>`);
  root.querySelector('[data-open-search]').addEventListener('click', openSearch);
  if (newPage) focusHeading();
}

/**
 * Marks the current category in the main nav (class and aria-current on its name) and, in its menu, the page that's
 * open: the link matching the whole address, or else the one matching its path (/activity for /activity?kind=x).
 */
function markNav(section) {
  document.querySelectorAll('.nav-top').forEach(a => {
    // Strictly true/false: classList.toggle(name, undefined) flips the class instead of removing it.
    const on = Boolean(section && a.dataset.section?.split(' ').includes(section));
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const address = here();
  const path = location.pathname;
  document.querySelectorAll('.nav-menu').forEach(menu => {
    const links = [...menu.querySelectorAll('a')];
    const current = links.find(a => a.getAttribute('href') === address) ?? links.find(a => a.getAttribute('href') === path);
    links.forEach(a => a.classList.toggle('current', a === current));
  });
}

// ---- Language ----------------------------------------------------------------------------------------------

// index.html is written in English. data-t marks an element whose text to translate, data-t-html one whose markup
// (ours, so trusted) to translate, and data-t-label one whose aria-label to translate.
document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.textContent.trim()); });
document.querySelectorAll('[data-t-html]').forEach(el => { el.innerHTML = t(el.innerHTML.trim()); });
document.querySelectorAll('[data-t-label]').forEach(el => el.setAttribute('aria-label', t(el.getAttribute('aria-label'))));
document.querySelector('meta[name="description"]')?.setAttribute('content', t('Portugal’s osu!catch community: leaderboards, player profiles, the Dan course, weekly challenges and games.'));

// The EN / PT switch at the end of the nav: the current language is pressed, and the other reloads the page in it.
document.querySelectorAll('[data-lang]').forEach(button => {
  button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
  button.addEventListener('click', () => setLang(button.dataset.lang));
});

// ---- Navigation menus ------------------------------------------------------------------------------------

const nav = document.getElementById('nav');
const toggle = document.querySelector('.nav-toggle');

function closeMenus() {
  nav.classList.remove('open');
  toggle.setAttribute('aria-expanded', 'false');
}

toggle.addEventListener('click', () => {
  const open = !nav.classList.contains('open');
  nav.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', String(open));
});

// A category's menu opens on hover or keyboard focus (site.css). After a pick from it, or Escape, it stays shut until
// the pointer or focus leaves the category, so it doesn't hang over the page that just opened.
document.querySelectorAll('.nav-cat').forEach(cat => {
  cat.addEventListener('click', e => { if (e.target.closest('.nav-menu a')) cat.classList.add('shut'); });
  cat.addEventListener('mouseleave', () => cat.classList.remove('shut'));
  cat.addEventListener('focusout', e => { if (!cat.contains(e.relatedTarget)) cat.classList.remove('shut'); });
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const cat = document.activeElement?.closest('.nav-cat');
  if (cat && !nav.classList.contains('open')) { cat.classList.add('shut'); cat.querySelector('.nav-top').focus(); }
  else if (nav.classList.contains('open') && nav.contains(document.activeElement)) { closeMenus(); toggle.focus(); }
});

// "Skip to content" focuses the page rather than following #content, which would put a hash in the address.
document.querySelector('.skip')?.addEventListener('click', e => { e.preventDefault(); root.focus(); });

// Hide images marked data-hide-broken (avatars, covers) that fail to load. One capture-phase listener, since error
// doesn't bubble and the CSP in _headers blocks inline onerror handlers.
document.addEventListener('error', e => {
  if (e.target instanceof HTMLImageElement && e.target.hasAttribute('data-hide-broken')) e.target.style.visibility = 'hidden';
}, true);

// An old #/player/123 address (a link from before the site had paths, or one still written that way) becomes the path.
function fromHash() {
  if (!location.hash.startsWith('#/')) return false;
  history.replaceState(history.state, '', `/${location.hash.slice(2)}`);
  return true;
}
fromHash();

// Links to the site's own pages open here without a reload (core/ui.js go()). New tabs, downloads, other sites and the
// addresses that aren't pages (/auth, /api, /stats) are left to the browser.
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href]');
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !match(unmoved(url.pathname.replace(/^\/+/, '')))) return;
  if (url.hash && url.pathname === location.pathname && url.search === location.search) return;
  e.preventDefault();
  go(url.pathname + url.search);
});
window.addEventListener('popstate', () => window.dispatchEvent(new Event('routechange')));
window.addEventListener('hashchange', () => { if (fromHash()) window.dispatchEvent(new Event('routechange')); });

// Scroll to the top on a new page, but not when only the query changes (e.g. a filter on the same page).
let lastPath = null;
window.addEventListener('routechange', () => {
  const path = location.pathname;
  const newPage = path !== lastPath && pageOf(path) !== pageOf(lastPath);
  const newView = path !== lastPath && !newPage;
  if (newPage) window.scrollTo({ top: 0, behavior: 'instant' });
  lastPath = path;
  route({ newPage, newView });
});
lastPath = location.pathname;
startTracking();
route();
// Tables are rendered by many pages, some after the fact (paging, filters): label each one as it appears.
new MutationObserver(() => enhanceTables(root)).observe(root, { childList: true, subtree: true });
startFun();
initSearch();
initYou();
initConsent();

if (CONFIG.discordInvite) {
  document.getElementById('footer-links')?.insertAdjacentHTML('afterbegin',
    String(html`<a class="btn btn-small" href="${CONFIG.discordInvite}" target="_blank" rel="noopener">${t('Join the Discord')}</a>`));
}

meta().then(m => {
  const footer = document.getElementById('freshness');
  footer.textContent = t('Data updated {ago}.', { ago: fmt.ago(m.generatedAt) });
  footer.title = fmt.dateTime(m.generatedAt);
  if (CONFIG.repository) footer.insertAdjacentHTML('afterend', String(html` <a class="dim-link" href="${CONFIG.repository}">${t('Source on GitHub')}</a>.`));
}).catch(() => {});
