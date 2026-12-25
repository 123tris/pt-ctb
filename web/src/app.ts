// The app: the router and what's around every page (the top bar's places, search, gear menu and You menu, the language
// switch, the footer), as assets/js/app.js has it. Path router: /player/123?tab=x → entries/player.ts. index.html is the only
// document: Cloudflare Pages answers every page address with it (functions/[[path]].js, which also writes the page's
// link preview and its data's addresses into it), and links between pages are followed here, without a reload. Old
// #/player/123 links still work: they're turned into the path on load.
//
// index.html loads this, and the old app (assets/js/app.js) only when this can't load: the github.io copy, served from
// the repo as it is, has no assets/web.

import { html } from './kernel/html.ts';
import type { Ctx } from './kernel/ctx.ts';
import { PAGE_MODULES, match, moved as unmoved, pageKey, pageObject, pageOf, type Found, type Query } from './pages.ts';
import { placeOf } from './places.ts';
import { botClock, clockLine } from './client/clock.ts';
import { followAccountLinks } from './client/account.ts';
import { drawn, oldPage, type RouterPage } from './client/page.ts';
import {
  CONFIG, lang, htmlLang, setLang, store, clientCtx, go, setTitle, enhanceTables, openSearch, startTips, checkOldUi,
  startTracking, trackView, trackError, startFun, startPreviews, initSearch, initYou, readSignIn, initConsent, moved,
  NotFound, loading, notFoundQuips, pick,
} from './client/shell.ts';
import { wearTone } from './client/tones.ts';
import { land, startGlide, takeOff } from './client/glide.ts';
import { osuMap } from './ui/maps.ts';

// Before anything can fail: index.html's next script loads the old app unless this says the new one is running.
(globalThis as { ptctbApp?: boolean }).ptctbApp = true;

/**
 * A page's module: its entry in the new client (a chunk of its own, loaded when the page is first opened), or the old
 * page (pages.ts PAGE_MODULES) where that won't load.
 */
async function pageModule(pattern: string): Promise<RouterPage> {
  const { entry, old } = PAGE_MODULES[pattern];
  try {
    return (await import(`./entries/${entry}.ts`)).default as RouterPage;
  } catch (e) {
    // A page of the new client's only (no old page): the router's error page.
    if (!old) throw e;
    console.warn(`${entry}: the old page stands in:`, e);
    return oldPage(old);
  }
}

/** The data's NotFound, or the old pages' own (assets/js/core/data.js), which they throw when they stand in. */
const isNotFound = (e: unknown) => e instanceof NotFound || (e as Error | null)?.constructor?.name === 'NotFound';

const root = document.getElementById('content')!;

// Every page draws into this same element, and its mount() puts its listeners on it. Without this they'd outlive
// the page and keep running with its state on the pages after it: a tap on the all-time ballot also landed on the
// yearly one opened before it. So a listener added here without a signal of its own goes with its page.
let pageListeners = new AbortController();
const addRootListener = root.addEventListener.bind(root);
root.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
  const opts: AddEventListenerOptions = typeof options === 'boolean' ? { capture: options } : { ...options };
  if (listener) addRootListener(type, listener, { ...opts, signal: opts.signal ?? pageListeners.signal });
}) as typeof root.addEventListener;
const nav = document.getElementById('nav')!;
const more = document.querySelector<HTMLElement>('.more')!;
let ctx: Ctx;
let current = 0;
let lastPath: string | null = null;

/**
 * Draws the page for the current address. `newPage` (a different path, not just a new query) moves focus to the new
 * page's heading, so keyboard and screen-reader users land on it and hear it, instead of staying on the old link.
 * `gliding`: a picture of this page moves to the next (client/glide.ts), so this one stays a little longer for it.
 * `newView` is a switch of sub-view on the same page (pages.ts SUB_VIEWS): counted as a view, but drawn in place.
 */
