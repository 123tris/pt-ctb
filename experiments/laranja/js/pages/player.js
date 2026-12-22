// A player. Their plays as a field of their own: across is stars, up is accuracy, so where someone is solid and where it
// starts to slip is a shape you can see. The same bowl as on Maps picks the stars, and the list under it follows.

import { html, raw } from '../html.js';
import * as fmt from '../fmt.js';
import { CATS, CAT, PP, gains, person, players, snipesOf } from '../data.js';
import { state } from '../state.js';
import { createField, within } from '../field.js';
import { go, setQuery } from '../router.js';
import { cover, face, grade, icon, misses, mods, name, plainName, rating } from '../parts.js';
import { mapTip, hideTip } from '../tip.js';
import { danName } from '../events.js';

const SORTS = { pp: ['Most pp', (a, b) => b.pp - a.pp], new: ['Newest', (a, b) => b.time - a.time], hard: ['Hardest', (a, b) => b.map.stars - a.map.stars], acc: ['Best accuracy', (a, b) => b.acc - a.acc || b.map.stars - a.map.stars] };

/** Accuracy as height: the last percent is most of the game, so it gets most of the room. */
const byAcc = () => {
  const of = acc => Math.pow(Math.min(1, Math.max(0, (100 - acc) / 20)), 0.5);
  return { of: p => of(p.acc), marks: [100, 99, 98, 95, 90, 85].map(a => ({ label: `${a}%`, from: of(a) })) };
};

/** Some Loved maps give nothing. */
const worth = p => (p.pp ? `${fmt.pp(p.pp)} pp` : 'no pp');

const playRow = p => html`<li><a class="row" href="/map/${p.map.id}">${cover(p.map.set)}
  <span class="row-t"><b>${p.map.title}</b><small><span class="ph">${rating(p.map.stars)}</span>${p.map.artist} · ${p.map.ver}</small></span>
  <span class="row-n opt">${rating(p.map.stars)}</span><span class="row-n opt">${mods(p.mods)}</span><span class="row-n opt">${grade(p.grade)}</span>
  <span class="row-n row-pp both"><b>${worth(p)}</b><small>${fmt.acc(p.acc)}${p.place === 1 ? html`, <b class="gold">#1</b>` : ''}</small></span></a></li>`;

/**
 * pp over the days on record, drawn from its own lowest to its highest. From the second day: on that one 60 players' pp
 * moved at once, which was a recalculation and not anyone's playing.
 */
function history(G, id, cat) {
  const all = (G.series[id] ?? []).map(r => [r[0] - 1, r[G.key[cat]]]).filter(r => r[1] !== null), start = all.filter(r => r[0] <= 0).at(-1);
  const rows = [...(start ? [[0, start[1]]] : []), ...all.filter(r => r[0] > 0)];
  if (!rows.length) return '';
  const last = G.days.length - 2, since = `pp since ${fmt.dayMonth(Date.parse(G.days[1]) / 1000)}`, pts = [...rows, [last, rows.at(-1)[1]]], low = Math.min(...pts.map(p => p[1])), high = Math.max(...pts.map(p => p[1]));
  if (high - low < 1) return html`<section><h3>${since}</h3><p class="dim">No change: ${fmt.pp(high)} pp the whole time.</p></section>`;
  const X = d => (d / last) * 300, Y = v => 96 - ((v - low) / (high - low)) * 88;
  // Steps, not slopes: pp stays put until a play moves it.
  const d = pts.map(([day, v], i) => (i ? `H${X(day).toFixed(1)}V${Y(v).toFixed(1)}` : `M${X(day).toFixed(1)} ${Y(v).toFixed(1)}`)).join('');
  return html`<section><h3>${since}</h3><svg class="line" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="From ${fmt.pp(pts[0][1])} to ${fmt.pp(pts.at(-1)[1])} pp"><path d="${d}"/></svg>
    <p class="line-ends"><span>${fmt.pp(pts[0][1])}</span><span>${fmt.signed(Math.round(pts.at(-1)[1]) - Math.round(pts[0][1]))}</span><span>${fmt.pp(pts.at(-1)[1])}</span></p></section>`;
}

