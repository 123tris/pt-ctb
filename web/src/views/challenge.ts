// A community challenge's own page (/challenge/:id): what it asks (the target, the points per grade, which plays
// count), the prizes and who has won them, where everyone stands, and the maps, with the signed-in player's grade on
// each. It's the link a creator posts on Discord, so it stands on its own. The challenge comes from the site's
// endpoints (challenges/api.js), which bring the standings up to the site's data as the page is read, a few map files
// at a time: while some are left the page says so and asks again (challenge.mount.ts). Players come from the core
// pack. render() is pure.

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { col, dataTable, empty, pageHead } from '../ui/page.ts';
import { playerLinkId, playerName, type Players } from '../ui/players.ts';
import { mapLink, osuMap, setCover } from '../ui/maps.ts';
import { posBadge } from '../ui/scores.ts';
import { bananas } from '../ui/bananas.ts';
import { reasonText } from '../ui/requests.ts';
import { isAdmin } from '../ui/admins.ts';
import {
  GRADE_KEYS, gradeOf, metaOf, placeText, pointsLine, prizeText, statusText, type Full, type GradeKey, type Standing,
} from '../ui/challenge.ts';

/** Finishers past the prizes by place, each with the prize for everyone else. */
const restWinners = (c: Full) => c.winners.filter(w => w.place > c.prizes.length);

/** Why there's no challenge to show: no endpoints on this copy, no such challenge, or anything else. */
export type Trouble = 'off' | 'missing' | 'down';

export interface Data {
  players: Players;
  id: number;
  challenge: Full | null;
  trouble: Trouble | null;
  /** Map files the standings still had to read when the answer was made: the page asks again until it's 0. */
  left: number;
  /** The data couldn't be read just now, so the standings are the last ones worked out. */
  stale: boolean;
}

export const title = (ctx: Ctx, data: Data): string => data.challenge?.title ?? ctx.t('Challenge');

/**
 * Whether the visitor may cancel it: its creator while nobody has won, or an admin, while it runs or waits for the bot.
 * A house challenge is the site's, so an admin's only.
 */
export const canCancel = (ctx: Ctx, c: Full): boolean => (c.status === 'open' || c.status === 'pending')
  && (isAdmin(ctx.me, null) || (c.creator === ctx.me && !c.house && !c.winners.length));

const back = ({ t }: Ctx): Safe => html`<p class="page-links"><a href="/challenges/community">${t('Community challenges')}</a></p>`;

/** The line under the facts: what's happening with the challenge right now, or nothing while it simply runs. */
function notice(ctx: Ctx, c: Full, data: Data): Value {
  const { t, th } = ctx;
  const creator = playerName(data.players, c.creator);
  switch (c.status) {
    case 'pending': return c.stake > 0
      ? t('Waiting for the bot to take {total} from {creator}’s wallet: the prizes and the {fee} it costs to post. It answers within 15 minutes, and the challenge opens then.', { total: bananas(ctx, c.stake + c.fee), fee: bananas(ctx, c.fee), creator })
      : t('Waiting for the bot to take the {fee} it costs to post from {creator}’s wallet. It answers within 15 minutes, and the challenge opens then.', { fee: bananas(ctx, c.fee), creator });
    case 'refused': return c.reason ? t('The bot refused this challenge’s bananas, so it never opened: {reason}', { reason: reasonText(ctx, c.reason) })
      : t('The bot refused this challenge’s bananas, so it never opened.');
    case 'done': return t('Every prize has a winner. Well played!');
    case 'ended': return !c.winners.length ? t('Time ran out and nobody reached the target.')
      : c.rest > 0 ? t('Time is up. Everyone who reached the target has their prize.') : t('Time ran out with prizes left.');
    case 'open':
      if (data.left > 0 || !c.complete) return html`<span id="challenge-reading">${t('Reading the latest plays…')}</span>`;
      if (data.stale) return t('The site’s data couldn’t be read just now: these are the standings from {ago}.', { ago: ctx.fmt.ago(c.stamp) });
      return c.stamp ? th('Standings from the site’s data of {when}. New plays count at its next update.', { when: html`<time datetime="${new Date(c.stamp * 1000).toISOString()}">${ctx.fmt.ago(c.stamp)}</time>` }) : '';
    default: return '';
  }
}

