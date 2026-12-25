// A player as a card: their picture, their place on a board in big figures, their name and a line about them, in their
// picture's colour (ui/tone.ts), the first three in gold, silver and bronze. The Players page is an album of them
// (views/players.ts), and a profile's head wears the same picture and place (views/player.ts).

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { avatarSrc, isInactiveOnOsu, type Players } from './players.ts';
import { toneStyle, type Tone } from './tone.ts';

/** The class of a card's ink: the podium's metals for the first three, grey for who no longer plays, else their colour's. */
export const inkClass = (players: Players, row: number, place: number): string =>
  (place >= 1 && place <= 3 ? ` place-${place}` : isInactiveOnOsu(players, row) ? ' gone' : '');

/** The player's picture, in osu!'s own size, with their place on it. */
export const cardFace = (ctx: Ctx, players: Players, row: number, place: number): Safe =>
  html`<img class="pcard-face" ${avatarSrc(ctx, players, row, 236)} alt="" width="236" height="236" loading="lazy" decoding="async" data-hide-broken>${place ? html`<b class="pcard-no">${ctx.fmt.num(place)}</b>` : ''}`;

/** About how wide a name is in the display face, in letters, so it can be as big as its card holds. */
const widthOf = (name: string): number => [...name].reduce((sum, c) => sum + (/[A-Z_@mwMW]/.test(c) ? 1.18 : /[il.\-[\]1 ]/.test(c) ? 0.55 : 1), 0);
const fit = (name: string): string => Math.min(15.5, 158 / Math.max(6, widthOf(name))).toFixed(1);

export interface PlayerCard {
  row: number;
  tone: Tone | null;
  /** Their place in the album's order; 0 for an order that gives none. */
  place: number;
  /** A word or two about them, and the figure the album is sorted by. */
  about: Value;
  figure: Value;
  /** The card's back, shown under the pointer: figures by name. */
  back: readonly (readonly [string, Value])[];
}

export function playerCard(ctx: Ctx, players: Players, { row, tone, place, about, figure, back }: PlayerCard): Safe {
  const name = players.name.at(row);
  return html`<li class="pcard-slot"${tone ? toneStyle(tone) : ''}><a class="pcard${inkClass(players, row, place)}" href="/player/${players.id[row]}">
    ${cardFace(ctx, players, row, place)}
    <span class="pcard-name" style="--fit:${fit(name)}">${name}</span>
    <span class="pcard-facts"><span>${about}</span><b>${figure}</b></span>
    <span class="pcard-back" aria-hidden="true"><b>${name}</b>${back.map(([label, value]) => html`<span><span>${label}</span><b>${value}</b></span>`)}</span>
  </a></li>`;
}
