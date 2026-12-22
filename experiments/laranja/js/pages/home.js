// Home. The goal is the first thing, and it's also the tool: slide the bowl under the fruit and the maps to play change
// under it. Then this week's map, what's happened, and where everyone stands.

import { html } from '../html.js';
import * as fmt from '../fmt.js';
import { CATS, CAT, PP, goal, load, mapById, pile, players, playOf, mapOf, rangeOf } from '../data.js';
import { setRange, state } from '../state.js';
import { createField } from '../field.js';
import { go } from '../router.js';
import { about, eventRow, runs } from '../events.js';
import { cover, face, icon, name, plainName, rating } from '../parts.js';
import { mapTip, hideTip } from '../tip.js';

let fallen = false;

/** Four maps, each the most of something: a reason to pick it, rather than the top of a list. */
function picks(points) {
  const taken = new Set(), out = [];
  const take = (why, sorted) => { const m = sorted.find(x => !taken.has(x.set)); if (m) { taken.add(m.set); out.push([why, m]); } };
  take('Easiest', [...points].sort((a, b) => a.stars - b.stars));
  take('Shortest', [...points].sort((a, b) => a.len - b.len));
  take('Newest', [...points].sort((a, b) => (b.day ?? 1e6) - (a.day ?? 1e6)));
  take('Most played worldwide', [...points].sort((a, b) => b.plays - a.plays));
  // Too few songs for four reasons: whatever else is there, under its own difficulty's name.
  if (out.length < 4) return [...points].sort((a, b) => a.stars - b.stars).slice(0, 4).map(m => [m.ver, m]);
  return out;
}
const pickCard = ([why, m]) => html`<li><a class="pick" href="/maps?map=${m.id}">${cover(m.set, 'card')}
  <span class="pick-why">${why}</span><b class="pick-t">${m.title}</b><span class="pick-a">${m.artist}</span>
  <span class="pick-s">${rating(m.stars)}<span>${fmt.length(m.len)}</span></span></a></li>`;

const inside = (list, r) => (r ? list.filter(m => m.stars >= r[0] - 1e-6 && m.stars <= r[1] + 1e-6) : list);
export const rangeText = r => (r ? `${r[0].toFixed(1)} to ${r[1].toFixed(1)}★` : 'All stars');

function week({ found, w, P }) {
  if (!found) return '';
  const { map, cat, board } = found, at = board.findIndex(p => p.user === state.me), up = at > 0 ? board[at - 1] : null;
  return html`<section class="week" aria-labelledby="week-h"><header class="head"><h2 id="week-h">This week’s map</h2><span class="head-note">${fmt.until(w.end)} left</span></header>
    <a class="week-art" href="/map/${map.id}" tabindex="-1" aria-hidden="true">${cover(map.set, 'cover')}</a>
    <div class="week-t"><h3><a href="/map/${map.id}">${map.title}</a></h3><p>${map.artist}, <span>${map.ver}</span></p><p class="week-s">${rating(map.stars)}<span>${fmt.length(map.len)}</span></p></div>
    <ol class="mini">${board.slice(0, 5).map((p, i) => html`<li class="${p.user === state.me ? 'mine' : ''}"><span class="place">${i + 1}</span>${face(p.user, 28)}${name(P, p.user)}<span class="v">${cat === 'u' ? fmt.pp(p.pp) : fmt.num(p.score)}</span></li>`)}</ol>
    ${up ? html`<p class="week-gap"><b>${fmt.num(up.score - board[at].score)}</b> more passes ${plainName(P, up.user)}.</p>`
      : at === 0 ? html`<p class="week-gap">You lead it. ${board[1] ? html`${plainName(P, board[1].user)} is ${fmt.num(board[0].score - board[1].score)} behind.` : ''}</p>`
        : html`<p class="week-gap">${fmt.plural(board.length, 'player')} here ${board.length === 1 ? 'has' : 'have'} a score on it.</p>`}
  </section>`;
}

function lately({ act, P }) {
  const all = runs(act.events), fresh = all.filter(e => e.t > state.since), older = all.filter(e => e.t <= state.since);
  // What concerns you comes first among what's new.
  const mine = fresh.filter(e => about(e, state.me)), rest = fresh.filter(e => !about(e, state.me)), shown = [...mine.slice(0, 3), ...rest].slice(0, 7), more = older.slice(0, Math.max(0, 7 - shown.length));
  return html`<section class="lately" aria-labelledby="lately-h"><header class="head"><h2 id="lately-h">${shown.length ? 'Since your last visit' : 'Lately'}</h2><a class="more" href="/activity">All activity</a></header>
    <ul class="feed">${shown.map(e => eventRow(e, P, act.maps))}${shown.length && more.length ? html`<li class="feed-cut">You were here ${fmt.ago(state.since)}</li>` : ''}${more.map(e => eventRow(e, P, act.maps))}</ul></section>`;
}

const standing = (cat, P) => {
  const board = P.board[cat], at = board.findIndex(p => p.id === state.me), row = p => html`<li class="${p.id === state.me ? 'mine' : ''}"><span class="place">${p.rank[cat]}</span>${face(p.id, 28)}${name(P, p.id)}<span class="v">${fmt.pp(p[PP[cat]])}</span></li>`;
  return html`<section aria-label="${CAT[cat]}"><h3><a href="/rankings${cat === 'r' ? '' : `?board=${cat}`}">${CAT[cat]}</a></h3><ol class="mini">${board.slice(0, 5).map(row)}${at >= 5 ? html`<li class="skip" aria-hidden="true"></li>${row(board[at])}` : ''}</ol></section>`;
};

