// A tournament's page (/tournament/:id and its tabs: /bracket, /pools, /teams), from the site's endpoints
// (GET /api/tournaments/:id): the overview with the visitor's place in it and the one thing they can do next, the
// bracket as columns of matches, each round's map pool once players may see it, and the teams. Players' names and
// pictures come from the core pack, the visitor's wallet from economy.json. render() is pure; tournament.mount.ts
// sends what the buttons ask for and draws the answer.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Full, Match, OneBody, Team, You } from '../client/tournaments.ts';
import { empty, stat } from '../ui/page.ts';
import { playerName, rowOf, type Players } from '../ui/players.ts';
import { playerPicker } from '../ui/pickers.ts';
import { bananas, signInButton, type Wallet } from '../ui/bananas.ts';
import {
  bansText, bestOfText, bracketRoundName, checkList, clockText, coversText, currentRound, daysText, isDecided, isMine, isReal, isUpcoming, LIMITS, mapsLine,
  matchLabel, matchRow, matchWhen, member, membersOf, placeText, placesText, poolTable, prizeList, progress, roundName, showText, spanText, splitText,
  teamLine, teamOf, teamsIn, tournamentHead, troubleText, waitingSide, whenText, type Tab, type Trouble,
} from '../ui/tournaments.ts';

import { matchTotal } from '../../../tournaments/rules.js';

export const TABS: readonly Tab[] = ['overview', 'bracket', 'pools', 'teams'];

export interface Data {
  players: Players;
  id: number;
  /** The endpoints' answer; null when they aren't on this copy ('off') or couldn't be reached ('down'). */
  body: OneBody | null;
  trouble: Trouble;
  tab: Tab;
  /** The Map pools tab's round (?round=), or null for the one being played. */
  round: number | null;
  signInHere: boolean;
  /** The visitor's wallet (economy.json), or null: signed out, or none yet. */
  wallet: Wallet | null;
  /** A box opened in place: naming a team, inviting, calling it off… */
  open?: string | null;
}

export const title = (ctx: Ctx, data: Data): string => data.body?.tournament.name ?? ctx.t('Tournament');

const act = (name: string, label: Value, { primary = false, small = false, value = '', disabled = false }: { primary?: boolean; small?: boolean; value?: string | number; disabled?: boolean } = {}): Safe =>
  html`<button class="btn ${primary ? 'btn-primary' : ''} ${small ? 'btn-small' : ''}" type="button" data-act="${name}" ${value !== '' ? html`data-value="${value}"` : ''} ${disabled ? raw('disabled') : ''}>${label}</button>`;

/** Where a refusal shows, by the button that was pressed: tournament.mount.ts fills it in, so nothing typed is lost to a redraw. */
const problemLine = (): Safe => html`<p class="challenge-warn small" role="alert" data-problem hidden></p>`;

// ---- Your place ---------------------------------------------------------------------------------------------------------

/** What entering costs and what the wallet has, with the one rule before the button: [the lines, whether it's covered]. */
function feeLines(ctx: Ctx, tn: Full, wallet: Wallet | null, bananasOn: boolean): [Value, boolean] {
  const { t } = ctx;
  if (!tn.fee || !bananasOn) return ['', true];
  const have = wallet?.b ?? null;
  const ok = have !== null && have >= tn.fee;
  return [html`<dl class="kv post-cost">
      <div><dt>${t('Entry fee')}</dt><dd>${bananas(ctx, tn.fee)}</dd></div>
      ${have !== null ? html`<div><dt>${t('Your wallet')}</dt><dd>${bananas(ctx, have)}</dd></div>
        <div><dt>${ok ? t('Left after') : t('Short by')}</dt><dd>${bananas(ctx, Math.abs(have - tn.fee))}</dd></div>` : ''}
    </dl>
    ${checkList(ctx, [[ok, have === null ? t('A wallet with the bot: it makes one at its next update after your first sign-in')
      : t('Your wallet covers the {fee} entry fee (you have {have})', { fee: bananas(ctx, tn.fee), have: bananas(ctx, have) })]])}
    <p class="small muted">${t('The bot holds it with the prizes. It comes back if you leave before sign-ups close, if your team isn’t complete by then, or if the tournament is called off.')}</p>`, ok];
}

const box = (title: Value, body: Value, actions: Value = ''): Safe => html`<section class="tn-you" aria-labelledby="tn-you-title" id="tn-you">
    <div class="tn-you-text"><h2 id="tn-you-title">${title}</h2>${body}</div>${actions ? html`<div class="btn-row">${actions}</div>` : ''}
  </section>`;

