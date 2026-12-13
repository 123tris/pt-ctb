// A duel's own page (/duel/:id), as assets/js/pages/duel.js draws it from its file (duels/<n>.json,
// tools/lib/duels.mjs): the two sides and the final score, their ratings before and after, the format and the lobby
// on osu!, then every round with each side's score. It's the link the bot posts with a result, so it stands on its own.
// A side is a player in a 1v1 and a team in a team duel (2v2, 3v3) or a tournament's match, which also has the line
// back to its tournament, its bans and roll, and each round's slot in the pool and who picked it. The page is made of
// three pieces a tournament's match page draws too: board(), bansSection() and roundsSection().
// Players come from the core pack. render() is pure, and there's nothing to wire up after.

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import { M } from '../kernel/model.ts';
import { empty } from '../ui/page.ts';
import type { Players } from '../ui/players.ts';
import { cover, mapText, starsBadge, type MapMeta } from '../ui/maps.ts';
import { bananas } from '../ui/bananas.ts';
import {
  bestOfText, deltaText, duelistAvatar, duelistClass, duelistLink, duelistName, formatText, isTeamDuel, matchUrl, roundBadge, sidesOf, sizeText,
  slotBadge, statusText, tournamentName, voidText, type Duel, type DuelParty, type DuelRoll, type DuelRound, type DuelScore, type DuelSide,
} from '../ui/duels.ts';

/** A duels file's maps: { id: map tuple }, null for a map the export has no details for. */
export type Maps = Record<string, MapMeta>;

export interface Data {
  core: CorePack;
  duel: Duel;
  /** The maps of its file's duels. */
  maps: Maps;
}

/** "Alice vs Bob", "Alice & Bob vs Carol & Dan", "Prato Cheio vs Fruta da Época": the site's names, or the ones the duel has. */
export function title(ctx: Ctx, data: Data): string {
  const [a, b] = sidesOf(ctx, data.core.players, data.duel);
  return ctx.t('{a} vs {b}', { a: a.name, b: b.name });
}

/** One player's side of the scoreboard: avatar, name, a Winner badge, and their rating before → after a ranked duel. */
function playerSide(ctx: Ctx, side: DuelParty, s: DuelSide, players: Players): Safe {
  const { t, fmt } = ctx;
  return html`<div class="duel-board-side ${side.won ? 'duel-winner' : ''} ${s.u === ctx.me ? 'me' : ''}">
    <a class="duel-board-player" href="/player/${s.u}">${duelistAvatar(ctx, players, s.u, 'avatar-md')}<span class="${duelistClass(ctx, players, s.u)}">${duelistName(players, s)}</span></a>
    ${side.won ? html`<span class="badge badge-gold">${t('Winner')}</span>` : ''}
    ${s.after !== undefined ? html`<span class="duel-board-rating">${fmt.num(s.before)} → <b>${fmt.num(s.after)}</b> ${deltaText(ctx, Math.round(s.after - s.before!))}</span>` : ''}
  </div>`;
}

/**
 * A team's side of the scoreboard: its name when it has one (a tournament's team) with its players under it, else the
 * players themselves, and a Winners badge.
 */
function teamSide(ctx: Ctx, side: DuelParty, players: Players): Safe {
  const mine = side.players.some(p => p.u === ctx.me);
  const list = html`<span class="duel-team-players">${side.players.map(p => duelistLink(ctx, players, p, side.named ? 'avatar-sm' : 'avatar-md'))}</span>`;
  return html`<div class="duel-board-side ${side.won ? 'duel-winner' : ''} ${mine ? 'me' : ''}">
    ${side.named ? html`<div class="duel-team"><span class="duel-team-name">${side.name}</span>${list}</div>` : list}
    ${side.won ? html`<span class="badge badge-gold">${ctx.t('Winners')}</span>` : ''}
  </div>`;
}

