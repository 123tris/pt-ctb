// Community challenges, a tab of Challenges (/challenges/community): the challenges players make for each other
// (challenges/api.js). A list of maps, points for your grade on each, and prizes for the first to reach the target:
// bananas the bot holds, or something the creator hands over themselves; the site's own (challenges/house.js) are
// among them, with the house's prizes. The tab lists the ones running and the ones
// finished; each has its own page (/challenge/:id, views/challenge.ts), and "Create a challenge" opens the form
// (/challenge/new, views/challenge-new.ts). Unlike the other tabs this one comes from the site's endpoints, not the
// export, so a copy of the site without them says so. render() is pure and there's nothing to wire up after.

import { html, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { empty } from '../ui/page.ts';
import { playerLinkId, type Players } from '../ui/players.ts';
import { reasonText } from '../ui/requests.ts';
import { placeText, prizeTags, statusText, targetText, type Brief } from '../ui/challenge.ts';

/** What the list couldn't be read for: no endpoints on this copy ('off'), or anything else ('down'). */
export type Trouble = 'off' | 'down';

export interface Data {
  players: Players;
  /** GET /api/challenges, or null when it couldn't be read (`trouble` says why). */
  list: { bananas: boolean; challenges: Brief[] } | null;
  trouble: Trouble | null;
}

/** The tab's line under the tab strip. */
export const intro = ({ t }: Ctx): string =>
  t('Challenges players set for each other: a list of maps, points for your grade on each, and prizes for the first to reach the target.');

/** The challenges running now, for the tab's figure. */
export const openCount = (data: Data | null): number | undefined => data?.list?.challenges.filter(c => c.status === 'open').length;

const running = (c: Brief) => c.status === 'open' || c.status === 'pending' || c.status === 'refused';

/** Winners a row names: with a prize for everyone there can be many, and the challenge's page has them all. */
const SHOWN_WINNERS = 3;

/** A challenge's row: its name, who made it and what it asks; where it stands; then the prizes and who won them. */
function row(ctx: Ctx, c: Brief, players: Players): Safe {
  const { t, th, tn, fmt } = ctx;
  const state = c.status === 'refused' && c.reason ? t('refused: {reason}', { reason: reasonText(ctx, c.reason) }) : statusText(ctx, c);
  return html`<div class="row challenge-row ${c.creator === ctx.me ? 'me' : ''}">
    <div class="row-main">
      <a class="challenge-name" href="/challenge/${c.id}">${c.title}</a>
      <div class="justify-start row-meta">${th('by {player}', { player: playerLinkId(ctx, players, c.creator, 'avatar-sm') })}
        <span>${tn(c.maps, '{n} map', '{n} maps')}</span><span>${targetText(ctx, c.target)}</span>${c.house ? html`<span>${t('prizes on the house')}</span>` : ''}</div>
    </div>
    <div class="row-meta">
      ${c.status === 'open' && c.lead !== null ? html`<span class="challenge-lead">${th('{player} leads with {points}', { player: playerLinkId(ctx, players, c.lead, 'avatar-sm'), points: html`<b>${fmt.num(c.lead_points ?? 0)}</b>` })}</span>` : ''}
      ${c.status === 'open' && c.lead === null && c.stamp > 0 ? html`<span>${t('nobody has played yet')}</span>` : ''}
      <span class="badge ${c.status === 'open' ? 'badge-accent' : c.status === 'refused' ? 'badge-red' : ''}">${state}</span>
    </div>
    <div class="challenge-foot">${prizeTags(ctx, c.prizes, c.rest)}
      ${c.winners.slice(0, SHOWN_WINNERS).map(w => html`<span class="challenge-winner">${th('{place}: {player}', { place: placeText(ctx, w.place), player: playerLinkId(ctx, players, w.id, 'avatar-sm') })}</span>`)}
      ${c.winners.length > SHOWN_WINNERS ? html`<span>${t('and {n} more', { n: ctx.fmt.num(c.winners.length - SHOWN_WINNERS) })}</span>` : ''}</div>
  </div>`;
}

/** The tab's panel: "Create a challenge", the challenges running (yours waiting for the bot among them), the finished. */
export function render(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  if (!data.list) {
    return empty(data.trouble === 'off' ? t('Community challenges aren’t set up on this copy of the site.')
      : t('The challenges couldn’t be loaded just now. Try again in a minute.'));
  }
  const now = data.list.challenges.filter(running);
  const past = data.list.challenges.filter(c => !running(c));
  return html`
    <div class="btn-row mb-6"><a class="btn btn-primary" href="/challenge/new">${t('Create a challenge')}</a></div>
    <section>
      <div class="section-head"><h2>${t('Running now')}</h2></div>
      ${now.length ? html`<div class="rows">${now.map(c => row(ctx, c, data.players))}</div>`
        : empty(t('No challenge is running. Make the first one!'))}
    </section>
    ${past.length ? html`<section class="section">
      <div class="section-head"><h2>${t('Finished')}</h2></div>
      <div class="rows">${past.map(c => row(ctx, c, data.players))}</div>
    </section>` : ''}`;
}
