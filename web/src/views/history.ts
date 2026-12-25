// The ranking history (/history, a tab of Community): who held each of Portugal's ten highest osu!catch positions on a
// day, with the name and the pp they had then, from the site's own file (assets/ranking-history/timeline.json, read by
// ui/ranking-history.ts). A slider over every day moves the ranking; one player is picked out in it, in the figures
// beside it and in the chart. Under those, who was #1 and since when, how long everyone was in the top 10, and where
// the numbers come from. history.mount.ts is the browser half, and history-chart.mount.ts the chart's.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import { chipGroup, col, dataTable, rankPlace, stat } from '../ui/page.ts';
import { communityHead } from '../ui/community-tabs.ts';
import { avatar, avatarUrl, nameClass, rowOf, tipTag } from '../ui/players.ts';
import {
  ACTIVE_PLAYS, activityOn, dateOf, dayOf, isApprox, isConfirmed, isRange, leaders, nameOn, rankingOn, stays, within,
  type Kind, type Row, type Stay, type Timeline,
} from '../ui/ranking-history.ts';

export interface Data {
  tl: Timeline;
  /** The site's players, for profile links and today's names; null when the packs can't be read. */
  core: CorePack | null;
}

export interface State {
  /** The day picked, in days since 1970. */
  day: number;
  /** The osu! id of the player picked out. */
  player: number;
  chart: Kind;
}

/** The address's choices, or the defaults: the last day, the file's own player, and pp. */
export function readState({ tl }: Data, query: Record<string, string | undefined>): State {
  const day = dayOf(query.date ?? '');
  const { players, follow } = tl.history;
  return {
    day: Number.isInteger(day) ? within(tl, day) : tl.last,
    player: Object.hasOwn(players, query.player ?? '') ? Number(query.player) : follow,
    chart: query.chart === 'position' ? 'position' : 'pp',
  };
}

/** The state as the address has it, with the defaults writeQuery() leaves out. */
export const queryOf = ({ tl }: Data, { day, player, chart }: State) => ({
  query: { date: dateOf(day), player, chart },
  defaults: { date: tl.history.last, player: tl.history.follow, chart: 'pp' },
});

export const dateText = (ctx: Ctx, day: number): string => ctx.fmt.date(day * 86400 + 43200);

const stayOf = new WeakMap<Timeline, Map<number, Stay>>();
/** Everyone's time in the top 10, worked out once. */
function staysIn(tl: Timeline): Map<number, Stay> {
  let all = stayOf.get(tl);
  if (!all) stayOf.set(tl, all = stays(tl));
  return all;
}

// ---- Players --------------------------------------------------------------------------------------------------------

/** A player's row on the site, or -1 for someone it doesn't have (who then has no profile to link to). */
const siteRow = (core: CorePack | null, id: number) => (core ? rowOf(core.players, id) : -1);

/** Their name today: the site's, or the file's for someone the site doesn't have. */
export function nameNow({ tl, core }: Data, id: number): string {
  const row = siteRow(core, id);
  return row < 0 ? tl.history.players[id].name : core!.players.name.at(row);
}

/** A player by `name` (theirs then, or now), with their avatar: a link to their profile where the site has one. */
function person(ctx: Ctx, { core }: Data, id: number, name: string): Safe {
  const row = siteRow(core, id);
  return row < 0
    ? html`<span class="player"><img class="avatar avatar-sm" src="${avatarUrl(id)}" alt="" width="22" height="22" loading="lazy" decoding="async" data-hide-broken><span>${name}</span></span>`
    : html`<a class="player" href="/player/${id}">${avatar(ctx, core!.players, row, 'avatar-sm')}<span class="${nameClass(ctx, core!.players, row)}">${name}</span></a>`;
}

// ---- Who was playing ----------------------------------------------------------------------------------------------

