// Community's events as the page lists them (views/activity.ts): a day at a time, with one entry for one thing that
// happened. The export records what each update found, so one play can be a #1 taken, a new best play and a Dan pass at
// once, and an evening's climb several steps; here those are one entry. Home's short feed is ui/events.ts feedRow().

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { M, S, modString } from '../kernel/model.ts';
import { andList } from './hill.ts';
import { danName, dayOf, describe, quip, tipLink, who, type ActivityEvent } from './events.ts';
import { playArt, catChip, catLabel, modsBadges, type Cat } from './scores.ts';
import { avatar, ppText, rowOf, type Players } from './players.ts';
import { mapText, setCover, type MapMeta } from './maps.ts';

/** A play: a #1 taken (`from` whom), a new best (`best`, in category `cat`), a Dan passed (`dan`), or several of them. */
export interface PlayEntry {
  kind: 'play';
  e: ActivityEvent;
  from?: number;
  best?: number;
  cat?: Cat;
  dan?: number;
  size: number;
}
/** A player's #1s of one day. */
interface RunEntry { kind: 'run'; e: ActivityEvent; list: PlayEntry[]; size: number }
/** A player's day on one leaderboard: everyone they passed, newest step first; `e` is the newest, with their rank now. */
interface ClimbEntry { kind: 'climb'; e: ActivityEvent; passed: number[]; size: number }
/** Anything else, as it is. */
interface LineEntry { kind: 'line'; e: ActivityEvent; size: number }
export type Entry = PlayEntry | RunEntry | ClimbEntry | LineEntry;

/** A day's entries, newest first; `size` is how many events they stand for. */
export interface Day { entries: Entry[]; size: number }

const PLAYS = new Set(['snipe', 'top', 'dan']);
/** The kinds that go beside the plays: the leaderboards' moves, who joined, and tips. */
const ASIDE = new Set(['pass', 'mile', 'join', 'tip']);

/** Events (newest first) as days of entries. */
export function daysOf(events: readonly ActivityEvent[]): Day[] {
  const days = new Map<string, Day>();
  const plays = new Map<string, PlayEntry>(), climbs = new Map<string, ClimbEntry>();
  for (const e of events) {
    const name = dayOf(e);
    let day = days.get(name);
    if (!day) days.set(name, day = { entries: [], size: 0 });
    day.size++;
    if (PLAYS.has(e.k) && e.s) {
      const key = `${name}:${e.u}:${e.s[S.MAP]}:${e.s[S.TIME]}`;
      let play = plays.get(key);
      if (play) play.size++;
      else {
        plays.set(key, play = { kind: 'play', e, size: 1 });
        day.entries.push(play);
      }
      if (e.k === 'snipe') play.from = e.v as number;
      else if (e.k === 'dan') play.dan = e.d;
      // The same play can be a best in two lists (a convert is in Ranked too): the higher of them.
      else if (play.best === undefined || e.i! < play.best) { play.best = e.i; play.cat = e.c; }
      continue;
    }
    if (e.k === 'pass') {
      const key = `${name}:${e.u}:${e.c}`;
      const climb = climbs.get(key);
      if (climb) {
        climb.passed = [...new Set([...climb.passed, ...e.v as number[]])];
        climb.size++;
        continue;
      }
      const first: ClimbEntry = { kind: 'climb', e, passed: [...e.v as number[]], size: 1 };
      climbs.set(key, first);
      day.entries.push(first);
      continue;
    }
    day.entries.push({ kind: 'line', e, size: 1 });
  }
  for (const day of days.values()) day.entries = runs(day.entries);
  return [...days.values()];
}

/** A day's entries with each player's #1s in one, in the place of the newest. */
function runs(entries: readonly Entry[]): Entry[] {
  const open = new Map<number, RunEntry>();
  const out: Entry[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'play' || entry.from === undefined) { out.push(entry); continue; }
    const run = open.get(entry.e.u);
    if (run) { run.list.push(entry); run.size += entry.size; continue; }
    const first: RunEntry = { kind: 'run', e: entry.e, list: [entry], size: entry.size };
    open.set(entry.e.u, first);
    out.push(first);
  }
  return out.map(entry => (entry.kind === 'run' && entry.list.length === 1 ? entry.list[0] : entry));
}

/** What the rows need, and the Discord's lines this list has used, so each is said once. */
interface Shown { players: Players; maps: Record<string, MapMeta>; said: Set<string> }

