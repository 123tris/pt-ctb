// A tournament match's page (/tournament/:id/match/:n). Before it's played: the two sides, when it is and how its
// players change that (one proposes a time, the other accepts or keeps the current one), and how the lobby runs.
// While it's played: what the bot last reported (bans, picks, the map up, the score). After: the duel itself, drawn by
// the duel page's own pieces (views/duel.ts) once the bot has published its record. The match comes from the site's
// endpoints; render() is pure, and tournament-match.mount.ts sends what the buttons ask for.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Full, Match, OneBody, Round, Team } from '../client/tournaments.ts';
import { addDays, dayOf, LIMITS as RULES } from '../../../tournaments/rules.js';
import { slotsNeeded } from '../../../tournaments/pools.js';
import { empty } from '../ui/page.ts';
import { playerLinkId, type Players } from '../ui/players.ts';
import type { MapMeta } from '../ui/maps.ts';
import { matchUrl, type Duel } from '../ui/duels.ts';
import { bansSection, board as duelBoard, roundsSection } from './duel.ts';
import {
  bansText, bestOfText, bracketRoundName, clockText, dayText, daysText, experimentalTag, isDecided, isMine, mapsLine, matchLabel, membersOf, roundName, sizeText,
  slotBadge, teamOf, troubleText, waitingSide, whenText, type Trouble,
} from '../ui/tournaments.ts';

export interface Data {
  players: Players;
  id: number;
  n: number;
  /** The endpoints' answer; null when they aren't on this copy ('off') or couldn't be reached ('down'). */
  body: OneBody | null;
  trouble: Trouble;
  /** The match's duel as the bot published it, with its file's maps; null until then (and for a hand-set result). */
  duel: Duel | null;
  maps: Record<string, MapMeta>;
  /** A box opened in place: proposing a time, setting one, setting a result. */
  open?: string | null;
  /** Free times the endpoint offered when the one asked for was taken. */
  free?: number[];
}

const find = (data: Data): { tn: Full; m: Match; round: Round | null; teams: [Team | null, Team | null] } | null => {
  const tn = data.body?.tournament;
  const m = tn?.matches.find(x => x.n === data.n);
  if (!tn || !m) return null;
  return { tn, m, round: tn.rounds.find(r => r.n === m.round) ?? null, teams: [teamOf(tn, m.teams[0]), teamOf(tn, m.teams[1])] };
};

const sideName = (ctx: Ctx, m: Match, teams: readonly (Team | null)[], i: 0 | 1): string => teams[i]?.name ?? waitingSide(ctx, m, i);

export function title(ctx: Ctx, data: Data): string {
  const found = find(data);
  return found ? ctx.t('{a} vs {b}', { a: sideName(ctx, found.m, found.teams, 0), b: sideName(ctx, found.m, found.teams, 1) }) : ctx.t('Match');
}

const act = (name: string, label: Value, { primary = false, small = false, value = '', disabled = false }: { primary?: boolean; small?: boolean; value?: string | number; disabled?: boolean } = {}): Safe =>
  html`<button class="btn ${primary ? 'btn-primary' : ''} ${small ? 'btn-small' : ''}" type="button" data-act="${name}" ${value !== '' ? html`data-value="${value}"` : ''} ${disabled ? raw('disabled') : ''}>${label}</button>`;

const problemLine = (): Safe => html`<p class="challenge-warn small" role="alert" data-problem hidden></p>`;

/** The scoreboard from the tournament's own record: a team (or a side still to be decided) each side of the points. */
function board(ctx: Ctx, data: Data, tn: Full, m: Match, teams: readonly (Team | null)[]): Safe {
  const { t, fmt } = ctx;
  const done = isDecided(m);
  const points = done && m.points ? m.points : m.status === 'live' && m.live ? m.live.points : [0, 0];
  const side = (i: 0 | 1) => {
    const team = teams[i];
    const won = done && m.won === i;
    return html`<div class="duel-board-side ${won ? 'duel-winner' : ''} ${isMine(ctx, team) ? 'me' : ''}">
      ${team ? html`<div class="duel-team">${tn.size > 1 ? html`<span class="duel-team-name">${team.seed ? html`<span class="tn-seed">${team.seed}</span> ` : ''}${team.name}</span>` : ''}
          <span class="duel-team-players">${membersOf(team).map(u => playerLinkId(ctx, data.players, u, tn.size === 1 ? 'avatar-md' : 'avatar-sm'))}</span></div>`
        : html`<span class="tn-tbd">${waitingSide(ctx, m, i)}</span>`}
      ${won ? html`<span class="badge badge-gold">${tn.size > 1 ? t('Winners') : t('Winner')}</span>` : ''}
    </div>`;
  };
  return html`<section class="duel-board" aria-label="${done ? t('Final score') : t('Score')}">
      ${side(0)}
      <div class="duel-board-score"><span>${fmt.num(points[0]!)}</span><span class="duel-dash" aria-label="${t('to')}">–</span><span>${fmt.num(points[1]!)}</span></div>
      ${side(1)}
    </section>`;
}