/** "4 plays in Mar 2019", or "… so far" for a month that was still going when it was counted; null for an active one. */
function playsText(ctx: Ctx, tl: Timeline, id: number, day: number): string | null {
  const { t, tn, fmt } = ctx;
  const activity = activityOn(tl, id, day);
  if (!activity?.inactive) return null;
  const vars = { plays: tn(activity.plays, '{n} play', '{n} plays'), month: fmt.monthYear(dayOf(`${activity.month}-01`) * 86400) };
  return activity.sofar ? t('{plays} in {month} so far', vars) : t('{plays} in {month}', vars);
}

/** Why someone is inactive on a day, as their tag says it; null for someone who isn't, or isn't known to be. */
export function inactiveWhy(ctx: Ctx, tl: Timeline, id: number, day: number): string | null {
  const plays = playsText(ctx, tl, id, day);
  return plays && `${plays}. ${ctx.t('Under {n} plays a month is inactive (osu! counts all modes together).', { n: ACTIVE_PLAYS })}`;
}

/** The "inactive" tag after a name, in a month they hardly played; nothing otherwise. */
function inactiveTag(ctx: Ctx, tl: Timeline, id: number, day: number): Safe | '' {
  const why = inactiveWhy(ctx, tl, id, day);
  return why ? tipTag(ctx.t('inactive'), why) : '';
}

// ---- The day's ranking ---------------------------------------------------------------------------------------------

/** A pp, or the range it was in. */
function ppText({ t, fmt }: Ctx, pp: Row[1]): string {
  if (!isRange(pp)) return fmt.num(pp);
  const [low, high] = pp;
  if (low === null) return t('under {n}', { n: fmt.num(high) });
  return high === null ? t('over {n}', { n: fmt.num(low) }) : `${fmt.num(low)}–${fmt.num(high)}`;
}

/** Whether a position's pp is a figure that was worked out, which has ≈ before it. */
const isAbout = (tl: Timeline, row: Row): boolean => !isRange(row[1]) && isApprox(tl, row);

/** A pp in figures, after an ≈ when it's approximate (screen readers hear "about"). */
const ppFigure = (ctx: Ctx, pp: Row[1], about: boolean): Safe =>
  html`${about ? html`<span aria-hidden="true">≈ </span><span class="sr-only">${ctx.t('about')} </span>` : ''}${ppText(ctx, pp)}`;

/** A position's pp, as the ranking (its column says "pp") and the picked player's tile (`unit`) have it. */
export const ppOf = (ctx: Ctx, tl: Timeline, row: Row, { unit = false } = {}): Safe =>
  html`<span class="pp">${ppFigure(ctx, row[1], isAbout(tl, row))}${unit ? html`<small>pp</small>` : ''}</span>`;

/** How a position that isn't confirmed is known: worked out from what, or not at all ('' for one that is). */
function howKnown(ctx: Ctx, tl: Timeline, row: Row, firstDay: number): string {
  const { t } = ctx;
  const [id, pp, , read, source] = row;
  if (!id) return t('Not in any source');
  if (isConfirmed(row)) return '';
  const date = dateText(ctx, read ? dayOf(read) : firstDay);
  if (isApprox(tl, row) && !read) {
    // The sources of EXPLAINED_SOURCES (ui/ranking-history.ts); a new one reads "Estimated" until it's added here.
    switch (source) {
      case 8: return t('Estimated from world rank');
      case 9: return t('Estimated from score dates');
      case 10: return t('Estimated between two readings');
      case 11: return t('Estimated from dated plays');
      case 12: return t('Rough estimate');
      case 14: return t('Estimated from their own profile');
      default: return t('Estimated');
    }
  }
  return isRange(pp) ? t('Estimated, read {date}', { date }) : t('Estimated, pp from {date}', { date });
}