async function route({ newPage = false, newView = false, gliding = false } = {}): Promise<void> {
  const { t } = ctx;
  const ticket = ++current;
  const started = performance.now();
  let path = location.pathname.replace(/^\/+/, '');
  const search = location.search.slice(1);
  if (unmoved(path) !== path) {
    path = unmoved(path);
    history.replaceState(history.state, '', `/${path}${location.search}`);
    lastPath = location.pathname;
  }
  const query: Query = Object.fromEntries(new URLSearchParams(search));
  const section = path.split('/')[0];
  // A tab picked from a place's strip while it's stuck under the bar: the new tab opens at its top (settleTabs). Some
  // only change the query (Community's feed: /activity?view=plays), which isn't a new view of the path.
  const fromStrip = !newPage && Boolean(document.activeElement?.closest('.tabs-place'));

  markNav(path);
  closeMenus();

  const found: Found | null = match(path);
  if (!found) trackView('not-found');
  if (!found) return showError(t('Page not found'), `${pick(notFoundQuips(ctx))} ${t('Try the search, or go back to the home page.')}`, { newPage, glyph: 'ש' });

  const spinner = setTimeout(() => {
    if (ticket !== current) return;
    land();
    if (newView) root.classList.add('switching');
    else root.innerHTML = String(loading(ctx));
  }, gliding ? 500 : 150);
  const focused = fromStrip || (newView && root.contains(document.activeElement));
  root.setAttribute('aria-busy', 'true');
  try {
    const page = await pageModule(found.pattern);
    if (ticket !== current) return;
    // The page before this one takes its listeners with it (above).
    pageListeners.abort();
    pageListeners = new AbortController();
    drawn.by = 'new';
    await page(root, { params: found.params, query, isCurrent: () => ticket === current });
    checkOldUi();
    if (ticket === current) settleTabs(fromStrip);
    if (ticket === current && newPage) focusHeading();
    // A page that redrew itself whole took the picked tab (and its focus) with it: back to the new one.
    if (ticket === current && focused && !root.contains(document.activeElement)) root.querySelector<HTMLElement>('.tabs [aria-current="page"]')?.focus({ preventScroll: true });
    // One view per page opened (a filter or sort that only changes the query isn't a new view).
    if (ticket === current && (newPage || newView || ticket === 1)) trackView(pageKey(found, path, query), { ms: performance.now() - started, obj: pageObject(found), app: drawn.by });
  } catch (e) {
    if (ticket !== current) return;
    console.error(e);
    if (isNotFound(e)) {
      if (section === 'player' || section === 'recap') showError(t('Never heard of them!'), t('There’s no Portuguese player with this id. They may not be tracked yet, or the link has a typo.'), { newPage, players: true });
      else if (section === 'duel') showError(t('No such duel'), t('There’s no duel with this number. It may not be in the data yet, or the link has a typo.'), { newPage });
      else if (section === 'map') showError(t('There’s no map #{id} here', { id: found.params.id }), t('Nobody here has played it, and it isn’t one of the maps this site tracks. It may still be on osu!.'), { newPage, to: ['/maps', t('Search maps')], osu: Number(found.params.id) ? osuMap(Number(found.params.id)) : '' });
      else showError(t('Not found'), t('There’s no data for this. The map may not be tracked yet.'), { newPage });
    } else {
      trackError(e, pageKey(found, path, query));
      showError(t('This page didn’t load'), t('The site couldn’t get its data: the connection may have dropped, or the data was being updated. Reload the page in a minute.'), { newPage, detail: (e as Error | null)?.message ?? String(e) });
    }
  } finally {
    clearTimeout(spinner);
    if (ticket === current) {
      root.removeAttribute('aria-busy');
      root.classList.remove('switching');
    }
  }
}

