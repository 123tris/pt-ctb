// Page addresses. Every view has one, Back always returns to where you were (and how far down), and a link opened in a
// new tab works like any other link.

import { html } from './html.js';
import { trouble, waitingRows } from './parts.js';

const ROUTES = [
  [/^\/$/, () => import('./pages/home.js'), '/'],
  [/^\/maps$/, () => import('./pages/maps.js'), '/maps'],
  [/^\/map\/(\d+)$/, () => import('./pages/map.js'), '/maps'],
  [/^\/challenges$/, () => import('./pages/challenges.js'), '/challenges'],
  [/^\/rankings$/, () => import('./pages/rankings.js'), '/rankings'],
  [/^\/player\/(\d+)$/, () => import('./pages/player.js'), '/rankings'],
  [/^\/activity$/, () => import('./pages/activity.js'), '/activity'],
  [/^\/elsewhere$/, () => import('./pages/elsewhere.js'), ''],
];

let main = null, here = null, turn = 0, told = () => {};

const quiet = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const waiting = () => html`<div class="band wait-band"></div><div class="wrap">${waitingRows(7)}</div>`;

function put(page, url, section, { y, focus }) {
  here?.leave?.();
  main.innerHTML = String(page.html);
  document.title = page.title ? `${page.title} · PT Catch experiment` : 'PT Catch experiment';
  here = { path: url.pathname, ...page.mount?.(main) };
  told(section);
  const target = url.hash && document.getElementById(url.hash.slice(1));
  if (target && !y) target.scrollIntoView(); else scrollTo(0, y);
  if (focus) main.focus({ preventScroll: true });
}

async function show(url, { y = 0, focus = true, popped = false } = {}) {
  // A page that keeps its own state in the address takes Back and Forward itself.
  if (popped && here?.path === url.pathname && here.pop?.(url, y)) return;
  const mine = ++turn, [pattern, load, section] = ROUTES.find(([p]) => p.test(url.pathname)) ?? [null, () => import('./pages/elsewhere.js'), ''];
  const slow = setTimeout(() => {
    if (mine !== turn) return;
    here?.leave?.();
    here = null;
    main.innerHTML = String(waiting());
    scrollTo(0, 0);
  }, main.childElementCount ? 220 : 0);
  try {
    const page = await (await load()).page({ url, params: url.searchParams, id: Number(pattern?.exec(url.pathname)[1]) || null });
    clearTimeout(slow);
    if (mine !== turn) return;
    // From page to page only: a placeholder gives way at once.
    const swap = () => put(page, url, section, { y, focus });
    if (here && document.startViewTransition && !quiet() && document.visibilityState === 'visible') await document.startViewTransition(swap).updateCallbackDone;
    else swap();
  } catch (err) {
    clearTimeout(slow);
    if (mine !== turn) return;
    console.error(err);
    here?.leave?.();
    here = { path: url.pathname };
    main.innerHTML = String(html`<div class="wrap">${trouble('This page')}</div>`);
  }
}

/** Goes to a page of the site. */
export function go(href, { replace = false } = {}) {
  const url = new URL(href, location.href);
  if (!replace) history.replaceState({ ...history.state, y: scrollY }, '');
  history[replace ? 'replaceState' : 'pushState']({ y: 0 }, '', url);
  return show(url);
}
export const reload = () => show(new URL(location.href), { y: scrollY, focus: false });

/** Changes this page's own part of the address without leaving it. Empty values go. */
export function setQuery(values, { push = false } = {}) {
  const url = new URL(location.href);
  for (const [k, v] of Object.entries(values)) if (v === null || v === undefined || v === '') url.searchParams.delete(k); else url.searchParams.set(k, v);
  const next = url.pathname + url.search.replaceAll('%2C', ',') + url.hash;
  history[push ? 'pushState' : 'replaceState']({ ...history.state, y: scrollY }, '', next);
}

export function start(root, onPage) {
  main = root;
  told = onPage;
  history.scrollRestoration = 'manual';
  let timer = 0;
  addEventListener('scroll', () => {
    clearTimeout(timer);
    timer = setTimeout(() => history.replaceState({ ...history.state, y: scrollY }, ''), 160);
  }, { passive: true });
  addEventListener('popstate', e => show(new URL(location.href), { y: e.state?.y ?? 0, popped: true }));
  return show(new URL(location.href), { y: history.state?.y ?? 0, focus: false });
}