/** Your team while sign-ups are open: who's in, who hasn't answered, and (for its captain) inviting and renaming. */
function teamBox(ctx: Ctx, data: Data, tn: Full, you: You, team: Team): Safe {
  const { t, tn: plural } = ctx;
  const players = data.players;
  const captain = team.captain === you.id;
  const inNow = team.players.filter(p => p.state === 'in').length;
  const taken = team.players.length;
  const missing = tn.size - inNow;
  const list = html`<ul class="tn-roster">${team.players.map(p => html`<li>${member(ctx, players, p.u, html`${p.u === team.captain ? html`<span class="legend-tag">${t('captain')}</span>` : ''}${
    p.state === 'invited' ? html`<span class="faint small">${t('hasn’t answered yet')}</span>` : p.state === 'paying' ? html`<span class="faint small">${t('waiting for the bot to take the fee')}</span>` : ''}`)}${
    captain && p.u !== you.id ? act('remove', p.state === 'invited' ? t('Take the invite back') : t('Remove'), { small: true, value: p.u }) : ''}</li>`)}</ul>`;
  const invite = captain && taken < tn.size ? (data.open === 'invite'
    ? html`<div class="tn-inline" data-box="invite"><label class="small muted" for="tn-invite">${t('Invite a PT player by name')}</label>
        ${playerPicker(players, 'tn-invite', -1, t('Player’s name'))}${act('invite-send', t('Send the invite'), { primary: true, small: true })}${act('close', t('Cancel'), { small: true })}</div>`
    : act('open', t('Invite a teammate…'), { primary: missing > 0, value: 'invite' })) : '';
  const rename = captain ? (data.open === 'rename'
    ? html`<div class="tn-inline" data-box="rename"><label class="small muted" for="tn-team-name">${t('The team’s name, 3 to 24 characters')}</label>
        <input class="input" id="tn-team-name" maxlength="${LIMITS.teamName[1]}" value="${team.name}" autocomplete="off">${act('rename-send', t('Save the name'), { small: true })}${act('close', t('Cancel'), { small: true })}</div>`
    : act('open', t('Rename the team…'), { value: 'rename' })) : '';
  const leave = data.open === 'leave'
    ? html`<div class="tn-inline" data-box="leave"><span class="small">${captain && inNow <= 1 ? t('This ends the team and takes back its invites.') : captain ? t('A teammate becomes its captain.') : t('Your place opens up again.')}
        ${tn.fee ? t('Your entry fee comes back.') : ''}</span>${act('withdraw', captain && inNow <= 1 ? t('Yes, withdraw the team') : t('Yes, leave the team'), { small: true })}${act('close', t('No, stay'), { small: true })}</div>`
    : act('open', captain && inNow <= 1 ? t('Withdraw the team…') : t('Leave the team…'), { value: 'leave' });
  // Every place taken and only the bot's part left (it takes an entry fee at its next update): not "needs a player".
  const paying = team.players.filter(p => p.state === 'paying').length;
  const heading = team.status === 'in' ? t('{team} is in', { team: team.name })
    : missing > 0 && missing === paying ? t('{team} is in once the bot has taken the entry fees', { team: team.name })
      : plural(missing, '{team} needs {n} more player', '{team} needs {n} more players', { team: team.name });
  const body = html`${list}
    <p>${team.status === 'in' ? (tn.close ? t('The bracket is drawn when sign-ups close, {when}.', { when: whenText(ctx, tn.close) }) : '')
      : missing > 0 && missing === paying ? t('That’s at its next update, within 15 minutes.')
        : t('A team that isn’t complete when sign-ups close is taken out, and its entry fees go back.')}</p>${problemLine()}`;
  return box(heading, body, html`${invite}${rename}${leave}`);
}

/** The visitor's place in the tournament: one object whose words and one main button follow where they stand. */
function yourPlace(ctx: Ctx, data: Data, body: OneBody): Value {
  const { t, th, tn: plural } = ctx;
  const { tournament: tn, you } = body;
  const players = data.players;
  if (tn.status === 'signups') {
    const closes = tn.close ? t('Sign-ups close {when}.', { when: whenText(ctx, tn.close) }) : '';
    if (!you) return box(t('Sign in to enter'), html`<p>${t('Entering is under your osu! name, so the site has to know who you are.')} ${closes}</p>`, signInButton(ctx, data.signInHere));
    const team = teamOf(tn, you.team);
    if (you.state === 'paying' && !team) return soloIn(ctx, data, tn, you);
    if (team && you.state !== 'invited') return tn.size === 1 ? soloIn(ctx, data, tn, you) : teamBox(ctx, data, tn, you, team);
    if (you.state === 'solo') return soloIn(ctx, data, tn, you);
    if (!you.eligible) {
      return box(t('You can’t enter this one'), html`<p>${you.why === 'rank' ? t('It’s for players ranked #{n} or lower in Portugal.', { n: tn.rankLimit ?? 0 })
        : t('Only PT players on the site can enter: your osu! account isn’t in its list of Portuguese players.')}</p>`);
    }
    const [fee, covered] = feeLines(ctx, tn, data.wallet, body.bananas);
    const refused = you.refused ? html`<p class="challenge-warn small">${t('The bot refused your last entry: {reason}', { reason: you.refused })}</p>` : '';
    // Invites first: accepting one is the shortest way in.
    if (you.invites.length) {
      const invites = you.invites.map(id => teamOf(tn, id)).filter((x): x is Team => x !== null);
      return box(plural(invites.length, 'You have an invite', 'You have {n} invites'), html`
        <ul class="tn-roster">${invites.map((team, i) => html`<li><span>${th('{captain} invited you to {team}', { captain: html`<b>${playerName(players, team.captain)}</b>`, team: html`<b>${team.name}</b>` })}</span>
          <span class="btn-row">${act('answer-yes', t('Join the team'), { primary: i === 0, small: true, value: team.id, disabled: !covered })}${act('answer-no', t('Decline'), { small: true, value: team.id })}</span></li>`)}</ul>
        ${fee}${refused}${problemLine()}`, act('open', t('Start my own team…'), { value: 'start' }));
    }
    if (tn.size === 1 || tn.mode === 'draw') {
      return box(t('You’re not in yet'), html`<p>${tn.size === 1 ? t('One against one: enter and you’re in the bracket when sign-ups close.')
        : t('Sign up alone: when sign-ups close the site deals everyone into teams of {n}, so that their average ranked pp comes out close.', { n: tn.size })} ${closes}</p>
        ${fee}${refused}${problemLine()}`, act('enter', tn.fee && body.bananas ? t('Enter for {fee}', { fee: bananas(ctx, tn.fee) }) : t('Enter'), { primary: true, disabled: !covered }));
    }
    const looking = you.state === 'looking';
    const start = data.open === 'start'
      ? html`<div class="tn-inline" data-box="start"><label class="small muted" for="tn-team-name">${t('Your team’s name (optional), 3 to 24 characters')}</label>
          <input class="input" id="tn-team-name" maxlength="${LIMITS.teamName[1]}" placeholder="${t('Team {name}', { name: playerName(players, you.id) })}" autocomplete="off">
          ${act('start-send', tn.fee && body.bananas ? t('Start it for {fee}', { fee: bananas(ctx, tn.fee) }) : t('Start the team'), { primary: true, small: true, disabled: !covered })}${act('close', t('Cancel'), { small: true })}</div>`
      : act('open', t('Start a team…'), { primary: true, value: 'start' });
    return box(looking ? t('You’re on the list of players looking for a team') : t('You’re not in yet'), html`
      <p>${t('Teams of {n}.', { n: tn.size })} ${t('Start a team and invite your teammates, or accept an invite from a captain.')} ${closes}</p>
      ${looking ? html`<p>${t('Captains with a place free see you on the Teams tab and can invite you.')}</p>`
        : tn.looking.length ? html`<p>${th('Nobody to play with? {link}.', { link: html`<a href="/tournament/${tn.id}/teams">${plural(tn.looking.length, '{n} player is looking for a team', '{n} players are looking for a team')}</a>` })}</p>` : ''}
      ${fee}${refused}${problemLine()}`, html`${start}${act('looking', looking ? t('Stop looking') : t('I need a team'), { value: looking ? 0 : 1 })}`);
  }
  if (tn.status === 'playing' && you) {
    const team = tn.teams.find(x => isMine(ctx, x));
    if (!team) return '';
    const next = tn.matches.find(m => isUpcoming(m) && m.teams.includes(team.id));
    if (next) {
      const other = teamOf(tn, next.teams[next.teams[0] === team.id ? 1 : 0]);
      const round = tn.rounds.find(r => r.n === next.round);
      const heading = next.status === 'live' ? t('Your match is being played now') : next.time ? t('Your next match is {when}', { when: lowerFirst(ctx, whenText(ctx, next.time)) }) : t('Your next match has no time yet');
      return box(heading, html`
        <p>${th('{team} against {other} in the {round}, {format}.', {
          team: html`<b>${team.name}</b>`, other: html`<b>${other?.name ?? ''}</b>`, round: lowerFirst(ctx, bracketRoundName(ctx, next.br, tn)), format: lowerFirst(ctx, bestOfText(ctx, round?.bestOf ?? 0)),
        })}</p>
        <p>${next.proposal && next.teams[next.proposal.by] !== team.id ? t('The other team proposed another time: answer it on the match’s page.')
          : next.status === 'live' ? t('The lobby is open: the bot has invited both teams in osu!.')
            : next.time ? t('The bot opens the lobby at {time} and invites both teams in osu!.', { time: clockText(ctx, next.time - LIMITS.lobbyOpens) }) : t('Propose one on the match’s page.')}</p>`,
        html`<a class="btn btn-primary" href="/tournament/${tn.id}/match/${next.n}">${t('Open the match')}</a>`);
    }
    const waiting = tn.matches.find(m => m.status === 'waiting' && m.teams.includes(team.id));
    if (waiting) return box(t('{team} is through', { team: team.name }), html`<p>${t('Your next match is the {round}, once the other side is decided.', { round: lowerFirst(ctx, bracketRoundName(ctx, waiting.br, tn)) })}</p>`);
    if (team.place) return box(t('{team} finished in {place}', { team: team.name, place: lowerFirst(ctx, placeText(ctx, team.place)) }), html`<p>${t('Thanks for playing.')}</p>`);
  }
  return '';
}