function focusHeading(): void {
  const heading = root.querySelector('h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

/**
 * An error page: what went wrong, why, and what to do (DESIGN.md §8). `detail` is the technical cause, in small print for
 * bug reports; `glyph` puts a Dan glyph above it (Shin, the stage nobody has reached, for a page that isn't there).
 * `to` is the way on (an address and its label) where that isn't the search, and `osu` the same thing on osu!.
 */
function showError(title: string, text: string, { newPage = false, players = false, glyph = '', detail = '', to = null as [string, string] | null, osu = '' } = {}): void {
  const { t } = ctx;
  land();
  setTitle(title);
  wearTone(null);
  root.innerHTML = String(html`<div class="empty">${glyph ? html`<div class="lost-glyph" aria-hidden="true">${glyph}</div>` : ''}<h1>${title}</h1><p>${text}</p>${detail ? html`<p class="small faint">${detail}</p>` : ''}
    <div class="btn-row justify-center">
      ${to ? html`<a class="btn btn-primary" href="${to[0]}">${to[1]}</a>` : html`<button class="btn btn-primary" type="button" data-open-search>${t('Search players')}</button>`}
      ${players ? html`<a class="btn" href="/players">${t('Browse all players')}</a>` : ''}
      ${osu ? html`<a class="btn" href="${osu}" target="_blank" rel="noopener">${t('View on osu!')}</a>` : ''}
      <a class="btn" href="/">${t('Go to the home page')}</a>
    </div></div>`);
  root.querySelector('[data-open-search]')?.addEventListener('click', openSearch);
  if (newPage) focusHeading();
}

/**
 * Marks the current place in the top bar (class and aria-current on its name; places.ts says which place a path is
 * in) and brings it into view where the places are a row that scrolls sideways (phones). In the gear's menu, the page
 * that's open.
 */
function markNav(path: string): void {
  const place = placeOf(path);
  nav.querySelectorAll<HTMLElement>('.nav-top').forEach(a => {
    const on = a.dataset.place === place;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
    if (on) centre(nav, a);
  });
  more.querySelectorAll('a').forEach(a => {
    const on = a.getAttribute('href') === `/${path}`;
    a.classList.toggle('current', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

/** Scrolls a row that scrolls sideways so `item` is in its middle; nothing moves in a row that fits. */
function centre(strip: HTMLElement, item: HTMLElement): void {
  const box = strip.getBoundingClientRect(), at = item.getBoundingClientRect();
  strip.scrollLeft += at.left - box.left - (strip.clientWidth - at.width) / 2;
}

// The height of the line a place's tabs are on (two rows where a page's filters don't fit beside them), for what sticks
// under it: a leaderboard's headings (site.css --place-h).
const placeLine = new ResizeObserver(entries => {
  const { offsetHeight } = entries[entries.length - 1].target as HTMLElement;
  if (offsetHeight) document.documentElement.style.setProperty('--place-h', `${offsetHeight}px`);
});

/**
 * A place's tab strip (ui/page.ts placeTop) after its page has drawn: the current tab is brought into view where
 * the strip scrolls sideways, and after a pick from a strip that was stuck under the bar (`fromStrip`) the page moves
 * up to where the strip starts, so the new tab is read from its top and not from the old one's depth.
 */
let settled: Element | null = null;
function settleTabs(fromStrip = false): void {
  root.querySelectorAll<HTMLElement>('.swipe:not([data-settled])').forEach(strip => {
    strip.dataset.settled = '';
    const on = strip.scrollWidth > strip.clientWidth && strip.querySelector<HTMLElement>('[aria-pressed="true"]:not(:first-of-type)');
    if (on) centre(strip, on);
  });
  const strip = root.querySelector<HTMLElement>('.tabs-place');
  if (!strip || (strip === settled && !fromStrip)) return;
  settled = strip;
  const on = strip.querySelector<HTMLElement>('[aria-current="page"]');
  if (on) centre(strip, on);
  const line = strip.closest<HTMLElement>('.place');
  placeLine.disconnect();
  if (line) placeLine.observe(line);
  if (!fromStrip) return;
  // Where the strip sits when it isn't stuck: at the page's top, or under an old page's title.
  const before = line ? null : strip.previousElementSibling as HTMLElement | null;
  const top = before ? before.getBoundingClientRect().bottom + parseFloat(getComputedStyle(before).marginBottom)
    : root.getBoundingClientRect().top + parseFloat(getComputedStyle(root).paddingTop);
  const stuck = parseFloat(document.documentElement.style.getPropertyValue('--bar-stuck')) || 0;
  if (top < stuck) window.scrollBy({ top: top - stuck, behavior: 'instant' });
}

function setMore(open: boolean): void {
  more.querySelector<HTMLElement>('.more-menu')!.hidden = !open;
  more.querySelector('.more-btn')!.setAttribute('aria-expanded', String(open));
}

function closeMenus(): void {
  setMore(false);
}

// An old #/player/123 address (a link from before the site had paths, or one still written that way) becomes the path.
function fromHash(): boolean {
  if (!location.hash.startsWith('#/')) return false;
  history.replaceState(history.state, '', `/${location.hash.slice(2)}`);
  return true;
}

/** index.html is written in English; this puts its text, the top bar and the footer, in the visitor's language. */
function translatePage({ t }: Ctx): void {
  // data-t marks an element whose text to translate, data-t-html one whose markup (ours, so trusted) to translate, and
  // data-t-label one whose aria-label to translate.
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.textContent!.trim()); });
  document.querySelectorAll('[data-t-html]').forEach(el => { el.innerHTML = t(el.innerHTML.trim()); });
  document.querySelectorAll('[data-t-label]').forEach(el => el.setAttribute('aria-label', t(el.getAttribute('aria-label')!)));
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('Portugal’s osu!catch community: leaderboards, player profiles, the Dan course, weekly challenges and games.'));

  // The EN / PT switch in the gear's menu: the current language is pressed, and the other reloads the page in it.
  document.querySelectorAll<HTMLElement>('[data-lang]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
    button.addEventListener('click', () => setLang(button.dataset.lang!));
  });
}

/** The top bar: the gear's menu, where the bar ends for what sticks under it, and the skip link. */
function wireNav(): void {
  // The gear's menu is a disclosure, like You's: it opens on a click, and closes on a pick, on Escape, on a click
  // outside it and when focus leaves it.
  const button = more.querySelector<HTMLElement>('.more-btn')!;
  more.addEventListener('click', e => {
    const target = e.target as Element;
    if (target.closest('.more-btn')) setMore(Boolean(more.querySelector<HTMLElement>('.more-menu')!.hidden));
    else if (target.closest('a, .more-signin')) setMore(false);
  });
  more.addEventListener('keydown', e => { if (e.key === 'Escape' && button.getAttribute('aria-expanded') === 'true') { setMore(false); button.focus(); } });
  more.addEventListener('focusout', e => { if (e.relatedTarget && !more.contains(e.relatedTarget as Node)) setMore(false); });
  document.addEventListener('click', e => { if (!more.contains(e.target as Node)) setMore(false); });

  // Where the bar ends, for a place's tab strip to stick under (site.css .tabs-place): the whole bar, or on phones
  // the row of places alone, the brand's row having scrolled away.
  const bar = document.querySelector<HTMLElement>('.topbar')!;
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--bar-stuck', `${bar.offsetHeight + (parseFloat(getComputedStyle(bar).top) || 0)}px`);
    const on = nav.querySelector<HTMLElement>('.active');
    if (on) centre(nav, on);
  }).observe(bar);

  // "Skip to content" focuses the page rather than following #content, which would put a hash in the address.
  document.querySelector('.skip')?.addEventListener('click', e => { e.preventDefault(); root.focus(); });
}

