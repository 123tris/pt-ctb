// Rankings. A list says who's ahead; it doesn't say by how much, or who's moving. So first everyone on one line: across
// is pp, and up is what they've gained in the last 30 days. Whoever isn't playing rests on the ground.

import { html, raw } from '../html.js';
import * as fmt from '../fmt.js';
import { CATS, CAT, PP, gains, load, players } from '../data.js';
import { state } from '../state.js';
import { go } from '../router.js';
import { dot, face, icon, name } from '../parts.js';

const DAYS = 30, HIGH = 250;

/** Who stands where: faces for the top of the board, the biggest climbers and you; everyone else a speck. */
function strip(rows, width) {
  const max = Math.max(...rows.map(r => r.pp)), rise = Math.max(60, ...rows.map(r => r.gain)), left = 26, right = 46;
  const X = pp => left + (pp / max) * (width - left - right), Y = gain => (gain > 1 ? 14 + Math.sqrt(gain / rise) * (HIGH - 92) : 0);
  const placed = [], climbers = new Set([...rows].sort((a, b) => b.gain - a.gain).slice(0, 14).filter(r => r.gain > 1));
  const sure = r => r.place <= 12 || r.p.id === state.me;
  for (const r of rows.filter(r => sure(r) || climbers.has(r)).sort((a, b) => sure(b) - sure(a) || b.gain - a.gain)) {
    const size = r.p.id === state.me ? 50 : r.place <= 10 ? 44 : 34, x = X(r.pp), from = Y(r.gain) + size / 2 + 2;
    let y = from;
    // Two on the same spot: one steps up a little until both faces show. Any further would say it gained more than it
    // did, so there it's a speck at its own height instead.
    while (placed.some(o => Math.hypot(o.x - x, o.y - y) < (o.size + size) / 2 - 4) && y < HIGH - size / 2 - 22) y += 3;
    if (sure(r) || y - from < 30) placed.push({ r, x, y, size });
  }
  const tags = [];
  for (const o of [...placed].sort((a, b) => (b.r.p.id === state.me) - (a.r.p.id === state.me) || a.r.place - b.r.place)) {
    const w = o.r.p.name.length * 7.4 + 4, half = o.size / 2, hits = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
    // Above, else to one side; with no room for either, the name waits for the pointer.
    const spots = [['', o.x - w / 2, o.y + half + 3], [' at-l', o.x - half - 8 - w, o.y - 9], [' at-r', o.x + half + 8, o.y - 9]].map(([at, x0, y0]) => ({ at, x0, x1: x0 + w, y0, y1: y0 + 18 }));
    const free = spots.find(b => b.x1 < width && b.x0 > 0 && b.y1 < HIGH + 4 && !tags.some(t => hits(t, b)) && !placed.some(q => q !== o && hits({ x0: q.x - q.size / 2, x1: q.x + q.size / 2, y0: q.y - q.size / 2, y1: q.y + q.size / 2 }, b)));
    o.at = free?.at ?? ' hush';
    if (free) tags.push(free);
  }
  const on = new Set(placed.map(o => o.r.p.id)), step = max > 9000 ? 2500 : max > 4000 ? 1000 : 500;
  return {
    people: html`${rows.filter(r => !on.has(r.p.id)).map(r => html`<a class="speck${r.gain > 1 ? ' air' : ''}" href="/player/${r.p.id}" style="left:${X(r.pp).toFixed(1)}px;bottom:${(Y(r.gain) + 5).toFixed(1)}px" tabindex="-1" aria-hidden="true" title="${r.p.name}, ${fmt.pp(r.pp)} pp"></a>`)}
      ${placed.map(o => html`${o.r.gain > 1 ? html`<i class="stem" style="left:${o.x.toFixed(1)}px;height:${Math.max(0, o.y - o.size / 2).toFixed(1)}px"></i>` : ''}<a class="${o.r.p.id === state.me ? 'you-ring' : ''}${o.at}" href="/player/${o.r.p.id}" style="left:${o.x.toFixed(1)}px;bottom:${o.y.toFixed(1)}px"
        aria-label="${o.r.p.name}, #${o.r.place} with ${fmt.pp(o.r.pp)} pp${o.r.gain > 1 ? `, up ${fmt.pp(o.r.gain)} in ${DAYS} days` : ''}">${face(o.r.p.id, o.size, true)}<span class="tag">${o.r.p.id === state.me ? html`<b class="you">${o.r.p.name}</b>` : o.r.p.name}${o.at === ' hush' ? html` ${fmt.pp(o.r.pp)}` : ''}</span></a>`)}`,
    ticks: Array.from({ length: Math.floor(max / step) }, (_, i) => (i + 1) * step).map(v => html`<span style="left:${X(v).toFixed(1)}px">${fmt.num(v)}${v + step > max ? ' pp' : ''}</span>`),
  };
}

const COLS = [['pp', 'pp', r => r.pp], ['gain', `${DAYS} days`, r => r.gain], ['acc', 'Accuracy', r => r.p.acc ?? 0], ['firsts', '#1s', r => r.firsts], ['maps', 'Maps played', r => r.maps]];

