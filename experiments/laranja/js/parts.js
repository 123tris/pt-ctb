// The small pieces every page is made of.

import { html, raw } from './html.js';
import * as fmt from './fmt.js';
import { starRgb, starRgbDay, starRim } from './stars.js';
import { avatar } from './data.js';
import { state } from './state.js';

// ---- Icons: one 20px grid, one line weight -----------------------------------------------------------------------------

const ICONS = {
  search: '<circle cx="8.8" cy="8.8" r="5.3"/><path d="m12.9 12.9 4 4"/>',
  bowl: '<circle cx="10" cy="5.2" r="2.5" fill="currentColor" stroke="none"/><path d="M2.7 10.3h14.6c-.6 4.2-3.5 6.5-7.3 6.5s-6.7-2.3-7.3-6.5Z"/>',
  play: '<path d="M7.2 4.9v10.2l8-5.1Z" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="8" height="8" rx="1.2" fill="currentColor"/>',
  close: '<path d="m5 5 10 10M15 5 5 15"/>',
  left: '<path d="M12 4.5 6.5 10l5.5 5.5"/>',
  right: '<path d="m8 4.5 5.5 5.5L8 15.5"/>',
  down: '<path d="m5 7.5 5 5 5-5"/>',
  out: '<path d="M8 5H4.5v10.5H15V12M11 4.5h4.5V9M15.2 4.8 9 11"/>',
  link: '<path d="M8.4 11.6a3 3 0 0 0 4.3 0l2.5-2.5a3 3 0 0 0-4.3-4.3l-.9.9M11.6 8.4a3 3 0 0 0-4.3 0l-2.5 2.5a3 3 0 0 0 4.3 4.3l.9-.9"/>',
  check: '<path d="m4.5 10.5 4 4 7-8.5"/>',
  plus: '<path d="M10 4v12M4 10h12"/>',
  crown: '<path d="M3.2 6.6 6.7 10 10 4.5l3.3 5.5 3.5-3.4-1.5 9H4.7Z"/>',
  home: '<path d="M3.5 9.2 10 3.7l6.5 5.5v7.3h-4.4v-4.7H7.9v4.7H3.5Z"/>',
  maps: '<circle cx="4.8" cy="6.8" r="1.7" fill="currentColor" stroke="none"/><circle cx="10.4" cy="3.9" r="1.9" fill="currentColor" stroke="none"/><circle cx="15.4" cy="7.4" r="1.5" fill="currentColor" stroke="none"/><path d="M3 11.3h14c-.6 3.7-3.3 5.6-7 5.6s-6.4-1.9-7-5.6Z"/>',
  ranks: '<path d="M4.5 16.5v-4M10 16.5v-12M15.5 16.5V9" stroke-width="3"/>',
  feed: '<path d="M2.8 10.3h3l2.5-5.6 3.6 10.6 2.4-5h2.9"/>',
  up: '<path d="m5 12.5 5-5 5 5"/>',
  day: '<circle cx="10" cy="10" r="3.4"/><path d="M10 2.6v1.6M10 15.8v1.6M2.6 10h1.6M15.8 10h1.6M4.8 4.8l1.1 1.1M14.1 14.1l1.1 1.1M4.8 15.2l1.1-1.1M14.1 5.9l1.1-1.1"/>',
  night: '<path d="M16.4 11.9A6.9 6.9 0 0 1 8.1 3.6a6.9 6.9 0 1 0 8.3 8.3Z"/>',
};
export const icon = (name, size = 20) => raw(`<svg class="i" viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true">${ICONS[name]}</svg>`);

/** An orange on its way into a bowl. */
export const logo = (size = 30) => raw(`<svg class="logo" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true"><path class="logo-leaf" d="M16.2 5.4c.2-2.8 2-4.7 5.3-5-.2 3.1-2 5-5.3 5Z"/><circle class="logo-fruit" cx="16" cy="12" r="7.3"/><path class="logo-bowl" d="M2.5 20.3h27c-1.3 6.2-6.5 9.7-13.5 9.7S3.8 26.5 2.5 20.3Z"/></svg>`);

// ---- Pictures ------------------------------------------------------------------------------------------------------------

const coverUrl = (set, kind) => `https://assets.ppy.sh/beatmaps/${set}/covers/${kind}@2x.jpg`;
/** osu!'s cover art for a set: 'list' is square, 'card' and 'cover' are wide. The largest has the small one behind it, which a list has usually loaded already. */
export const cover = (set, kind = 'list', eager = false) =>
  html`<img class="cover" src="${coverUrl(set, kind)}" alt=""${kind === 'cover' ? html` style="background:var(--lift2) center / cover url(${coverUrl(set, 'list')})"` : ''} ${raw(eager ? 'fetchpriority="high"' : 'loading="lazy"')} decoding="${kind === 'cover' ? 'sync' : 'async'}">`;
export const face = (id, size = 32, eager = false) =>
  html`<img class="face" src="${avatar(id, size > 48 ? 128 : 64)}" width="${size}" height="${size}" alt=""${raw(eager ? '' : ' loading="lazy"')}>`;

// ---- People --------------------------------------------------------------------------------------------------------------

/** A player's name, linked; yours is orange wherever it turns up. */
export const name = (P, id) => html`<a class="name${id === state.me ? ' you' : ''}" href="/player/${id}">${P.name(id)}</a>`;
export const plainName = (P, id) => html`<b class="name${id === state.me ? ' you' : ''}">${P.name(id)}</b>`;

// ---- Maps and plays --------------------------------------------------------------------------------------------------------

/** The fruit a map is in the field, with its star rating. */
export const dot = stars => raw(`<i class="dot" style="--c:rgb(${starRgb(stars).join(' ')});--d:rgb(${starRgbDay(stars).join(' ')});--r:${Math.round(starRim(stars) * 100)}%"></i>`);
export const rating = stars => html`<span class="rating">${dot(stars)}<b>${fmt.stars(stars)}</b><span class="sr"> stars</span></span>`;

const GRADES = { X: 'SS', XH: 'SS', SH: 'S' };
export const grade = g => html`<b class="grade g-${g}">${GRADES[g] ?? g}</b>`;
export const mods = mask => { const m = fmt.mods(mask); return m && html`<span class="mods">${m}</span>`; };
/** "FC", or the misses. */
export const misses = n => (n === 0 ? html`<span class="fc">FC</span>` : fmt.plural(n, 'miss', 'misses'));

export const osuLink = id => `osu://b/${id}`;
export const osuPage = id => `https://osu.ppy.sh/beatmaps/${id}?mode=fruits`;
/** A phone or tablet: the game isn't on it, so a map is kept for later rather than opened. */
export const onPhone = () => matchMedia('(hover: none) and (pointer: coarse)').matches;

// ---- Waiting, and when something goes wrong ----------------------------------------------------------------------------------

export const waitingRows = (n = 6) => html`<ul class="waiting" aria-hidden="true">${Array.from({ length: n }, () => html`<li><i></i><span></span></li>`)}</ul>`;
export const trouble = what => html`<div class="trouble"><p>${what} didn’t load. The connection may have dropped.</p><button class="btn quiet" type="button" data-retry>Try again</button></div>`;