/** Entered alone (1v1, or a drawn-teams sign-up): you're in, and can withdraw. */
function soloIn(ctx: Ctx, data: Data, tn: Full, you: You): Safe {
  const { t } = ctx;
  const leave = data.open === 'leave'
    ? html`<div class="tn-inline" data-box="leave"><span class="small">${t('Your place opens up again.')} ${tn.fee ? t('Your entry fee comes back.') : ''}</span>${act('withdraw', t('Yes, withdraw'), { small: true })}${act('close', t('No, stay'), { small: true })}</div>`
    : act('open', t('Withdraw…'), { value: 'leave' });
  return box(you.state === 'paying' ? t('Your entry is waiting for the bot') : t('You’re in'), html`
    <p>${you.state === 'paying' ? t('It takes the entry fee at its next update, within 15 minutes. You’re in once it has.')
      : tn.size === 1 ? (tn.close ? t('The bracket is drawn when sign-ups close, {when}.', { when: whenText(ctx, tn.close) }) : '')
        : (tn.close ? t('Teams are drawn when sign-ups close, {when}.', { when: whenText(ctx, tn.close) }) : '')}</p>${problemLine()}`, leave);
}

const lowerFirst = (ctx: Ctx, s: string): string => s.charAt(0).toLocaleLowerCase(ctx.locale) + s.slice(1);

// ---- Notices by status --------------------------------------------------------------------------------------------------

/** What an admin weighs before approving, then Approve and Send back. */
function approval(ctx: Ctx, data: Data, body: OneBody): Value {
  const { t } = ctx;
  const { tournament: tn, you } = body;
  if (tn.status !== 'waiting') return '';
  if (!you?.admin) return html`<p class="notice">${t('Waiting for an admin to look it over. Nothing can be changed while it waits; once it’s approved, sign-ups open under your name.')}</p>`;
  const cost = LIMITS.postingFee + tn.prize;
  const noMaps = tn.rounds.filter(r => !r.ready);
  const back = data.open === 'return'
    ? html`<div class="tn-inline tn-inline-wide" data-box="return"><label class="small muted" for="tn-note">${t('What should change? The organiser sees this at the top of their draft.')}</label>
        <textarea class="input" id="tn-note" rows="2" maxlength="300"></textarea>${act('return-send', t('Send it back'), { small: true })}${act('close', t('Cancel'), { small: true })}</div>`
    : act('open', t('Send back with a note…'), { value: 'return' });
  return html`<section class="tn-admin-card" aria-label="${t('Approval')}">
      <h2>${t('Waiting for you to approve')}</h2>
      <p class="small muted">${t('Sent by {name}. Look through the tabs: the rounds, the pools (you see them all) and the prizes.', { name: playerName(data.players, tn.creator) })}</p>
      ${checkList(ctx, [
        [!noMaps.length, noMaps.length ? t('Some rounds have no maps yet') : t('Every round has its maps')],
        [Boolean(tn.close && tn.close > body.now + 86400), t('Sign-ups stay open for a day or more from now')],
        ...(body.bananas ? [[true, t('Approving asks the bot for {total} from the organiser: the {fee} posting fee and {prize} for the prizes. If their wallet can’t cover it, it comes back as a draft.', {
          total: bananas(ctx, cost), fee: bananas(ctx, LIMITS.postingFee), prize: bananas(ctx, tn.prize),
        })] as const] : []),
      ])}
      ${problemLine()}
      <div class="btn-row">${act('approve', t('Approve it'), { primary: true })}${back}</div>
    </section>`;
}

