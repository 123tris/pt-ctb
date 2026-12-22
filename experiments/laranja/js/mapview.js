// One map, the same wherever it's opened: beside the list, as a sheet on a phone, or on its own page. In order: what it
// is, what to do with it, whether it suits you, then who has played it.

import { html } from './html.js';
import * as fmt from './fmt.js';
import { goal, hdTakes, mapById, person, players, setOf } from './data.js';
import { isKept, state } from './state.js';
import { cover, dot, face, grade, icon, misses, mods, onPhone, osuLink, osuPage, plainName, rating } from './parts.js';

/** Maps on screen by id, with why someone would keep them: what the "Keep for later" buttons save. */
export const known = new Map();

export const keepLabel = id => (isKept(id) ? html`${icon('check')}In To play` : html`${icon('bowl')}Keep for later`);
export const keepButton = (id, cls = 'quiet') =>
  html`<button class="btn ${cls}" type="button" data-keep="${id}" aria-pressed="${String(isKept(id))}">${keepLabel(id)}</button>`;

function actions(map) {
  const open = html`<a class="btn main" href="${osuLink(map.id)}" data-open="${map.id}">Open in osu!</a>`;
  const web = html`<a class="btn quiet" href="${osuPage(map.id)}" target="_blank" rel="noopener">osu! page</a>`;
  return html`<div class="acts">
    ${onPhone() ? [keepButton(map.id, 'main'), web] : [open, keepButton(map.id), html`<a class="round" href="${osuPage(map.id)}" target="_blank" rel="noopener" aria-label="osu! page" title="osu! page">${icon('out')}</a>`]}
    <button class="round" type="button" data-copy="${map.id}" aria-label="Copy the link" title="Copy the link">${icon('link')}</button>
  </div>`;
}

/** What a board is ordered by: score, or pp on Loved. */
const unit = cat => (cat === 'u' ? { of: p => p.pp, say: n => `${fmt.num(n, n < 100 ? 1 : 0)} pp` } : { of: p => p.score, say: n => fmt.num(n) });

/** The one thing to know about this map, then what it takes. */
function standing({ map, cat, board, mine, P, left }) {
  const me = state.me, by = unit(cat), at = board.findIndex(p => p.user === me), lines = [];
  if (left) {
    const tried = board.filter(p => p.user !== me), own = board[at];
    if (map.combo && map.ar !== null) {
      const worth = fmt.catchPp({ stars: map.stars, ar: map.ar, maxCombo: map.combo, acc: 98 });
      const place = mine ? mine.plays.r.filter(p => p.pp > worth).length + 1 : 0;
      lines.push(html`A full combo at 98% is worth <b>${fmt.pp(worth)} pp</b>${place && place <= 100 ? `, your ${place === 1 ? 'best play yet' : `${fmt.ordinal(place)} best play`}` : ''}.`);
    }
    if (mine) {
      const cleared = mine.plays.r.filter(p => fmt.isClear(p.mods, p.grade)), near = cleared.filter(p => Math.abs(p.map.stars - map.stars) <= 0.15);
      const top = cleared.reduce((m, p) => Math.max(m, p.map.stars), 0);
      if (near.length) lines.push(html`You’ve cleared <b>${fmt.plural(near.length, 'ranked map')}</b> around ${fmt.num(map.stars, 1)}★.`);
      else if (top) lines.push(html`The hardest ranked map you’ve cleared is ${fmt.stars(top)}★.`);
    }
    if (own) lines.push(html`You got through it on NoFail with <b>${fmt.acc(own.acc)}</b>.`);
    if (tried.length) lines.push(html`${plainName(P, tried[0].user)} got through it on NoFail with ${fmt.acc(tried[0].acc)}${tried.length > 1 ? ` (${tried.length - 1} more too)` : ''}.`);
    return { head: 'Nobody in Portugal has cleared this', lines };
  }
  if (!board.length) return { head: 'Nobody here has played this yet', lines: ['Any pass takes the #1.'] };
  if (at === 0) {
    const next = board[1];
    return { head: html`<span class="you">The #1 is yours</span>`, lines: next ? [html`${plainName(P, next.user)} is <b>${by.say(by.of(board[0]) - by.of(next))}</b> behind.`] : ['Nobody else here has played it.'] };
  }
  if (at > 0) {
    const up = board[at - 1], top = board[0], short = by.of(up) - by.of(board[at]);
    if (hdTakes(board[at].score, top.score, board[at].mods, cat)) lines.push(html`<b>The same play with HD would take the #1.</b>`);
    lines.push(short > 0 ? html`<b>${by.say(short)}</b> more passes ${plainName(P, up.user)}.` : html`Level with ${plainName(P, up.user)}, who got there first.`);
    if (at > 1) lines.push(html`The #1 is <b>${by.say(by.of(top) - by.of(board[at]))}</b> away, held by ${plainName(P, top.user)}.`);
    return { head: html`<span class="you">You’re ${fmt.ordinal(at + 1)}</span> of ${board.length}`, lines };
  }
  return { head: html`${plainName(P, board[0].user)} has the #1`, lines: [me ? 'You haven’t played this one.' : `${fmt.plural(board.length, 'player')} here ${board.length === 1 ? 'has' : 'have'} a score on it.`] };
}