/** The scoreboard: both sides either side of the final score, the one loud thing on the page. */
export function board(ctx: Ctx, d: Duel, players: Players): Safe {
  const { t, fmt } = ctx;
  const [a, b] = sidesOf(ctx, players, d);
  const side = (s: DuelParty) => (s.players.length === 1 ? playerSide(ctx, s, s.players[0], players) : teamSide(ctx, s, players));
  return html`<section class="duel-board ${d.status === 'abandoned' ? 'duel-muted' : ''}" aria-label="${t('Final score')}">
      ${side(a)}
      <div class="duel-board-score"><span>${fmt.num(a.pts)}</span><span class="duel-dash" aria-label="${t('to')}">–</span><span>${fmt.num(b.pts)}</span></div>
      ${side(b)}
    </section>`;
}

/** Whether a side took the round: by its team in a team duel or a tournament match, by the player in a plain 1v1. */
const tookRound = (r: DuelRound, side: DuelParty): boolean =>
  (r.won !== undefined ? r.won === side.team : side.players.length === 1 && r.winner === side.players[0].u);

/** The tick before the score that took the round. */
const tick = ({ t }: Ctx): Safe => html`<span class="duel-check" aria-hidden="true">✓</span><span class="sr-only">${t('won')}: </span>`;

/** A player's score on a round of a 1v1: the score (✓ for the round's winner), then accuracy, misses and a fail. */
function scoreCell(ctx: Ctx, r: DuelRound, side: DuelParty): Safe {
  const { t, fmt } = ctx;
  const s = r.scores.find(x => x.u === side.players[0]?.u);
  if (!s) return html`<td class="num duel-score"><span class="faint">${t('no score')}</span></td>`;
  const won = tookRound(r, side);
  return html`<td class="num duel-score ${won ? 'duel-won' : ''}">
    <span class="duel-score-main">${won ? tick(ctx) : ''}${fmt.num(s.score)}</span>
    <span class="duel-score-sub">${s.acc !== null ? fmt.acc(s.acc) : ''}${s.miss ? html` · <span class="miss-n">✕${fmt.num(s.miss)}</span>` : ''}${s.pass ? '' : html` · <span class="miss-n">${t('failed')}</span>`}</span>
  </td>`;
}

/** One player's line under their team's total: a small avatar, their name, score, accuracy and misses (or a fail). */
function playerScore(ctx: Ctx, p: DuelSide, s: DuelScore | undefined, players: Players): Safe {
  const { t, fmt } = ctx;
  const who = html`${duelistAvatar(ctx, players, p.u, 'avatar-sm')}<b class="${duelistClass(ctx, players, p.u)}">${duelistName(players, p)}</b>`;
  if (!s) return html`<span class="duel-player-score">${who}<span>${t('no score')}</span></span>`;
  return html`<span class="duel-player-score">${who}<span>${fmt.num(s.score)}</span><span class="duel-player-acc">${s.acc !== null ? fmt.acc(s.acc) : ''}</span><span class="miss-n">${s.miss ? html`✕${fmt.num(s.miss)}` : ''}${s.pass ? '' : html` ${t('failed')}`}</span></span>`;
}

/**
 * A team's cell in a round: its total (✓ for the round's winner), then each player's score under it; a player with no
 * score counts 0 and says so. The team's name rides along for phones, where a round stacks and the table's head is
 * out of sight.
 */
function teamCell(ctx: Ctx, r: DuelRound, side: DuelParty, players: Players): Safe {
  const { t, fmt } = ctx;
  const scores = side.players.map(p => r.scores.find(s => s.u === p.u));
  const total = scores.reduce((n, s) => n + (s?.score ?? 0), 0);
  const won = tookRound(r, side);
  return html`<td class="num duel-score ${won ? 'duel-won' : ''}">
    <span class="duel-score-team" aria-hidden="true">${side.name}</span>
    ${scores.some(Boolean) ? html`<span class="duel-score-main">${won ? tick(ctx) : ''}${fmt.num(total)}</span>
    ${side.players.map((p, i) => playerScore(ctx, p, scores[i], players))}` : html`<span class="faint">${t('no score')}</span>`}
  </td>`;
}

/**
 * The rounds as a table: the map (with the mod the bot rolled it with, or its slot in a tournament's pool, and its
 * stars with that mod), who picked it, and each side's score; a void round says why.
 */