/** What the result means for the bracket: who goes where next. */
function outcome(ctx: Ctx, tn: Full, m: Match, teams: readonly (Team | null)[]): Value {
  const { t } = ctx;
  if (!isDecided(m) || m.won === null) return '';
  const winner = teams[m.won], loser = teams[1 - m.won];
  if (!winner || !loser) return '';
  const next = (took: 'winner' | 'loser') => tn.matches.find(x => x.from.some(f => f?.match === m.n && f.took === took) && x.status !== 'skipped');
  const up = next('winner'), down = next('loser');
  const lower = (s: string) => s.charAt(0).toLocaleLowerCase(ctx.locale) + s.slice(1);
  const first = up ? t('{team} go on to the {round}.', { team: winner.name, round: lower(bracketRoundName(ctx, up.br, tn)) })
    : m.br === '3rd' ? t('{team} take third place.', { team: winner.name }) : t('{team} win the tournament.', { team: winner.name });
  const second = down ? t('{team} drop to the {round}.', { team: loser.name, round: lower(bracketRoundName(ctx, down.br, tn)) })
    : loser.place ? t('{team} finish in {place}.', { team: loser.name, place: lower(ctx.t('{nth} place', { nth: ctx.fmt.ordinal(loser.place) })) }) : t('{team} are out.', { team: loser.name });
  return html`<p class="notice mt-3">${m.status === 'forfeit' ? html`${t('Decided by forfeit.')} ` : ''}${m.reason ? html`${m.reason} ` : ''}${first} ${second}</p>`;
}

/** The days a time can be proposed on: the round's, from today, as [day, words]. */
function dayOptions(ctx: Ctx, round: Round | null, now: number): [string, string][] {
  if (!round?.first || !round.last) return [];
  const out: [string, string][] = [];
  const today = dayOf(now) as string;
  for (let day = round.first > today ? round.first : today, i = 0; day <= round.last && i < 40; day = addDays(day, 1) as string, i++) out.push([day, dayText(ctx, day)]);
  return out;
}

/** The day-and-time fields a proposal or a set time is typed into. */
function timeFields(ctx: Ctx, data: Data, round: Round | null, m: Match, action: string, label: string, primary: boolean): Value {
  const { t } = ctx;
  const days = dayOptions(ctx, round, data.body!.now);
  if (!days.length) return html`<p class="small muted">${t('The round’s dates are over. The organiser or an admin can still set a time.')}</p>`;
  const current = m.time ? (dayOf(m.time) as string) : '';
  return html`<div class="tn-propose" data-box="${action}">
      <div class="field"><label for="mk-day">${t('Day')}</label><select class="select" id="mk-day">${days.map(([day, words]) => html`<option value="${day}" ${day === current ? raw('selected') : ''}>${words}</option>`)}</select></div>
      <div class="field"><label for="mk-time">${t('Time (Lisbon)')}</label><input class="input tn-num" id="mk-time" type="time" value="${m.time ? clockText(ctx, m.time) : '21:00'}" step="300"></div>
      ${act(`${action}-send`, label, { primary })}${act('close', t('Cancel'))}
    </div>
    ${data.free?.length ? html`<p class="small">${t('Two matches start around then already. Free times near it:')}</p>
      <div class="btn-row">${data.free.map(time => act(`${action}-at`, whenText(ctx, time), { small: true, value: time }))}</div>` : ''}`;
}