/** The ranking's ten rows; as the day moves, history.mount.ts draws the ones that changed again. */
export function rankingRows(ctx: Ctx, data: Data, { day, player }: State): Safe[] {
  const { t } = ctx;
  const { tl } = data;
  const { frame, rows } = rankingOn(tl, day);
  return rows.map((row, i) => {
    const [id] = row;
    const how = howKnown(ctx, tl, row, tl.from[frame]);
    const then = id ? nameOn(tl, id, day) : '';
    const now = id && nameNow(data, id) !== then ? t('now {name}', { name: nameNow(data, id) }) : '';
    // Someone who hardly played that month is greyed out, as inactive players are on the other boards; the reason is
    // the row's title, and said to screen readers after the name.
    const why = id ? inactiveWhy(ctx, tl, id, day) : null;
    const cls = [isConfirmed(row) ? '' : 'rh-est', isRange(row[1]) ? 'rh-range' : '', why ? 'inactive' : '', id && id === player ? 'target' : '', id && id === ctx.me ? 'me' : ''].filter(Boolean).join(' ');
    return html`<tr class="${cls}"${why ? html` title="${why}"` : ''}>
        <td class="rank">${rankPlace(i + 1)}</td>
        <td class="cell-player"><div class="rh-name">${id ? html`${person(ctx, data, id, then)}${why ? html`<span class="sr-only">, ${t('inactive')}: ${why}</span>` : ''}${now ? html`<span class="rh-now">${now}</span>` : ''}`
          : html`<span class="faint">${t('Unknown player')}</span>`}</div><div class="cell-sub">${[now, how].filter(Boolean).join(' · ')}</div></td>
        <td class="num">${ppOf(ctx, tl, row)}</td>
        <td class="col-opt rh-how">${how}</td>
      </tr>`;
  });
}

/** The day as a heading, and under it how much of its ranking is known, or which day's it is when it has none. */
export function dayText(ctx: Ctx, { tl }: Data, day: number): { title: string; status: string } {
  const { t, tn } = ctx;
  const shown = rankingOn(tl, day);
  const confirmed = t('{n} of {total} positions confirmed.', { n: shown.rows.filter(isConfirmed).length, total: shown.rows.length });
  return {
    title: t('Ranking on {date}', { date: dateText(ctx, day) }),
    status: tl.history.siteFrom && day === tl.last && day === Math.floor(ctx.now() / 86400)
      ? `${confirmed} ${t('It’s today’s ranking so far, and can change until midnight UTC.')}`
      : shown.ago
      ? `${t('No reading on this day: the ranking is from {date}, {days} earlier.', { date: dateText(ctx, shown.day), days: tn(shown.ago, '{n} day', '{n} days') })} ${confirmed}`
      : confirmed,
  };
}

/** How far along the slider a day is. */
export const share = (tl: Timeline, day: number): string => `${(((day - tl.first) / (tl.last - tl.first)) * 100).toFixed(2)}%`;

/** The slider over every day, with the years under it (every other one on phones, the latest always). */
function slider(ctx: Ctx, tl: Timeline, day: number): Safe {
  const years: number[] = [];
  for (let year = Number(dateOf(tl.last).slice(0, 4)); dayOf(`${year}-01-01`) >= tl.first; year--) years.push(year);
  return html`<div class="range range-one" style="--hi:${share(tl, day)}">
        <div class="range-track"><div class="range-fill"></div></div>
        <input type="range" id="rh-slider" min="${tl.first}" max="${tl.last}" step="1" value="${day}" aria-label="${ctx.t('Day')}" aria-valuetext="${dateText(ctx, day)}">
      </div>
      <div class="rh-years" aria-hidden="true">${years.map((year, i) => html`<span class="${i % 2 ? 'rh-odd' : ''}" style="--at:${share(tl, dayOf(`${year}-01-01`))}">${year}</span>`)}</div>`;
}

// ---- The picked player ---------------------------------------------------------------------------------------------