/** The maps both have played: who's ahead on how many. */
function versus(them, me, P) {
  let ahead = 0, behind = 0, close = null;
  for (const [id, mine] of me.all) {
    const theirs = them.all.get(id);
    if (!theirs || !mine.map || mine.cat !== theirs.cat) continue;
    const key = mine.cat === 'u' ? 'pp' : 'score';
    if (mine[key] > theirs[key]) ahead++;
    else if (mine[key] < theirs[key]) { behind++; const gap = 1 - mine[key] / theirs[key]; if (!close || gap < close.gap) close = { gap, by: theirs[key] - mine[key], play: mine, key }; }
  }
  if (!ahead && !behind) return html`<section><h3>You and ${them.name}</h3><p class="dim">No map in common yet.</p></section>`;
  return html`<section class="versus"><h3>You and ${them.name}</h3>
    <p class="versus-n"><span><b class="you">${fmt.num(ahead)}</b> yours</span><span>${them.name}’s <b>${fmt.num(behind)}</b></span></p>
    <div class="versus-bar" aria-hidden="true"><i style="flex:${Math.max(1, ahead)}"></i><i style="flex:${Math.max(1, behind)}"></i></div>
    ${close ? html`<p class="dim">Closest to turning: <a class="ink" href="/map/${close.play.map.id}">${close.play.map.title}</a>, ${close.key === 'pp' ? `${fmt.num(close.by, 1)} pp` : fmt.plural(close.by, 'point')} short.</p>` : ''}</section>`;
}

