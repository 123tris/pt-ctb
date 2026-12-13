// Tournaments' words and pieces, shared by the list (views/tournaments.ts), a tournament's tabs (views/tournament.ts),
// a match (views/tournament-match.ts), the organiser's form (views/tournament-new.ts) and the pool builder
// (views/tournament-pool.ts): the names of rounds, a team in a line, times in Lisbon's clock, a pool as a table, a
// check list. The data is the endpoints' (client/tournaments.ts has the shapes); the rules are tournaments/rules.js
// and tournaments/pools.js, which the endpoints run too.

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Brief, Check, Full, Match, PoolSlot, Round, Status, Team, You } from '../client/tournaments.ts';
import { addDays, depthOf, prizesFor, sharesOf, LIMITS } from '../../../tournaments/rules.js';
import { groupOf, inSlotOrder } from '../../../tournaments/pools.js';
import { avatar, avatarUrl, nameClass, playerName, rowOf, type Players } from './players.ts';
import { setCover, starsBadge } from './maps.ts';
import { bananas } from './bananas.ts';
import { tabs } from './page.ts';
import { slotBadge } from './duels.ts';

export { slotBadge };

/**
 * Tournaments ship as an experiment: an "Experimental" tag beside their name wherever they are a heading (the list,
 * a tournament, the form), and one line on the list saying what that means.
 */
export const experimentalTag = ({ t }: Ctx): Safe => html`<span class="legend-tag exp-tag">${t('Experimental')}</span>`;
export const experimentalNote = ({ t }: Ctx): Safe =>
  html`<p class="notice">${t('Tournaments are new and still being tried out: the rules and these pages may change, and a match may need an admin’s hand.')}</p>`;

// ---- Words ------------------------------------------------------------------------------------------------------------

export const sizeText = (size: number): string => `${size}v${size}`;
export const bracketText = ({ t }: Ctx, bracket: string): string => (bracket === 'de' ? t('Double elimination') : t('Single elimination'));

/** "8 teams", or "8 players" for 1v1. */
export const placesText = ({ tn }: Ctx, size: number, n: number): string => (size === 1 ? tn(n, '{n} player', '{n} players') : tn(n, '{n} team', '{n} teams'));

export const bansText = ({ t, tn }: Ctx, bans: number): string => (bans ? tn(bans, '{n} ban each', '{n} bans each') : t('No bans'));
export const bestOfText = ({ t }: Ctx, n: number): string => t('Best of {n}', { n });

export function statusText({ t }: Ctx, status: Status): string {
  switch (status) {
    case 'draft': return t('Draft');
    case 'opening': return t('Waiting for the bot');
    case 'signups': return t('Sign-ups open');
    case 'playing': return t('Being played');
    case 'finished': return t('Finished|status');
    default: return t('Called off');
  }
}

/** A bracket round's name: "Winners’ semifinals", "Round of 16", "Losers’ round 2", "Grand final". */
export function bracketRoundName({ t }: Ctx, key: string, tn: Pick<Full, 'bracket' | 'places'>): string {
  const k = depthOf(tn.places);
  if (key === 'gf') return t('Grand final');
  if (key === 'gf2') return t('Grand final, second match');
  if (key === '3rd') return t('Match for third place');
  const n = Number(key.slice(1));
  if (key[0] === 'l') return n === 2 * (k - 1) ? t('Losers’ final') : t('Losers’ round {n}', { n });
  const left = tn.places / 2 ** (n - 1);
  if (tn.bracket === 'de') return left === 2 ? t('Winners’ final') : left === 4 ? t('Winners’ semifinals') : t('Winners’ round {n}', { n });
  return left === 2 ? t('Final') : left === 4 ? t('Semifinals') : left === 8 ? t('Quarterfinals') : left === 16 ? t('Round of 16') : left === 32 ? t('Round of 32') : t('Round of {n}', { n: left });
}