/** When the match is, and what the visitor can do about it. */
function when(ctx: Ctx, data: Data, tn: Full, m: Match, round: Round | null, teams: readonly (Team | null)[]): Value {
  const { t, th } = ctx;
  const you = data.body!.you;
  const mySide = teams.findIndex(team => isMine(ctx, team));
  const privileged = Boolean(you && (you.organiser || you.admin));
  if (m.status === 'waiting') {
    return html`<section class="tn-when" aria-label="${t('When it’s played')}"><div class="tn-when-time">${t('Waiting for its teams')}</div>
      <p>${t('It gets a time as soon as both sides are known: the round’s last evening at 21:00, Lisbon time, until the two agree another.')}</p></section>`;
  }
  if (m.status === 'live') {
    const live = m.live;
    const name = (i: number | null) => (i === null ? '' : teams[i]?.name ?? '');
    const phase = !live ? t('The lobby is open.') : live.phase === 'waiting' ? t('The lobby is open and waiting for the players.')
      : live.phase === 'roll' ? t('The captains are rolling for who picks first.')
        : live.phase === 'ban' ? (live.turn === null ? t('The bans are on.') : t('It’s {team}’s turn to ban.', { team: name(live.turn) }))
          : live.phase === 'pick' ? (live.turn === null ? t('The next map is being picked.') : t('It’s {team}’s turn to pick.', { team: name(live.turn) }))
            : live.phase === 'playing' ? (live.map?.slot ? t('{slot} is being played.', { slot: live.map.slot }) : t('A map is being played.')) : t('It just ended: the result is on its way.');
    // A slot's map, where the round's pool is on the page: its title beside the slot.
    const title = (slot: string): Value => {
      const s = round?.pool?.find(x => x.slot === slot);
      return s?.map && s.title ? html` <a class="small" href="/map/${s.map}">${s.title}</a>` : '';
    };
    return html`<section class="tn-when" aria-label="${t('When it’s played')}"><div class="tn-when-time">${t('Being played now')}</div>
      <p>${phase} ${t('This page fills in as the bot reports; it asks again every minute.')}</p>
      ${live && (live.bans.length || live.picks.length) ? html`<ul class="duel-bans">
        ${live.bans.map(b => html`<li>${th('{team} banned {slot}', { team: html`<b>${name(b.team)}</b>`, slot: slotBadge(ctx, b.slot) })}${title(b.slot)}</li>`)}
        ${live.picks.map(p => html`<li>${p.team === null ? th('Tiebreaker {slot}', { slot: slotBadge(ctx, p.slot) }) : th('{team} picked {slot}', { team: html`<b>${name(p.team)}</b>`, slot: slotBadge(ctx, p.slot) })}${title(p.slot)}${
          p.winnerTeam !== null ? html` · ${t('won by {team}', { team: name(p.winnerTeam) })}` : ''}</li>`)}
      </ul>` : ''}
      ${m.mp ? html`<div class="btn-row"><a class="btn" href="${matchUrl(m.mp)}" target="_blank" rel="noopener">${t('Match on osu!')}</a></div>` : ''}</section>`;
  }
  // Ready: a time (or none, after a match that didn't happen), a proposal perhaps, and the buttons of whoever may use them.
  const proposal = m.proposal;
  const theirs = proposal && mySide >= 0 && proposal.by !== mySide;
  const mine = proposal && mySide >= 0 && proposal.by === mySide;
  const asker = proposal ? teams[proposal.by]?.name ?? '' : '';
  const timeLine = m.time ? whenText(ctx, m.time) : t('No time yet');
  const words = !m.time ? t('The match didn’t happen at its time, so it needs a new one. Propose one inside the round’s dates ({days}), at least an hour away.', { days: daysText(ctx, round?.first ?? null, round?.last ?? null) })
    : proposal ? th('{team} asked to play on {when} instead. Until the other side answers, the current time stands.', { team: html`<b>${asker}</b>`, when: html`<b>${whenText(ctx, proposal.time)}</b>` })
      : t('The bot opens the lobby at {time} and invites everyone in osu!. A side that isn’t all there 15 minutes after the time loses the match.', { time: clockText(ctx, m.time - RULES.lobbyOpens) });
  const buttons: Value[] = [];
  if (mySide >= 0) {
    if (theirs) buttons.push(act('answer-yes', t('Accept {when}', { when: whenText(ctx, proposal!.time) }), { primary: true }), act('answer-no', m.time ? t('Keep {when}', { when: whenText(ctx, m.time) }) : t('Decline')));
    if (mine) buttons.push(html`<span class="small muted">${t('Waiting for the other side’s answer.')}</span>`);
    if (data.open !== 'propose') buttons.push(act('open', proposal ? t('Propose another time…') : m.time ? t('Propose another time…') : t('Propose a time…'), { value: 'propose', primary: !theirs && !m.time }));
  }
  if (privileged && data.open !== 'set') buttons.push(act('open', t('Set the time…'), { value: 'set' }));
  return html`<section class="tn-when" aria-label="${t('When it’s played')}">
      <div class="tn-when-time">${timeLine}</div>
      <p>${words}</p>
      ${mySide < 0 && !privileged ? html`<p class="small muted">${tn.size === 1 ? t('Only the two players can propose another time.') : t('Only the two teams’ players can propose another time.')}</p>` : ''}
      ${data.open === 'propose' ? timeFields(ctx, data, round, m, 'propose', t('Propose it'), true) : ''}
      ${data.open === 'set' ? timeFields(ctx, data, round, m, 'set', t('Set this time'), false) : ''}
      ${problemLine()}
      ${buttons.length ? html`<div class="btn-row">${buttons}</div>` : ''}
    </section>`;
}

