// Challenges: this week's map, the hill, duels and the Dan course on one page. Each says what's open to you right now.

import { html } from '../html.js';
import * as fmt from '../fmt.js';
import { load, mapById, mapOf, person, players } from '../data.js';
import { state } from '../state.js';
import { cover, face, name, onPhone, plainName, rating } from '../parts.js';
import { boardRow, keepButton, known } from '../mapview.js';
import { danName } from '../events.js';

const SLOT = { NM: 'No mod', HD: 'Hidden', HR: 'Hard Rock', DT: 'Double Time', FM: 'Free mod', CV: 'Convert' };
const POINTS = [5, 5, 5, 10, 10, 15, 15, 20, 20, 30, 30, 50, 75, 100, 200, 350, 600, 1500, 5000];

function week({ found, ch, P }) {
  if (!found) return '';
  const { map, cat, board } = found, at = board.findIndex(p => p.user === state.me), vote = ch.weekly.mapVote;
  known.set(map.id, { map, why: 'play' });
  const lead = () => (board.length > 1 ? html`${plainName(P, board[0].user)} leads by <b>${fmt.num(board[0].score - board[1].score)}</b>.` : board.length ? html`Only ${plainName(P, board[0].user)} has played it so far.` : 'Nobody here has played it yet.');
  const say = !state.me ? lead() : at === 0 ? html`You lead it.` : at > 0 ? html`You’re <b class="you">${fmt.ordinal(at + 1)}</b>. <b>${fmt.num(board[at - 1].score - board[at].score)}</b> more passes ${plainName(P, board[at - 1].user)}.` : 'You haven’t set a score on it yet.';
  return html`<section class="chal" id="week" aria-labelledby="w-h"><header class="head"><h2 id="w-h">This week’s map</h2><span class="head-note">${fmt.until(ch.week.end)} left</span></header>
    <div class="week-wide"><a href="/map/${map.id}" class="week-art" tabindex="-1" aria-hidden="true">${cover(map.set, 'cover')}</a>
      <div class="week-t"><h3><a href="/map/${map.id}">${map.title}</a></h3><p>${map.artist}, ${map.ver}</p><p class="week-s">${rating(map.stars)}<span>${fmt.length(map.len)}</span><span>by ${map.mapper}</span></p><p class="week-say">${say}</p>
        ${onPhone() ? keepButton(map.id, 'main') : html`<a class="btn main" href="osu://b/${map.id}" data-open="${map.id}">Open in osu!</a>`}
        ${vote ? html`<p class="dim">Next week’s map is being picked on Discord. <a class="ink" href="${vote.url}" target="_blank" rel="noopener">Vote for one of ${vote.candidates.length}</a></p>` : ''}</div>
      <div class="board"><ol>${board.slice(0, 7).map((p, i) => boardRow(P, p, i + 1, cat))}</ol>${board.length > 7 ? html`<a class="more" href="/map/${map.id}">All ${board.length} scores</a>` : ''}</div></div></section>`;
}

function hill({ h, P }) {
  const { pool, end } = h.current, free = pool.filter(c => !c.holder).length, mine = pool.filter(c => c.holder?.u === state.me).length;
  const cell = c => {
    const m = mapOf(c.map, h.maps[c.map]);
    return html`<div class="crown${c.holder ? '' : ' free'}"><a href="/map/${c.map}" class="crown-map" tabindex="-1" aria-hidden="true">${m ? cover(m.set, 'card') : ''}</a><a href="/map/${c.map}"><span class="crown-t">${m?.title ?? `Map ${c.map}`}</span></a><span class="crown-s">${m ? rating(c.stars ?? m.stars) : ''}</span>
      <span class="crown-by">${c.holder ? html`${face(c.holder.u, 26)}${name(P, c.holder.u)}` : 'Free to take'}</span></div>`;
  };
  const slots = [...new Set(pool.map(c => c.slot))], stars = c => c.stars ?? mapOf(c.map, h.maps[c.map])?.stars;
  const tierName = tier => { const all = pool.filter(c => c.tier === tier).map(stars).filter(Boolean); return `${tier === 'open' ? 'Open' : 'Challenger'}, ${Math.min(...all).toFixed(1)} to ${Math.max(...all).toFixed(1)}★`; };
  return html`<section class="chal" id="hill" aria-labelledby="h-h"><header class="head"><h2 id="h-h">King of the hill</h2><span class="head-note">${fmt.until(end)} left</span>
      <p>${free ? html`<b>${free} of ${pool.length} crowns are free.</b> ` : ''}Hold a map’s best play when the month ends and its crown is yours to keep.${mine ? ` You hold ${mine} now.` : ''}</p></header>
    <div class="crowns">${['open', 'challenger'].map(tier => html`<div class="crown-row"><h3>${tierName(tier)}</h3><ul>${slots.map(s => { const c = pool.find(x => x.slot === s && x.tier === tier); return c ? html`<li class="crown-col"><span class="c-h">${SLOT[s] ?? s}</span>${cell(c)}</li>` : ''; })}</ul></div>`)}</div></section>`;
}