/** A tournament round's name: the organiser's, or "Round 2" ("Finals" for the last; the bracket round's own when it covers one). */
export function roundName(ctx: Ctx, round: Pick<Round, 'n' | 'name' | 'covers'>, tn: Pick<Full, 'bracket' | 'places'> & { rounds: readonly unknown[] }): string {
  if (round.name) return round.name;
  if (round.covers.length === 1) return bracketRoundName(ctx, round.covers[0]!, tn);
  return round.n === tn.rounds.length && tn.rounds.length > 1 ? ctx.t('Finals') : ctx.t('Round {n}', { n: round.n });
}

/** What a tournament round covers, in words: "Winners’ round 1, losers’ round 1". Empty when its name already says it. */
export function coversText(ctx: Ctx, round: Pick<Round, 'name' | 'covers'>, tn: Pick<Full, 'bracket' | 'places'>): string {
  if (round.covers.length === 1 && !round.name) return '';
  return round.covers.map((key, i) => { const name = bracketRoundName(ctx, key, tn); return i ? name.charAt(0).toLocaleLowerCase(ctx.locale) + name.slice(1) : name; }).join(', ');
}

/** 1st, 2nd, 3rd… as a heading for a prize or a result. */
export const placeText = (ctx: Ctx, place: number): string => ctx.t('{nth} place', { nth: ctx.fmt.ordinal(place) });

// ---- Times, on Lisbon's clock -------------------------------------------------------------------------------------------

const LISBON = 'Europe/Lisbon';
const formats = new Map<string, Intl.DateTimeFormat>();
const format = (locale: string, key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  const id = `${locale} ${key}`;
  if (!formats.has(id)) formats.set(id, new Intl.DateTimeFormat(locale, options));
  return formats.get(id)!;
};
const lisbonDay = (t: number): string => format('en-CA', 'day', { timeZone: LISBON, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t * 1000));

/** "21:30", Lisbon time. */
export const clockText = (ctx: Ctx, t: number): string => format(ctx.locale, 'clock', { timeZone: LISBON, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t * 1000));

/**
 * A match's time on Lisbon's clock, which the whole tournament runs on: "Today, 21:30", "Sun 20 Dec, 21:00". A visitor
 * in another time zone gets their own clock after it.
 */