/** The prizes, a place a line: what it is, and who won it (when) or that it's still up for grabs. */
function prizeRows(ctx: Ctx, c: Full, players: Players): Safe {
  const { t, th, fmt } = ctx;
  const over = c.status !== 'open' && c.status !== 'pending';
  return html`<div class="rows">${c.prizes.map((p, i) => {
    const w = c.winners.find(x => x.place === i + 1);
    return html`<div class="row">
      <div class="challenge-prize"><span class="faint">${placeText(ctx, i + 1)}</span> <span class="prize">${prizeText(ctx, p)}</span></div>
      <div class="row-meta">${w ? th('{player} reached {points} on {date}', {
        player: playerLinkId(ctx, players, w.id, 'avatar-sm'), points: html`<b>${fmt.num(w.points)}</b>`,
        date: html`<time datetime="${new Date(w.at * 1000).toISOString()}" title="${fmt.dateTime(w.at)}">${fmt.date(w.at)}</time>`,
      }) : html`<span class="faint">${over ? t('nobody won it') : t('up for grabs')}</span>`}</div>
    </div>`;
  })}${c.rest > 0 ? html`<div class="row">
      <div class="challenge-prize"><span class="faint">${t('Everyone else who reaches the target')}</span> <span class="prize">${bananas(ctx, c.rest)}</span></div>
      <div class="row-meta">${restWinners(c).length ? ctx.tn(restWinners(c).length, '{n} player so far', '{n} players so far')
        : html`<span class="faint">${over ? t('nobody won it') : t('up for grabs')}</span>`}</div>
    </div>` : ''}</div>`;
}

/** The standings: finishers first (in the order they got there), then by points. */
function standingsTable(ctx: Ctx, c: Full, players: Players): Safe {
  const { t, fmt } = ctx;
  if (!c.standings.length) return empty(c.status === 'pending' ? t('Standings start once the challenge opens.') : t('Nobody has a play on these maps that counts yet. Be the first!'));
  const places = new Map(c.winners.map(w => [w.id, w.place]));
  const head = [col('#'), col(t('Player')), col(t('Points'), 'num'), col(t('Maps played'), 'num col-opt'), col(t('Reached the target'), 'num col-opt')];
  return dataTable(t('Standings'), head, c.standings.map((s, i) => {
    const place = places.get(s.id);
    const played = t('{n} of {total}|maps played', { n: fmt.num(s.played), total: fmt.num(c.maps.length) });
    const reached = s.at !== null ? html`<time datetime="${new Date(s.at * 1000).toISOString()}" title="${fmt.dateTime(s.at)}">${fmt.date(s.at)}</time>` : html`<span class="faint">—</span>`;
    return html`<tr class="${s.id === ctx.me ? 'me' : ''}">
      <td>${posBadge(ctx, i + 1, t('Position'))}</td>
      <td class="cell-player">${playerLinkId(ctx, players, s.id, 'avatar-sm')}
        ${place ? html` <span class="badge badge-gold">${placeText(ctx, place)}</span>` : ''}
        ${s.id === c.creator ? html` <span class="legend-tag" title="${t('Whoever makes a challenge can play it, but can’t win its prizes.')}">${t('creator')}</span>` : ''}
        <span class="cell-sub">${t('{n} of {total} maps', { n: fmt.num(s.played), total: fmt.num(c.maps.length) })}${s.at !== null ? html` · ${reached}` : ''}</span></td>
      <td class="num"><b>${fmt.num(s.points)}</b> <span class="faint">/ ${fmt.num(c.target)}</span></td>
      <td class="num col-opt">${played}</td>
      <td class="num col-opt">${reached}</td>
    </tr>`;
  }), 'table-compact');
}