/** Where the picked player is on the day: the one figure beside the ranking that moves with it. */
export function dayTile(ctx: Ctx, { tl }: Data, { day, player }: State): Safe {
  const { t } = ctx;
  const { rows } = rankingOn(tl, day);
  const i = rows.findIndex(([id]) => id === player);
  if (i < 0) return stat(t('On this day'), '—', t('not in the top 10'), 'rh-then');
  const sub = html`${inactiveTag(ctx, tl, player, day)}${ppOf(ctx, tl, rows[i], { unit: true })}${isConfirmed(rows[i]) ? '' : html`, ${t('estimated')}`}`;
  return stat(t('On this day'), `#${i + 1}`, sub, isConfirmed(rows[i]) ? 'rh-then' : 'rh-then rh-est');
}

/** The picked player's figures: the day's, then their best, from what was read, and how long they were in it. */
export function playerStats(ctx: Ctx, data: Data, state: State): Safe {
  const { t, fmt } = ctx;
  const stay = staysIn(data.tl).get(state.player);
  return html`${dayTile(ctx, data, state)}
        ${stat(t('Best position'), stay?.best ? `#${stay.best}` : '—', stay?.best ? t('first on {date}', { date: dateText(ctx, stay.bestOn) }) : '')}
        ${stat(t('Highest pp'), stay?.top ? ppFigure(ctx, stay.top, stay.topAbout) : '—', stay?.top ? t('on {date}', { date: dateText(ctx, stay.topOn) }) : '')}
        ${stat(t('Days in the top 10'), fmt.num(stay?.days ?? 0), stay?.daysFirst ? t('{n} at #1', { n: fmt.num(stay.daysFirst) }) : '')}`;
}

/** Everyone in the history by today's name, for the picker. */
function playerOptions(ctx: Ctx, data: Data, player: number): Safe {
  const names = Object.keys(data.tl.history.players).map(id => [Number(id), nameNow(data, Number(id))] as const)
    .sort((a, b) => a[1].localeCompare(b[1], ctx.locale));
  return html`${names.map(([id, name]) => html`<option value="${id}" ${id === player ? raw('selected') : ''}>${name}</option>`)}`;
}

// ---- The chart -----------------------------------------------------------------------------------------------------

/** The chart in words: it's the picked player's, and how to read it without a mouse. */
export function chartLabel(ctx: Ctx, data: Data, { player, chart }: State): string {
  const { t } = ctx;
  const name = nameNow(data, player);
  return `${chart === 'pp' ? t('{name}’s pp while in the top 10, with everyone else’s behind it.', { name }) : t('{name}’s position while in the top 10, with everyone else’s behind it.', { name })
    } ${t('Use the arrow keys to read the values over time.')} ${t('Enter shows that day’s ranking.')}`;
}

export function legend(ctx: Ctx, data: Data, { player, chart }: State): Safe {
  const { t } = ctx;
  return html`<span><i class="rh-key-picked"></i>${nameNow(data, player)}</span>
        <span><i class="rh-key-others"></i>${t('Other players')}</span>
        <span class="legend-dashed"><i></i>${t('Estimated|line')}</span>
        ${chart === 'pp' ? html`<span><i class="rh-key-recalc"></i>${t('osu! recalculated pp')}</span>` : ''}
        ${data.tl.history.plays?.[player] ? html`<span><i class="rh-key-idle"></i>${t('{name} inactive: under {n} plays that month', { name: nameNow(data, player), n: ACTIVE_PLAYS })}</span>` : ''}`;
}

/** What the chart's bubble says about a day: the date, its ten positions, and how many are confirmed. */
export function chartTip(ctx: Ctx, data: Data, day: number, player: number): Safe {
  const { t, tn } = ctx;
  const { tl } = data;
  const { rows, day: from, ago } = rankingOn(tl, day);
  const off = (id: number) => (id && activityOn(tl, id, day)?.inactive ? html` <em class="rh-off">${t('inactive')}</em>` : '');
  return html`<b>${dateText(ctx, day)}</b>${rows.map((row, i) => html`<span><i class="${row[0] === player ? 'rh-key-picked' : 'rh-key-others'}"></i>${i + 1}. ${row[0] ? nameOn(tl, row[0], day) : t('Unknown player')} <b>${isAbout(tl, row) ? '≈ ' : ''}${ppText(ctx, row[1])}</b>${off(row[0])}</span>`)}
    ${ago ? html`<small>${t('Ranking of {date}, {days} earlier', { date: dateText(ctx, from), days: tn(ago, '{n} day', '{n} days') })}</small>` : ''}
    <small>${t('{n} of {total} positions confirmed.', { n: rows.filter(isConfirmed).length, total: rows.length })}</small>`;
}

/** The same for one player, as a sentence for the live region: "15 Oct 2016: 123tris #3, 6,390 pp." */
export function chartSentence(ctx: Ctx, { tl }: Data, day: number, player: number): string {
  const { t } = ctx;
  const { rows } = rankingOn(tl, day);
  const i = rows.findIndex(([id]) => id === player);
  const name = nameOn(tl, player, day);
  if (i < 0) return `${dateText(ctx, day)}: ${t('{name} isn’t in the top 10.', { name })}`;
  const plays = playsText(ctx, tl, player, day);
  return `${dateText(ctx, day)}: ${name} #${i + 1}, ${isAbout(tl, rows[i]) ? `${t('about')} ` : ''}${ppText(ctx, rows[i][1])} pp${plays ? `, ${t('inactive')} (${plays})` : ''}.`;
}

