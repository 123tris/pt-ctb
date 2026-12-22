// Maps: choose one to play. Three ways of looking (what nobody here has cleared, the #1s you could take, everything),
// one way of choosing: the bowl sets the stars, the list says what's in it, and the map you pick opens beside the list,
// so looking at ten maps never means ten trips back.

import { html, raw } from '../html.js';
import * as fmt from '../fmt.js';
import { catalog, goal, person, players, rangeOf, snipesOf } from '../data.js';
import { setRange, state } from '../state.js';
import { byDate, createField } from '../field.js';
import { setQuery } from '../router.js';
import { cover, grade, icon, rating } from '../parts.js';
import { mapView } from '../mapview.js';
import { mapTip, hideTip } from '../tip.js';
import * as audio from '../audio.js';

const stars = (a, b) => a.stars - b.stars || a.id - b.id, day = m => m.day ?? 1e6;
const SORTS = {
  easy: ['Easiest first', stars], short: ['Shortest first', (a, b) => a.len - b.len || stars(a, b)], new: ['Newest first', (a, b) => day(b) - day(a) || stars(a, b)],
  hard: ['Hardest first', (a, b) => stars(b, a)], played: ['Most played', (a, b) => b.plays - a.plays], old: ['Oldest first', (a, b) => day(a) - day(b) || stars(a, b)],
  close: ['Closest first', (a, b) => a.gap - b.gap || stars(a, b)], mine: ['Your latest scores', (a, b) => b.time - a.time], few: ['Fewest players here', (a, b) => a.players - b.players || stars(a, b)],
};
const LENSES = {
  left: { label: 'Nobody’s cleared', sorts: ['easy', 'short', 'new', 'old', 'played', 'hard'] },
  snipes: { label: 'Take a #1', sorts: ['close', 'easy', 'short', 'mine', 'hard'] },
  all: { label: 'All ranked', sorts: ['easy', 'short', 'new', 'few', 'hard'] },
};
const ROW = 66;
const narrow = () => matchMedia('(max-width: 1000px)').matches;
const readRange = text => { const m = /^(\d+(?:\.\d)?)-(\d+(?:\.\d)?)$/.exec(text ?? ''); return m ? [Number(m[1]), Number(m[2])] : null; };
const same = (a, b) => (a && b ? a[0] === b[0] && a[1] === b[1] : a === b);
const between = r => `${r[0].toFixed(1)} to ${r[1].toFixed(1)}★`;

/** How far behind the #1, as depth: a #1 nearly yours has nearly landed. */
const byGap = () => {
  const of = gap => 1 - Math.pow(Math.min(1, gap / 0.6), 0.42);
  return { of: p => of(p.gap), marks: [0.5, 0.2, 0.05, 0.01, 0.001].map(g => ({ label: innerWidth < 700 ? `−${g * 100}%` : `${g * 100}% behind`, from: of(g) })) };
};

const behind = m => (m.cat === 'u' ? `${fmt.num(m.by, m.by < 10 ? 1 : 0)} pp` : fmt.num(m.by));

const ends = {
  left: m => html`<span class="row-n n2">${fmt.length(m.len)}</span><span class="row-n opt">${fmt.rankedOn(m.day)}</span>`,
  snipes: (m, { P }) => html`<span class="row-n row-hd opt">${m.hd ? 'HD would take it' : ''}</span><span class="row-n both"><b>−${behind(m)}</b><small>${P.name(m.holder)}</small></span>`,
  all: (m, { mine }) => {
    const play = mine?.all.get(m.id);
    return html`<span class="row-n opt">${fmt.length(m.len)}</span><span class="row-n n2">${!m.cleared ? html`<b>Not cleared</b>` : play ? html`${grade(play.grade)} ${fmt.acc(play.acc)}` : fmt.plural(m.players, 'player')}</span>`;
  },
};
const row = (m, lens, ctx) => html`<li><a class="row" href="/map/${m.id}" data-id="${m.id}">${cover(m.set)}
  <span class="row-t"><b>${m.title}</b><small>${lens === 'snipes' ? html`<span class="ph">${rating(m.stars)}</span>` : ''}${m.artist} · ${m.ver}</small></span>
  <span class="row-n ${lens === 'snipes' ? 'opt' : 'n1'}">${rating(m.stars)}</span>${ends[lens](m, ctx)}</a></li>`;