export async function page() {
  const [g, P, ch, act] = await Promise.all([goal(), players(), load('challenges.json'), load('activity.json')]);
  const mine = state.me ? await rangeOf(state.me).catch(() => null) : null, found = await mapById(ch.week.map).catch(() => null);
  const last = g.recent[0];
  let range = state.range === undefined ? mine : state.range;
  const heading = () => (!range ? 'Four to start with' : mine && range[0] === mine[0] && range[1] === mine[1] ? 'In your range' : `Between ${range[0].toFixed(1)} and ${range[1].toFixed(1)}★`);
  const show = () => {
    const here = inside(g.left, range), four = picks(here);
    return { count: here.length, list: four.length ? four.map(pickCard) : html`<li class="none"><p><b>Nothing left between ${range[0].toFixed(1)} and ${range[1].toFixed(1)}★.</b> Portugal has cleared every ranked map there.</p></li>` };
  };
  const first = show();
  return {
    title: '',
    html: html`<section class="band hero">
        <div class="hero-copy"><h1>${fmt.num(g.left.length)} maps <br>to go</h1>
          <p>Portugal has cleared ${fmt.num(g.cleared)} of ${fmt.num(g.total)} ranked osu!catch maps. These are still in the air.</p>
          ${last?.map ? html`<p class="hero-last">Last one down: <a href="/map/${last.map.id}">${last.map.title}</a>, by ${name(P, last.user)}, ${fmt.ago(last.time)}.</p>` : ''}</div>
        <div class="hero-field" aria-label="The maps left, by star rating and age"></div>
      </section>
      <section class="wrap picks" aria-labelledby="picks-h">
        <header class="head"><h2 id="picks-h" aria-live="polite">${heading()}</h2>
          <span class="head-acts">${state.me ? '' : html`<button class="more" type="button" popovertarget="you-menu">Sign in for your range</button>`}<button class="more" type="button" data-pick>Pick one for me</button><a class="more" href="/maps" data-all>See all ${first.count}</a></span></header>
        <ul class="picks-list">${first.list}</ul>
      </section>
      <div class="wrap home-two">${week({ found, w: ch.week, P })}${lately({ act, P })}</div>
      <section class="wrap standings" aria-labelledby="st-h"><header class="head"><h2 id="st-h">Standings</h2><a class="more" href="/rankings">All rankings</a></header>
        <div class="three">${CATS.map(c => standing(c, P))}</div></section>`,
    mount(root) {
      const list = root.querySelector('.picks-list'), all = root.querySelector('[data-all]'), h = root.querySelector('#picks-h'), phone = innerWidth < 700;
      let wait = 0;
      const update = () => {
        wait = 0;
        const s = show();
        list.innerHTML = String(html`${s.list}`);
        all.textContent = s.count ? `See all ${fmt.num(s.count)}` : 'See every map';
        h.textContent = heading();
      };
      // What's left is mostly hard, so the few anyone could clear get pointed out.
      const easy = g.left.filter(m => m.stars < 4.5), few = easy.length && easy.length <= 12;
      const field = createField(root.querySelector('.hero-field'), {
        points: few ? g.left.map(m => (m.stars < 4.5 ? { ...m, call: true } : m)) : g.left, range, fall: !fallen, scale: phone ? 1 : 1.12, knee: phone ? { at: 4.8, share: 0.12 } : null,
        label: (r, n) => (r ? `${rangeText(r)}, ${fmt.plural(n, 'map')}` : `All ${fmt.num(n)} maps`),
        onRange(r) { range = r; setRange(r); wait ||= requestAnimationFrame(update); },
        onPick: p => { hideTip(); setTimeout(() => go(`/maps?map=${p.id}`), 260); },
        onHover: mapTip, onYear: y => go(`/maps?year=${y}`),
      });
      fallen = true;
      if (few && !phone) {
        const top = Math.max(...easy.map(m => m.stars)), low = Math.min(...easy.map(m => m.stars)), long = Math.max(...easy.map(m => m.len));
        root.querySelector('.hero-field .field-sky').insertAdjacentHTML('beforeend', String(html`<button class="easy" type="button" style="--x:${(field.across(top) * 100).toFixed(2)}%"><b>${easy.length === 1 ? 'An easy one' : `${easy.length} easy ones`}</b><span>${long <= 75 ? 'a minute each' : `up to ${top.toFixed(1)}★`}</span></button>`));
        root.querySelector('.easy').addEventListener('click', () => field.setRange([Math.floor(low * 10) / 10, Math.ceil(top * 10) / 10], true));
      }
      // The pile under it can come a moment later.
      pile().then(bins => field.setPile(bins), () => {});
      const pick = e => {
        e.preventDefault();
        const from = inside(g.left, range), m = (from.length ? from : g.left)[Math.floor(Math.random() * (from.length || g.left.length))];
        scrollTo({ top: 0 });
        field.setActive(m.id);
        setTimeout(() => field.drop(m.id), 320);
        setTimeout(() => go(`/maps?map=${m.id}`), 720);
      };
      document.addEventListener('pick-one', pick);
      return { leave() { hideTip(); document.removeEventListener('pick-one', pick); field.destroy(); } };
    },
  };
}