function statusNotice(ctx: Ctx, body: OneBody): Value {
  const { t } = ctx;
  const tn = body.tournament;
  if (tn.status === 'opening') return html`<p class="notice">${t('Approved. The bot takes the posting fee and the prize money at its next update, within 15 minutes, and sign-ups open then.')}</p>`;
  if (tn.status === 'cancelled') return html`<p class="notice">${t('This tournament was called off.')} ${tn.reason ?? ''} ${tn.fee || tn.prize ? t('Every entry fee and the prize money went back.') : ''}</p>`;
  return '';
}

/** The organiser's (and an admin's) own buttons, out of the way under the page. */
function organiserTools(ctx: Ctx, data: Data, body: OneBody): Value {
  const { t } = ctx;
  const { tournament: tn, you } = body;
  if (!you || !(you.organiser || you.admin) || tn.status === 'finished' || tn.status === 'cancelled' || tn.status === 'waiting') return '';
  const started = tn.matches.some(m => m.status === 'live' || isDecided(m));
  const canCancel = you.admin || !started;
  const complete = teamsIn(tn).length;
  const closeNow = tn.status === 'signups' ? (data.open === 'draw'
    ? html`<div class="tn-inline" data-box="draw"><span class="small">${tn.mode === 'draw' && tn.size > 1 ? t('Sign-ups close now and the teams and the bracket are drawn. This can’t be undone.')
        : t('Sign-ups close now, incomplete teams are taken out, and the bracket is drawn. This can’t be undone.')}</span>${act('draw', t('Yes, draw it now'), { small: true })}${act('close', t('Not yet'), { small: true })}</div>`
    : act('open', t('Close sign-ups and draw the bracket now…'), { small: true, value: 'draw', disabled: tn.mode === 'draw' && tn.size > 1 ? tn.solo.length < LIMITS.minTeams * tn.size : complete < LIMITS.minTeams })) : '';
  const cancel = canCancel ? (data.open === 'cancel'
    ? html`<div class="tn-inline tn-inline-wide" data-box="cancel"><label class="small muted" for="tn-reason">${t('Why? Players see this. Every entry fee and the prize money go back; the posting fee doesn’t.')}</label>
        <input class="input" id="tn-reason" maxlength="200" autocomplete="off">${act('cancel-send', t('Yes, call it off'), { small: true })}${act('close', t('No, keep it'), { small: true })}</div>`
    : act('open', t('Call the tournament off…'), { small: true, value: 'cancel' })) : '';
  return html`<details class="history tn-tools" ${data.open === 'draw' || data.open === 'cancel' ? raw('open') : ''}><summary><h2 class="card-h">${you.organiser ? t('Organiser’s tools') : t('Admin’s tools')}</h2><span class="history-toggle"></span></summary>
      <div class="history-body">
        <p class="small muted">${t('A match’s time and result can be set on the match’s own page. A round’s pool can be changed from the Map pools tab until players see it.')}</p>
        ${problemLine()}
        <div class="btn-row">${closeNow}${cancel}</div>
      </div></details>`;
}

// ---- Overview -----------------------------------------------------------------------------------------------------------

/** The rounds as a table: what each covers, when it's played, its format, and its maps once they may be seen. */
function roundsTable(ctx: Ctx, body: OneBody): Safe {
  const { t } = ctx;
  const { tournament: tn, you } = body;
  const privileged = Boolean(you && (you.organiser || you.admin));
  const playing = currentRound(tn);
  const label = t('Rounds');
  return html`<div class="table-wrap" data-label="${label}" data-ok role="region" aria-label="${label}" tabindex="0"><table class="table-compact tn-stages">
    <caption class="sr-only">${label}</caption>
    <thead><tr><th scope="col">${t('Round')}</th><th scope="col">${t('Played')}</th><th scope="col">${t('Format')}</th><th scope="col">${t('Maps')}</th></tr></thead>
    <tbody>${tn.rounds.map(r => {
      const covers = coversText(ctx, r, tn);
      const href = `/tournament/${tn.id}/pools?round=${r.n}`;
      const maps = r.maps === 'rolled' ? html`<a href="${href}">${mapsLine(ctx, r)}</a>`
        : r.maps === 'pool' && (r.shown || privileged) ? html`<a href="${href}">${mapsLine(ctx, r)}</a>${r.shown ? '' : html`<div class="small faint">${showText(ctx, r, tn)}</div>`}`
          : r.maps === 'pool' ? html`<span>${mapsLine(ctx, r)}</span><div class="small faint">${showText(ctx, r, tn)}</div>` : html`<span class="faint">${t('No maps yet')}</span>`;
      return html`<tr class="${playing?.n === r.n ? 'tn-now' : ''}">
        <td><b>${roundName(ctx, r, tn)}</b>${playing?.n === r.n ? html` <span class="legend-tag">${t('now')}</span>` : ''}${covers ? html`<div class="small muted">${covers}</div>` : ''}</td>
        <td>${daysText(ctx, r.first, r.last)}</td>
        <td>${bestOfText(ctx, r.bestOf)}<div class="small muted">${r.maps === 'rolled' ? t('No bans or picks') : bansText(ctx, r.bans)}</div></td>
        <td>${maps}</td>
      </tr>`;
    })}</tbody>
  </table></div>`;
}

/** How the tournament ended: each placed team with what it won. */
function results(ctx: Ctx, data: Data, tn: Full): Value {
  const placed = tn.teams.filter(team => team.place !== null && team.place <= Math.max(3, tn.split)).sort((a, b) => a.place! - b.place!);
  if (tn.status !== 'finished' || !placed.length) return '';
  return html`<section class="section">
      <div class="section-head"><h2>${ctx.t('Final standings')}</h2></div>
      <div class="rows">${placed.map(team => html`<div class="row ${isMine(ctx, team) ? 'me' : ''}">
        <span class="tn-podium"><b class="tn-place">${ctx.fmt.ordinal(team.place!)}</b>${teamLine(ctx, data.players, team, team.place === 1 ? 'tn-won' : '')}</span>
        <span class="row-meta">${membersOf(team).map(u => html`<span>${playerName(data.players, u)}</span>`)}</span></div>`)}</div>
    </section>`;
}