export async function page({ params }) {
  const lens = LENSES[params.get('lens')] ? params.get('lens') : 'left', at = LENSES[lens];
  const [g, P] = await Promise.all([goal(), players()]);
  const mine = state.me ? await person(state.me).catch(() => null) : null;
  const yours = state.me ? await rangeOf(state.me).catch(() => null) : null;
  const items = lens === 'left' ? g.left : lens === 'all' ? await catalog() : mine ? await snipesOf(state.me) : [];
  const ctx = { P, mine }, yearOf = byDate(items).year;

  // What's chosen. The address says it all; without stars in it, the ones picked last, or yours. A #1 is worth taking at
  // any difficulty, so that lens starts with every star.
  let range = params.get('stars') === 'all' ? null : readRange(params.get('stars')) ?? (lens === 'snipes' ? null : state.range === undefined ? yours : state.range);
  let year = Number(params.get('year')) || null, sort = at.sorts.includes(params.get('sort')) ? params.get('sort') : at.sorts[0], text = params.get('q') ?? '', hd = lens === 'snipes' && params.get('hd') === '1';
  let selected = Number(params.get('map')) || null, chosen = Boolean(selected);

  // A map picked from outside the bowl brings the bowl to it.
  const wanted = selected && items.find(m => m.id === selected);
  if (wanted && range && (wanted.stars < range[0] || wanted.stars > range[1])) range = [Math.max(0, Math.floor(wanted.stars * 10 - 3) / 10), Math.ceil(wanted.stars * 10 + 3) / 10];

  const hay = new Map();
  const words = m => { if (!hay.has(m.id)) hay.set(m.id, `${m.title} ${m.artist} ${m.ver} ${m.mapper ?? ''}`.toLowerCase()); return hay.get(m.id); };
  const choose = () => {
    const q = text.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(m => (!range || (m.stars >= range[0] - 1e-6 && m.stars <= range[1] + 1e-6)) && (!year || yearOf(m) === year) && (!hd || m.hd) && (!q.length || q.every(w => words(m).includes(w)))).sort(SORTS[sort][1]);
  };
  let list = choose();
  const withHd = lens === 'snipes' ? items.filter(m => m.hd).length : 0;

  // On a phone the bowl right above already says which stars.
  const title = () => html`${fmt.plural(list.length, lens === 'snipes' ? '#1' : 'map')}<span class="wide">${range ? `, ${between(range)}` : ''}${year ? `, from ${year}` : ''}</span>`;
  // Without a player there are no #1s to be close to: only the way in, not a chart and controls with nothing in them.
  const lost = lens === 'snipes' && !state.me;
  const nothing = () => {
    if (lost) return html`<div class="list-none"><p><b>Whose #1s?</b></p><p>Signed in, this lists every map where you have a score but not the #1, nearest first.</p><button class="btn main" type="button" popovertarget="you-menu">Sign in</button></div>`;
    const cleared = lens === 'left' && !text && !year;
    return html`<div class="list-none"><p><b>${cleared ? `Nothing left between ${between(range)}` : 'No map fits all of that'}</b></p>
      <p>${cleared ? 'Portugal has cleared every ranked map there.' : 'Loosen one of the choices to see more.'}</p>
      <button class="btn quiet" type="button" data-loosen>${text ? 'Clear the search' : year ? 'Any year' : 'Show every star'}</button></div>`;
  };

  return {
    title: 'Maps',
    html: html`<h1 class="sr">Maps</h1>
      <div class="band"><nav class="wrap lenses" aria-label="Which maps">
        ${Object.entries(LENSES).map(([k, l]) => html`<a href="/maps?lens=${k}"${k === lens ? raw(' aria-current="page"') : ''}>${l.label}${k === 'left' ? html`<small>${fmt.num(g.left.length)}</small>` : k === 'all' ? html`<small>${fmt.num(g.total)}</small>` : html`<small data-snipes>${k === lens && items.length ? fmt.num(items.length) : ''}</small>`}</a>`)}</nav></div>
      <div class="finder-band"${lost ? raw(' hidden') : ''}><div class="finder-field"></div></div>
      <div class="wrap finder${lost ? ' finder-lost' : ''}">
        <section aria-label="Maps">
          <header class="list-head"><h2 aria-live="polite">${title()}</h2>
            <button class="more" type="button" data-all hidden>All stars</button><button class="more" type="button" data-yours hidden>Your range</button><button class="more" type="button" data-pick>Pick one for me</button>
            <label class="filter">${icon('search', 18)}<input type="search" placeholder="Search these" value="${text}" aria-label="Search in this list" autocomplete="off" spellcheck="false"></label>
            <select aria-label="Order">${at.sorts.map(k => html`<option value="${k}"${k === sort ? raw(' selected') : ''}>${SORTS[k][0]}</option>`)}</select></header>
          ${withHd ? html`<p class="hint"><button class="btn quiet small" type="button" data-hd aria-pressed="${String(hd)}">${icon('check', 18)}Only the ${fmt.num(withHd)} HD would take</button><span>Your score there is good enough. The same play with Hidden on beats the #1.</span></p>` : ''}
          <ul class="rows rows-${lens}"></ul><p class="list-end" hidden></p>
        </section>
        <aside class="inspect" aria-label="The map picked"></aside>
      </div>`,
    mount(root) {
      const $ = sel => root.querySelector(sel), rows = $('.rows'), end = $('.list-end'), inspect = $('.inspect'), h = $('.list-head h2');
      const sheet = document.querySelector('.sheet');
      let shown = 0, turn = 0, wait = 0, pushed = false;

      // ---- The list ----------------------------------------------------------------------------------------------------

      function more(to) {
        const next = Math.min(list.length, to);
        if (next > shown) rows.insertAdjacentHTML('beforeend', list.slice(shown, next).map(m => row(m, lens, ctx)).join(''));
        shown = next;
        end.hidden = shown < list.length || !list.length || list.length < 8;
        end.textContent = 'That’s all of them.';
      }
      function fill(least = 40) {
        shown = 0;
        rows.innerHTML = list.length ? '' : `<li>${nothing()}</li>`;
        rows.classList.toggle('only-hd', hd);
        more(Math.max(least, 40));
        mark();
        h.innerHTML = String(title());
        $('[data-all]').hidden = !range;
        $('[data-yours]').hidden = !yours || same(range, yours);
      }
      const mark = () => {
        for (const a of rows.querySelectorAll('[aria-current]')) a.removeAttribute('aria-current');
        rows.querySelector(`[data-id="${selected}"]`)?.setAttribute('aria-current', 'true');
      };
      const refresh = () => { wait = 0; list = choose(); fill(); };
      const soon = () => { wait ||= requestAnimationFrame(refresh); };
      const address = () => setQuery({ lens: lens === 'left' ? null : lens, stars: range ? `${range[0]}-${range[1]}` : 'all', year, sort: sort === at.sorts[0] ? null : sort, hd: hd ? '1' : null, q: text, map: chosen ? selected : null });

      const grow = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && shown < list.length) more(shown + 60); }, { rootMargin: '900px' });
      const foot = document.createElement('div');
      rows.after(foot);
      grow.observe(foot);

      // ---- The map picked -------------------------------------------------------------------------------------------------

      async function draw(id, host) {
        const mineTurn = ++turn;
        host.classList.add('busy');
        const view = await mapView(id).catch(() => null);
        if (mineTurn !== turn) return;
        if (view?.map) audio.follow(view.map.set);
        host.classList.remove('busy');
        host.innerHTML = view ? `${view.html}${host === inspect ? '<p class="keys"><span><kbd>↑</kbd><kbd>↓</kbd>next map</span><span><kbd>O</kbd>open</span><span><kbd>S</kbd>keep</span><span><kbd>Space</kbd>listen</span></p>' : ''}` : '<div class="trouble" style="padding:32px 20px"><p>That map didn’t load.</p></div>';
        host.scrollTop = 0;
      }
      /** Picks a map: marks it in the list and the field, and opens it beside them. */
      function select(id, { by = true, scroll = false } = {}) {
        if (!id) { selected = null; chosen = false; inspect.innerHTML = ''; field.setActive(null); return; }
        if (id !== selected || !inspect.childElementCount) draw(id, inspect);
        selected = id;
        chosen = by || chosen;
        field.setActive(id);
        const i = list.findIndex(m => m.id === id);
        if (i >= shown) more(i + 20);
        mark();
        if (scroll && i >= 0) rows.children[i]?.firstElementChild.scrollIntoView({ block: 'nearest' });
        if (by) address();
      }
      /** The first map, unless the one picked is still in the list. */
      const settle = () => { if (!narrow() && !list.some(m => m.id === selected)) { chosen = false; select(list[0]?.id ?? null, { by: false }); } };

      // ---- On a phone, the same map as a sheet: Back closes it, and the list is where it was --------------------------------

      async function openSheet(id, { push = true } = {}) {
        selected = id;
        chosen = true;
        field.setActive(id);
        mark();
        if (push) { setQuery({ map: id }, { push: true }); pushed = true; } else setQuery({ map: id });
        const i = list.findIndex(m => m.id === id);
        if (!sheet.open) { sheet.innerHTML = `<button class="round sheet-x" type="button" aria-label="Back to the list">${icon('close')}</button><div class="sheet-body"></div><div class="sheet-nav"></div>`; sheet.showModal(); }
        sheet.querySelector('.sheet-nav').innerHTML = String(html`<button type="button" data-step="-1"${i <= 0 ? raw(' disabled') : ''}>${icon('left')}Previous</button><span>${i < 0 ? '' : `${fmt.num(i + 1)} of ${fmt.num(list.length)}`}</span><button type="button" data-step="1"${i < 0 || i >= list.length - 1 ? raw(' disabled') : ''}>Next${icon('right')}</button>`);
        await draw(id, sheet.querySelector('.sheet-body'));
      }
      const shutSheet = () => { audio.stop(); sheet.close(); sheet.innerHTML = ''; selected = null; chosen = false; field.setActive(null); mark(); };
      const backOut = () => { if (pushed) { pushed = false; history.back(); } else { shutSheet(); setQuery({ map: null }); } };
      const onSheet = e => {
        const step = e.target.closest('[data-step]'), sib = e.target.closest('a[data-map]');
        if (step) { const i = list.findIndex(m => m.id === selected) + Number(step.dataset.step); if (list[i]) openSheet(list[i].id, { push: false }); }
        else if (sib) { e.preventDefault(); e.stopPropagation(); openSheet(Number(sib.dataset.map), { push: false }); }
        else if (e.target.closest('.sheet-x')) backOut();
      };
      const onCancel = e => { e.preventDefault(); backOut(); };
      sheet.addEventListener('click', onSheet);
      sheet.addEventListener('cancel', onCancel);

      const pick = id => (narrow() ? openSheet(id) : select(id, { scroll: true }));

      // ---- The field ----------------------------------------------------------------------------------------------------------

      const phone = innerWidth < 700;
      const points = () => (lens === 'all' ? items.map(m => ({ ...m, quiet: m.cleared, note: m.cleared ? '' : 'Not cleared' })) : lens === 'snipes' ? items.map(m => ({ ...m, note: `${behind(m)} behind ${P.name(m.holder)}` })) : items);
      const field = createField($('.finder-field'), {
        points: points().filter(m => !hd || m.hd),
        range, year, active: selected, dense: lens === 'all', depth: lens === 'snipes' ? byGap() : null, marksLabel: lens === 'snipes' ? 'How far behind' : 'Year ranked',
        scale: lens === 'snipes' ? 0.75 : 1, knee: phone && lens === 'left' ? { at: 4.8, share: 0.12 } : null,
        label: (r, n) => (r ? `${between(r)}, ${fmt.num(n)}` : `All stars, ${fmt.num(n)}`),
        onRange(r, settled) {
          range = r;
          if (lens !== 'snipes') setRange(r);
          soon();
          if (settled) requestAnimationFrame(() => { if (wait) { cancelAnimationFrame(wait); refresh(); } settle(); address(); });
        },
        onPick(p) { hideTip(); pick(p.id); }, onHover: mapTip,
        onYear(y) { year = y; refresh(); settle(); address(); },
      });

      // ---- Everything else that can be pressed ------------------------------------------------------------------------------------

      const setStars = r => { range = r; field.setRange(r); if (lens !== 'snipes') setRange(r); refresh(); settle(); address(); };
      root.addEventListener('click', e => {
        const a = e.target.closest('.rows a[data-id], .inspect a[data-map]');
        if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.button) { e.preventDefault(); e.stopPropagation(); return pick(Number(a.dataset.id ?? a.dataset.map)); }
        if (e.target.closest('[data-all]')) setStars(null);
        else if (e.target.closest('[data-yours]')) setStars(yours);
        else if (e.target.closest('[data-hd]')) { hd = !hd; e.target.closest('[data-hd]').setAttribute('aria-pressed', String(hd)); field.setPoints(points().filter(m => !hd || m.hd)); refresh(); settle(); address(); }
        else if (e.target.closest('[data-loosen]')) {
          if (text) { text = ''; $('.filter input').value = ''; refresh(); settle(); address(); }
          else if (year) { year = null; field.setYear(null); refresh(); settle(); address(); }
          else setStars(null);
        }
      });
      $('.list-head select').addEventListener('change', e => { sort = e.target.value; refresh(); chosen = false; selected = null; settle(); address(); });
      let typing = 0;
      $('.filter input').addEventListener('input', e => { text = e.target.value; clearTimeout(typing); typing = setTimeout(() => { refresh(); settle(); address(); }, 120); });

      const pickOne = e => {
        e.preventDefault();
        const from = list.length ? list : items, m = from[Math.floor(Math.random() * from.length)];
        if (!m) return;
        field.drop(m.id);
        pick(m.id);
      };
      const keys = e => {
        if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || e.target.closest?.('input, select, textarea, [role=slider]')) return;
        const step = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[e.key];
        if (step && !narrow()) {
          e.preventDefault();
          const i = Math.max(0, Math.min(list.length - 1, list.findIndex(m => m.id === selected) + step));
          if (list[i]) { select(list[i].id, { scroll: true }); rows.children[i]?.firstElementChild.focus({ preventScroll: true }); }
        } else if (e.key === 'o') inspect.querySelector('[data-open]')?.click();
        else if (e.key === 's') inspect.querySelector('[data-keep]')?.click();
        else if (e.key === ' ' && !e.target.closest?.('button, summary, [data-play]')) { e.preventDefault(); inspect.querySelector('[data-play]')?.click(); }
      };
      document.addEventListener('keydown', keys);
      document.addEventListener('pick-one', pickOne);

      fill(Math.max(list.findIndex(m => m.id === selected) + 20, Math.ceil((history.state?.y ?? 0) / ROW) + 20));
      if (narrow()) { if (selected) openSheet(selected, { push: false }); }
      else if (selected) { draw(selected, inspect); if (!history.state?.y) rows.querySelector(`[data-id="${selected}"]`)?.scrollIntoView({ block: 'nearest' }); }
      else settle();

      // How many #1s are within reach is worth knowing before opening that list, but not worth waiting for.
      if (lens !== 'snipes' && state.me) snipesOf(state.me).then(s => { const el = $('[data-snipes]'); if (el) el.textContent = fmt.num(s.length); }, () => {});

      return {
        // Back and Forward while on this page: only a sheet opening or closing is handled here, anything else is drawn anew.
        pop(url) {
          const now = new URLSearchParams(url.search), id = Number(now.get('map')) || null;
          if (sheet.open && !id) { pushed = false; shutSheet(); return true; }
          if (narrow() && id && !sheet.open && list.some(m => m.id === id)) { openSheet(id, { push: false }); return true; }
          return false;
        },
        leave() {
          hideTip();
          if (sheet.open) { sheet.close(); sheet.innerHTML = ''; }
          sheet.removeEventListener('click', onSheet);
          sheet.removeEventListener('cancel', onCancel);
          document.removeEventListener('keydown', keys);
          document.removeEventListener('pick-one', pickOne);
          grow.disconnect();
          field.destroy();
        },
      };
    },
  };
}