const line = (r, next, P, sorted) => html`<tr class="${r.p.id === state.me ? 'mine' : ''}"><td class="place">${r.place}</td>
  <td><span class="p-who">${face(r.p.id, 36)}<span class="p-n">${name(P, r.p.id)}${next && sorted ? html`<small class="ph">${fmt.num(Math.max(1, next.pp - r.pp))} to pass ${next.p.name}</small>` : ''}</span></span></td><td class="p-pp">${fmt.pp(r.pp)}${r.gain > 0.5 ? html`<small class="ph up">+${fmt.pp(r.gain)}</small>` : ''}</td>
  <td>${next && sorted ? html`${fmt.num(Math.max(1, next.pp - r.pp))} to pass ${next.p.name}` : ''}</td>
  <td>${r.gain > 0.5 ? html`<span class="up">+${fmt.pp(r.gain)}</span>` : ''}</td><td>${r.p.acc ? fmt.acc(r.p.acc) : ''}</td><td>${fmt.num(r.firsts)}</td><td>${fmt.num(r.maps)}</td></tr>`;

function kings(list, P) {
  return html`<section class="wrap chal" aria-labelledby="kings-h"><header class="head"><h2 id="kings-h">Star kings</h2><p>Whoever has cleared the most ranked maps at each star rating.</p></header>
    <ol class="kings">${list.filter(k => k.count).map(k => { const you = k.board.find(b => b[0] === state.me); return html`<li><span class="k-star">${dot(k.stars + 0.5)}<b>${k.stars}★</b></span>${face(k.players[0], 52)}${name(P, k.players[0])}<span class="k-n">${fmt.plural(k.count, 'map')}</span>${you && k.players[0] !== state.me ? html`<small class="you">You: ${you[1]}</small>` : ''}</li>`; })}</ol></section>`;
}

export async function page({ params }) {
  const cat = CATS.includes(params.get('board')) ? params.get('board') : 'r';
  const [P, G, rec] = await Promise.all([players(), gains(), load('records.json').catch(() => null)]);
  const rows = P.board[cat].map(p => ({ p, place: p.rank[cat], pp: p[PP[cat]], gain: Math.max(0, G.over(p.id, DAYS)?.[cat] ?? 0), firsts: p.firsts[cat], maps: p.count[cat] }));
  const moving = rows.filter(r => r.gain > 1).length;
  return {
    title: `${CAT[cat]} leaderboard`,
    html: html`<h1 class="sr">Rankings</h1>
      <div class="band"><div class="wrap ranks-top"><nav class="lenses" aria-label="Board">${CATS.map(c => html`<a href="/rankings${c === 'r' ? '' : `?board=${c}`}"${c === cat ? raw(' aria-current="page"') : ''}>${CAT[c]}<small>${fmt.num(P.board[c].length)}</small></a>`)}</nav>
          <p class="strip-note">Across is pp, up is pp gained in ${DAYS} days. ${moving} of ${rows.length} are climbing.</p></div>
        <div class="wrap"><div class="strip-wrap"><div class="strip"></div><div class="strip-axis"></div></div></div></div>
      <div class="wrap ranks-wrap"><table class="ranks"><thead><tr><th scope="col">#</th><th scope="col">Player</th>
        ${COLS.map(([k, label], i) => html`<th scope="col" data-col="${k}"${k === 'pp' ? raw(' aria-sort="descending"') : ''}><button type="button">${label}</button></th>${i === 0 ? raw('<th scope="col">Next up</th>') : ''}`)}</tr></thead><tbody></tbody></table>
        <button class="btn quiet" type="button" data-rest>Show all ${rows.length}</button></div>
      ${rec?.kings && cat !== 'u' ? kings(rec.kings[cat === 'c' ? 'converts' : 'catch'], P) : ''}`,
    mount(root) {
      const $ = sel => root.querySelector(sel), wrap = $('.strip-wrap'), body = $('tbody'), rest = $('[data-rest]');
      let by = 'pp', all = false;
      const drawStrip = () => {
        // With too little room it's wider than the screen and scrolls, rather than piling everyone up.
        const width = wrap.clientWidth < 860 ? 1180 : wrap.clientWidth, s = strip([...rows], width), line = $('.strip'), axis = $('.strip-axis');
        line.style.width = axis.style.width = `${width}px`;
        line.innerHTML = String(s.people);
        axis.innerHTML = String(html`${s.ticks}`);
      };
      const drawTable = () => {
        const of = COLS.find(c => c[0] === by)[2], sorted = [...rows].sort((a, b) => of(b) - of(a) || a.place - b.place), top = all ? sorted : sorted.slice(0, 50), me = sorted.find(r => r.p.id === state.me);
        const shown = !all && me && !top.includes(me) ? [...top, me] : top;
        body.innerHTML = shown.map(r => line(r, rows[r.place - 2], P, by === 'pp')).join('');
        rest.hidden = all || rows.length <= 50;
        for (const th of root.querySelectorAll('[data-col]')) if (th.dataset.col === by) th.setAttribute('aria-sort', 'descending'); else th.removeAttribute('aria-sort');
      };
      drawStrip();
      drawTable();
      // On a phone the line is wider than the screen: start where you are.
      const you = $('.you-ring');
      if (you && wrap.scrollWidth > wrap.clientWidth) wrap.scrollLeft = you.offsetLeft - wrap.clientWidth / 2;
      root.addEventListener('click', e => {
        const th = e.target.closest('[data-col]');
        if (th) { by = th.dataset.col; drawTable(); return; }
        if (e.target.closest('[data-rest]')) { all = true; drawTable(); return; }
        const tr = e.target.closest('tbody tr');
        if (tr && !e.target.closest('a')) go(tr.querySelector('a').href);
      });
      const size = new ResizeObserver(drawStrip);
      size.observe(wrap);
      return { leave: () => size.disconnect() };
    },
  };
}