function overview(ctx: Ctx, data: Data, body: OneBody): Safe {
  const { t, tn: plural, fmt } = ctx;
  const { tournament: tn } = body;
  const players = data.players;
  const real = tn.matches.filter(isReal);
  const next = real.filter(isUpcoming).sort((a, b) => (a.status === 'live' ? -1 : 0) - (b.status === 'live' ? -1 : 0) || (a.time ?? Infinity) - (b.time ?? Infinity)).slice(0, 5);
  const latest = real.filter(isDecided).slice(-3).reverse();
  const complete = teamsIn(tn).length;
  const alive = tn.teams.filter(team => team.status === 'in' && team.place === null).length;
  const { done, total } = progress(tn);
  const round = currentRound(tn);
  const signups = tn.status === 'signups';
  // Not open yet (waiting for an admin, or for the bot to take the posting fee): what's planned, not what's there.
  const before = tn.status === 'draft' || tn.status === 'waiting' || tn.status === 'opening';
  const entered = tn.mode === 'draw' && tn.size > 1 && signups ? tn.solo.length : complete;

  const stats = html`<div class="stats tn-stats">
      ${(signups || before) && tn.close ? stat(t('Sign-ups close'), tn.close > body.now ? spanText(ctx, tn.close - body.now) : t('now'), whenText(ctx, tn.close))
        : tn.status === 'playing' ? stat(t('Round'), round ? t('{n} of {of}', { n: round.n, of: tn.rounds.length }) : '—', round ? `${roundName(ctx, round, tn)}, ${daysText(ctx, round.first, round.last)}` : '')
          : stat(t('Matches'), fmt.num(total), tn.status === 'finished' ? t('all played') : '')}
      ${before ? stat(tn.size === 1 ? t('Players') : t('Teams'), t('Up to {n}', { n: tn.places }), plural(matchTotal(tn.bracket, tn.places, tn.third), '{n} match at most', '{n} matches at most'))
        : tn.mode === 'draw' && tn.size > 1 && signups ? stat(t('Signed up'), t('{n} of {of}', { n: entered, of: tn.places * tn.size }), t('dealt into teams of {n}', { n: tn.size }))
        : stat(tn.size === 1 ? t('Players') : t('Teams'), signups ? t('{n} of {of}', { n: complete, of: tn.places }) : fmt.num(complete),
          signups ? plural(Math.max(0, tn.places - complete), '{n} place left', '{n} places left') : tn.status === 'playing' ? t('{n} still in', { n: alive }) : '')}
      ${tn.pot > 0 || tn.prize > 0 ? stat(t('Prize pool'), bananas(ctx, tn.pot || tn.prize), tn.fee ? t('{n} from the organiser, the rest from entry fees', { n: bananas(ctx, tn.prize) }) : t('from the organiser'))
        : tn.extra ? stat(t('Prize'), html`<span class="tn-extra">${tn.extra}</span>`, t('handed over by the organiser')) : stat(t('Prizes'), t('None'), t('played for the fun of it'))}
      ${stat(t('To enter'), tn.fee ? bananas(ctx, tn.fee) : t('Free'), tn.fee ? t('each player') : tn.rankLimit ? t('ranked #{n} or lower in Portugal', { n: tn.rankLimit }) : t('any PT player on the site'))}
      ${tn.status === 'playing' ? stat(t('Matches played'), t('{n} of {of}', { n: done, of: total })) : ''}
    </div>`;

  return html`${tournamentHead(ctx, players, tn, 'overview')}
    ${statusNotice(ctx, body)}
    ${approval(ctx, data, body)}
    ${yourPlace(ctx, data, body)}
    ${results(ctx, data, tn)}
    ${stats}

    ${next.length ? html`<section class="section">
      <div class="section-head"><h2>${t('Next matches')}</h2><a href="/tournament/${tn.id}/bracket">${t('The whole bracket')}</a></div>
      <div class="rows">${next.map(m => matchRow(ctx, players, tn, m))}</div>
    </section>` : ''}
    ${latest.length ? html`<section class="section">
      <div class="section-head"><h2>${t('Latest results')}</h2></div>
      <div class="rows">${latest.map(m => matchRow(ctx, players, tn, m))}</div>
    </section>` : ''}

    <section class="section">
      <div class="section-head"><h2>${t('Rounds')}</h2><a href="/tournament/${tn.id}/pools">${t('Map pools')}</a></div>
      ${roundsTable(ctx, body)}
    </section>

    <div class="grid grid-2 section">
      <section class="card">
        <h2 class="card-h">${t('Prizes')}</h2>
        ${tn.pot > 0 || tn.prize > 0 ? html`${prizeList(ctx, tn.pot || tn.prize, tn.split, tn.size)}
          <p class="small muted">${splitText(ctx, tn.split)}${tn.size > 1 ? `, ${t('shared equally inside a team')}` : ''}. ${signups && tn.fee ? t('The pool grows with each entry fee until sign-ups close.') : ''} ${t('The bot holds it from the start and pays it out when the last match ends.')}</p>`
          : html`<p class="small muted">${t('No bananas are on this one.')}</p>`}
        ${tn.extra ? html`<p>${t('From the organiser, for the winners: {what}', { what: tn.extra })}</p>` : ''}
      </section>
      <section class="card">
        <h2 class="card-h">${t('How a match is played')}</h2>
        <ol class="tn-rules">
          <li>${tn.size === 1 ? t('The two players agree a time inside the round’s dates; without one, it’s the last evening at 21:00, Lisbon time.')
            : t('The two captains agree a time inside the round’s dates; without one, it’s the last evening at 21:00, Lisbon time.')}</li>
          <li>${tn.size === 1 ? t('The bot opens the lobby and referees: ScoreV2, No Fail on every map.')
            : t('The bot opens the lobby and referees: team VS, ScoreV2, No Fail on every map. A team’s score is its players’ scores added up.')}</li>
          <li>${tn.rounds.some(r => r.maps === 'pool') ? ctx.th('Bans and picks come from the round’s pool, in the lobby chat ({ban}, {pick}).', { ban: html`<span class="kbd">!ban HD2</span>`, pick: html`<span class="kbd">!pick NM1</span>` })
            : t('The bot rolls each map with its mod, as it does in a duel.')}</li>
          <li>${tn.size === 1 ? t('A player who isn’t there 15 minutes after the time loses the match.') : t('A team that can’t field its full side 15 minutes after the time loses the match.')}</li>
        </ol>
      </section>
    </div>
    ${organiserTools(ctx, data, body)}`;
}