/** The maps, in the creator's order: each with the visitor's grade and points (signed in), and how many have played it. */
function mapRows(ctx: Ctx, c: Full, mine: Standing | undefined): Safe {
  const { t, tn } = ctx;
  return html`<div class="rows">${c.maps.map(([id, set], i) => {
    const meta = metaOf(c.mapInfo[id]);
    const n = c.standings.filter(s => s.grades[i] !== null).length;
    const grade: GradeKey | null = mine?.grades[i] ?? null;
    return html`<div class="row">
      <div>${meta ? mapLink(ctx, id, meta) : html`<a class="map" href="${osuMap(id)}" target="_blank" rel="noopener">${setCover(set)}
        <span class="map-text"><span class="map-title">${t('Map #{id}', { id })}</span><span class="map-sub">${t('Nobody here has played it yet. Opens on osu!')}</span></span></a>`}</div>
      <div class="row-meta">
        ${ctx.me !== null && n ? (grade ? html`<span class="challenge-mine">${gradeOf(grade)} <b>${tn(c.points[grade], '{n} point', '{n} points')}</b></span>` : html`<span class="faint">${t('not played')}</span>`) : ''}
        ${c.status === 'pending' ? '' : html`<span>${n ? tn(n, '{n} player', '{n} players') : t('nobody yet')}</span>`}
        ${meta ? html`<a href="${osuMap(id)}" target="_blank" rel="noopener">${t('osu!')}</a>` : ''}
      </div>
    </div>`;
  })}</div>`;
}

/** Where the signed-in player stands, in a line over the standings. */
function mineLine(ctx: Ctx, c: Full, mine: Standing | undefined): Value {
  const { t, fmt } = ctx;
  if (ctx.me === null || c.status !== 'open') return '';
  if (!mine) return html`<p class="muted small">${t('You have no play on these maps that counts yet.')}</p>`;
  const need = c.target - mine.points;
  return html`<p class="muted small">${need > 0
    ? t('You have {points} of {target} points, from {played} of {maps} maps: {need} to go.', { points: fmt.num(mine.points), target: fmt.num(c.target), played: fmt.num(mine.played), maps: fmt.num(c.maps.length), need: fmt.num(need) })
    : t('You’ve reached the target with {points} points.', { points: fmt.num(mine.points) })}</p>`;
}

/** The cancel button's box; challenge.mount.ts swaps in the confirmation. */
export const cancelButton = (ctx: Ctx, c: Full): Safe =>
  html`<button class="btn btn-small" type="button" data-cancel-open>${c.creator === ctx.me ? ctx.t('Cancel challenge…') : ctx.t('Take down…')}</button>`;

/** The confirmation: what cancelling does, and the two ways out. */
export const cancelConfirm = (ctx: Ctx, c: Full): Safe => html`<div class="challenge-confirm">
    <p>${c.creator === ctx.me ? ctx.t('Cancel this challenge? It comes off the list for everyone.') : ctx.t('Take this challenge down? It comes off the list, and its text is removed.')}
      ${c.stake > 0 ? ctx.t('What’s left of the bananas held for its prizes goes back to the creator’s wallet.') : ''}
      ${c.fee > 0 ? ctx.t('The {fee} it cost to post doesn’t come back.', { fee: bananas(ctx, c.fee) }) : ''}</p>
    <div class="btn-row">
      <button class="btn btn-small" type="button" data-cancel-yes>${ctx.t('Confirm')}</button>
      <button class="btn btn-small" type="button" data-cancel-no>${ctx.t('Keep it')}</button>
    </div>
    <p class="small" data-cancel-error aria-live="polite"></p>
  </div>`;