export function whenParts(ctx: Ctx, t: number, timeZone?: string): { lisbon: string; local: string | null } {
  const date = new Date(t * 1000);
  const clock = clockText(ctx, t);
  const day = lisbonDay(t), today = lisbonDay(ctx.now()), tomorrow = addDays(today, 1);
  const main = day === today ? ctx.t('Today, {time}', { time: clock }) : day === tomorrow ? ctx.t('Tomorrow, {time}', { time: clock })
    : `${format(ctx.locale, 'date', { timeZone: LISBON, weekday: 'short', day: 'numeric', month: 'short' }).format(date)}, ${clock}`;
  const own = format(ctx.locale, `own-${timeZone}`, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
  if (own === clock) return { lisbon: main, local: null };
  const localDay = format('en-CA', `localDay-${timeZone}`, { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return { lisbon: main, local: localDay === day ? own : `${dayText(ctx, localDay)}, ${own}` };
}

export function whenText(ctx: Ctx, t: number): string {
  const { lisbon, local } = whenParts(ctx, t);
  return local ? ctx.t('{when} Lisbon ({time} your time)', { when: lisbon, time: local }) : lisbon;
}

const dayDate = (day: string) => new Date(`${day}T12:00:00Z`);
/** A Lisbon day in words: "Sun 20 Dec". */
export const dayText = (ctx: Ctx, day: string): string => format(ctx.locale, 'utcday', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(dayDate(day));

/** A round's days: "7–13 Dec", "28 Dec – 3 Jan", or one day. */
export function daysText(ctx: Ctx, first: string | null, last: string | null): string {
  if (!first || !last) return ctx.t('No dates yet');
  const short = format(ctx.locale, 'utcshort', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  if (first === last) return short.format(dayDate(first));
  if (first.slice(0, 7) === last.slice(0, 7)) return `${Number(first.slice(8))}–${short.format(dayDate(last))}`;
  return `${short.format(dayDate(first))} – ${short.format(dayDate(last))}`;
}

/** "4 days", "3 hours", "20 minutes": a stretch of time in its largest sensible unit. */
export function spanText({ tn }: Ctx, seconds: number): string {
  if (seconds >= 2 * 86400) return tn(Math.round(seconds / 86400), '{n} day', '{n} days');
  if (seconds >= 2 * 3600) return tn(Math.round(seconds / 3600), '{n} hour', '{n} hours');
  return tn(Math.max(1, Math.round(seconds / 60)), '{n} minute', '{n} minutes');
}

/** "in 4 days", "in 20 minutes": how long until a time ahead. */
export const untilText = (ctx: Ctx, seconds: number): string => (seconds < 60 ? ctx.t('any moment now') : ctx.t('in {span}', { span: spanText(ctx, seconds) }));

// ---- Teams and matches ----------------------------------------------------------------------------------------------------

export const teamOf = (tn: Pick<Full, 'teams'>, id: number | null): Team | null => (id === null ? null : tn.teams.find(team => team.id === id) ?? null);

/** The players that count as a team's: everyone but an invite that hasn't been answered. */
export const membersOf = (team: Team): number[] => team.players.filter(p => p.state !== 'invited').map(p => p.u);

/** Whether the visitor plays in a team. */
export const isMine = (ctx: Ctx, team: Team | null): boolean => ctx.me !== null && Boolean(team?.players.some(p => p.u === ctx.me && p.state !== 'invited'));

/** A player's small avatar by osu! id, for a team's faces. */
function face(ctx: Ctx, players: Players, id: number): Safe {
  const row = rowOf(players, id);
  return row >= 0 ? avatar(ctx, players, row, 'avatar-sm')
    : html`<img class="avatar avatar-sm" src="${avatarUrl(id)}" alt="" width="22" height="22" loading="lazy" decoding="async" data-hide-broken>`;
}

/** A team in a line: its players' faces, then its name. `cls` marks a winner or a loser (tn-won, tn-lost). */
export const teamLine = (ctx: Ctx, players: Players, team: Team, cls = ''): Safe =>
  html`<span class="tn-team ${cls}"><span class="tn-faces">${membersOf(team).map(u => face(ctx, players, u))}</span><span class="tn-team-name" title="${team.name}">${team.name}</span></span>`;

/** A player with avatar and name, by osu! id, linking to their page; `tag` rides after the name (captain, invited). */
export function member(ctx: Ctx, players: Players, id: number, tag: Value = ''): Safe {
  const row = rowOf(players, id);
  return html`<span class="tn-member"><a class="player" href="/player/${id}">${face(ctx, players, id)}<span class="${row >= 0 ? nameClass(ctx, players, row) : ''}">${playerName(players, id)}</span></a>${tag}</span>`;
}

/** "M7". */
export const matchLabel = (m: Pick<Match, 'n'>): string => `M${m.n}`;

/** A side that isn't known yet, in words: "Winner of M7", "Loser of M12"; a bye's empty side is a dash. */
export function waitingSide({ t }: Ctx, m: Match, side: 0 | 1): string {
  const from = m.from[side];
  if (!from) return m.status === 'bye' ? t('Bye') : t('To be decided');
  return from.took === 'winner' ? t('Winner of M{n}', { n: from.match }) : t('Loser of M{n}', { n: from.match });
}

/** A match that was played or settled: it has a result to show. */
export const isDecided = (m: Match): boolean => (m.status === 'done' || m.status === 'forfeit') && m.won !== null;
/** A match still to play, with both sides known. */
export const isUpcoming = (m: Match): boolean => m.status === 'ready' || m.status === 'live';
/** A match that's really one: byes and the grand final's unneeded second match aren't shown as matches. */
export const isReal = (m: Match): boolean => m.status !== 'bye' && m.status !== 'skipped';

/** When a match is, was or will be, in a few words. */
export function matchWhen(ctx: Ctx, tn: Full, m: Match): string {
  const { t } = ctx;
  if (m.status === 'bye') return t('Bye');
  if (tn.status === 'cancelled' && !isDecided(m)) return t('Called off');
  if (m.br === 'gf2' && m.status === 'waiting') return t('Only if needed');
  if (m.status === 'live') return t('Being played now');
  if (isDecided(m)) return m.status === 'forfeit' ? t('Forfeit') : t('Played');
  if (m.status === 'waiting') return t('Waiting for its teams');
  return m.time ? whenText(ctx, m.time) : t('No time yet');
}

/** A match as a row: the two sides with the score between them, its bracket round and when it is. */
export function matchRow(ctx: Ctx, players: Players, tn: Full, m: Match): Safe {
  const { t } = ctx;
  const teams = [teamOf(tn, m.teams[0]), teamOf(tn, m.teams[1])];
  const done = isDecided(m);
  const live = tn.status === 'playing' && m.status === 'live';
  const side = (i: 0 | 1) => (teams[i] ? teamLine(ctx, players, teams[i]!, done ? (m.won === i ? 'tn-won' : 'tn-lost') : '') : html`<span class="tn-tbd">${waitingSide(ctx, m, i)}</span>`);
  const score = done && m.points ? html`${m.points[0]}<span class="duel-dash">–</span>${m.points[1]}` : live && m.live
    ? html`${m.live.points[0]}<span class="duel-dash">–</span>${m.live.points[1]}` : html`<span class="duel-dash">${t('vs')}</span>`;
  return html`<a class="row card-link tn-match-row ${teams.some(team => isMine(ctx, team)) ? 'me' : ''}" href="/tournament/${tn.id}/match/${m.n}">
      <span class="duel-line">${side(0)}<span class="duel-points">${score}</span>${side(1)}</span>
      <span class="row-meta"><span>${matchLabel(m)} · ${bracketRoundName(ctx, m.br, tn)}</span><span class="${live ? 'tn-live-label' : 'faint'}">${matchWhen(ctx, tn, m)}</span></span>
    </a>`;
}

// ---- Prizes ---------------------------------------------------------------------------------------------------------------

/** How the pool is shared, in words. */
export function splitText({ t }: Ctx, split: number): string {
  return split === 4 ? t('Top 4: 50, 25, 15 and 10% of the pool') : split === 3 ? t('Top 3: 60, 30 and 10% of the pool') : t('All of it to the winners');
}

/** The prizes by place from a pool, as a list; nothing with an empty pool. */
export function prizeList(ctx: Ctx, pot: number, split: number, size: number): Value {
  if (pot <= 0) return '';
  const rows = prizesFor(pot, split, size) as { place: number; team: number; each: number }[];
  return html`<dl class="kv">${rows.map(r => html`<div><dt>${placeText(ctx, r.place)}</dt><dd>${bananas(ctx, r.team)}${size > 1 ? html` <span class="faint">${ctx.t('({n} each)', { n: bananas(ctx, r.each) })}</span>` : ''}</dd></div>`)}</dl>`;
}

export { sharesOf, LIMITS };

/** Why a tournament isn't on the page: the endpoints aren't here, didn't answer, or have none by that number to show this visitor. */
export type Trouble = 'off' | 'down' | 'none' | null;
export const troubleText = ({ t }: Ctx, trouble: Trouble): string => (trouble === 'off' ? t('Tournaments aren’t set up on this copy of the site.')
  : trouble === 'none' ? t('This tournament is private or unavailable. Sign in if it’s yours.')
    : t('The tournament couldn’t be loaded just now. Try again in a minute.'));

// ---- Pools ----------------------------------------------------------------------------------------------------------------

/** A pool's map: cover, "Artist - Title", "[Version] · Mapper"; a link to its page on the site. */
export function poolMap(ctx: Ctx, slot: PoolSlot): Safe {
  const title = `${slot.artist ?? ''} - ${slot.title ?? ''}`;
  return html`<a class="map" href="/map/${slot.map}">${setCover(slot.set)}<span class="map-text">
    <span class="map-title" title="${title}">${title}</span>
    <span class="map-sub">[${slot.version ?? ''}] · ${slot.mapper ?? ''}${slot.convert ? html` · <span class="faint">${ctx.t('convert')}</span>` : ''}</span></span></a>`;
}

/**
 * A pool as a table, in slot order, a rule above each mod's first slot. `actions(slot)` adds the builder's two
 * columns (why this map, and its buttons).
 */
export function poolTable(ctx: Ctx, pool: readonly PoolSlot[], { actions = null, label }: { actions?: ((slot: PoolSlot) => Value) | null; label?: string } = {}): Safe {
  const { t, tn, fmt } = ctx;
  let last = '';
  const name = label ?? t('Map pool');
  return html`<div class="table-wrap" data-label="${name}" data-ok role="region" aria-label="${name}" tabindex="0"><table class="table-compact tn-pool ${actions ? 'tn-pool-edit' : ''}">
    <caption class="sr-only">${name}</caption>
    <thead><tr><th scope="col" class="col-slot">${t('Slot')}</th><th scope="col">${t('Map')}</th><th scope="col" class="num col-stars">${t('Stars')}</th><th scope="col" class="num col-len">${t('Length')}</th>
      <th scope="col" class="num col-bpm">BPM</th>${actions ? html`<th scope="col" class="col-from">${t('Why this one')}</th><th scope="col" class="col-act"><span class="sr-only">${t('Change')}</span></th>` : ''}</tr></thead>
    <tbody>${(inSlotOrder(pool as PoolSlot[]) as PoolSlot[]).map(s => {
      const group = groupOf(s.slot) as string;
      const start = group !== last;
      last = group;
      return html`<tr class="${start ? 'tn-group-start' : ''}" data-slot-row="${s.slot}">
        <td class="col-slot">${slotBadge(ctx, s.slot)}</td>
        ${s.map ? html`<td>${poolMap(ctx, s)}</td>
          <td class="num col-stars">${s.approx ? html`<span class="tn-approx" title="${t('An estimate: osu!’s own rating with this mod wasn’t known')}">≈</span>` : ''}${starsBadge(ctx, s.stars)}</td>
          <td class="num col-len">${fmt.duration(s.length ?? 0)}</td>
          <td class="num col-bpm">${fmt.num(s.bpm ?? 0)}</td>`
        : html`<td class="tn-empty-slot">${t('No map yet')}</td><td class="num col-stars faint">—</td><td class="num col-len faint">—</td><td class="num col-bpm faint">—</td>`}
        ${actions ? html`<td class="col-from small muted">${!s.map ? '' : s.from === 'own' ? t('You picked it')
          : s.games ? t('{games} in {tournaments}', { games: tn(s.games, '{n} game', '{n} games'), tournaments: tn(s.tournaments ?? 0, '{n} tournament', '{n} tournaments') }) : ''}</td>
          <td class="col-act">${actions(s)}</td>` : ''}
      </tr>`;
    })}</tbody>
  </table></div>`;
}

/** A pool in a line: "11 maps · 5.0–6.2★", or how the bot rolls them. */
export function mapsLine(ctx: Ctx, round: Round): string {
  const { t, tn, fmt } = ctx;
  if (round.maps === 'rolled') {
    const r = round.rolled;
    const stars = r?.stars ? `${fmt.num(r.stars[0], 1)}–${fmt.num(r.stars[1], 1)}★` : t('stars fit to the teams');
    return `${t('Rolled by the bot')} · ${stars}${r?.converts === 'only' ? ` · ${t('converts only')}` : r?.converts === 'none' ? ` · ${t('no converts')}` : ''}`;
  }
  if (round.maps === 'pool' && round.rules) {
    const n = Object.values(round.rules.counts).reduce((a, b) => a + b, 0);
    return `${tn(n, '{n} map', '{n} maps')} · ${fmt.num(round.rules.stars[0], 1)}–${fmt.num(round.rules.stars[1], 1)}★`;
  }
  return t('No maps yet');
}

/** When players get to see a round's pool, in words. */
export function showText(ctx: Ctx, round: Round, tn: Full): string {
  const { t } = ctx;
  if (round.show === 'approval') return t('Shown when sign-ups open');
  if (round.show === 'start') return round.first ? t('Shown on {day}, when the round starts', { day: dayText(ctx, round.first) }) : t('Shown when the round starts');
  const before = tn.rounds.find(r => r.n === round.n - 1);
  return before ? t('Shown when {round} ends', { round: roundName(ctx, before, tn) }) : t('Shown when the bracket is drawn');
}

// ---- Check lists ------------------------------------------------------------------------------------------------------------

/** A ✓/✕ list before a button: [met, text]. */
export const checkList = (ctx: Ctx, items: readonly (readonly [boolean, Value])[]): Safe => html`<ul class="checks-list">${items.map(([ok, text]) =>
  html`<li class="${ok ? 'ok' : 'no'}"><span aria-hidden="true">${ok ? '✓' : '✕'}</span> ${text}<span class="sr-only"> (${ok ? ctx.t('met') : ctx.t('not met')})</span></li>`)}</ul>`;

/** A pool check (tournaments/pools.js checkPool) in words. */
export function poolCheckText(ctx: Ctx, c: Check): string {
  const { t, fmt } = ctx;
  const off = (Array.isArray(c.off) ? c.off : []) as (string | { slot: string; stars: number })[];
  const slots = off.map(o => (typeof o === 'string' ? o : o.slot)).join(', ');
  const band = `${fmt.num(Number(c.min), 1)}–${fmt.num(Number(c.max), 1)}★`;
  switch (c.code) {
    case 'filled': return t('{have} of {of} slots have a map', { have: fmt.num(Number(c.have)), of: fmt.num(Number(c.of)) });
    case 'size': return c.ok ? t('Enough maps for the format: {have} besides the tiebreaker, {need} needed', { have: fmt.num(Number(c.have)), need: fmt.num(Number(c.need)) })
      : t('Too few maps for the format: {have} besides the tiebreaker, and bans and picks can use {need}. Add slots.', { have: fmt.num(Number(c.have)), need: fmt.num(Number(c.need)) });
    case 'tb': return c.ok ? t('It has a tiebreaker') : t('It needs a tiebreaker: set its count to 1');
    case 'stars': return c.ok ? t('Every map is {band} with its mod on', { band })
      : t('{list}: outside {band} with its mod on. Reroll it, replace it or widen the stars.', { list: (off as { slot: string; stars: number }[]).map(o => `${o.slot} (${fmt.num(o.stars, 2)}★)`).join(', '), band });
    case 'length': return c.ok ? t('No map is longer than {time} as played', { time: fmt.duration(Number(c.longest)) })
      : t('{list}: longer than {time} as played', { list: slots, time: fmt.duration(Number(c.longest)) });
    case 'twice': return c.ok ? t('No map, and no other difficulty of one, is in it twice') : t('{list}: the same map, or another difficulty of it, is in the pool already', { list: slots });
    case 'earlier': return c.ok ? t('No map, and no other difficulty of one, is in an earlier round’s pool') : t('{list}: in an earlier round’s pool already (or another difficulty of it is)', { list: slots });
    default: return c.ok ? t('Every map can be played in osu!catch and isn’t on the bot’s banned list')
      : t('{list}: can’t be played in osu!catch, isn’t ranked, or is on the bot’s banned list', { list: slots });
  }
}

// ---- A tournament's page head ---------------------------------------------------------------------------------------------

export type Tab = 'overview' | 'bracket' | 'pools' | 'teams';

/** Keep the link to the pool editor and the editor's own access check in sync. */
export function mayEditPool(tn: Full, round: Round, you: You | null): boolean {
  if (!you || tn.status === 'finished' || tn.status === 'cancelled') return false;
  return you.admin || (you.organiser && (tn.status === 'draft' || !round.shown));
}

/** Complete teams, and how many matches are played of how many there are to play. */
export const teamsIn = (tn: Pick<Full, 'teams'>): Team[] => tn.teams.filter(team => team.status === 'in');
/** A drawn team doesn't exist until the bracket is drawn. Count confirmed solo entries until then. */
export function signupsOf(tn: Full) {
  const individual = tn.mode === 'draw' && tn.size > 1 && !tn.matches.length;
  return {
    individual,
    entered: individual ? tn.solo.filter(p => p.state === 'in').length : teamsIn(tn).length,
    capacity: individual ? tn.places * tn.size : tn.places,
    minimum: individual ? LIMITS.minTeams * tn.size : LIMITS.minTeams,
  };
}
export const progress = (tn: Pick<Full, 'matches'>): { done: number; total: number } => {
  // The grand final's second match counts only once it's known to be played (the losers' side won the first).
  const real = tn.matches.filter(m => isReal(m) && !(m.br === 'gf2' && m.status === 'waiting'));
  return { done: real.filter(isDecided).length, total: real.length };
};
/** The round being played: the first with a match still to play. */
export const currentRound = (tn: Pick<Full, 'matches' | 'rounds'>): Round | null => {
  const open = tn.matches.filter(m => isReal(m) && !isDecided(m)).map(m => m.round);
  return open.length ? tn.rounds.find(r => r.n === Math.min(...open)) ?? null : null;
};

/** Where a tournament stands, as the line under its name. */
export function standsLine(ctx: Ctx, tn: Full): Value {
  const { t, th } = ctx;
  if (tn.status === 'signups' && tn.close) return th('{b} until {when}', { b: html`<b>${t('Sign-ups open')}</b>`, when: whenText(ctx, tn.close) });
  if (tn.status === 'playing') {
    const round = currentRound(tn);
    const { done, total } = progress(tn);
    return html`<b>${round ? t('Round {n} of {of}', { n: round.n, of: tn.rounds.length }) : t('Being played')}</b> · ${t('{done} of {total} matches played', { done, total })}`;
  }
  return html`<b>${statusText(ctx, tn.status)}</b>`;
}

/** The head every tab of a tournament shares: where it is in the site, its name, where it stands, its tabs. */
export function tournamentHead(ctx: Ctx, players: Players, tn: Full, active: Tab): Safe {
  const { t, th, fmt } = ctx;
  const base = `/tournament/${tn.id}`;
  const shown = tn.rounds.filter(r => r.maps === 'pool' && r.shown).length;
  const pools = tn.rounds.filter(r => r.maps === 'pool').length;
  const { individual, entered, capacity } = signupsOf(tn);
  const signups = tn.status === 'signups';
  return html`<header class="page-head tn-head">
      <span class="eyebrow"><a href="/tournaments">${t('Tournaments')}</a> · ${sizeText(tn.size)} · ${bracketText(ctx, tn.bracket)} ${experimentalTag(ctx)}</span>
      <h1>${tn.name}</h1>
      <p class="tn-facts"><span>${standsLine(ctx, tn)}</span><span>${th('Organised by {player}', { player: member(ctx, players, tn.creator) })}</span></p>
    </header>
    ${tabs([
      { href: base, label: t('Overview'), active: active === 'overview' },
      { href: `${base}/bracket`, label: t('Bracket'), active: active === 'bracket' },
      { href: `${base}/pools`, label: t('Map pools'), active: active === 'pools', ...(pools ? { count: t('{n} of {of}', { n: shown, of: pools }) } : {}) },
      { href: `${base}/teams`, label: tn.size === 1 || (individual && signups) ? t('Players') : t('Teams'), active: active === 'teams',
        count: signups ? t('{n} of {of}', { n: entered, of: capacity }) : entered ? fmt.num(entered) : undefined },
    ], t('This tournament'))}`;
}

/** A tournament in a line for the list: "2v2 · Double elimination · 8 teams". */
export const formatLine = (ctx: Ctx, tn: Pick<Brief, 'size' | 'bracket' | 'places'>): string =>
  `${sizeText(tn.size)} · ${bracketText(ctx, tn.bracket)} · ${placesText(ctx, tn.size, tn.places)}`;