// ---- Bracket ------------------------------------------------------------------------------------------------------------

function matchBox(ctx: Ctx, players: Players, tn: Full, m: Match): Safe {
  const { t } = ctx;
  const teams = [teamOf(tn, m.teams[0]), teamOf(tn, m.teams[1])];
  const done = isDecided(m);
  const side = (i: 0 | 1) => {
    const team = teams[i];
    const won = done && m.won === i;
    const pts = done && m.points ? m.points[i] : m.status === 'live' && m.live ? m.live.points[i] : '';
    return html`<span class="tn-match-side ${done ? (won ? 'tn-won' : 'tn-lost') : ''}">
      <span class="tn-seed">${team?.seed ?? ''}</span>
      ${team ? teamLine(ctx, players, team) : html`<span class="tn-tbd">${waitingSide(ctx, m, i)}</span>`}
      <span class="tn-match-pts">${pts}${won ? html`<span class="sr-only"> (${t('won')})</span>` : ''}</span></span>`;
  };
  const inner = html`<span class="tn-match-head"><span>${matchLabel(m)}</span><span>${matchWhen(ctx, m)}</span></span>${side(0)}${side(1)}`;
  const cls = `tn-match ${teams.some(team => isMine(ctx, team)) ? 'me' : ''} ${m.status === 'live' ? 'tn-live' : ''}`;
  return m.status === 'bye' ? html`<div class="${cls} tn-bye">${inner}</div>` : html`<a class="${cls}" href="/tournament/${tn.id}/match/${m.n}">${inner}</a>`;
}

/** One strip of the bracket: its rounds as columns, each match a link to its page. */
function strip(ctx: Ctx, players: Players, tn: Full, label: string, keys: string[]): Value {
  const cols = keys.map(key => ({ key, matches: tn.matches.filter(m => m.br === key && m.status !== 'skipped').sort((a, b) => a.at - b.at) })).filter(c => c.matches.length);
  if (!cols.length) return '';
  return html`<div class="tn-bracket" role="region" aria-label="${label}" tabindex="0">${cols.map(({ key, matches }) => {
    const round = tn.rounds.find(r => r.n === matches[0]!.round);
    return html`<div class="tn-round">
      <div class="tn-round-name">${bracketRoundName(ctx, key, tn)}<small>${round ? `${bestOfText(ctx, round.bestOf)} · ${daysText(ctx, round.first, round.last)}` : ''}</small></div>
      <div class="tn-round-matches">${matches.map(m => matchBox(ctx, players, tn, m))}</div>
    </div>`;
  })}</div>`;
}

function bracket(ctx: Ctx, data: Data, body: OneBody): Safe {
  const { t } = ctx;
  const tn = body.tournament;
  const players = data.players;
  const head = tournamentHead(ctx, players, tn, 'bracket');
  if (!tn.matches.length) {
    return html`${head}${empty(html`<p>${tn.status === 'cancelled' ? t('It was called off before the bracket was drawn.')
      : tn.close ? t('The bracket is drawn when sign-ups close, {when}.', { when: whenText(ctx, tn.close) }) : t('The bracket is drawn when sign-ups close.')}</p>
      <p class="small muted">${bracketNote(ctx, tn)}</p>`)}`;
  }
  const keys = [...new Set(tn.matches.map(m => m.br))];
  const winners = keys.filter(k => k[0] === 'w');
  const losers = keys.filter(k => k[0] === 'l').sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  winners.sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  if (tn.bracket === 'se') {
    return html`${head}
      <section>${strip(ctx, players, tn, t('Bracket'), [...winners, '3rd'])}</section>
      <p class="small muted mt-3">${bracketNote(ctx, tn)}</p>`;
  }
  return html`${head}
    <section>
      <div class="section-head"><h2>${t('Winners’ bracket')}</h2></div>
      ${strip(ctx, players, tn, t('Winners’ bracket'), [...winners, 'gf', 'gf2'])}
    </section>
    <section class="section">
      <div class="section-head"><h2>${t('Losers’ bracket')}</h2></div>
      ${strip(ctx, players, tn, t('Losers’ bracket'), losers)}
      <p class="small muted mt-3">${bracketNote(ctx, tn)}</p>
    </section>`;
}

const bracketNote = ({ t }: Ctx, tn: Full): string => (tn.bracket === 'de'
  ? t('Lose once and you drop to the losers’ bracket; lose there and you’re out. Its winner meets the winners’ bracket’s in the grand final, and has to win twice.')
  : tn.third ? t('Lose and you’re out. The semifinals’ losers play for third place.') : t('Lose and you’re out.'));

// ---- Map pools ----------------------------------------------------------------------------------------------------------