export const boardRow = (P, p, place, cat) => html`<li class="${p.user === state.me ? 'mine' : ''}">
  <span class="place">${place}</span>
  <a class="b-who" href="/player/${p.user}">${face(p.user, 28)}${plainName(P, p.user)}</a>
  <span class="b-mods">${mods(p.mods)}</span>
  <span class="b-acc">${fmt.acc(p.acc)}</span>
  <span class="b-miss">${misses(p.miss)}</span>
  <span class="b-score">${cat === 'u' ? `${fmt.num(p.pp, 1)} pp` : fmt.num(p.score)}</span>
</li>`;

function boardOf({ board, cat, left, P }, most) {
  if (!board.length) return '';
  const at = board.findIndex(p => p.user === state.me), top = board.slice(0, most);
  return html`<section class="board"><h3>${left ? 'Got through it on NoFail' : 'In Portugal'}</h3>
    <ol>${top.map((p, i) => boardRow(P, p, i + 1, cat))}${at >= most ? html`<li class="skip" aria-hidden="true"></li>${boardRow(P, board[at], at + 1, cat)}` : ''}</ol>
    ${board.length > most ? html`<a class="more" href="/map/${board[0].map}">All ${board.length} scores</a>` : ''}</section>`;
}

function siblings({ map, set, g, mine }) {
  if (set.length < 2) return '';
  return html`<section class="sibs"><h3>${fmt.plural(set.length, 'difficulty', 'difficulties')} in the set</h3>
    <ul>${set.map(d => html`<li><a href="/map/${d.id}" data-map="${d.id}"${d.id === map.id ? html` aria-current="true"` : ''}>
      ${dot(d.stars)}<b>${fmt.stars(d.stars)}</b><span class="sib-v">${d.ver}</span>
      <span class="sib-n">${g.byId.has(d.id) ? 'Not cleared' : mine?.all.has(d.id) ? grade(mine.all.get(d.id).grade) : d.players ? fmt.plural(d.players, 'player') : ''}</span></a></li>`)}</ul></section>`;
}

/** The map as markup. `page`: on its own page, with every score. */
export async function mapView(id, { page = false } = {}) {
  const [found, P, g, mine] = await Promise.all([mapById(id), players(), goal(), state.me ? person(state.me).catch(() => null) : null]);
  if (!found) return { title: 'Map not found', map: null, html: html`<div class="trouble"><p>Map ${id} isn’t in the data. It may be unranked, or for another mode.</p><a class="btn quiet" href="/maps">Find another map</a></div>` };
  const { map, cat, board } = found, set = await setOf(map.set).catch(() => []), left = g.byId.get(id);
  const at = board.findIndex(p => p.user === state.me), it = { map, cat, board, mine, P, left, set, g }, say = standing(it);
  known.set(id, { map, why: left ? 'left' : at > 0 ? 'snipe' : 'play' });
  const title = page ? html`<h1 class="mapv-title">${map.title}</h1>` : html`<h2 class="mapv-title"><a href="/map/${id}">${map.title}</a></h2>`;
  const facts = [['Length', fmt.length(map.len)], ['BPM', fmt.num(map.bpm)], ['AR', fmt.num(map.ar, map.ar % 1 ? 1 : 0)], ['CS', fmt.num(map.cs, map.cs % 1 ? 1 : 0)], ['Combo', `${fmt.num(map.combo)}×`],
    ['Ranked', map.rankedAt ? fmt.monthYear(map.rankedAt) : 'Just now']];
  return {
    title: `${map.title} [${map.ver}]`, map,
    html: html`<article class="mapv${page ? ' mapv-page' : ''}" data-shown="${id}">
      <div class="mapv-main">
        <div class="mapv-art">${cover(map.set, 'cover', true)}<button class="play" type="button" data-play="${map.set}" aria-label="Play a preview" aria-pressed="false"><svg class="ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20"/></svg>${icon('play', 22)}${icon('stop', 22)}</button></div>
        <div class="mapv-head">
          ${title}
          <p class="mapv-artist">${map.artist}</p>
          <p class="mapv-diff">${rating(map.stars)}<span>${map.ver}</span><span class="by">by ${map.mapper}</span></p>
        </div>
        ${actions(map)}
        <div class="stand${left ? ' stand-left' : ''}"><p class="stand-head">${say.head}</p>${say.lines.map(l => html`<p>${l}</p>`)}</div>
        <dl class="facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
      </div>
      <div class="mapv-more">${boardOf(it, page ? 200 : 6)}${siblings(it)}</div>
    </article>`,
  };
}