/** Moving between the site's pages: its own links, Back and Forward, and old #/ addresses typed into the bar. */
function wireLinks(): void {
  // Links to the site's own pages open here without a reload (client/ui.ts go()). New tabs, downloads, other sites and
  // the addresses that aren't pages (/auth, /api, /stats) are left to the browser.
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]');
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
  window.addEventListener('routechange', () => {
    const path = location.pathname;
    // A sub-view in another place of the top bar is another page too (places.ts: Goals' tabs and Challenges' are one
    // route): the bar's "Challenges" from Completion opens at the top, like any page.
    const newPage = path !== lastPath && (pageOf(path) !== pageOf(lastPath) || placeOf(path) !== placeOf(lastPath ?? ''));
    const newView = path !== lastPath && !newPage;
    const gliding = newPage && takeOff(lastPath);
    if (newPage && !gliding) window.scrollTo({ top: 0, behavior: 'instant' });
    lastPath = path;
    route({ newPage, newView, gliding });
  });
}

/** meta.json's totals, as the footer counts them. */
interface Totals { totals?: { fruits?: number; players: number } }

/**
 * Every fruit caught, over the plate of the logo, at the footer's start. The totals are in the whole of meta.json, which
 * most pages don't need, so they're read once the footer is nearly in view.
 */