function pools(ctx: Ctx, data: Data, body: OneBody): Safe {
  const { t, fmt } = ctx;
  const { tournament: tn, you } = body;
  const head = tournamentHead(ctx, data.players, tn, 'pools');
  if (!tn.rounds.length) return html`${head}${empty(t('This tournament has no rounds yet.'))}`;
  const privileged = Boolean(you && (you.organiser || you.admin));
  const round = tn.rounds.find(r => r.n === data.round) ?? currentRound(tn) ?? tn.rounds[0]!;
  const name = roundName(ctx, round, tn);
  const picker = tn.rounds.length > 1 ? html`<div class="chips" role="group" aria-label="${t('Round')}">
      <span class="chips-label" aria-hidden="true">${t('Round')}</span>
      ${tn.rounds.map(r => html`<button class="chip ${r.n === round.n ? 'active' : ''}" type="button" data-round="${r.n}" aria-pressed="${String(r.n === round.n)}">${roundName(ctx, r, tn)}</button>`)}</div>` : '';
  const facts = (extra: Value) => html`<p class="tn-facts"><b>${name}</b> · ${bestOfText(ctx, round.bestOf)} · ${round.maps === 'rolled' ? t('No bans or picks') : bansText(ctx, round.bans)} · ${t('played {days}', { days: daysText(ctx, round.first, round.last) })}${extra}</p>`;
  const canEdit = privileged && tn.status !== 'finished' && tn.status !== 'cancelled' && (you!.admin || !round.shown || tn.status === 'draft');
  const edit = canEdit ? html`<a class="btn" href="/tournament/${tn.id}/pool/${round.n}">${round.maps ? t('Change this round’s maps') : t('Choose this round’s maps')}</a>` : '';

  let main: Value;
  if (round.maps === 'rolled') {
    const r = round.rolled!;
    main = html`${facts('')}
      <div class="btn-row mt-3">${edit}</div>
      <section class="section">
        <p class="notice">${t('No pool for this round: when a map ends, the bot rolls the next one with its mod, as it does in a duel. Nobody can practise it.')}</p>
        <dl class="kv">
          <div><dt>${t('Stars')}</dt><dd>${r.stars ? `${fmt.num(r.stars[0], 1)}–${fmt.num(r.stars[1], 1)}★` : t('Fit to the two teams, as duels do')}</dd></div>
          <div><dt>${t('Mods in the mix')}</dt><dd>${r.mods.join(', ')}</dd></div>
          <div><dt>${t('Converts')}</dt><dd>${r.converts === 'only' ? t('Only converts') : r.converts === 'none' ? t('None') : t('Some (1 map in 5)')}</dd></div>
          <div><dt>${t('Rerolls')}</dt><dd>${r.rerolls ? t('{n} for each team', { n: r.rerolls }) : t('None')}</dd></div>
        </dl>
      </section>`;
  } else if (round.maps === 'pool' && round.pool) {
    main = html`${facts(html` · ${t('stars are with the slot’s mod on')}`)}
      ${round.shown ? '' : html`<p class="notice">${t('Players can’t see this pool yet.')} ${showText(ctx, round, tn)}.</p>`}
      <div class="btn-row mt-3"><button class="btn" type="button" data-copy-pool>${t('Copy as text')}</button>${edit}</div>
      <section class="section">${poolTable(ctx, round.pool, { label: t('{round}: map pool', { round: name }) })}</section>
      <p class="small muted">${t('Every map is played with No Fail. On HR and DT maps each player may add Hidden; a free-mod map is played with whatever mods each player likes. The tiebreaker is played when both teams are one point from winning.')}</p>`;
  } else if (round.maps === 'pool') {
    main = html`${facts('')}${empty(html`<p>${t('{count}, kept back so nobody practises it early.', { count: mapsLine(ctx, round) })} ${showText(ctx, round, tn)}.</p>`)}`;
  } else {
    main = html`${facts('')}${empty(html`<p>${t('This round has no maps yet.')}</p>${edit}`)}`;
  }
  return html`${head}${picker}<div id="tn-pool">${main}</div>`;
}

// ---- Teams --------------------------------------------------------------------------------------------------------------

/** A team's average ranked pp, from the site's players; null when none of its players is listed. */
function averagePp(players: Players, ids: readonly number[]): number | null {
  const rows = ids.map(id => rowOf(players, id)).filter(row => row >= 0);
  return rows.length ? rows.reduce((sum, row) => sum + players.pp[row]! / 100, 0) / rows.length : null;
}

/** Where a team stands in the bracket, in a few words. */
function standing(ctx: Ctx, tn: Full, team: Team): Value {
  const { t } = ctx;
  if (team.status === 'out') return html`<span class="faint">${t('Taken out: not complete when sign-ups closed')}</span>`;
  if (team.status === 'withdrawn') return html`<span class="faint">${t('Withdrew')}</span>`;
  if (team.place === 1) return html`<b>${t('Winners')}</b>`;
  if (team.place) return html`<span class="faint">${placeText(ctx, team.place)}</span>`;
  if (!tn.matches.length) return team.status === 'in' ? t('In') : html`<span class="faint">${t('Needs {n} more', { n: tn.size - team.players.filter(p => p.state === 'in').length })}</span>`;
  const next = tn.matches.find(m => (isUpcoming(m) || m.status === 'waiting') && m.teams.includes(team.id));
  return next ? bracketRoundName(ctx, next.br, tn) : '';
}

