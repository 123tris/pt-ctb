// A tournament's page (/tournament/:id and its tabs: /bracket, /pools, /teams), from the site's endpoints
// (GET /api/tournaments/:id): the overview with the visitor's place in it and the one thing they can do next, the
// bracket as columns of matches, each round's map pool once players may see it, and the teams. Players' names and
// pictures come from the core pack, the visitor's wallet from economy.json. render() is pure; tournament.mount.ts
// sends what the buttons ask for and draws the answer.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Full, Match, OneBody, Team, You } from '../client/tournaments.ts';
import { chipGroup, empty, stat } from '../ui/page.ts';
import { playerName, rowOf, type Players } from '../ui/players.ts';
import { playerPicker } from '../ui/pickers.ts';
import { bananas, signInButton, type Wallet } from '../ui/bananas.ts';
import {
  bansText, bestOfText, bracketRoundName, clockText, coversText, currentRound, daysText, isDecided, isMine, isReal, isUpcoming, LIMITS, mapsLine,
  matchLabel, matchRow, matchWhen, mayEditPool, member, membersOf, placeText, placesText, poolTable, prizeList, progress, roundName, showText, spanText, splitText,
  signupsOf, teamLine, teamOf, teamsIn, tournamentHead, troubleText, waitingSide, whenText, type Tab, type Trouble,
} from '../ui/tournaments.ts';

import { dayOf, matchTotal } from '../../../tournaments/rules.js';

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
  /** A shortcut to a subset of the bracket, also shareable as ?matches=. */
  matches?: string;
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
  return [html`<dl class="kv kv-3 post-cost">
      <div><dt>${t('Entry fee')}</dt><dd>${bananas(ctx, tn.fee)}</dd></div>
      ${have !== null ? html`<div><dt>${t('Your wallet')}</dt><dd>${bananas(ctx, have)}</dd></div>
        <div><dt>${ok ? t('Left after') : t('Short by')}</dt><dd>${bananas(ctx, Math.abs(have - tn.fee))}</dd></div>` : ''}
    </dl>
    ${!ok ? html`<p class="challenge-warn">${have === null ? t('The bot creates your wallet at its next update after you first sign in.')
      : t('You need {n} more to enter.', { n: bananas(ctx, tn.fee - have) })}</p>` : ''}
    <p>${t('You get a refund if you leave before the deadline, your team is incomplete or the tournament is cancelled.')}</p>`, ok];
}

const box = (title: Value, body: Value, actions: Value = ''): Safe => html`<section class="tn-you" aria-labelledby="tn-you-title" id="tn-you">
    <div class="tn-you-text"><h2 id="tn-you-title" tabindex="-1">${title}</h2>${body}</div>${actions ? html`<div class="btn-row">${actions}</div>` : ''}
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
    ${captain && taken < tn.size && tn.looking.length ? html`<p><a href="/tournament/${tn.id}/teams">${plural(tn.looking.length, '{n} player is looking for a team', '{n} players are looking for a team')}</a></p>` : ''}
    <p>${team.status === 'in' ? (tn.close ? t('The bracket is drawn when sign-ups close, {when}.', { when: whenText(ctx, tn.close) }) : '')
      : missing > 0 && missing === paying ? t('That’s at its next update, within 15 minutes.')
        : t('A team that isn’t complete when sign-ups close is taken out, and its entry fees go back.')}</p>${problemLine()}`;
  const editing = data.open === 'invite' ? invite : data.open === 'rename' ? rename : data.open === 'leave' ? leave : null;
  return box(heading, body, editing ?? html`${invite}${rename}${leave}`);
}

