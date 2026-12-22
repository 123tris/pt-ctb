// Quick search, from anywhere: / or Ctrl+K. Players, maps, pages and the few actions worth a shortcut, in one list.

import { html } from './html.js';
import * as fmt from './fmt.js';
import { players, searchIndex } from './data.js';
import { state } from './state.js';
import { cover, dot, face, icon } from './parts.js';

const PAGES = [
  ['Maps nobody here has cleared', '/maps?lens=left', 'goal completion uncleared left', 'maps'], ['#1s within reach', '/maps?lens=snipes', 'snipe targets take', 'maps'],
  ['All ranked maps', '/maps?lens=all&stars=all', 'search every', 'maps'], ['Ranked leaderboard', '/rankings', 'pp players ranking', 'ranks'],
  ['Converts leaderboard', '/rankings?board=c', 'pp players ranking', 'ranks'], ['Loved leaderboard', '/rankings?board=u', 'pp players ranking', 'ranks'],
  ['This week’s map', '/challenges', 'challenge weekly motw', 'crown'], ['King of the hill', '/challenges#hill', 'crowns', 'crown'],
  ['Duels', '/challenges#duels', 'versus', 'crown'], ['Dan course', '/challenges#dan', 'stages', 'crown'], ['Activity', '/activity', 'feed snipes news', 'feed'],
].map(([label, href, words, icon]) => ({ label, href, icon, hay: `${label} ${words}`.toLowerCase() }));

/** Where `q` sits in `text`: 0 at the start, 1 at the start of a word, 2 anywhere else, 9 nowhere. */
const tier = (text, q) => { const at = text.indexOf(q); return at < 0 ? 9 : at === 0 ? 0 : /[\s_\-[\].(]/.test(text[at - 1]) ? 1 : 2; };
const idIn = text => /^(\d{3,10})$/.exec(text)?.[1] ?? /beatmaps\/(\d+)/.exec(text)?.[1] ?? /#(?:osu|taiko|fruits|mania)\/(\d+)/.exec(text)?.[1] ?? /\/b\/(\d+)/.exec(text)?.[1] ?? null;

export function createPalette(dialog, { go, actions }) {
  let items = [], at = 0, turn = 0;
  dialog.innerHTML = String(html`<form method="dialog" class="pal">
    <label class="pal-in">${icon('search', 22)}<input type="text" placeholder="A map, a player, a page" autocomplete="off" spellcheck="false" enterkeyhint="go"
      role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" aria-label="Find a map, a player or a page"><button class="round" type="button" data-close aria-label="Close">${icon('close')}</button></label>
    <div class="pal-list" id="pal-list" role="listbox" aria-label="Results"></div>
    <p class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span>Paste an osu! map link to jump to it</span></p></form>`);
  const input = dialog.querySelector('input'), list = dialog.querySelector('.pal-list');

  const row = (it, i) => html`<a class="pal-row" id="pal-${i}" role="option" aria-selected="${String(i === at)}" href="${it.href ?? '#'}" data-i="${i}" tabindex="-1">${it.html}</a>`;
  const page = p => ({ href: p.href, run: p.run, html: html`<span class="pal-ic">${icon(p.icon)}</span><b>${p.label}</b>` });
  const person = p => ({ href: `/player/${p.id}`, html: html`${face(p.id, 32)}<b class="${p.id === state.me ? 'you' : ''}">${p.name}</b><small>${p.rank.r ? `#${p.rank.r} Ranked, ${fmt.pp(p.pp)} pp` : ''}</small>` });
  const map = m => ({ href: `/map/${m.id}`, html: html`${cover(m.set)}<span class="pal-t"><b>${m.title}</b><small>${m.artist} · ${m.ver}</small></span><span class="pal-s">${dot(m.stars)}${fmt.stars(m.stars)}</span>` });

  async function find() {
    const mine = ++turn, text = input.value.trim(), q = text.toLowerCase();
    const groups = [];
    if (!q) {
      const P = await players();
      groups.push(['Do', actions().map(page)], ['Go to', PAGES.slice(0, 4).map(page)]);
      if (state.me) groups.unshift(['You', [person(P.byId.get(state.me))]]);
    } else {
      const id = idIn(text), P = await players();
      if (id) groups.push(['Map', [{ href: `/map/${id}`, html: html`<span class="pal-ic">${icon('maps')}</span><b>Map ${id}</b><small>by its osu! number</small>` }]]);
      const people = P.list.map(p => [tier(p.name.toLowerCase(), q), p]).filter(([t]) => t < 9).sort((a, b) => a[0] - b[0] || (a[1].rank.r ?? 999) - (b[1].rank.r ?? 999)).slice(0, 5).map(([, p]) => p);
      const words = q.split(/\s+/);
      const pages = [...actions(), ...PAGES].filter(p => words.every(w => tier(p.hay, w) < 2)).slice(0, 3);
      if (people.length) groups.push(['Players', people.map(person)]);
      if (pages.length) groups.push(['Pages', pages.map(page)]);
      if (mine === turn) paint([...groups, ['Maps', null]]);
      const rows = q.length > 1 ? await searchIndex().catch(() => []) : [];
      if (mine !== turn) return;
      const maps = rows.filter(r => words.every(w => r.hay.includes(w)))
        .map(r => [Math.min(tier(r.title.toLowerCase(), q), tier(r.hay, q) < 9 ? 3 : 4), r]).sort((a, b) => a[0] - b[0] || b[1].players - a[1].players || b[1].stars - a[1].stars).slice(0, 8).map(([, r]) => r);
      if (maps.length) groups.push(['Maps', maps.map(map)]);
    }
    if (mine === turn) paint(groups, q);
  }

  function paint(groups, q) {
    items = groups.flatMap(([, its]) => its ?? []);
    at = Math.min(at, Math.max(0, items.length - 1));
    let i = 0;
    list.innerHTML = String(items.length || groups.some(([, its]) => its === null)
      ? html`${groups.map(([label, its]) => html`<div role="group" aria-label="${label}"><h3>${label}</h3>${its ? its.map(it => row(it, i++)) : html`<p class="pal-wait">Looking through the maps…</p>`}</div>`)}`
      : html`<p class="pal-none">Nothing called “${q}”. Maps nobody here has played can still be opened by their osu! link.</p>`);
    mark();
  }
  function mark() {
    for (const el of list.querySelectorAll('[role=option]')) el.setAttribute('aria-selected', String(Number(el.dataset.i) === at));
    input.setAttribute('aria-activedescendant', items.length ? `pal-${at}` : '');
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }
  function choose(i) {
    const it = items[i];
    if (!it) return;
    dialog.close();
    if (it.run) it.run(); else go(it.href);
  }

  input.addEventListener('input', () => { at = 0; find(); });
  dialog.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % (items.length || 1); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(at); }
  });
  list.addEventListener('pointermove', e => { const i = e.target.closest('[data-i]')?.dataset.i; if (i !== undefined && Number(i) !== at) { at = Number(i); mark(); } });
  list.addEventListener('click', e => {
    const el = e.target.closest('[data-i]');
    if (!el || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    choose(Number(el.dataset.i));
  });

  return {
    open(text = '') {
      if (dialog.open) return;
      input.value = text;
      at = 0;
      dialog.showModal();
      input.focus();
      find();
      searchIndex().catch(() => {});
    },
  };
}
