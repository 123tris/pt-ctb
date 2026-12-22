// Activity: everything that's happened, day by day, as sentences.

import { html } from '../html.js';
import * as fmt from '../fmt.js';
import { load, players } from '../data.js';
import { face, name } from '../parts.js';
import { state } from '../state.js';
import { setQuery } from '../router.js';
import { about, eventRow, runs } from '../events.js';

const KINDS = [['', 'Everything', null], ['you', 'About you', null], ['snipe', '#1s taken', ['snipe', 'crown']], ['pass', 'Overtakes', ['pass']], ['top', 'Best plays', ['top', 'mile']], ['rest', 'The rest', ['dan', 'join', 'duel', 'bounty', 'post', 'tip']]];

/** Who has been taking #1s, and who from. */
function trade(events, P) {
  const by = new Map(), of = id => { if (!by.has(id)) by.set(id, { id, took: 0, lost: 0 }); return by.get(id); };
  const snipes = events.filter(e => e.k === 'snipe');
  for (const e of snipes) { of(e.u).took++; of(e.v).lost++; }
  const all = [...by.values()].sort((a, b) => b.took - a.took || a.lost - b.lost), top = all.slice(0, 8), me = by.get(state.me);
  if (!snipes.length) return '';
  const days = Math.max(1, Math.round((events[0].t - events.at(-1).t) / 86400)), row = r => html`<tr><td><span>${face(r.id, 28)}${name(P, r.id)}</span></td><td>${r.took || ''}</td><td>${r.lost || ''}</td></tr>`;
  return html`<aside class="act-side"><h2>${snipes.length} #1s changed hands</h2><p>In the last ${days} days.</p>
    <table class="trade"><thead><tr><th scope="col"><span class="sr">Player</span></th><th scope="col">Took</th><th scope="col">Lost</th></tr></thead><tbody>${top.map(row)}${me && !top.includes(me) ? row(me) : ''}</tbody></table></aside>`;
}

export async function page({ params }) {
  const [P, act] = await Promise.all([players(), load('activity.json')]), all = runs(act.events);
  let kind = KINDS.some(k => k[0] === params.get('show')) ? params.get('show') : '', most = 60;
  const chosen = () => all.filter(e => (kind === 'you' ? about(e, state.me) : !kind || KINDS.find(k => k[0] === kind)[2].includes(e.k)));
  const draw = () => {
    const list = chosen(), days = new Map();
    for (const e of list.slice(0, most)) { const d = fmt.dayName(e.t); days.set(d, [...(days.get(d) ?? []), e]); }
    return html`${[...days].map(([d, es]) => html`<section><h2>${d}</h2><ul>${es.map(e => eventRow(e, P, act.maps, { full: true }))}</ul></section>`)}
      ${list.length ? '' : html`<div class="list-none"><p><b>Nothing here lately</b></p><p>${kind === 'you' ? 'Nobody has taken a #1 from you or passed you in the last two weeks.' : 'Try another kind.'}</p></div>`}
      ${list.length > most ? html`<button class="btn quiet" type="button" data-older>Show older</button>` : ''}`;
  };
  return {
    title: 'Activity',
    html: html`<div class="band"><div class="wrap page-head"><h1>Activity</h1><div class="act-bar" role="group" aria-label="Show">${KINDS.filter(k => k[0] !== 'you' || state.me).map(([k, label]) => html`<button class="chip" type="button" data-kind="${k}" aria-pressed="${String(k === kind)}">${label}</button>`)}</div></div></div>
      <div class="wrap act-two"><div class="act">${draw()}</div>${trade(act.events, P)}</div>`,
    mount(root) {
      const host = root.querySelector('.act');
      root.addEventListener('click', e => {
        const b = e.target.closest('[data-kind]');
        if (b) {
          kind = b.dataset.kind;
          most = 60;
          for (const x of root.querySelectorAll('[data-kind]')) x.setAttribute('aria-pressed', String(x === b));
          setQuery({ show: kind });
        } else if (e.target.closest('[data-older]')) most += 80;
        else return;
        host.innerHTML = String(draw());
      });
    },
  };
}