function roundsTable(ctx: Ctx, d: Duel, maps: Maps, players: Players): Safe {
  const { t } = ctx;
  const sides = sidesOf(ctx, players, d);
  const teams = isTeamDuel(d);
  const cell = (r: DuelRound, side: DuelParty) => (teams ? teamCell(ctx, r, side, players) : scoreCell(ctx, r, side));
  return html`<div class="table-wrap" data-label="${t('Rounds')}"><table class="table-compact duel-rounds${teams ? ' duel-teams' : ''}">
    <thead><tr><th class="col-n">#</th><th>${t('Map')}</th>
      <th class="num col-p">${sides[0].name}</th><th class="num col-p">${sides[1].name}</th></tr></thead>
    <tbody>${d.rounds.map((r, i) => {
      const meta = maps[r.map];
      const { title, sub } = mapText(ctx, r.map, meta);
      const stars = r.stars ?? meta?.[M.STARS];
      const badge = roundBadge(ctx, r);
      const picker = !r.void && (r.pick === 0 || r.pick === 1) ? sides[r.pick] : null;
      const tied = !r.void && r.scores.length > 0 && (r.won !== undefined ? r.won === null : r.winner === null);
      return html`<tr class="${r.void ? 'duel-void' : ''}">
        <td class="col-n faint">${r.n ?? i + 1}</td>
        <td class="duel-map"><a class="map" href="/map/${r.map}">${cover(meta)}<span class="map-text">
          <span class="map-title" title="${title}">${title}</span>
          <span class="map-sub">${badge ? html`${badge} ` : ''}${stars ? html`${starsBadge(ctx, stars)} ` : ''}${meta ? sub : ''}</span></span></a>
          ${picker ? html`<span class="duel-pick">${t('Picked by {team}', { team: picker.name })}</span>` : ''}
          ${r.void ? html`<span class="duel-note">${t('Didn’t count: {reason}', { reason: voidText(ctx, r.void) })}</span>`
            : tied ? html`<span class="duel-note">${r.slot ? t('A tie: nobody scored') : t('A tie: nobody scored, and a new map was rolled')}</span>` : ''}</td>
        ${cell(r, sides[0])}${cell(r, sides[1])}
      </tr>`;
    })}</tbody>
  </table></div>`;
}

/**
 * The rounds' section: the table, and for a team duel how a team's score is made (and, outside a tournament, that
 * nobody's rating moves).
 */
export function roundsSection(ctx: Ctx, d: Duel, maps: Maps, players: Players): Safe {
  const { t } = ctx;
  const notes = isTeamDuel(d) ? [
    d.rounds.length ? t('A team’s score on a map is its players’ ScoreV2 scores added up.') : '',
    d.tn ? '' : t('Team duels are unranked: nobody’s rating moves.'),
  ].filter(Boolean) : [];
  return html`
    <section class="section">
      <div class="section-head"><h2>${t('Rounds')}</h2></div>
      ${d.rounds.length ? roundsTable(ctx, d, maps, players) : empty(t('No rounds were played.'))}
      ${notes.length ? html`<p class="small muted mt-3">${notes.join(' ')}</p>` : ''}
    </section>`;
}

/** The roll in one line: who won it, both rolls, and what that decided (the winner picks first, the other bans first). */
function rollText(ctx: Ctx, roll: DuelRoll, sides: readonly [DuelParty, DuelParty], bans: boolean): string {
  const { t, fmt } = ctx;
  const [x, y] = roll.rolls.map(n => fmt.num(n));
  if (roll.won === null) return t('{a} rolled {x} and {b} rolled {y}.', { a: sides[0].name, b: sides[1].name, x, y });
  const vars = { team: sides[roll.won].name, other: sides[1 - roll.won].name, a: roll.won === 0 ? x : y, b: roll.won === 0 ? y : x };
  return bans ? t('{team} won the roll ({a} to {b}), so {other} banned first and {team} picked first.', vars)
    : t('{team} won the roll ({a} to {b}) and picked first.', vars);
}