function teams(ctx: Ctx, data: Data, body: OneBody): Safe {
  const { t, tn: plural, fmt } = ctx;
  const { tournament: tn, you } = body;
  const players = data.players;
  const head = tournamentHead(ctx, players, tn, 'teams');
  const drawn = tn.matches.length > 0;
  const signups = tn.status === 'signups';
  const solo = tn.size === 1;
  const mine = you ? teamOf(tn, you.team) : null;
  const canInvite = Boolean(signups && mine && mine.captain === you!.id && mine.players.length < tn.size);
  const canSeed = Boolean(you && (you.organiser || you.admin) && signups && tn.seeding === 'manual');
  const order = (a: Team, b: Team) => (a.seed ?? 999) - (b.seed ?? 999) || Number(b.status === 'in') - Number(a.status === 'in') || a.id - b.id;
  const list = tn.teams.filter(team => drawn ? team.seed !== null || team.status === 'out' : team.status !== 'withdrawn').sort(order);
  const label = solo ? t('Players') : t('Teams');
  // No seeds to show until the draw (or until the organiser is setting them by hand).
  const seeded = canSeed || list.some(team => team.seed !== null);

  const table = list.length ? html`<div class="table-wrap" data-label="${label}" data-ok role="region" aria-label="${label}" tabindex="0"><table class="tn-teams">
      <caption class="sr-only">${label}</caption>
      <thead><tr>${seeded ? html`<th scope="col" class="num">${t('Seed')}</th>` : ''}${solo ? '' : html`<th scope="col">${t('Team')}</th>`}<th scope="col">${solo ? t('Player') : t('Players')}</th>
        <th scope="col" class="num col-opt">${solo ? t('Ranked pp') : t('Ranked pp, average')}</th><th scope="col" class="col-opt">${t('Where they stand')}</th>${canSeed ? html`<th scope="col"><span class="sr-only">${t('Move')}</span></th>` : ''}</tr></thead>
      <tbody>${list.map((team, i) => {
        const pp = averagePp(players, membersOf(team));
        return html`<tr class="${isMine(ctx, team) ? 'me' : ''}">
          ${seeded ? html`<td class="num">${team.seed ?? (canSeed && team.status === 'in' ? i + 1 : html`<span class="faint">—</span>`)}</td>` : ''}
          ${solo ? '' : html`<td><b>${team.name}</b></td>`}
          <td><span class="duel-team-players">${team.players.map(p => member(ctx, players, p.u, html`${!solo && p.u === team.captain ? html`<span class="legend-tag">${t('captain')}</span>` : ''}${
            p.state === 'invited' ? html`<span class="faint small">${t('invited')}</span>` : p.state === 'paying' ? html`<span class="faint small">${t('paying')}</span>` : ''}`))}</span></td>
          <td class="num col-opt">${pp === null ? html`<span class="faint">—</span>` : fmt.num(Math.round(pp))}</td>
          <td class="col-opt">${standing(ctx, tn, team)}</td>
          ${canSeed ? html`<td class="tn-move">${team.status === 'in' ? html`<button class="btn btn-small" type="button" data-act="seed-up" data-value="${team.id}" aria-label="${t('Move {team} up', { team: team.name })}" ${i === 0 ? raw('disabled') : ''}>↑</button>
            <button class="btn btn-small" type="button" data-act="seed-down" data-value="${team.id}" aria-label="${t('Move {team} down', { team: team.name })}" ${i === list.length - 1 ? raw('disabled') : ''}>↓</button>` : ''}</td>` : ''}
        </tr>`;
      })}</tbody>
    </table></div>` : '';

  const seedNote = tn.seeding === 'pp' ? (solo ? t('Seeds follow ranked pp, best first.') : t('Seeds follow the average of each team’s ranked pp, best first.'))
    : tn.seeding === 'rating' ? t('Seeds follow 1v1 duel rating, best first; a player without one counts as 1500.')
      : tn.seeding === 'random' ? t('Seeds are drawn at random when sign-ups close.') : t('The organiser sets the seeds.');

  const soloList = tn.mode === 'draw' && !solo && !drawn ? [...tn.solo].sort((a, b) => (averagePp(players, [b.u]) ?? 0) - (averagePp(players, [a.u]) ?? 0)) : [];
  return html`${head}
    ${problemLine()}
    ${table}
    ${list.length ? html`<p class="small muted mt-3">${seedNote}${drawn ? '' : ` ${t('They’re set when the bracket is drawn.')}`}</p>` : ''}
    ${soloList.length ? html`<section class="section">
      <div class="section-head"><h2>${t('Signed up')}</h2><span class="small muted">${t('{n} of {of}', { n: soloList.length, of: tn.places * tn.size })}</span></div>
      <div class="rows">${soloList.map(p => html`<div class="row ${p.u === ctx.me ? 'me' : ''}">${member(ctx, players, p.u)}
        <span class="row-meta">${p.state === 'paying' ? html`<span class="faint">${t('paying')}</span><span class="sep"></span>` : ''}<span>${fmt.num(Math.round(averagePp(players, [p.u]) ?? 0))}pp</span></span></div>`)}</div>
      <p class="small muted mt-3">${t('When sign-ups close the site sorts everyone by ranked pp and deals them into teams of {n} snake-style (the best with the lowest of the next group), so the averages come out close.', { n: tn.size })}</p>
    </section>` : ''}
    ${!list.length && !soloList.length ? empty(html`<p>${signups ? t('Nobody is in yet.') : t('No teams.')}</p>${signups ? html`<p><a class="btn" href="/tournament/${tn.id}">${t('Enter on the overview')}</a></p>` : ''}`) : ''}
    ${signups && tn.mode === 'captains' && !solo && tn.looking.length ? html`<section class="section">
      <div class="section-head"><h2>${t('Looking for a team')}</h2></div>
      <div class="rows">${tn.looking.map(u => html`<div class="row ${u === ctx.me ? 'me' : ''}">${member(ctx, players, u)}
        <span class="row-meta"><span>${fmt.num(Math.round(averagePp(players, [u]) ?? 0))}pp</span>${canInvite ? html`<span class="sep"></span>${act('invite', t('Invite to your team'), { small: true, value: u })}` : ''}</span></div>`)}</div>
      ${canInvite ? '' : html`<p class="small muted mt-3">${t('A captain with a place free can invite them from here.')}</p>`}
    </section>` : ''}
    ${!drawn && list.length ? html`<p class="small muted mt-3">${t('{teams} for {places}.', { teams: plural(teamsIn(tn).length, '{n} complete', '{n} complete'), places: placesText(ctx, tn.size, tn.places) })} ${
      t('With fewer than that, the top seeds skip the first round; under {n}, it’s called off.', { n: LIMITS.minTeams })}</p>` : ''}`;
}

// ---- The page -------------------------------------------------------------------------------------------------------------

/** The page's inside: what tournament.mount.ts draws again after each answer. */
export function inner(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  if (!data.body) {
    return html`<header class="page-head"><span class="eyebrow"><a href="/tournaments">${t('Tournaments')}</a></span><h1>${t('Tournament')}</h1></header>
      ${empty(html`<p>${troubleText(ctx, data.trouble)}</p><p><a class="btn" href="/tournaments">${t('All tournaments')}</a></p>`)}`;
  }
  return data.tab === 'bracket' ? bracket(ctx, data, data.body) : data.tab === 'pools' ? pools(ctx, data, data.body)
    : data.tab === 'teams' ? teams(ctx, data, data.body) : overview(ctx, data, data.body);
}

export const render = (ctx: Ctx, data: Data): Safe => html`<div id="tn-page">${inner(ctx, data)}</div>`;