const face = (ctx: Ctx, players: Players, id: number): Safe | '' => {
  const row = rowOf(players, id);
  return row < 0 ? '' : avatar(ctx, players, row, 'avatar-sm');
};

function words(ctx: Ctx, e: ActivityEvent, said: Set<string>): Safe | '' {
  const line = quip(ctx, e);
  if (!line || said.has(line)) return '';
  said.add(line);
  return html` <span class="quip">${line}</span>`;
}

/** The time it happened, the date in full on hover, and the tip a signed-in player can send for it. */
const at = (ctx: Ctx, e: ActivityEvent, players: Players): Safe =>
  html`<span class="feed-at"><span title="${ctx.fmt.dateTime(e.t)}">${ctx.fmt.time(e.t)}</span>${tipLink(ctx, e, players)}</span>`;

/** Whole sentences, as the verb and the order differ in Portuguese. */
const SNIPED_BEST = /* i18n */ {
  first: '{who} took the #1 from {other}, their new best play in {cat}', nth: '{who} took the #1 from {other}, their new {nth} best play in {cat}',
};

function playSays(ctx: Ctx, { e, from, best, cat, dan }: PlayEntry, players: Players): Value {
  const { th, fmt } = ctx;
  const by = who(ctx, players, e.u);
  if (dan !== undefined) return th('{who} passed the {dan}', { who: by, dan: danName(ctx, dan) });
  const other = from === undefined ? '' : who(ctx, players, from);
  if (best === undefined) return th('{who} took the #1 from {other}', { who: by, other });
  const vars = { who: by, other, cat: catLabel(ctx, cat!), nth: fmt.ordinal(best, { feminine: true }) };
  if (from !== undefined) return th(best === 1 ? SNIPED_BEST.first : SNIPED_BEST.nth, vars);
  return best === 1 ? th('{who} set a new best play in {cat}', vars) : th('{who} set a new {nth} best play in {cat}', vars);
}

/** A row with its map's art: what happened, the map, then the pp and the time. */
function pictureRow(ctx: Ctx, e: ActivityEvent, map: number, says: Value, { play = '', pp = '' }: { play?: Value; pp?: Value }, shown: Shown): Safe {
  const meta = shown.maps[map];
  const { title } = mapText(ctx, map, meta);
  return html`<li class="feed-row">
    ${playArt(ctx, meta)}
    <div class="feed-text"><p>${face(ctx, shown.players, e.u)} ${says}${words(ctx, e, shown.said)}</p>
      <p class="feed-map"><span class="feed-title"><a href="/map/${map}" title="${title}">${meta?.[M.TITLE] ?? title}</a>${meta ? ` [${meta[M.VERSION]}]` : ''}</span>${play}</p></div>
    <span class="feed-pp">${pp}</span>${at(ctx, e, shown.players)}
  </li>`;
}

const playRow = (ctx: Ctx, entry: PlayEntry, shown: Shown): Safe => {
  const s = entry.e.s!;
  return pictureRow(ctx, entry.e, s[S.MAP], playSays(ctx, entry, shown.players), {
    play: html`<span class="feed-play">${entry.e.c ? catChip(ctx, entry.e.c) : ''}${modString(s[S.MODS]) === 'NM' ? '' : modsBadges(s[S.MODS])}<span>${ctx.fmt.acc(s[S.ACC])}</span></span>`,
    pp: s[S.PP] ? ppText(ctx, s[S.PP]) : '',
  }, shown);
};

/** "A", "A and B" or "A, B and 3 more". */
function some(ctx: Ctx, items: readonly Value[]): Value {
  if (items.length < 3) return andList(ctx, items as Safe[]);
  return ctx.th('{names} and {n} more', { names: html`${items[0]}, ${items[1]}`, n: ctx.fmt.num(items.length - 2) });
}