/**
 * A tournament match's bans, each with its team, the slot and the map, and the roll for first pick in one line.
 * Nothing for a duel with neither.
 */
export function bansSection(ctx: Ctx, d: Duel, maps: Maps, players: Players): Safe | '' {
  const bans = d.bans ?? [];
  const roll = d.roll ?? null;
  if (!bans.length && !roll) return '';
  const { t, th } = ctx;
  const sides = sidesOf(ctx, players, d);
  return html`
    <section class="section">
      <div class="section-head"><h2>${bans.length ? t('Bans') : t('The roll')}</h2></div>
      ${bans.length ? html`<ul class="duel-bans">${bans.map(b => html`<li>${th('{team} banned {slot} {map}', {
        team: html`<b>${sides[b.team]?.name}</b>`, slot: slotBadge(ctx, b.slot),
        map: html`<a href="/map/${b.map}">${mapText(ctx, b.map, maps[b.map]).title}</a>`,
      })}</li>`)}</ul>` : ''}
      ${roll ? html`<p class="small muted">${rollText(ctx, roll, sides, bans.length > 0)}</p>` : ''}
    </section>`;
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t, th, fmt } = ctx;
  const { duel: d, maps } = data;
  const players = data.core.players;
  const [a, b] = sidesOf(ctx, players, d);
  const tn = d.tn;
  // Whoever didn't win: in a forfeit, the side that gave up.
  const loser = a.won ? b : a;
  const when = d.end ?? d.start;
  const facts: Value[] = [
    // A tournament match's tournament is in the line above the names; here it says its size.
    tn ? [sizeText(d), bestOfText(ctx, d)].filter(Boolean).join(' · ') : formatText(ctx, d),
    statusText(ctx, d.status),
    d.stars && `${fmt.num(d.stars[0], 2)}–${fmt.num(d.stars[1], 2)}★`,
    d.wager && th('{n} each on it', { n: bananas(ctx, d.wager) }),
    when && html`<span title="${fmt.dateTime(when)}">${fmt.date(when)}</span>`,
  ].filter(Boolean);
  // Several players called by their names forfeit in the plural; a team with a name of its own is one, like a player.
  const forfeit = loser.players.length > 1 && !loser.named ? t('{names} forfeited.', { names: loser.name })
    : d.ranked ? t('{name} forfeited, which counts as a loss.', { name: loser.name }) : t('{name} forfeited.', { name: loser.name });

  return html`
    <header class="page-head">
      <span class="eyebrow">${tn
        ? html`<a href="/tournament/${tn.id}">${tournamentName(ctx, tn)}</a> · <a href="/tournament/${tn.id}/match/${tn.match}">${t('Match {n}', { n: fmt.num(tn.match) })}</a>`
        : html`<a href="/challenges/duels">${t('Duels')}</a> · ${t('Duel {code}', { code: d.code ?? `#${d.id}` })}`}</span>
      <h1>${t('{a} vs {b}', { a: a.name, b: b.name })}</h1>
    </header>

    ${board(ctx, d, players)}
    <p class="duel-facts">${facts.map((f, i) => html`${i ? html`<span class="sep-dot" aria-hidden="true"> · </span>` : ''}${f}`)}</p>
    ${d.status === 'abandoned' ? html`<p class="notice">${t('Abandoned: no round counted for 30 minutes, so it doesn’t count for anyone’s rating and any wager went back.')}</p>`
      : d.status === 'forfeit' ? html`<p class="notice">${forfeit}</p>` : ''}
    <div class="btn-row mt-3">
      ${d.mp ? html`<a class="btn" href="${matchUrl(d.mp)}" target="_blank" rel="noopener">${t('Match on osu!')}</a>` : ''}
      ${tn ? html`<a class="btn" href="/tournament/${tn.id}/bracket">${t('The bracket')}</a>` : html`<a class="btn" href="/challenges/duels">${t('All duels')}</a>`}
    </div>
    ${bansSection(ctx, d, maps, players)}
    ${roundsSection(ctx, d, maps, players)}`;
}
