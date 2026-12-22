// The card that follows a fruit under the pointer. The list beside the field says the same, so it's for the mouse only.

import { html } from './html.js';
import * as fmt from './fmt.js';
import { cover, rating } from './parts.js';

const el = document.querySelector('.tip');

export function mapTip(p, x, y, r) {
  if (!p) { el.hidden = true; return; }
  el.innerHTML = String(html`${cover(p.set, 'card')}<b>${p.title}</b><span>${p.artist}</span><span class="tip-s">${rating(p.stars)}${p.len ? fmt.length(p.len) : ''}${p.note ? html`<em>${p.note}</em>` : ''}</span>`);
  el.hidden = false;
  const box = el.getBoundingClientRect(), below = y - r - 14 - box.height < 8;
  el.style.left = `${Math.min(innerWidth - box.width - 8, Math.max(8, x - box.width / 2))}px`;
  el.style.top = `${below ? y + r + 14 : y - r - 14 - box.height}px`;
}
export const hideTip = () => { el.hidden = true; };