/** How the lobby runs, for a round with a pool; a rolled round says so in a line. */
function lobby(ctx: Ctx, tn: Full, round: Round | null): Value {
  const { t, th } = ctx;
  if (!round) return '';
  const target = Math.ceil(round.bestOf / 2);
  const kbd = (text: string) => html`<span class="kbd">${text}</span>`;
  if (round.maps !== 'pool') {
    return html`<section class="section">
      <div class="section-head"><h2>${t('In the lobby')}</h2></div>
      <p class="notice">${t('No bans or picks in this round: the bot rolls each map with its mod when the one before ends, as it does in a duel. First to {n} wins.', { n: target })}</p>
    </section>`;
  }
  const captain = tn.size === 1 ? t('Each player types {roll}. The higher roll picks first; the other bans first.') : t('Each captain types {roll}. The higher roll picks first; the other team bans first.');
  return html`<section class="section">
      <div class="section-head"><h2>${t('In the lobby')}</h2></div>
      <div class="steps">
        <div class="step"><div><b>${t('Roll')}</b><p>${th(captain, { roll: kbd('!roll') })}</p></div></div>
        ${round.bans ? html`<div class="step"><div><b>${t('Ban')}</b><p>${th('{n}, by its slot: {ban}.', { n: bansText(ctx, round.bans), ban: kbd('!ban DT2') })}</p></div></div>` : ''}
        <div class="step"><div><b>${t('Pick')}</b><p>${th('Take turns: {pick}. The bot puts the map and its mods up and starts when everyone is ready, or on {start}.', { pick: kbd('!pick NM1'), start: kbd('!start') })}</p></div></div>
        <div class="step"><div><b>${t('Tiebreaker')}</b><p>${t('At {n}–{n} the bot puts the tiebreaker up by itself.', { n: target - 1 })}</p></div></div>
      </div>
      <p class="small muted mt-3">${tn.size === 1 ? t('Two minutes for each ban and pick; after that the bot picks at random from what’s left.')
        : th('Two minutes for each ban and pick; after that the bot picks at random from what’s left. If the captain isn’t in the lobby, a teammate’s {ban} and {pick} count.', { ban: kbd('!ban'), pick: kbd('!pick') })}
        ${t('First to {n} wins; bans and picks can use up to {maps} of the pool’s maps.', { n: target, maps: slotsNeeded(round.bestOf, round.bans) as number })}</p>
    </section>`;
}

/** The organiser's and an admin's way to settle a match by hand. */
function resultTools(ctx: Ctx, data: Data, tn: Full, m: Match, round: Round | null, teams: readonly (Team | null)[]): Value {
  const { t } = ctx;
  const you = data.body!.you;
  if (!you || !(you.organiser || you.admin) || m.status !== 'ready' || !teams[0] || !teams[1]) return '';
  const target = Math.ceil((round?.bestOf ?? 1) / 2);
  return html`<details class="history tn-tools" ${data.open === 'result' ? raw('open') : ''}><summary><h2 class="card-h">${you.organiser ? t('Organiser’s tools') : t('Admin’s tools')}</h2><span class="history-toggle"></span></summary>
      <div class="history-body">
        <p class="small muted">${t('For a match the bot didn’t see: a no-show it missed, or one settled by agreement. It moves the bracket on at once and can’t be undone here.')}</p>
        ${data.open === 'result' ? html`<div class="tn-propose" data-box="result">
            <div class="field"><label for="mk-won">${t('Who won')}</label><select class="select" id="mk-won"><option value="0">${teams[0].name}</option><option value="1">${teams[1].name}</option></select></div>
            <div class="field"><label for="mk-a">${t('Points: {team}', { team: teams[0].name })}</label><input class="input tn-num" id="mk-a" type="number" min="0" max="${target}" step="1" value="${target}"></div>
            <div class="field"><label for="mk-b">${t('Points: {team}', { team: teams[1].name })}</label><input class="input tn-num" id="mk-b" type="number" min="0" max="${target}" step="1" value="0"></div>
            <div class="field tn-field-grow"><label for="mk-reason">${t('Why (players see this)')}</label><input class="input" id="mk-reason" maxlength="200" autocomplete="off"></div>
            ${act('result-send', t('Set this result'))}${act('close', t('Cancel'))}
          </div>` : html`<div class="btn-row">${act('open', t('Set the result by hand…'), { small: true, value: 'result' })}</div>`}
        ${problemLine()}
      </div></details>`;
}

