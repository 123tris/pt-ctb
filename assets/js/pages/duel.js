// A duel's own page, /duel/:id (duels/<n>.json, tools/lib/duels.mjs): the two sides and the final score, their
// ratings before and after, the format and the lobby on osu!, then every round with each side's score. It's the link
// the bot posts with a result, so it stands on its own. A side is a player in a 1v1 and a team in a team duel (2v2,
// 3v3) or a tournament's match, which also has its bans and roll, and each round's slot in the pool and who picked it.

import { html } from '../core/html.js';
import { duel, playerIndex, NotFound } from '../core/data.js';
import { M } from '../core/model.js';
import { setTitle, avatar, nameClass, playerLink, mapText, cover, starsBadge, empty, myId } from '../core/ui.js';
import {
  matchUrl, deltaText, formatText, bestOfText, sizeText, isTeamDuel, tournamentName, STATUS_TEXT, voidText, duelist, roundBadge, slotBadge, sidesOf,
} from '../core/duels.js';
import { bananas } from '../core/bananas.js';
import * as fmt from '../core/fmt.js';
import { t, th } from '../core/i18n.js';

/** One player's side of the scoreboard: avatar, name, a Winner badge, and their rating before → after a ranked duel. */
function playerSide(side, s, index, me) {
  const p = duelist(s, index);
  return html`<div class="duel-board-side ${side.won ? 'duel-winner' : ''} ${s.u === me ? 'me' : ''}">
    <a class="duel-board-player" href="/player/${s.u}">${avatar(s.u, 'avatar-md')}<span class="${nameClass(p)}">${p.name}</span></a>
    ${side.won ? html`<span class="badge badge-gold">${t('Winner')}</span>` : ''}
    ${s.after !== undefined ? html`<span class="duel-board-rating">${fmt.num(s.before)} → <b>${fmt.num(s.after)}</b> ${deltaText(Math.round(s.after - s.before))}</span>` : ''}
  </div>`;
}

/**
 * A team's side of the scoreboard: its name when it has one (a tournament's team) with its players under it, else the
 * players themselves, and a Winners badge.
 */
function teamSide(side, index, me) {
  const list = html`<span class="duel-team-players">${side.players.map(p => playerLink(duelist(p, index), null, side.named ? 'avatar-sm' : 'avatar-md'))}</span>`;
  return html`<div class="duel-board-side ${side.won ? 'duel-winner' : ''} ${side.players.some(p => p.u === me) ? 'me' : ''}">
    ${side.named ? html`<div class="duel-team"><span class="duel-team-name">${side.name}</span>${list}</div>` : list}
    ${side.won ? html`<span class="badge badge-gold">${t('Winners')}</span>` : ''}
  </div>`;
}

/** Whether a side took the round: by its team in a team duel or a tournament match, by the player in a plain 1v1. */
const tookRound = (r, side) => (r.won !== undefined ? r.won === side.team : side.players.length === 1 && r.winner === side.players[0].u);

/** The tick before the score that took the round. */
const tick = () => html`<span class="duel-check" aria-hidden="true">✓</span><span class="sr-only">${t('won')}: </span>`;

/** A player's score on a round of a 1v1: the score (✓ for the round's winner), then accuracy, misses and a fail. */
function scoreCell(r, side) {
  const s = r.scores.find(x => x.u === side.players[0]?.u);
  if (!s) return html`<td class="num duel-score"><span class="faint">${t('no score')}</span></td>`;
  const won = tookRound(r, side);
  return html`<td class="num duel-score ${won ? 'duel-won' : ''}">
    <span class="duel-score-main">${won ? tick() : ''}${fmt.num(s.score)}</span>
    <span class="duel-score-sub">${s.acc !== null ? fmt.acc(s.acc) : ''}${s.miss ? html` · <span class="miss-n">✕${fmt.num(s.miss)}</span>` : ''}${s.pass ? '' : html` · <span class="miss-n">${t('failed')}</span>`}</span>
  </td>`;
}

/** One player's line under their team's total: a small avatar, their name, score, accuracy and misses (or a fail). */
function playerScore(p, s, index) {
  const who = html`${avatar(p.u, 'avatar-sm')}<b class="${nameClass(duelist(p, index))}">${duelist(p, index).name}</b>`;
  if (!s) return html`<span class="duel-player-score">${who}<span>${t('no score')}</span></span>`;
  return html`<span class="duel-player-score">${who}<span>${fmt.num(s.score)}</span><span class="duel-player-acc">${s.acc !== null ? fmt.acc(s.acc) : ''}</span><span class="miss-n">${s.miss ? html`✕${fmt.num(s.miss)}` : ''}${s.pass ? '' : html` ${t('failed')}`}</span></span>`;
}