function fruitCount({ tn, fmt }: Ctx): void {
  const el = document.getElementById('caught');
  if (!el) return;
  new IntersectionObserver((entries, watch) => {
    if (!entries.some(e => e.isIntersecting)) return;
    watch.disconnect();
    store.manifest('meta.json').then(m => {
      const { totals } = m as typeof m & Totals;
      if (!totals?.fruits) return;
      el.innerHTML = String(html`<b>${fmt.num(totals.fruits)}</b><svg viewBox="0 0 100 9" preserveAspectRatio="none" aria-hidden="true"><path d="M1 1.5Q50 13 99 1.5" vector-effect="non-scaling-stroke"/></svg>
        <span>${tn(totals.players, 'fruits caught by {n} player', 'fruits caught by {n} players')}</span>`);
      el.hidden = false;
    }).catch(() => {});
  }, { rootMargin: '800px 0px' }).observe(document.querySelector('.footer')!);
}

/** The footer: the Discord invite, when the data was last updated, with the source's address, and the bot's clock. */
function footer(ctx: Ctx): void {
  const { t, fmt } = ctx;
  fruitCount(ctx);
  botClock().then(clock => { document.getElementById('bot-clock')!.textContent = clockLine(ctx, clock); }).catch(() => {});
  if (CONFIG.discordInvite) {
    document.getElementById('footer-links')?.insertAdjacentHTML('afterbegin',
      String(html`<a class="btn btn-small" href="${CONFIG.discordInvite}" target="_blank" rel="noopener">${t('Join the Discord')}</a>`));
  }
  store.generatedAt().then(at => {
    const freshness = document.getElementById('freshness')!;
    freshness.textContent = t('Data updated {ago}.', { ago: fmt.ago(at) });
    freshness.title = fmt.dateTime(at);
    if (CONFIG.repository) freshness.insertAdjacentHTML('afterend', String(html` <a class="dim-link" href="${CONFIG.repository}">${t('Source on GitHub')}</a>.`));
  }).catch(() => {});
}

// The address first: leaving the github.io copy, the sign-in's answer from osu! (#signin?…) and an old #/ address.
moved();
const signedIn = readSignIn();
fromHash();
document.documentElement.lang = htmlLang;

// Hide images marked data-hide-broken (avatars, covers) that fail to load. One capture-phase listener, since error
// doesn't bubble and the CSP in _headers blocks inline onerror handlers.
document.addEventListener('error', e => {
  if (e.target instanceof HTMLImageElement && e.target.hasAttribute('data-hide-broken')) e.target.style.visibility = 'hidden';
}, true);

// Then the strings (pt.js for Portuguese), before anything is drawn, as the old app waited for them.
clientCtx().then(c => {
  ctx = c;
  translatePage(ctx);
  wireNav();
  startTips();
  startPreviews(ctx);
  startGlide();
  wireLinks();
  lastPath = location.pathname;
  startTracking();
  route();
  // Tables are drawn by many pages, some after the fact (paging, filters): label each one as it appears. A page that
  // draws itself again draws its tab strip again too.
  new MutationObserver(() => { enhanceTables(root); settleTabs(); }).observe(root, { childList: true, subtree: true });
  startFun(ctx);
  initSearch(ctx);
  initYou(ctx, signedIn);
  // Signed in, this browser's map links follow the account's, once a visit (client/account.ts).
  followAccountLinks().catch(() => {});
  initConsent(ctx);
  footer(ctx);
});