/** The visitor's place in the tournament: one object whose words and one main button follow where they stand. */
function yourPlace(ctx: Ctx, data: Data, body: OneBody): Value {
  const { t, th, tn: plural } = ctx;
  const { tournament: tn, you } = body;
  const players = data.players;
  if (tn.status === 'signups') {
    const { entered, capacity } = signupsOf(tn);
    const full = entered >= capacity;
    const fullMessage = () => box(t('Every place is taken'), html`<p>${t('A place may open if someone leaves before sign-ups close.')}</p>`);
    const teamWarning = full ? html`<p class="challenge-warn">${t('The bracket is full. You can form a team, but it can only enter if a place opens up.')}</p>` : '';
    if (!you) return full ? fullMessage() : box(t('Sign in to enter'), html`<p>${t('Entering is under your osu! name, so the site has to know who you are.')}</p>`, signInButton(ctx, data.signInHere));
    const team = teamOf(tn, you.team);
    if (you.state === 'paying' && !team) return soloIn(ctx, data, tn, you);
    if (team && you.state !== 'invited') return tn.size === 1 ? soloIn(ctx, data, tn, you) : teamBox(ctx, data, tn, you, team);
    if (you.state === 'solo') return soloIn(ctx, data, tn, you);
    if (full && (tn.size === 1 || tn.mode === 'draw')) return fullMessage();
    if (!you.eligible) {
      return box(t('You can’t enter this one'), html`<p>${you.why === 'rank' ? t('It’s for players ranked #{n} or lower in Portugal.', { n: tn.rankLimit ?? 0 })
        : t('Only PT players on the site can enter: your osu! account isn’t in its list of Portuguese players.')}</p>`);
    }
    const [fee, covered] = feeLines(ctx, tn, data.wallet, body.bananas);
    const paid = tn.fee && body.bananas;
    const start = data.open === 'start'
      ? html`<div class="tn-inline" data-box="start"><label class="small muted" for="tn-team-name">${t('Your team’s name (optional), 3 to 24 characters')}</label>
          <input class="input" id="tn-team-name" maxlength="${LIMITS.teamName[1]}" placeholder="${t('Team {name}', { name: playerName(players, you.id) })}" autocomplete="off">
          ${act('start-send', paid ? t('Start it for {fee}', { fee: bananas(ctx, tn.fee) }) : t('Start the team'), { primary: true, small: true, disabled: !covered })}${act('close', t('Cancel'), { small: true })}</div>`
      : act('open', you.invites.length ? t('Start my own team…') : t('Start a team…'), { primary: !you.invites.length, value: 'start', disabled: !covered });
    const refused = you.refused ? html`<p class="challenge-warn small">${t('The bot refused your last entry: {reason}', { reason: you.refused })}</p>` : '';
    // Invites first: accepting one is the shortest way in.
    if (you.invites.length && data.open !== 'start') {
      const invites = you.invites.map(id => teamOf(tn, id)).filter((x): x is Team => x !== null);
      const invitation = (team: Team) => t('{captain} invited you to {team}', { captain: playerName(players, team.captain), team: team.name });
      const reply = (team: Team, i: number) => html`<span class="btn-row" role="group" aria-label="${team.name}">
        ${act('answer-yes', paid ? t('Join for {fee}', { fee: bananas(ctx, tn.fee) }) : t('Join the team'), {
          primary: i === 0, small: invites.length > 1, value: team.id, disabled: !covered || (full && membersOf(team).length + 1 >= tn.size),
        })}${act('answer-no', t('Decline'), { small: invites.length > 1, value: team.id })}</span>`;
      const single = invites.length === 1 ? invites[0] : null;
      return box(single ? invitation(single) : plural(invites.length, 'You have an invite', 'You have {n} invites'), html`
        ${teamWarning}${fee}${refused}
        ${single ? reply(single, 0) : html`<ul class="tn-roster">${invites.map((team, i) => html`<li><b>${invitation(team)}</b>${reply(team, i)}</li>`)}</ul>`}
        ${problemLine()}`, start);
    }
    if (tn.size === 1 || tn.mode === 'draw') {
      return box(tn.size === 1 ? t('Enter the tournament') : t('Sign up solo'), html`<p>${tn.size === 1 ? t('The bracket is drawn when sign-ups close.')
        : t('When sign-ups close, players form teams of {n} balanced by ranked pp.', { n: tn.size })}</p>
        ${fee}${refused}${problemLine()}`, act('enter', tn.fee && body.bananas ? t('Enter for {fee}', { fee: bananas(ctx, tn.fee) }) : t('Enter'), { primary: true, disabled: !covered }));
    }
    const looking = you.state === 'looking';
    return box(looking ? t('You’re on the list of players looking for a team') : t('Join a team of {n}', { n: tn.size }), html`
      ${teamWarning}
      ${looking ? '' : html`<p>${t('Start a team and invite your teammates, or accept an invite from a captain.')}</p>`}
      ${looking ? html`<p>${t('Captains with a place free see you on the Teams tab and can invite you.')}</p>`
        : tn.looking.length ? html`<p>${th('Nobody to play with? {link}.', { link: html`<a href="/tournament/${tn.id}/teams">${plural(tn.looking.length, '{n} player is looking for a team', '{n} players are looking for a team')}</a>` })}</p>` : ''}
      ${fee}${refused}${problemLine()}`, html`${start}${data.open === 'start' ? '' : act('looking', looking ? t('Stop looking') : t('I need a team'), { value: looking ? 0 : 1 })}`);
  }
  if (tn.status === 'playing' && you) {
    const team = tn.teams.find(x => isMine(ctx, x));
    if (!team) return '';
    const next = tn.matches.find(m => isUpcoming(m) && m.teams.includes(team.id));
    if (next) {
      const other = teamOf(tn, next.teams[next.teams[0] === team.id ? 1 : 0]);
      const round = tn.rounds.find(r => r.n === next.round);
      const proposal = next.proposal && next.proposal.time >= body.now + LIMITS.lobbyOpens ? next.proposal : null;
      const review = proposal && next.teams[proposal.by] !== team.id;
      const heading = next.status === 'live' ? t('Your match is being played now') : t('Your match against {team}', { team: other?.name ?? '' });
      return box(heading, html`
        <p>${next.status === 'live' ? html`${team.name} ${t('vs')} ${other?.name} · ` : ''}${matchLabel(next)} · ${bracketRoundName(ctx, next.br, tn)}${round ? ` · ${bestOfText(ctx, round.bestOf)}` : ''}</p>
        <p>${next.status === 'live' ? t('The lobby is open: the bot has invited both teams in osu!.')
          : next.time ? t('Scheduled for {when}', { when: whenText(ctx, next.time) }) : t('Your next match has no time yet')}</p>
        ${proposal ? html`<p><b>${t('Proposed for {when}', { when: whenText(ctx, proposal.time) })}</b> ${review ? '' : t('Waiting for the other side’s answer.')}</p>` : ''}`,
        html`<a class="btn btn-primary" href="/tournament/${tn.id}/match/${next.n}">${review ? t('Review new time') : t('Open the match')}</a>
          ${round?.shown && round.maps === 'pool' ? html`<a class="btn" href="/tournament/${tn.id}/pools?round=${round.n}">${t('Map pool')}</a>` : ''}`);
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

function statusNotice(ctx: Ctx, body: OneBody): Value {
  const { t } = ctx;
  const tn = body.tournament;
  if (tn.status === 'opening') return html`<p class="notice">${t('Sign-ups open once the bot collects the posting fee and prize money, usually within 15 minutes.')}</p>`;
  if (tn.status === 'cancelled') return html`<p class="notice">${t('This tournament was called off.')} ${tn.reason ?? ''} ${tn.fee || tn.prize ? t('Every entry fee and the prize money went back.') : ''}</p>`;
  return '';
}

/** Keep high-impact actions in a disclosure with an explicit confirmation step. */
function organiserTools(ctx: Ctx, data: Data, body: OneBody): Value {
  const { t } = ctx;
  const { tournament: tn, you } = body;
  if (!you || !(you.organiser || you.admin) || tn.status === 'finished' || tn.status === 'cancelled') return '';
  const started = tn.matches.some(m => m.status === 'live' || isDecided(m));
  const canCancel = you.admin || !started;
  const { entered, minimum, individual } = signupsOf(tn);
  const closeNow = tn.status === 'signups' ? (data.open === 'draw'
    ? html`<div class="tn-inline" data-box="draw"><span class="small">${tn.mode === 'draw' && tn.size > 1 ? t('Sign-ups close now and the teams and the bracket are drawn. This can’t be undone.')
        : t('Sign-ups close now, incomplete teams are taken out, and the bracket is drawn. This can’t be undone.')}</span>${act('draw', t('Yes, draw it now'), { small: true })}${act('close', t('Not yet'), { small: true })}</div>`
    : act('open', t('Close sign-ups and draw the bracket now…'), { small: true, value: 'draw', disabled: entered < minimum })) : '';
  const cancel = canCancel ? (data.open === 'cancel'
    ? html`<div class="tn-inline tn-inline-wide" data-box="cancel"><label class="small muted" for="tn-reason">${t('Why? Players see this. Every entry fee and the prize money go back; the posting fee doesn’t.')}</label>
        <input class="input" id="tn-reason" maxlength="200" autocomplete="off">${act('cancel-send', t('Yes, call it off'), { small: true })}${act('close', t('No, keep it'), { small: true })}</div>`
    : act('open', t('Call the tournament off…'), { small: true, value: 'cancel' })) : '';
  const dates = you.admin ? (data.open === 'dates' ? datesBox(ctx, body) : act('open', t('Change the dates…'), { small: true, value: 'dates' })) : '';
  const open = data.open === 'draw' || data.open === 'cancel' || data.open === 'dates';
  return html`<details class="history tn-tools tn-manage" ${open ? raw('open') : ''}><summary><h2 class="card-h">${you.organiser ? t('Organiser’s tools') : t('Admin’s tools')}</h2><span class="history-toggle"></span></summary>
      <div class="history-body">
        <p class="page-links small"><a href="/tournament/${tn.id}/pools">${t('Map pools')}</a>
          ${tn.matches.length ? html` · <a href="/tournament/${tn.id}/bracket">${t('Manage matches')}</a>` : ''}
          ${tn.seeding === 'manual' && tn.status === 'signups' ? html` · <a href="/tournament/${tn.id}/teams">${t('Set seeds')}</a>` : ''}</p>
        ${closeNow && entered < minimum ? html`<p class="small muted">${t('The draw needs at least {minimum}.', { minimum: placesText(ctx, individual ? 1 : tn.size, minimum) })}</p>` : ''}
        ${problemLine()}
        <div class="btn-row">${data.open === 'cancel' ? cancel : data.open === 'draw' ? closeNow : data.open === 'dates' ? dates : html`${closeNow}${dates}${cancel}`}</div>
      </div></details>`;
}

/**
 * An admin's way to move a published tournament's dates: when sign-ups close (until the bracket is drawn) and each
 * round's days, Lisbon time. "Start today" fills the fields so sign-ups close in an hour and the first round starts
 * that day, the rounds keeping their lengths and the gaps between them; nothing changes until they're saved.
 */
function datesBox(ctx: Ctx, body: OneBody): Safe {
  const { t } = ctx;
  const { tournament: tn } = body;
  const drawn = tn.status === 'playing';
  const { minimum, individual } = signupsOf(tn);
  const row = (label: Value, fields: Value) => html`<div class="tn-date-row"><span class="small">${label}</span>${fields}</div>`;
  return html`<div class="tn-inline tn-inline-wide tn-dates" data-box="dates">
      <span class="small">${t('Only admins can do this. Days and times are in Lisbon. Players see the new dates at once.')}
        ${drawn ? t('A ready match whose time falls outside its round’s new days gets the round’s usual time again, or none if that’s less than an hour away.')
          : t('If fewer than {minimum} have entered when sign-ups close, the tournament is called off.', { minimum: placesText(ctx, individual ? 1 : tn.size, minimum) })}</span>
      ${!drawn && tn.close !== null ? row(html`<label for="tn-close-day">${t('Sign-ups close')}</label>`,
        html`<input class="input" type="date" id="tn-close-day" required value="${dayOf(tn.close)}"><input class="input" type="time" id="tn-close-time" required step="300" aria-label="${t('Time (Lisbon)')}" value="${clockText(ctx, tn.close)}">`) : ''}
      ${tn.rounds.map(r => row(roundName(ctx, r, tn), html`<input class="input" type="date" data-round-first="${r.n}" required value="${r.first ?? ''}" aria-label="${t('{round}: first day', { round: roundName(ctx, r, tn) })}">
          <span class="small muted">${t('to')}</span>
          <input class="input" type="date" data-round-last="${r.n}" required value="${r.last ?? ''}" aria-label="${t('{round}: last day', { round: roundName(ctx, r, tn) })}">`))}
      ${act('dates-today', t('Start today'), { small: true })}${act('dates-send', t('Save the dates'), { primary: true, small: true })}${act('close', t('Cancel'), { small: true })}
    </div>`;
}

// ---- Overview -----------------------------------------------------------------------------------------------------------

/** The rounds as a table: what each covers, when it's played, its format, and its maps once they may be seen. */
function roundsTable(ctx: Ctx, body: OneBody): Safe {
  const { t } = ctx;
  const { tournament: tn, you } = body;
  const privileged = Boolean(you && (you.organiser || you.admin));
  const playing = tn.status === 'playing' ? currentRound(tn) : null;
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
        <td class="tn-round-dates">${daysText(ctx, r.first, r.last)}</td>
        <td>${bestOfText(ctx, r.bestOf)}<div class="small muted">${r.maps === 'rolled' ? t('No bans or picks') : bansText(ctx, r.bans)}</div></td>
        <td>${maps}</td>
      </tr>`;
    })}</tbody>
  </table></div>`;
}

/** How the tournament ended: each placed team, with who was in it when it's more than one. */
function results(ctx: Ctx, data: Data, tn: Full): Value {
  const placed = tn.teams.filter(team => team.place !== null && team.place <= Math.max(3, tn.split)).sort((a, b) => a.place! - b.place!);
  if (tn.status !== 'finished' || !placed.length) return '';
  return html`<section class="section">
      <div class="section-head"><h2>${ctx.t('Final standings')}</h2></div>
      <div class="rows">${placed.map(team => html`<div class="row ${isMine(ctx, team) ? 'me' : ''}">
        <span class="tn-podium"><b class="tn-place">${ctx.fmt.ordinal(team.place!)}</b>${teamLine(ctx, data.players, team, team.place === 1 ? 'tn-won' : '')}</span>
        ${tn.size > 1 ? html`<span class="row-meta">${membersOf(team).map(u => html`<span>${playerName(data.players, u)}</span>`)}</span>` : ''}</div>`)}</div>
    </section>`;
}

function overview(ctx: Ctx, data: Data, body: OneBody): Safe {
  const { t, tn: plural, fmt } = ctx;
  const { tournament: tn } = body;
  const players = data.players;
  const real = tn.matches.filter(isReal);
  const next = tn.status === 'playing' ? real.filter(isUpcoming).sort(byStart).slice(0, 5) : [];
  const latest = real.filter(isDecided).slice(-3).reverse();
  const complete = teamsIn(tn).length;
  const alive = tn.teams.filter(team => team.status === 'in' && team.place === null).length;
  const { done, total } = progress(tn);
  const round = currentRound(tn);
  const signups = tn.status === 'signups';
  // Not open yet (waiting for the bot to take the posting fee): what's planned, not what's there.
  const before = tn.status === 'draft' || tn.status === 'opening';
  const { entered, capacity, individual } = signupsOf(tn);

  const stats = html`<div class="stats tn-stats">
      ${(signups || before) && tn.close ? stat(t('Sign-ups close'), tn.close > body.now ? spanText(ctx, tn.close - body.now) : t('now'), whenText(ctx, tn.close))
        : tn.status === 'playing' ? stat(t('Round'), round ? t('{n} of {of}', { n: round.n, of: tn.rounds.length }) : '—', round ? `${roundName(ctx, round, tn)}, ${daysText(ctx, round.first, round.last)}` : '')
          : stat(t('Matches'), fmt.num(total), tn.status === 'finished' ? t('all played') : '')}
      ${before ? stat(tn.size === 1 ? t('Players') : t('Teams'), t('Up to {n}', { n: tn.places }), plural(matchTotal(tn.bracket, tn.places, tn.third), '{n} match at most', '{n} matches at most'))
        : individual && signups ? stat(t('Signed up'), t('{n} of {of}', { n: entered, of: capacity }), t('dealt into teams of {n}', { n: tn.size }))
        : stat(tn.size === 1 ? t('Players') : t('Teams'), signups ? t('{n} of {of}', { n: complete, of: tn.places }) : fmt.num(complete),
          signups ? plural(Math.max(0, tn.places - complete), '{n} place left', '{n} places left') : tn.status === 'playing' ? t('{n} still in', { n: alive }) : '')}
      ${tn.pot > 0 || tn.prize > 0 ? stat(t('Prize pool'), bananas(ctx, tn.pot || tn.prize), tn.fee ? t('{n} from the organiser, the rest from entry fees', { n: bananas(ctx, tn.prize) }) : t('from the organiser'))
        : tn.extra ? stat(t('Prize'), html`<span class="tn-extra">${tn.extra}</span>`, t('handed over by the organiser')) : stat(t('Prizes'), t('None'), t('played for the fun of it'))}
      ${signups || before ? stat(t('To enter'), tn.fee ? bananas(ctx, tn.fee) : t('Free'), tn.rankLimit ? t('ranked #{n} or lower in Portugal', { n: tn.rankLimit }) : tn.fee ? t('each player') : t('any PT player on the site')) : ''}
      ${tn.status === 'playing' ? stat(t('Matches played'), t('{n} of {of}', { n: done, of: total })) : ''}
    </div>`;

  return html`${tournamentHead(ctx, players, tn, 'overview')}
    ${statusNotice(ctx, body)}
    ${yourPlace(ctx, data, body)}
    ${organiserTools(ctx, data, body)}
    ${tn.note ? html`<p class="tn-note"><b>${t('Organiser’s note')}</b> · ${tn.note}</p>` : ''}
    ${results(ctx, data, tn)}
    ${tn.status === 'cancelled' ? '' : stats}

    ${next.length ? html`<section class="section">
      <div class="section-head"><h2>${t('Next matches')}</h2><a href="/tournament/${tn.id}/bracket">${t('The whole bracket')}</a></div>
      <div class="rows">${next.map(m => matchRow(ctx, players, tn, m))}</div>
    </section>` : ''}
    ${latest.length ? html`<section class="section">
      <div class="section-head"><h2>${t('Results')}</h2><a href="/tournament/${tn.id}/bracket?matches=results">${t('All results')}</a></div>
      <div class="rows">${latest.map(m => matchRow(ctx, players, tn, m))}</div>
    </section>` : ''}

    <section class="section">
      <div class="section-head"><h2>${t('Rounds')}</h2><a href="/tournament/${tn.id}/pools">${t('Map pools')}</a></div>
      ${roundsTable(ctx, body)}
    </section>

    ${tn.status === 'cancelled' ? '' : html`<div class="grid grid-2 section">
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
          <li>${t('Players agree on a time during the round. The default is 21:00 Lisbon time on the last day.')}</li>
          <li>${tn.size === 1 ? t('The bot opens the lobby and referees: ScoreV2, No Fail on every map.')
            : t('The bot opens the lobby and referees: team VS, ScoreV2, No Fail on every map. A team’s score is its players’ scores added up.')}</li>
          <li>${tn.rounds.some(r => r.maps === 'pool') ? t('For rounds with a map pool, follow the prompts in lobby chat for picks and any bans. Your match page lists the commands.')
            : t('The bot rolls each map with its mod, as it does in a duel.')}</li>
          <li>${tn.size === 1 ? t('A player who isn’t there 15 minutes after the time loses the match.') : t('A team that can’t field its full side 15 minutes after the time loses the match.')}</li>
        </ol>
      </section>
    </div>`}`;
}

// ---- Bracket ------------------------------------------------------------------------------------------------------------

const byStart = (a: Match, b: Match) => Number(b.status === 'live') - Number(a.status === 'live')
  || (a.time ?? Infinity) - (b.time ?? Infinity) || a.n - b.n;

function matchBox(ctx: Ctx, players: Players, tn: Full, m: Match): Safe {
  const { t } = ctx;
  const teams = [teamOf(tn, m.teams[0]), teamOf(tn, m.teams[1])];
  const done = isDecided(m);
  const live = tn.status === 'playing' && m.status === 'live';
  const side = (i: 0 | 1) => {
    const team = teams[i];
    const won = done && m.won === i;
    const pts = done && m.points ? m.points[i] : live && m.live ? m.live.points[i] : '';
    return html`<span class="tn-match-side ${done ? (won ? 'tn-won' : 'tn-lost') : ''}">
      <span class="tn-seed">${team?.seed ?? ''}</span>
      ${team ? teamLine(ctx, players, team) : html`<span class="tn-tbd">${waitingSide(ctx, m, i)}</span>`}
      <span class="tn-match-pts">${won ? html`<span aria-hidden="true">✓ </span><span class="sr-only">${t('won')} </span>` : ''}${pts}</span></span>`;
  };
  const inner = html`<span class="tn-match-head"><span>${matchLabel(m)}</span><span>${matchWhen(ctx, tn, m)}</span></span>${side(0)}${side(1)}`;
  const cls = `tn-match ${teams.some(team => isMine(ctx, team)) ? 'me' : ''} ${live ? 'tn-live' : ''}`;
  return m.status === 'bye' ? html`<div class="${cls} tn-bye">${inner}</div>` : html`<a class="${cls}" href="/tournament/${tn.id}/match/${m.n}">${inner}</a>`;
}

/** One strip of the bracket: its rounds as columns, each match a link to its page. */
function strip(ctx: Ctx, players: Players, tn: Full, label: string, keys: string[]): Value {
  const cols = keys.map(key => ({ key, matches: tn.matches.filter(m => m.br === key && m.status !== 'skipped').sort((a, b) => a.at - b.at) })).filter(c => c.matches.length);
  if (!cols.length) return '';
  return html`<div class="tn-bracket" role="region" aria-label="${label}" tabindex="0">${cols.map(({ key, matches }, i) => {
    const round = tn.rounds.find(r => r.n === matches[0]!.round);
    // Consecutive columns either pair winners or pass them straight across. Third place is a separate match.
    const next = cols[i + 1];
    const path = !next || next.key === '3rd' ? '' : next.matches.length === matches.length ? 'tn-across' : 'tn-pair';
    return html`<div class="tn-round ${path}" id="tn-${key}">
      <div class="tn-round-name">${bracketRoundName(ctx, key, tn)}<small>${round ? `${bestOfText(ctx, round.bestOf)} · ${daysText(ctx, round.first, round.last)}` : ''}</small></div>
      <div class="tn-round-matches">${matches.map(m => html`<div class="tn-node">${matchBox(ctx, players, tn, m)}</div>`)}</div>
    </div>`;
  })}</div>`;
}

function bracket(ctx: Ctx, data: Data, body: OneBody): Safe {
  const { t } = ctx;
  const tn = body.tournament;
  const players = data.players;
  const header = tournamentHead(ctx, players, tn, 'bracket');
  if (!tn.matches.length) {
    return html`${header}${empty(html`<p>${tn.status === 'cancelled' ? t('It was called off before the bracket was drawn.')
      : tn.close ? t('The bracket is drawn when sign-ups close, {when}.', { when: whenText(ctx, tn.close) }) : t('The bracket is drawn when sign-ups close.')}</p>
      <p class="small muted">${bracketNote(ctx, tn)}</p>
      ${tn.status === 'signups' ? html`<a class="btn" href="/tournament/${tn.id}">${t('Overview')}</a>` : ''}`)}`;
  }
  const real = tn.matches.filter(isReal);
  const playing = tn.status === 'playing';
  const myTeam = tn.teams.find(team => isMine(ctx, team));
  const filters = [
    { key: 'live', label: t('Live'), matches: playing ? real.filter(m => m.status === 'live') : [] },
    { key: 'upcoming', label: t('Upcoming'), matches: playing ? real.filter(m => m.status === 'ready').sort(byStart) : [] },
    { key: 'results', label: t('Results'), matches: real.filter(isDecided).reverse() },
    { key: 'mine', label: t('My matches'), matches: myTeam ? real.filter(m => m.teams.includes(myTeam.id)).reverse() : [] },
  ].filter(f => f.matches.length);
  const selected = filters.find(f => f.key === data.matches);
  const chips: [string, Value][] = [['all', t('Full bracket')]];
  for (const f of filters) chips.push([f.key, `${f.label} (${f.matches.length})`]);
  const controls = chipGroup(t('View'), 'matches', chips, selected?.key ?? 'all');
  if (selected) {
    return html`${header}<div class="tn-bracket-tools">${controls}</div>
      <div class="rows">${selected.matches.map(m => matchRow(ctx, players, tn, m))}</div>`;
  }
  const keys = [...new Set(tn.matches.filter(m => m.status !== 'skipped').map(m => m.br))];
  const winners = keys.filter(k => k[0] === 'w');
  const losers = keys.filter(k => k[0] === 'l').sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  winners.sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  const head = html`${header}<div class="tn-bracket-tools">${controls}
    <select class="select" aria-label="${t('Jump to round')}" data-jump-round>
      <option value="">${t('Jump to round')}</option>
      ${keys.map(k => html`<option value="${k}">${bracketRoundName(ctx, k, tn)}</option>`)}
    </select></div>`;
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
  const round = tn.rounds.find(r => r.n === data.round) ?? currentRound(tn) ?? tn.rounds[0]!;
  const name = roundName(ctx, round, tn);
  const picker = tn.rounds.length > 1 ? html`<div class="chips" role="group" aria-label="${t('Round')}">
      <span class="chips-label" aria-hidden="true">${t('Round')}</span>
      ${tn.rounds.map(r => {
        const status = !r.maps ? t('No maps yet') : r.maps === 'pool' && !r.shown ? t('Unreleased') : '';
        return html`<button class="chip ${r.n === round.n ? 'active' : ''}" type="button" data-round="${r.n}" aria-pressed="${String(r.n === round.n)}">${roundName(ctx, r, tn)}${status ? ` · ${status}` : ''}</button>`;
      })}</div>` : '';
  const facts = (extra: Value) => html`<p class="tn-facts"><b>${name}</b> · ${bestOfText(ctx, round.bestOf)} · ${round.maps === 'rolled' ? t('No bans or picks') : bansText(ctx, round.bans)} · ${t('played {days}', { days: daysText(ctx, round.first, round.last) })}${extra}</p>`;
  const canEdit = mayEditPool(tn, round, you);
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
  return next && tn.status === 'playing' ? html`<a href="/tournament/${tn.id}/match/${next.n}">${matchLabel(next)} · ${bracketRoundName(ctx, next.br, tn)}</a>` : '';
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
  // The endpoint already returns the saved manual order. Keep that order within complete teams.
  const order = (a: Team, b: Team) => (a.seed ?? 999) - (b.seed ?? 999) || Number(b.status === 'in') - Number(a.status === 'in');
  const list = tn.teams.filter(team => drawn ? team.seed !== null || team.status === 'out' : team.status !== 'withdrawn').sort(order);
  const label = solo ? t('Players') : t('Teams');
  // No seeds to show until the draw (or until the organiser is setting them by hand).
  const seeded = canSeed || list.some(team => team.seed !== null);
  const { entered, capacity } = signupsOf(tn);

  const table = list.length ? html`<div class="table-wrap" data-label="${label}" data-ok role="region" aria-label="${label}" tabindex="0"><table class="tn-teams">
      <caption class="sr-only">${label}</caption>
      <thead><tr>${seeded ? html`<th scope="col" class="num">${t('Seed')}</th>` : ''}${solo ? '' : html`<th scope="col">${t('Team')}</th>`}<th scope="col">${solo ? t('Player') : t('Players')}</th>
        <th scope="col" class="num col-opt">${solo ? t('Ranked pp') : t('Ranked pp, average')}</th><th scope="col">${t('Where they stand')}</th>${canSeed ? html`<th scope="col"><span class="sr-only">${t('Move')}</span></th>` : ''}</tr></thead>
      <tbody>${list.map((team, i) => {
        const pp = averagePp(players, membersOf(team));
        return html`<tr class="${isMine(ctx, team) ? 'me' : ''}">
          ${seeded ? html`<td class="num">${team.seed ?? (canSeed && team.status === 'in' ? i + 1 : html`<span class="faint">—</span>`)}</td>` : ''}
          ${solo ? '' : html`<td><b>${team.name}</b></td>`}
          <td><span class="duel-team-players">${team.players.map(p => member(ctx, players, p.u, html`${!solo && p.u === team.captain ? html`<span class="legend-tag">${t('captain')}</span>` : ''}${
            p.state === 'invited' ? html`<span class="faint small">${t('invited')}</span>` : p.state === 'paying' ? html`<span class="faint small">${t('paying')}</span>` : ''}`))}</span></td>
          <td class="num col-opt">${pp === null ? html`<span class="faint">—</span>` : fmt.num(Math.round(pp))}</td>
          <td class="tn-standing">${standing(ctx, tn, team)}</td>
          ${canSeed ? html`<td class="tn-move">${team.status === 'in' ? html`<button class="btn btn-small" type="button" data-act="seed-up" data-value="${team.id}" aria-label="${t('Move {team} up', { team: team.name })}" ${i === 0 ? raw('disabled') : ''}>↑</button>
            <button class="btn btn-small" type="button" data-act="seed-down" data-value="${team.id}" aria-label="${t('Move {team} down', { team: team.name })}" ${i >= entered - 1 ? raw('disabled') : ''}>↓</button>` : ''}</td>` : ''}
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
      <div class="section-head"><h2>${t('Signed up')}</h2><span class="small muted">${t('{n} of {of}', { n: entered, of: capacity })}</span></div>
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