/**
 * A team's cell in a round: its total (✓ for the round's winner), then each player's score under it; a player with no
 * score counts 0 and says so. The team's name rides along for phones, where a round stacks and the table's head is
 * out of sight.
 */
function teamCell(r, side, index) {
  const scores = side.players.map(p => r.scores.find(s => s.u === p.u));
  const total = scores.reduce((n, s) => n + (s?.score ?? 0), 0);
  const won = tookRound(r, side);
  return html`<td class="num duel-score ${won ? 'duel-won' : ''}">
    <span class="duel-score-team" aria-hidden="true">${side.name}</span>
    ${scores.some(Boolean) ? html`<span class="duel-score-main">${won ? tick() : ''}${fmt.num(total)}</span>
    ${side.players.map((p, i) => playerScore(p, scores[i], index))}` : html`<span class="faint">${t('no score')}</span>`}
  </td>`;
}

/**
 * The rounds as a table: the map (with the mod the bot rolled it with, or its slot in a tournament's pool, and its
 * stars with that mod), who picked it, and each side's score; a void round says why.
 */
function roundsTable(d, maps, sides, index) {
  const teams = isTeamDuel(d);
  const cell = (r, side) => (teams ? teamCell(r, side, index) : scoreCell(r, side));
  return html`<div class="table-wrap" data-label="${t('Rounds')}"><table class="table-compact duel-rounds${teams ? ' duel-teams' : ''}">
    <thead><tr><th class="col-n">#</th><th>${t('Map')}</th>
      <th class="num col-p">${sides[0].name}</th><th class="num col-p">${sides[1].name}</th></tr></thead>
    <tbody>${d.rounds.map((r, i) => {
      const meta = maps[r.map];
      const { title, sub } = mapText(r.map, meta);
      const stars = r.stars ?? meta?.[M.STARS];
      const badge = roundBadge(r);
      const picker = !r.void && (r.pick === 0 || r.pick === 1) ? sides[r.pick] : null;
      const tied = !r.void && r.scores.length > 0 && (r.won !== undefined ? r.won === null : r.winner === null);
      return html`<tr class="${r.void ? 'duel-void' : ''}">
        <td class="col-n faint">${r.n ?? i + 1}</td>
        <td class="duel-map"><a class="map" href="/map/${r.map}">${cover(meta)}<span class="map-text">
          <span class="map-title" title="${title}">${title}</span>
          <span class="map-sub">${badge ? html`${badge} ` : ''}${stars ? html`${starsBadge(stars)} ` : ''}${meta ? sub : ''}</span></span></a>
          ${picker ? html`<span class="duel-pick">${t('Picked by {team}', { team: picker.name })}</span>` : ''}
          ${r.void ? html`<span class="duel-note">${t('Didn’t count: {reason}', { reason: voidText(r.void) })}</span>`
            : tied ? html`<span class="duel-note">${r.slot ? t('A tie: nobody scored') : t('A tie: nobody scored, and a new map was rolled')}</span>` : ''}</td>
        ${cell(r, sides[0])}${cell(r, sides[1])}
      </tr>`;
    })}</tbody>
  </table></div>`;
}

/** The roll in one line: who won it, both rolls, and what that decided (the winner picks first, the other bans first). */
function rollText(roll, sides, bans) {
  const [x, y] = roll.rolls.map(n => fmt.num(n));
  if (roll.won !== 0 && roll.won !== 1) return t('{a} rolled {x} and {b} rolled {y}.', { a: sides[0].name, b: sides[1].name, x, y });
  const vars = { team: sides[roll.won].name, other: sides[1 - roll.won].name, a: roll.won === 0 ? x : y, b: roll.won === 0 ? y : x };
  return bans ? t('{team} won the roll ({a} to {b}), so {other} banned first and {team} picked first.', vars)
    : t('{team} won the roll ({a} to {b}) and picked first.', vars);
}

/** A tournament match's bans, each with its team, the slot and the map, and the roll for first pick in one line. */
function bansSection(d, maps, sides) {
  const bans = d.bans ?? [];
  const roll = Array.isArray(d.roll?.rolls) ? d.roll : null;
  if (!bans.length && !roll) return '';
  return html`
    <section class="section">
      <div class="section-head"><h2>${bans.length ? t('Bans') : t('The roll')}</h2></div>
      ${bans.length ? html`<ul class="duel-bans">${bans.map(b => html`<li>${th('{team} banned {slot} {map}', {
        team: html`<b>${sides[b.team]?.name}</b>`, slot: slotBadge(b.slot),
        map: html`<a href="/map/${b.map}">${mapText(b.map, maps[b.map]).title}</a>`,
      })}</li>`)}</ul>` : ''}
      ${roll ? html`<p class="small muted">${rollText(roll, sides, bans.length > 0)}</p>` : ''}
    </section>`;
}