// ---- The tables and the sources ------------------------------------------------------------------------------------

/** A date, after an ≈ when what happened on it is estimated (screen readers hear that instead). */
const markedDate = (ctx: Ctx, day: number, estimated: boolean): Safe =>
  html`${estimated ? html`<span aria-hidden="true">≈ </span><span class="sr-only">${ctx.t('Estimated')} </span>` : ''}<a href="/history?date=${dateOf(day)}" data-day="${day}">${dateText(ctx, day)}</a>`;

/** Who was #1, the latest first. Each date shows that day's ranking. */
function leaderTable(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  return dataTable(t('Who was #1'), html`${col(t('Since'))}${col(t('Player'))}${col(t('pp then'), 'num')}`,
    html`${leaders(data.tl).reverse().map(({ day, id, pp, about, estimated }) => html`<tr>
        <td>${markedDate(ctx, day, estimated)}</td>
        <td class="cell-player"><div class="rh-name">${person(ctx, data, id, nameNow(data, id))}</div></td>
        <td class="num">${ppFigure(ctx, pp, about)}</td>
      </tr>`)}`);
}

/** How many of the longest stays show before "Show all". */
const STAYS_SHOWN = 12;

/** Days, and under them how many are confirmed: just the number on phones, where the text above the table says what it is. */
const daysCell = ({ tn, fmt }: Ctx, days: number, confirmed: number): Safe =>
  html`<td class="num">${fmt.num(days)}${days ? html`<div class="rh-confirmed">${fmt.num(confirmed)}<span class="rh-word"> ${tn(confirmed, 'confirmed|days', 'confirmed')}</span></div>` : ''}</td>`;

function stayTable(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  const all = [...staysIn(data.tl)].sort(([, a], [, b]) => b.days - a.days);
  return html`${dataTable(t('Days in the top 10'), html`${col(t('Player'))}${col(t('Days'), 'num')}${col(t('At #1'), 'num')}${col(t('Highest pp'), 'num col-opt')}`,
    html`${all.map(([id, stay], i) => html`<tr ${i < STAYS_SHOWN ? '' : raw('hidden')}>
        <td class="cell-player"><div class="rh-name">${person(ctx, data, id, nameNow(data, id))}</div></td>
        ${daysCell(ctx, stay.days, stay.confirmed)}
        ${daysCell(ctx, stay.daysFirst, stay.confirmedFirst)}
        <td class="num col-opt">${stay.top ? ppFigure(ctx, stay.top, stay.topAbout) : '—'}</td>
      </tr>`)}`)}
      ${all.length > STAYS_SHOWN ? html`<p class="mt-3"><button class="btn btn-small" type="button" id="rh-all">${t('Show all {n} players', { n: all.length })}</button></p>` : ''}`;
}