/** The page's inside: what tournament-match.mount.ts draws again after each answer. */
export function inner(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  const found = find(data);
  if (!data.body || !found) {
    return html`<header class="page-head"><span class="eyebrow"><a href="/tournaments">${t('Tournaments')}</a></span><h1>${t('Match')}</h1></header>
      ${empty(!data.body ? html`<p>${troubleText(ctx, data.trouble)}</p><p><a class="btn" href="/tournaments">${t('All tournaments')}</a></p>`
        : html`<p>${t('This tournament has no such match.')}</p><p><a class="btn" href="/tournament/${data.id}/bracket">${t('The bracket')}</a></p>`)}`;
  }
  const { tn, m, round, teams } = found;
  const done = isDecided(m);
  const head = html`<header class="page-head">
      <span class="eyebrow"><a href="/tournament/${tn.id}">${tn.name}</a> · ${bracketRoundName(ctx, m.br, tn)} · ${t('Match {n}', { n: m.n })}</span>
      <h1>${t('{a} vs {b}', { a: sideName(ctx, m, teams, 0), b: sideName(ctx, m, teams, 1) })} ${experimentalTag(ctx)}</h1>
    </header>`;
  const pool = round ? html`<a href="/tournament/${tn.id}/pools?round=${round.n}">${round.maps === 'pool' ? t('{round} pool', { round: roundName(ctx, round, tn) }) : mapsLine(ctx, round)}</a>` : '';
  const facts: Value[] = [
    sizeText(tn.size), round ? bestOfText(ctx, round.bestOf) : '', round && round.maps === 'pool' && !done ? bansText(ctx, round.bans) : '', pool,
    done ? '' : round ? t('to be played {days}', { days: daysText(ctx, round.first, round.last) }) : '',
  ].filter(Boolean);
  const factsLine = html`<p class="duel-facts">${facts.map((f, i) => html`${i ? html`<span class="sep-dot" aria-hidden="true"> · </span>` : ''}${f}`)}</p>`;
  const links = html`<div class="btn-row mt-3">
      ${m.mp && m.status !== 'live' ? html`<a class="btn" href="${matchUrl(m.mp)}" target="_blank" rel="noopener">${t('Match on osu!')}</a>` : ''}
      <a class="btn" href="/tournament/${tn.id}/bracket">${t('The bracket')}</a>
      ${data.duel ? html`<a class="btn" href="/duel/${data.duel.id}">${t('Duel {code}', { code: data.duel.code ?? `#${data.duel.id}` })}</a>` : ''}
    </div>`;

  if (done) {
    const duel = data.duel;
    return html`${head}
      ${duel ? duelBoard(ctx, duel, data.players) : board(ctx, data, tn, m, teams)}
      ${factsLine}
      ${outcome(ctx, tn, m, teams)}
      ${links}
      ${duel ? html`${bansSection(ctx, duel, data.maps, data.players)}${roundsSection(ctx, duel, data.maps, data.players)}`
        : m.duel ? html`<p class="small muted mt-3">${t('Each map’s scores show here once the bot’s next update has the duel.')}</p>` : ''}`;
  }
  return html`${head}
    ${board(ctx, data, tn, m, teams)}
    ${factsLine}
    ${when(ctx, data, tn, m, round, teams)}
    ${links}
    ${lobby(ctx, tn, round)}
    ${resultTools(ctx, data, tn, m, round, teams)}`;
}

export const render = (ctx: Ctx, data: Data): Safe => html`<div id="tn-page">${inner(ctx, data)}</div>`;

export { matchLabel };
