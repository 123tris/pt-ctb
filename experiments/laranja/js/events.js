// What happened, as sentences. Snipes are more than half of all events and come in runs, so one player's #1s from one
// day read as one line that opens up, rather than as fourteen.

import { html } from './html.js';
import * as fmt from './fmt.js';
import { CAT } from './data.js';
import { state } from './state.js';
import { cover, face, icon, name, rating } from './parts.js';

const DAN = ['the Zeroth Dan', 'the 1st Dan', 'the 2nd Dan', 'the 3rd Dan', 'the 4th Dan', 'the 5th Dan', 'the 6th Dan', 'the 7th Dan', 'the 8th Dan', 'the 9th Dan', 'the 10th Dan', 'Aleph', 'Beth', 'Ghimel', 'Zayin', 'Lamed', 'Samech', 'Tsadi', 'Shin'];
export const danName = i => DAN[i];

const dayOf = t => { const d = new Date(t * 1000); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

/** Newest first; a player's snipes of one day under the newest of them. */
export function runs(events) {
  const out = [], open = new Map();
  for (const e of events) {
    const key = e.k === 'snipe' ? `${e.u}:${dayOf(e.t)}` : null;
    if (key && open.has(key)) { open.get(key).all.push(e); continue; }
    const run = { ...e, all: [e] };
    if (key) open.set(key, run);
    out.push(run);
  }
  return out;
}

export const about = (e, id) => e.u === id || e.v === id || (Array.isArray(e.v) && e.v.includes(id)) || Boolean(e.all?.some(x => x.v === id));
const list = parts => (parts.length < 2 ? parts : [...parts.slice(0, -1).flatMap((p, i) => (i ? [', ', p] : [p])), ' and ', parts.at(-1)]);

function mapLine(e, maps) {
  const id = e.s?.[0] ?? e.m, m = id && maps[id];
  return m ? html`<a class="ev-map" href="/map/${id}">${m[1]}<span> [${m[2]}]</span></a>` : '';
}

function sentence(e, P, maps) {
  const by = name(P, e.u), n = e.all.length;
  switch (e.k) {
    case 'snipe': {
      if (n === 1) return [html`${by} took the #1 from ${name(P, e.v)}`, mapLine(e, maps)];
      const from = new Map();
      for (const x of e.all) from.set(x.v, (from.get(x.v) ?? 0) + 1);
      // Whoever lost the most, and always you.
      const most = [...from].sort((a, b) => (b[0] === state.me) - (a[0] === state.me) || b[1] - a[1]), rest = most.length - 2;
      return [html`${by} took <b>${n} #1s</b>, ${list([...most.slice(0, 2).map(([id, k]) => html`${k} from ${name(P, id)}`), ...(rest > 0 ? [fmt.plural(most.slice(2).reduce((s, [, k]) => s + k, 0), 'other')] : [])])}`, ''];
    }
    case 'pass': return [html`${by} overtook ${name(P, e.v[0])}${e.v.length > 1 ? ` and ${e.v.length - 1} more` : ''} in ${CAT[e.c]}`, html`Now #${e.r} with ${fmt.pp(e.pp)} pp`];
    case 'top': return [html`${by} set a new ${e.i === 1 ? 'best play' : `${fmt.ordinal(e.i)} best play`} in ${CAT[e.c]}`, html`<b>${fmt.pp(e.s[1])} pp</b> on ${mapLine(e, maps)}`];
    case 'mile': return [html`${by} reached <b>${fmt.num(e.pp)} pp</b> in ${CAT[e.c]}`, ''];
    case 'dan': return [html`${by} passed ${danName(e.d)}`, html`${fmt.acc(e.s[2])} on the course`];
    case 'join': return [html`${by} joined the leaderboards`, ''];
    case 'crown': return [e.mo ? html`${by} is King of the hill` : html`${by} took a King of the hill crown from ${name(P, e.v)}`, mapLine(e, maps)];
    case 'duel': return [html`${by} beat ${name(P, e.v)} ${e.sc ? `${e.sc[0]} to ${e.sc[1]}` : ''} in a ranked duel`, ''];
    default: return [html`${by} did something new`, mapLine(e, maps)];
  }
}

/** One line of the feed. `full`: on the Activity page, where a run opens up into its maps. */
export function eventRow(e, P, maps, { full = false } = {}) {
  const [what, where] = sentence(e, P, maps), many = full && e.k === 'snipe' && e.all.length > 1;
  return html`<li class="ev${about(e, state.me) ? ' ev-you' : ''}">
    <a class="ev-face" href="/player/${e.u}" tabindex="-1" aria-hidden="true">${face(e.u, 36)}</a>
    <div class="ev-t"><p>${what}</p>${where ? html`<p class="ev-where">${where}</p>` : ''}
      ${many ? html`<details><summary>See the maps${icon('down', 16)}</summary><ul class="ev-maps">${e.all.map(x => html`<li>${maps[x.s[0]] ? cover(maps[x.s[0]][3]) : ''}<span>${mapLine(x, maps)}<small>from ${name(P, x.v)}</small></span>${maps[x.s[0]] ? rating(maps[x.s[0]][4]) : ''}</li>`)}</ul></details>` : ''}</div>
    <time datetime="${new Date(e.t * 1000).toISOString()}">${full ? fmt.clock(e.t) : fmt.ago(e.t)}</time>
  </li>`;
}