/** On your own page, what's nearest: the #1s and the next place up. */
function reach(p, cat, snipes, P) {
  const up = P.board[cat][p.rank[cat] - 2], hd = snipes.filter(s => s.hd).length;
  return html`<section><h3>Within reach</h3><ul class="plain-list">
    ${snipes.length ? html`<li><a class="ink" href="/maps?lens=snipes">Maps you’ve played without the #1</a> <b>${fmt.num(snipes.length)}</b></li>` : ''}
    ${hd ? html`<li><a class="ink" href="/maps?lens=snipes&hd=1">#1s HD alone would take</a> <b>${fmt.num(hd)}</b></li>` : ''}
    ${up ? html`<li><span>To pass ${name(P, up.id)} on ${CAT[cat]}</span> <b>${fmt.num(Math.max(1, up[PP[cat]] - p[PP[cat]]))} pp</b></li>` : html`<li>Top of ${CAT[cat]} <b>#1</b></li>`}</ul></section>`;
}

export async function page({ id, params }) {
  const [P, G] = await Promise.all([players(), gains()]), p = P.byId.get(id);
  if (!p) return { title: 'Player not found', html: html`<div class="wrap trouble"><p>Nobody here has the osu! number ${id}.</p><a class="btn quiet" href="/rankings">See who does</a></div>` };
  const own = id === state.me, them = await person(id), me = state.me && !own ? await person(state.me).catch(() => null) : null, snipes = own ? await snipesOf(id).catch(() => []) : [];
  let cat = CATS.includes(params.get('board')) && p.rank[params.get('board')] ? params.get('board') : CATS.find(c => p.rank[c]) ?? 'r', sort = 'pp', range = null, shown = 0;
  const chosen = () => them.plays[cat].filter(x => within(x.map.stars, range)).sort(SORTS[sort][1]);
  const points = () => them.plays[cat].map(x => ({ id: x.map.id, stars: x.map.stars, len: 80 + Math.min(500, x.pp), acc: x.acc, set: x.map.set, title: x.map.title, artist: x.map.artist, note: `${fmt.acc(x.acc)}, ${worth(x)}` }));
  const firsts = p.firsts.r + p.firsts.c + p.firsts.u, dans = [...them.dan.keys()].sort((a, b) => b - a);
  return {
    title: p.name,
    html: html`<div class="band p-band"><div class="wrap">
        <header class="p-head">${face(id, 84)}<div><div class="p-name"><h1 class="${id === state.me ? 'you' : ''}">${p.name}</h1><a class="round" href="https://osu.ppy.sh/users/${id}/fruits" target="_blank" rel="noopener" aria-label="${p.name} on osu!" title="On osu!">${icon('out')}</a></div><p>${p.last ? `Last played ${fmt.ago(p.last)}` : ''}${firsts ? `, ${fmt.plural(firsts, '#1')} in Portugal` : ''}</p></div>
          <div class="p-ranks">${CATS.filter(c => p.rank[c]).map(c => html`<a href="/rankings${c === 'r' ? '' : `?board=${c}`}"><b>#${p.rank[c]}</b><span>${CAT[c]}, ${fmt.pp(p[PP[c]])} pp</span></a>`)}</div></header>
        <div class="p-field" aria-label="Every play, by stars and accuracy"></div></div></div>
      <div class="wrap p-two"><section aria-label="Plays"><header class="list-head"><h2 aria-live="polite"></h2>
          <div class="seg">${CATS.filter(c => them.plays[c].length).map(c => html`<label><input type="radio" name="p-cat" value="${c}"${c === cat ? raw(' checked') : ''}><span>${CAT[c]}</span></label>`)}</div>
          <select aria-label="Order">${Object.entries(SORTS).map(([k, [label]]) => html`<option value="${k}">${label}</option>`)}</select></header>
          <ul class="rows rows-plays"></ul><button class="btn quiet" type="button" data-rest>Show more</button></section>
        <aside class="p-side">${me ? versus(them, me, P) : own ? reach(p, cat, snipes, P) : ''}<div class="p-line"></div>
          <section><h3>In numbers</h3><ul class="plain-list"><li>Accuracy <b>${p.acc ? fmt.acc(p.acc) : 'Unknown'}</b></li><li>Plays <b>${fmt.num(p.plays ?? 0)}</b></li><li>SS, S and A <b>${p.grades.map(n => fmt.num(n)).join(' / ')}</b></li>${p.global ? html`<li>Worldwide <b>#${fmt.num(p.global)}</b></li>` : ''}${dans.length ? html`<li>Highest Dan <b>${danName(dans[0]).replace(/^the /, '')}</b></li>` : ''}</ul></section>
          ${near()}</aside></div>`,
    mount(root) {
      const $ = sel => root.querySelector(sel), rows = $('.rows'), rest = $('[data-rest]'), h = $('.list-head h2');
      const fill = () => {
        const list = chosen(), n = shown || 25;
        rows.innerHTML = list.length ? list.slice(0, n).map(playRow).join('') : String(html`<li class="list-none"><p><b>Nothing at those stars</b></p></li>`);
        rest.hidden = list.length <= n;
        h.textContent = range ? `${fmt.plural(list.length, 'play')}, ${range[0].toFixed(1)} to ${range[1].toFixed(1)}★` : fmt.plural(list.length, 'play');
        $('.p-line').innerHTML = String(history(G, id, cat));
      };
      let wait = 0;
      const phone = innerWidth < 700;
      const field = createField($('.p-field'), {
        points: points(), depth: byAcc(), marksLabel: 'Accuracy', scale: phone ? 0.75 : 0.8, domain: [0, 11],
        label: (r, n) => (r ? `${r[0].toFixed(1)} to ${r[1].toFixed(1)}★, ${fmt.plural(n, 'play')}` : `All ${fmt.plural(n, 'play')}`),
        onRange(r) { range = r; shown = 0; wait ||= requestAnimationFrame(() => { wait = 0; fill(); }); },
        onPick(x) { hideTip(); setTimeout(() => go(`/map/${x.id}`), 260); }, onHover: mapTip,
      });
      fill();
      root.addEventListener('change', e => {
        if (e.target.name === 'p-cat') { cat = e.target.value; shown = 0; field.setPoints(points()); setQuery({ board: cat === 'r' ? null : cat }); fill(); }
        else if (e.target.matches('.list-head select')) { sort = e.target.value; shown = 0; fill(); }
      });
      rest.addEventListener('click', () => { shown = (shown || 25) + 50; fill(); });
      return { leave() { hideTip(); field.destroy(); } };
    },
  };

  /** Whoever is just above and just below on the ranked board. */
  function near() {
    const board = P.board[cat], at = board.findIndex(x => x.id === id), some = board.slice(Math.max(0, at - 2), at + 3);
    return at < 0 ? '' : html`<section><h3>Around ${own ? 'you' : 'them'} on ${CAT[cat]}</h3><ol class="mini">${some.map(x => html`<li class="${x.id === state.me ? 'mine' : ''}"><span class="place">${x.rank[cat]}</span>${face(x.id, 28)}${x.id === id ? plainName(P, x.id) : name(P, x.id)}<span class="v">${x.id === id ? fmt.pp(x[PP[cat]]) : fmt.signed(Math.round(x[PP[cat]] - p[PP[cat]]))}</span></li>`)}</ol></section>`;
  }
}