const source = (href: string, name: string) => html`<a href="${href}" target="_blank" rel="noopener">${name}</a>`;

/**
 * Where the numbers come from and how far off they can be: the file's own notes (`notes`), in the site's words.
 * tools/import-history.mjs says when those changed, and this needs another look. What's said of a player's dated plays
 * and of the years before March 2014 is only there with a file that has them (sources 11 and 12).
 */
function sources(ctx: Ctx, tl: Timeline): Safe {
  const { t, th } = ctx;
  const has = (number: number) => tl.history.approx.includes(number);
  const part = (title: string, ...text: Value[]) => html`<section class="card"><h3>${title}</h3>${text.map(p => html`<p class="small muted">${p}</p>`)}</section>`;
  const { siteFrom } = tl.history;
  return html`<div class="grid grid-2">
      ${part(t('Readings'), th('Daily readings are from {osudaily}, which only follows players who signed up there. Rankings and profiles saved by the {wayback} and {crawl} fill in the rest, with a few more from {osutrack}, a tournament’s sheet, players’ own videos and the osu! forum. The #1 of 5 February 2015 is from what that player wrote on their own profile.', {
        osudaily: source('https://osudaily.net/', 'osudaily'), wayback: source('https://web.archive.org/', 'Wayback Machine'),
        crawl: source('https://commoncrawl.org/', 'Common Crawl'), osutrack: source('https://ameobea.me/osutrack/', 'osu!track'),
      }), siteFrom
        ? t('Since {date} this site adds each day itself, from osu!’s own ranking: the last time it was read before midnight UTC. A day without a complete reading has the players in order of the pp they had then, as an estimate.', { date: dateText(ctx, dayOf(siteFrom)) })
        : t('The last day is osu!’s own ranking.'))}
      ${part(t('Estimates'), ...(has(11) ? [t('From March 2014 to March 2024, dated plays show how a player’s pp grew: each play counts for what it was worth that day, and the total is matched to the readings before and after. Most are plays this site keeps; some were beaten since, and survive only on archived profiles and map leaderboards. It’s typically 0.1% off between two readings, 1.1% for someone without any, and 1 to 2% in 2014. Where it could be more than 6% off, only a range is shown.')] : []),
        t('World ranks give the pp of more days. A saved profile has its player’s world rank on each of the 90 days before, and 41 lists that other players kept between 2017 and 2022 have the world’s first 1,000 to 5,000 players in their exact order, without pp: that comes from the players just above and below whose pp is known. It’s typically 0.3% off, nine in ten within 2%.'),
        t('Otherwise, the dates of a player’s top scores show when their pp grew (typically 0.1% off, nine in ten within 2%), or only a range where newer scores replaced the old ones. Failing that too, it’s taken to have grown steadily from one reading to the next: typically under 1% off, nine in ten within 5%.'))}
      ${has(12) ? part(t('Before March 2014'), t('osu! never published the pp formula it used until 3 March 2014. Little more was saved from before then than the first two places of June 2012 and the ranking of 19 June 2013; the rest is a rough estimate from the same plays, as a range. In a test on that ranking it was typically 4% off, nine in ten within 15%, and it named eight of the real ten.')) : ''}
      ${part(t('Comparing years'), t('osu! has changed how it counts pp several times, so pp from different years doesn’t compare. A drop everyone has on the same day is a recalculation, not lost skill.'))}
      ${part(t('Names and gaps'), t('Names are the ones on the latest page saved before each day. In autumn 2014 osu! left out anyone who hadn’t played for three months, so they’re missing here too.'))}
    </div>`;
}

