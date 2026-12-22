// "To play": the maps someone has put by. On a phone a map can't be opened in the game, so the phone is for choosing and
// the list is what carries the choice to the PC. A map ticks itself off once the play shows up in the data.

import { html } from './html.js';
import * as fmt from './fmt.js';
import { person } from './data.js';
import { drop, restore, state } from './state.js';
import { cover, icon, onPhone, osuLink, osuPage, rating } from './parts.js';

/** What happened to a kept map since: the play that settles it, or null. */
export function settled(entry, mine) {
  const play = mine?.all.get(entry.id);
  if (!play) return null;
  if (entry.why === 'left') return fmt.isClear(play.mods, play.grade) ? play : null;
  if (entry.why === 'snipe') return play.place === 1 ? play : null;
  return play.time > entry.at ? play : null;
}

const item = (m, play) => html`<li class="kept${play ? ' done' : ''}">
  <a class="kept-map" href="/maps?map=${m.id}">${cover(m.set)}<span class="kept-t"><b>${m.title}</b><small>${m.artist}</small>
    <small class="kept-s">${rating(m.stars)}<span>${fmt.length(m.len)}</span>${play ? html`<span class="won">${icon('check', 16)}${m.why === 'snipe' ? '#1 taken' : `Cleared, ${fmt.acc(play.acc)}`}</span>` : m.opened ? html`<span>Opened ${fmt.ago(m.opened)}</span>` : ''}</small></span></a>
  ${play ? '' : onPhone() ? '' : html`<a class="btn quiet small" href="${osuLink(m.id)}" data-open="${m.id}">Open</a>`}
  <button class="round" type="button" data-unkeep="${m.id}" aria-label="Take ${m.title} off the list" title="Take it off the list">${icon('close', 18)}</button>
</li>`;

export async function toPlay() {
  const mine = state.me ? await person(state.me).catch(() => null) : null;
  const all = state.keep.map(m => ({ m, play: settled(m, mine) })), done = all.filter(a => a.play), open = all.filter(a => !a.play);
  return html`<header class="panel-head"><h2>To play</h2><button class="round" type="button" data-close aria-label="Close">${icon('close')}</button></header>
    ${all.length ? '' : html`<div class="panel-none"><p><b>Nothing put by yet.</b></p><p>Press “Keep for later” on any map and it waits here. It ticks itself off once your play shows up.</p><a class="btn main" href="/maps">Find a map</a></div>`}
    ${done.length ? html`<h3>Done</h3><ul>${done.map(a => item(a.m, a.play))}</ul>` : ''}
    ${open.length ? html`${done.length ? html`<h3>Still to play</h3>` : ''}<ul>${open.map(a => item(a.m, null))}</ul>` : ''}
    <p class="panel-foot">In this experiment the list stays in this browser. On the real site it would follow your osu! sign-in, so a map picked on the phone is waiting at the PC.</p>`;
}

/** Takes a map off, and hands back what undoes it. */
export function unkeep(id) {
  const before = state.keep;
  drop(id);
  return () => restore(before);
}