/** A player's #1s of a day in one row that opens to each of them. */
function runRow(ctx: Ctx, run: RunEntry, shown: Shown): Safe {
  const { t, th, fmt } = ctx;
  const { players, maps } = shown;
  const metas = run.list.map(p => maps[p.e.s![S.MAP]]);
  const sets = [...new Set(metas.map(m => m?.[M.SET]))].slice(0, 4);
  const best = Math.max(...run.list.map(p => p.e.s![S.PP] ?? 0));
  const from = [...new Set(run.list.map(p => p.from!))].map(id => who(ctx, players, id));
  const titles = [...new Set(run.list.map((p, i) => String(metas[i]?.[M.TITLE] ?? mapText(ctx, p.e.s![S.MAP], metas[i]).title)))];
  return html`<li class="feed-run"><details><summary class="feed-row">
    <span class="feed-arts n${sets.length}">${sets.map(set => setCover(set, 'card', ''))}</span>
    <div class="feed-text"><p>${face(ctx, players, run.e.u)} ${th('{who} took {n} #1s, from {others}', { who: who(ctx, players, run.e.u), n: html`<b>${fmt.num(run.list.length)}</b>`, others: some(ctx, from) })}${words(ctx, run.e, shown.said)}</p>
      <p class="feed-map"><span class="feed-title">${some(ctx, titles)}</span><span class="feed-all">${t('See all {n}', { n: fmt.num(run.list.length) })}</span></p></div>
    <span class="feed-pp" title="${t('The best of them')}">${best ? ppText(ctx, best) : ''}</span>${at(ctx, run.e, players)}
  </summary><ul class="feed-list">${run.list.map(p => playRow(ctx, p, shown))}</ul></details></li>`;
}

/** A line without a picture: who and what, and on the right the rank they reached, or the time. */
function lineRow(ctx: Ctx, entry: ClimbEntry | LineEntry, shown: Shown): Safe {
  const { th, fmt } = ctx;
  const { e } = entry;
  const { players } = shown;
  if (entry.kind === 'line') {
    const { what, where } = describe(ctx, e, players, shown.maps);
    return html`<li class="feed-line">${face(ctx, players, e.u)}<div class="feed-text"><p>${what}</p>${where ? html`<p class="feed-map">${where}</p>` : ''}</div>${at(ctx, e, players)}</li>`;
  }
  const names = entry.passed.map(id => who(ctx, players, id)), n = names.length;
  const vars = { who: who(ctx, players, e.u), n: fmt.num(n), cat: catLabel(ctx, e.c!), other: names[0], others: some(ctx, names) };
  return html`<li class="feed-line">${face(ctx, players, e.u)}
    <div class="feed-text"><p>${n > 1 ? th('{who} climbed {n} places in {cat}, past {others}', vars) : th('{who} overtook {other} in {cat}', vars)}</p>
      <p class="feed-map">${fmt.pp(e.pp!)} pp · <span title="${fmt.dateTime(e.t)}">${fmt.time(e.t)}</span></p></div>
    <span class="feed-rank">${n > 1 ? `${fmt.rank(e.r! + n)} → ` : ''}<b>${fmt.rank(e.r)}</b></span></li>`;
}

function entryRow(ctx: Ctx, entry: Entry, shown: Shown): Safe {
  if (entry.kind === 'run') return runRow(ctx, entry, shown);
  if (entry.kind === 'play') return playRow(ctx, entry, shown);
  const { e } = entry;
  // A crown or a bounty names its map, so it has its picture too.
  if (entry.kind === 'line' && e.m) return pictureRow(ctx, e, e.m, describe(ctx, e, shown.players, shown.maps).what, { pp: e.k === 'bounty' && e.a ? describe(ctx, e, shown.players, shown.maps).pot : '' }, shown);
  return lineRow(ctx, entry, shown);
}

/** Days under "Today", "Yesterday" or the date. With `apart`, the plays on the left and who moved on the right. */
export function feedDays(ctx: Ctx, days: readonly Day[], players: Players, maps: Record<string, MapMeta>, apart: boolean): Safe {
  const { t, fmt } = ctx;
  const shown: Shown = { players, maps, said: new Set() };
  const now = ctx.now() * 1000;
  const today = new Date(now).toDateString(), yesterday = new Date(now - 86400000).toDateString();
  const list = (entries: readonly Entry[], cls = '') => html`<ul class="feed-list${cls}">${entries.map(entry => entryRow(ctx, entry, shown))}</ul>`;
  return html`${days.map(({ entries }) => {
    const e = entries[0].e, day = dayOf(e);
    const aside = apart ? entries.filter(x => ASIDE.has(x.e.k)) : [];
    const main = apart ? entries.filter(x => !ASIDE.has(x.e.k)) : entries;
    return html`<section class="events-day${apart ? ' apart' : ''}"><h2>${day === today ? t('Today') : day === yesterday ? t('Yesterday') : fmt.day(e.t)}</h2>
      ${main.length ? list(main) : html`<p class="feed-none">${t('No #1s or best plays.')}</p>`}
      ${!apart ? '' : aside.length ? list(aside, ' feed-aside') : html`<p class="feed-none">${t('Nobody moved on the leaderboards.')}</p>`}</section>`;
  })}`;
}