// ---- The page ------------------------------------------------------------------------------------------------------

export function render(ctx: Ctx, data: Data, state: State): Safe {
  const { t } = ctx;
  const { tl } = data;
  const { title, status } = dayText(ctx, data, state.day);
  return html`
    ${communityHead(ctx, 'history', { how: html`<p>${t('Portugal’s ten highest-ranked osu!catch players on any day since {date}, with the name and pp they had then.', { date: dateText(ctx, tl.first) })}</p>` })}
    <div id="rh">
      <div class="rh-head"><h2 id="rh-title">${title}</h2><p class="small muted" id="rh-status">${status}</p></div>
      ${slider(ctx, tl, state.day)}
      <div class="toolbar rh-bar">
        <button class="btn" type="button" id="rh-prev" data-track="Previous change">← ${t('Previous change')}</button>
        <button class="btn" type="button" id="rh-next" data-track="Next change">${t('Next change')} →</button>
        <button class="btn rh-play" type="button" id="rh-play" data-track="Play">${t('Play|start')}</button>
        <input class="input" type="date" id="rh-date" min="${dateOf(tl.first)}" max="${dateOf(tl.last)}" value="${dateOf(state.day)}" aria-label="${t('Date')}">
      </div>
      <div class="rh-board">
        <div>
          ${dataTable(t('Ranking on the chosen day'), html`${col('#', 'rank rh-rank')}${col(t('Player'))}${col('pp', 'num rh-pp')}${col(html`<span class="sr-only">${t('How it’s known')}</span>`, 'col-opt rh-how')}`,
            rankingRows(ctx, data, state), 'rh-table')}
          <p class="small muted rh-note">${t('A position is confirmed when it was read that day or in the two weeks before; the others say how they were worked out. ≈ marks an approximate pp.')}${tl.history.plays ? ` ${t('Greyed out: under {n} plays on osu! that month.', { n: ACTIVE_PLAYS })}` : ''}</p>
        </div>
        <div>
          <div class="field"><label for="rh-player">${t('Follow a player')}</label><select class="select" id="rh-player" name="player">${playerOptions(ctx, data, state.player)}</select></div>
          <div class="stats rh-stats" id="rh-stats">${playerStats(ctx, data, state)}</div>
          <p class="small faint rh-note">${t('Best position and highest pp count confirmed readings only.')}</p>
        </div>
      </div>
      <section class="section">
        <div class="section-head"><h2>${t('Over the years')}</h2><div id="rh-kind">${chipGroup(t('Show'), 'chart', [['pp', 'pp'], ['position', t('Position')]], state.chart)}</div></div>
        <div class="chart-wrap rh-plot" id="rh-plot"></div>
        <div class="legend" id="rh-legend">${legend(ctx, data, state)}</div>
        <p class="small faint rh-note">${t('Where only a range is known, a line runs through its middle. It breaks where its player was out of the top 10, or nobody was read for weeks. Pick a day on the chart to see its ranking above.')}</p>
      </section>
      <div class="section grid grid-2 rh-tables">
        <section>
          <h2>${t('Who was #1')}</h2>
          <p class="small muted">${t('Estimated changes are in it too, marked ≈: their date can be off, and between players close in pp they may not have happened.')}</p>
          ${leaderTable(ctx, data)}
        </section>
        <section>
          <h2>${t('Days in the top 10')}</h2>
          <p class="small muted">${t('Estimated days count too, and a ranking counts until the next one. The small number is how many of the days are confirmed: daily readings start in August 2017.')}</p>
          ${stayTable(ctx, data)}
        </section>
      </div>
      <section class="section">
        <h2>${t('Sources and accuracy')}</h2>
        ${sources(ctx, tl)}
      </section>
    </div>
  `;
}