function duels({ d, P }) {
  const recent = d.recent.filter(x => x.status === 'finished' && x.players?.length === 2).slice(0, 6), ladder = d.ladder.slice(0, 8);
  const side = (p, won) => html`<span class="duel-p${won ? '' : ' lost'}">${face(p.u, 32)}${name(P, p.u)}</span>`;
  return html`<section class="chal" id="duels" aria-labelledby="d-h"><header class="head"><h2 id="d-h">Duels</h2><p>One against one on random maps of the right difficulty. Type <b>/duel</b> on Discord to challenge someone: the bot follows the lobby and scores every round.</p></header>
    <div class="duel-two"><div><h3>Rating</h3><ol class="mini">${ladder.map((p, i) => html`<li class="${p.u === state.me ? 'mine' : ''}"><span class="place">${i + 1}</span>${face(p.u, 28)}${name(P, p.u)}<span class="v">${fmt.num(p.r)}<small> ${p.w}–${p.l}</small></span></li>`)}</ol></div>
      <div><h3>Latest</h3><ul>${recent.map(x => { const [a, b] = x.players; return html`<li class="duel">${side(a, x.winner === a.u)}<b class="sc">${a.pts}–${b.pts}</b>${side(b, x.winner === b.u)}<time>${fmt.ago(x.end ?? x.start)}</time></li>`; })}</ul></div></div></section>`;
}

const LATE = ['Aleph', 'Beth', 'Ghimel', 'Zayin', 'Lamed', 'Samech', 'Tsadi', 'Shin'];

function dan({ dn, mine, P }) {
  const passed = new Set(mine ? mine.dan.keys() : []), most = Math.max(...dn.stages.map(s => s.passers.length)), next = dn.stages.findIndex((s, i) => !passed.has(i) && i > Math.max(-1, ...passed));
  const lead = dn.ladder.slice(0, 4), open = dn.stages.findIndex((s, i) => dn.stages.slice(i).every(x => !x.passers.length));
  const bar = (s, i) => html`<a href="/map/${s.map}" class="${passed.has(i) ? 'passed' : ''}" style="--h:${(s.passers.length / most).toFixed(3)}" title="${danName(i)}: ${fmt.plural(s.passers.length, 'pass', 'passes')}, ${fmt.num(POINTS[i])} points"><small>${s.passers.length || ''}</small><i></i><span>${i <= 10 ? i : LATE[i - 11]}</span></a>`;
  return html`<section class="chal" id="dan" aria-labelledby="n-h"><header class="head"><h2 id="n-h">Dan course</h2><p>Nineteen marathons, each harder than the last. A bar is how many here have passed it${passed.size ? html`; <b class="you">yours</b> are orange` : ''}. ${mine && next > 0 ? html`Next for you: <a class="ink" href="/map/${dn.stages[next].map}">${danName(next).replace(/^the /, '')}</a>, at ${next > 10 ? 99 : 98}% or better.` : ''}</p></header>
    <div class="dan"><div class="dan-part">${dn.stages.slice(0, 11).map(bar)}</div><div class="dan-part">${open >= 11 ? html`<p class="dan-open" style="--from:${open - 10}">Nobody has passed ${open === 11 ? 'these' : 'the rest'} yet</p>` : ''}${dn.stages.slice(11).map((s, i) => bar(s, i + 11))}</div></div>
    <div class="dan-lead">${lead.map(([id, pts, , top], i) => html`<span class="dan-who${id === state.me ? ' mine' : ''}"><span class="place">${i + 1}</span>${face(id, 30)}${name(P, id)}<span class="dim">${fmt.num(pts)} points, up to ${danName(top).replace(/^the /, '')}</span></span>`)}</div></section>`;
}

export async function page() {
  const [P, ch, h, d, dn] = await Promise.all([players(), load('challenges.json'), load('hill.json'), load('duels.json'), load('dan.json')]);
  const [found, mine] = await Promise.all([mapById(ch.week.map).catch(() => null), state.me ? person(state.me).catch(() => null) : null]);
  return {
    title: 'Challenges',
    html: html`<div class="band"><div class="wrap page-head"><h1>Challenges</h1><nav class="jump" aria-label="On this page"><a href="#week">This week’s map</a><a href="#hill">King of the hill</a><a href="#duels">Duels</a><a href="#dan">Dan course</a></nav></div></div>
      <div class="wrap">${week({ found, ch, P })}${hill({ h, P })}${duels({ d, P })}${dan({ dn, mine, P })}</div>`,
    mount(root) {
      root.addEventListener('click', e => {
        const a = e.target.closest('.jump a');
        if (!a) return;
        e.preventDefault();
        e.stopPropagation();
        history.replaceState(history.state, '', a.hash);
        root.querySelector(a.hash).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      });
    },
  };
}