export function render(ctx: Ctx, data: Data): Safe {
  const { t, th, tn, fmt } = ctx;
  const c = data.challenge;
  if (!c) {
    return html`${pageHead({ title: t('Challenge'), extra: back(ctx) })}
      ${empty(data.trouble === 'off' ? t('Community challenges aren’t set up on this copy of the site.')
        : data.trouble === 'missing' ? t('There’s no such challenge.')
          : t('This challenge couldn’t be loaded just now. Try again in a minute.'))}`;
  }
  const players = data.players;
  if (c.status === 'cancelled' || c.title === null) {
    return html`${pageHead({ title: t('Challenge'), extra: back(ctx) })}
      ${empty(th('This challenge by {player} was taken down.', { player: playerLinkId(ctx, players, c.creator, 'avatar-sm') }))}`;
  }
  const mine = ctx.me !== null ? c.standings.find(s => s.id === ctx.me) : undefined;
  const said = notice(ctx, c, data);
  const anyText = c.prizes.some(p => p.kind === 'text');
  const anyBananas = c.prizes.some(p => p.kind === 'bananas');
  const worth = GRADE_KEYS.some(g => c.points[g] > 0);
  // When it ends (running) or ended; before it opens there's only how long it will run.
  const when = c.status === 'open' ? c.ends : c.status === 'done' || c.status === 'ended' ? c.closed ?? c.ends : null;
  return html`
    <header class="page-head challenge-head">
      ${back(ctx)}
      <h1>${c.title}</h1>
      <p class="challenge-by">${th('A challenge by {player}', { player: playerLinkId(ctx, players, c.creator, 'avatar-sm') })}
        <span class="badge ${c.status === 'open' ? 'badge-accent' : c.status === 'refused' ? 'badge-red' : ''}">${statusText(ctx, c)}</span></p>
      ${c.note ? html`<p class="challenge-note">${c.note}</p>` : ''}
    </header>

    <dl class="kv kv-strip challenge-facts">
      <div><dt>${t('Target')}</dt><dd>${tn(c.target, '{n} point', '{n} points')}</dd></div>
      <div><dt>${t('Maps')}</dt><dd>${fmt.num(c.maps.length)}</dd></div>
      <div><dt>${c.status === 'pending' || c.status === 'refused' ? t('Runs for') : c.status === 'open' ? t('Ends') : t('Ended')}</dt>
        <dd>${when === null ? t('{n} days', { n: c.days }) : html`<time datetime="${new Date(when * 1000).toISOString()}" title="${fmt.dateTime(when)}">${fmt.date(when)}</time>`}</dd></div>
      <div><dt>${t('Plays that count')}</dt><dd>${c.fresh ? t('Set since it opened') : t('Any, old ones too')}</dd></div>
      ${worth ? html`<div class="challenge-grades"><dt>${t('Points for your grade on each map')}</dt><dd>${pointsLine(ctx, c.points)}</dd></div>` : ''}
    </dl>
    ${said ? html`<p class="notice small challenge-notice" aria-live="polite">${said}</p>` : ''}

    <section class="section">
      <div class="section-head"><h2>${t('Prizes')}</h2><span class="muted small">${t('For the first to reach the target, in the order they get there.')}</span></div>
      ${prizeRows(ctx, c, players)}
      <p class="muted small mt-2">${c.house ? t('These prizes are on the house: the bot pays each winner’s wallet.')
        : anyBananas ? t('The bot holds the banana prizes from the start and pays each winner’s wallet.') : ''}
        ${anyText ? t('Prizes that aren’t bananas are {creator}’s to hand over: the site only shows who won.', { creator: playerName(players, c.creator) }) : ''}</p>
    </section>

    <section class="section">
      <div class="section-head"><h2>${t('Standings')}</h2></div>
      ${mineLine(ctx, c, mine)}
      ${standingsTable(ctx, c, players)}
    </section>

    <section class="section">
      <div class="section-head"><h2>${t('Maps')}</h2><span class="muted small">${t('Your best play on each map counts.')}</span></div>
      ${mapRows(ctx, c, mine)}
    </section>

    <div class="section btn-row challenge-actions">
      <button class="btn btn-small" type="button" id="challenge-copy">${t('Copy as a Discord post')}</button>
      ${canCancel(ctx, c) ? html`<div id="challenge-cancel">${cancelButton(ctx, c)}</div>` : ''}
    </div>`;
}