export default async function duelPage(root, { params, isCurrent }) {
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new NotFound(`duel ${params.id}`);
  const [{ duel: d, maps }, index] = await Promise.all([duel(id), playerIndex()]);
  if (!isCurrent()) return;
  const sides = sidesOf(d, index);
  const [a, b] = sides;
  const names = { a: a.name, b: b.name };
  setTitle(t('{a} vs {b}', names));
  const me = myId();
  const tn = d.tn;
  // Whoever didn't win: in a forfeit, the side that gave up.
  const loser = a.won ? b : a;
  const when = d.end ?? d.start;
  const facts = [
    // A tournament match's tournament is in the line above the names; here it says its size.
    tn ? [sizeText(d), bestOfText(d)].filter(Boolean).join(' · ') : formatText(d),
    STATUS_TEXT[d.status],
    d.stars && `${fmt.num(d.stars[0], 2)}–${fmt.num(d.stars[1], 2)}★`,
    d.wager && th('{n} each on it', { n: bananas(d.wager) }),
    when && html`<span title="${fmt.dateTime(when)}">${fmt.date(when)}</span>`,
  ].filter(Boolean);
  // Several players called by their names forfeit in the plural; a team with a name of its own is one, like a player.
  const forfeit = loser.players.length > 1 && !loser.named ? t('{names} forfeited.', { names: loser.name })
    : d.ranked ? t('{name} forfeited, which counts as a loss.', { name: loser.name }) : t('{name} forfeited.', { name: loser.name });
  const side = s => (s.players.length === 1 ? playerSide(s, s.players[0], index, me) : teamSide(s, index, me));
  const notes = isTeamDuel(d) ? [
    d.rounds.length ? t('A team’s score on a map is its players’ ScoreV2 scores added up.') : '',
    tn ? '' : t('Team duels are unranked: nobody’s rating moves.'),
  ].filter(Boolean) : [];

  root.innerHTML = String(html`
    <header class="page-head">
      <span class="eyebrow">${tn
        ? html`<a href="/tournament/${tn.id}">${tournamentName(tn)}</a> · <a href="/tournament/${tn.id}/match/${tn.match}">${t('Match {n}', { n: fmt.num(tn.match) })}</a>`
        : html`<a href="/challenges/duels">${t('Duels')}</a> · ${t('Duel {code}', { code: d.code ?? `#${d.id}` })}`}</span>
      <h1>${t('{a} vs {b}', names)}</h1>
    </header>

    <section class="duel-board ${d.status === 'abandoned' ? 'duel-muted' : ''}" aria-label="${t('Final score')}">
      ${side(a)}
      <div class="duel-board-score"><span>${fmt.num(a.pts)}</span><span class="duel-dash" aria-label="${t('to')}">–</span><span>${fmt.num(b.pts)}</span></div>
      ${side(b)}
    </section>
    <p class="duel-facts">${facts.map((f, i) => html`${i ? html`<span class="sep-dot" aria-hidden="true"> · </span>` : ''}${f}`)}</p>
    ${d.status === 'abandoned' ? html`<p class="notice">${t('Abandoned: no round counted for 30 minutes, so it doesn’t count for anyone’s rating and any wager went back.')}</p>`
      : d.status === 'forfeit' ? html`<p class="notice">${forfeit}</p>` : ''}
    <div class="btn-row mt-3">
      ${d.mp ? html`<a class="btn" href="${matchUrl(d.mp)}" target="_blank" rel="noopener">${t('Match on osu!')}</a>` : ''}
      ${tn ? html`<a class="btn" href="/tournament/${tn.id}/bracket">${t('The bracket')}</a>` : html`<a class="btn" href="/challenges/duels">${t('All duels')}</a>`}
    </div>
    ${bansSection(d, maps, sides)}

    <section class="section">
      <div class="section-head"><h2>${t('Rounds')}</h2></div>
      ${d.rounds.length ? roundsTable(d, maps, sides, index) : empty(t('No rounds were played.'))}
      ${notes.length ? html`<p class="small muted mt-3">${notes.join(' ')}</p>` : ''}
    </section>`);
}
