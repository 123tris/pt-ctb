// The ranking history's data (/history): Portugal's osu!catch top 10, day by day, from
// assets/ranking-history/timeline.json. tools/import-history.mjs checks a new file and copies it in
// (tools/lib/ranking-history.mjs has its shape in full). This is what the page reads from it: the ranking a day shows,
// the names people had then, the days the order changed, who was #1 and since when, how long each player was in it, and
// the chart's lines. Pure, and over day numbers (days since 1970), so the browser and the tests share it.

/** c: confirmed that day. h: confirmed up to 14 days before. e: estimated. u: nobody knows who it was. */
export type Status = 'c' | 'h' | 'e' | 'u';

/** pp known only as at least and at most this much, either end open. */
export type Range = readonly [low: number | null, high: number | null];

/** One position: the player's osu! id (0: unknown), their pp, the day it was read when that's another one, the source. */
export type Row = readonly [id: number, pp: number | Range, status: Status, read: string | 0 | null, source: number];

/** The ten positions, best first, from the first day to the last. */
export type Frame = readonly [first: string, last: string, rows: readonly Row[]];

export interface RankingHistory {
  generated: string;
  start: string;
  last: string;
  /** The player picked out by default. */
  follow: number;
  /** The days osu! recalculated everyone's pp. */
  recalc: readonly string[];
  /** The sources whose pp was worked out, not read. */
  approx: readonly number[];
  players: Readonly<Record<string, { name: string; names: readonly (readonly [from: string, name: string])[] }>>;
  frames: readonly Frame[];
  /** The first day that's from the site itself, not from the file (joinDays); none without any. */
  siteFrom?: string;
  /**
   * Plays a month ("YYYY-MM"), by osu! id, as their osu! profile counts them (all modes together), up to `playsTo`. A
   * month that isn't there had none; a player who isn't there has no counts (their profile is gone). Neither is in a
   * file made before the counts were.
   */
  plays?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  playsTo?: string;
}

/**
 * The sources in `approx` the page has its own words for (views/history.ts howKnown): 8 the player's world rank, 9
 * the days their top scores were set, 10 steady growth from one reading to the next, 11 their plays, each with the pp
 * formula of its day, 12 the same before March 2014, whose formula osu! never published, and 14 what they wrote on
 * their own profile. Any other one just reads "Estimated", and tools/import-history.mjs says so.
 */
export const EXPLAINED_SOURCES: readonly number[] = [8, 9, 10, 11, 12, 14];

const DAY = 864e5;
export const dayOf = (date: string): number => Date.parse(`${date}T00:00:00Z`) / DAY;
export const dateOf = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);

// ---- The site's own days ------------------------------------------------------------------------------------------

/**
 * The days the export adds, one a day (ranking-days.json, tools/lib/ranking-days.mjs): c is osu!'s ranking as last read
 * that day, e the players in order of the pp they had then, for a day without a complete reading. An id of 0 is someone
 * the site doesn't show.
 */
export interface SiteDays {
  days: readonly (readonly [date: string, status: 'c' | 'e', rows: readonly (readonly [id: number, pp: number])[]])[];
  names: Readonly<Record<string, readonly (readonly [from: string, name: string])[]>>;
}

/** osu!'s own ranking, in the file's source numbers. */
const LIVE = 7;
/** How many days a confirmed position holds (status h), as in the file. */
const HOLDS = 14;

/**
 * A ranking from `from`, as it's known on a later day without one: what was confirmed is held for two weeks. Null once
 * nothing in it is, and the page then says which day's it shows.
 */
function heldRows(rows: readonly Row[], from: number, day: number): Row[] | null {
  let held = false;
  const out = rows.map((row): Row => {
    const [id, pp, status, read, source] = row;
    if (status !== 'c' && status !== 'h') return row;
    const on = status === 'h' && read ? read : dateOf(from);
    if (day - dayOf(on) > HOLDS) return [id, pp, 'e', on, source];
    held = true;
    return [id, pp, 'h', on, source];
  });
  return held ? out : null;
}

/**
 * The history with the site's own days after its last one. The days the file has come from the file, whatever the site
 * has for them, so a newer file takes over the days it adds.
 */
export function joinDays(history: RankingHistory, site: SiteDays | null): RankingHistory {
  const days = (site?.days ?? []).filter(([date]) => date > history.last);
  if (!days.length) return history;

  const frames = [...history.frames];
  for (const [date, status, rows] of days) {
    const [, to, before] = frames[frames.length - 1];
    for (let day = dayOf(to) + 1; day < dayOf(date); day++) {
      const held = heldRows(before, dayOf(to), day);
      if (!held) break;
      frames.push([dateOf(day), dateOf(day), held]);
    }
    frames.push([date, date, rows.map(([id, pp]): Row => (id ? [id, pp, status, status === 'c' ? 0 : date, LIVE] : [0, pp, 'u', 0, LIVE]))]);
  }

  const players: Record<string, RankingHistory['players'][string]> = { ...history.players };
  for (const id of new Set(days.flatMap(([, , rows]) => rows.map(([player]) => player)))) {
    if (!id) continue;
    const named = site!.names[id] ?? [];
    const had = players[id];
    const names = [...(had?.names ?? [])];
    for (const [from, name] of named) {
      const last = names[names.length - 1];
      if (!last || (from > last[0] && name !== last[1])) names.push([from, name]);
    }
    // The file's "now" is as old as the file: the latest name is the site's.
    players[id] = { name: named[named.length - 1]?.[1] ?? had?.name ?? String(id), names };
  }
  return { ...history, last: days[days.length - 1][0], siteFrom: days[0][0], players, frames };
}

/** The history with its frames' days as numbers, which everything below works with. */
export interface Timeline {
  history: RankingHistory;
  first: number;
  last: number;
  /** Each frame's first and last day. */
  from: readonly number[];
  to: readonly number[];
}

export const timeline = (history: RankingHistory): Timeline => ({
  history,
  first: dayOf(history.start),
  last: dayOf(history.last),
  from: history.frames.map(f => dayOf(f[0])),
  to: history.frames.map(f => dayOf(f[1])),
});

/** A day kept within the history. */
export const within = (tl: Timeline, day: number): number => Math.min(tl.last, Math.max(tl.first, day));

/** What the page shows for a day: the ranking, the day it's really from, and how long before that is. */
export interface Ranking {
  frame: number;
  rows: readonly Row[];
  day: number;
  /** 0 on a day with readings; on one without, the days back to the ranking shown. */
  ago: number;
}

/** The ranking on `day`, or the latest one before it when that day has none. */
export function rankingOn(tl: Timeline, day: number): Ranking {
  let low = 0, high = tl.from.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (tl.from[middle] <= day) low = middle;
    else high = middle - 1;
  }
  const shown = Math.max(tl.from[low], Math.min(day, tl.to[low]));
  return { frame: low, rows: tl.history.frames[low][2], day: shown, ago: Math.max(0, day - shown) };
}

/**
 * A player's name on `day`: the one on the latest archived page by then. Before the first of those pages, the earliest
 * name there is, which is nearer than today's.
 */
export function nameOn(tl: Timeline, id: number, day: number): string {
  const { name, names } = tl.history.players[id];
  const date = dateOf(day);
  let then = names[0]?.[1] ?? name;
  for (const [from, n] of names) { if (from > date) break; then = n; }
  return then;
}

export const isRange = (pp: number | Range): pp is Range => typeof pp !== 'number';
/** Whether the position is known, not worked out: read that day or in the two weeks before. */
export const isConfirmed = ([id, , status]: Row): boolean => id > 0 && (status === 'c' || status === 'h');
export const isApprox = (tl: Timeline, [, , , , source]: Row): boolean => tl.history.approx.includes(source);

const orderOf = (tl: Timeline, frame: number) => tl.history.frames[frame][2].map(r => r[0]).join();

/**
 * Where "Previous change" (-1) and "Next change" (1) go from `day`: the first day of the nearest ranking with other
 * players or another order. Past the last change, the last day; before the first, the first ranking's.
 */
export function changeFrom(tl: Timeline, day: number, step: -1 | 1): number {
  let k = rankingOn(tl, day).frame;
  const now = orderOf(tl, k);
  do k += step; while (k >= 0 && k < tl.from.length && orderOf(tl, k) === now);
  if (k < 0) return tl.from[0];
  if (k >= tl.from.length) return tl.last;
  if (step < 0) for (const there = orderOf(tl, k); k > 0 && orderOf(tl, k - 1) === there;) k--;
  return tl.from[k];
}

/** A turn at #1: the first day its player is there, and their pp then. */
export interface Leader {
  day: number;
  id: number;
  pp: number | Range;
  /** Whether that pp is an approximate one (a range says so itself). */
  about: boolean;
  /** Whether it starts with a ranking that was worked out, not read. */
  estimated: boolean;
}

/** Everyone who has been #1, in order, as the rankings have it: confirmed or estimated. */
export function leaders(tl: Timeline): Leader[] {
  const out: Leader[] = [];
  tl.history.frames.forEach(([, , [row]], k) => {
    const [id, pp] = row, estimated = !isConfirmed(row);
    if (id && out[out.length - 1]?.id !== id) out.push({ day: tl.from[k], id, pp, about: !isRange(pp) && (estimated || isApprox(tl, row)), estimated });
  });
  return out;
}

/** A player's time in the top 10. */
export interface Stay {
  /** Every day a ranking with them in it shows, confirmed or estimated, up to the next ranking; and those at #1. */
  days: number;
  daysFirst: number;
  /** The confirmed ones of those days. */
  confirmed: number;
  confirmedFirst: number;
  /** Their best position and highest pp, as read (status c), each with the first day it was; 0 when nothing was read. */
  best: number;
  bestOn: number;
  top: number;
  topOn: number;
  /** Whether that highest pp is an approximate one. */
  topAbout: boolean;
}

export function stays(tl: Timeline): Map<number, Stay> {
  const out = new Map<number, Stay>();
  tl.history.frames.forEach(([, , rows], k) => rows.forEach((row, i) => {
    const [id, pp, status] = row;
    if (!id) return;
    let stay = out.get(id);
    if (!stay) out.set(id, stay = { days: 0, daysFirst: 0, confirmed: 0, confirmedFirst: 0, best: 0, bestOn: 0, top: 0, topOn: 0, topAbout: false });
    // Days without a reading show the ranking before them (rankingOn), so they count as its; the last has none after it.
    const days = (tl.from[k + 1] ?? tl.to[k] + 1) - tl.from[k];
    stay.days += days;
    if (i === 0) stay.daysFirst += days;
    if (!isConfirmed(row)) return;
    const read = tl.to[k] - tl.from[k] + 1;
    stay.confirmed += read;
    if (i === 0) stay.confirmedFirst += read;
    if (status !== 'c' || isRange(pp)) return;
    if (!stay.best || i + 1 < stay.best) [stay.best, stay.bestOn] = [i + 1, tl.from[k]];
    if (pp > stay.top) [stay.top, stay.topOn, stay.topAbout] = [pp, tl.from[k], isApprox(tl, row)];
  }));
  return out;
}

// ---- Who was playing ----------------------------------------------------------------------------------------------

/** With fewer plays than this in a month, a player is inactive that month. */
export const ACTIVE_PLAYS = 100;

/** How much a player played in a month. */
export interface Activity {
  /** "YYYY-MM". */
  month: string;
  plays: number;
  inactive: boolean;
  /** Whether the month was still going when it was counted: it then needs only its share of ACTIVE_PLAYS so far. */
  sofar: boolean;
}

/** The last day of a "YYYY-MM" month, in days since 1970. */
const monthEnd = (month: string): number => Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1) / DAY - 1;

/** How much `id` played in `day`'s month; null where that isn't known: no counts for them, or none yet for the month. */
export function activityOn(tl: Timeline, id: number, day: number): Activity | null {
  const { plays, playsTo } = tl.history;
  const counts = plays?.[id];
  if (!counts || !playsTo) return null;
  const month = dateOf(day).slice(0, 7), last = playsTo.slice(0, 7);
  if (month > last) return null;
  const share = month === last ? Number(playsTo.slice(8, 10)) / Number(dateOf(monthEnd(month)).slice(8, 10)) : 1;
  const n = counts[month] ?? 0;
  return { month, plays: n, inactive: n < ACTIVE_PLAYS * share, sofar: share < 1 };
}

const spansOf = new WeakMap<Timeline, Map<number, (readonly [from: number, to: number])[]>>();

/**
 * The days `id` was in the top 10 while inactive, as runs of days from one to another. A ranking counts until the next
 * one, as on the slider, but not over a time without readings the chart's lines break over (GAP).
 */
export function inactiveSpans(tl: Timeline, id: number): readonly (readonly [from: number, to: number])[] {
  let all = spansOf.get(tl);
  if (!all) spansOf.set(tl, all = new Map());
  let out = all.get(id);
  if (out) return out;
  const spans: [number, number][] = [];
  if (tl.history.plays?.[id]) tl.history.frames.forEach(([, , rows], k) => {
    if (!rows.some(([player]) => player === id)) return;
    const next = tl.from[k + 1];
    const end = next !== undefined && next - tl.to[k] <= GAP ? next - 1 : tl.to[k];
    for (let day = tl.from[k]; day <= end;) {
      const to = Math.min(end, monthEnd(dateOf(day).slice(0, 7)));
      if (activityOn(tl, id, day)?.inactive) {
        const before = spans[spans.length - 1];
        if (before && before[1] === day - 1) before[1] = to;
        else spans.push([day, to]);
      }
      day = to + 1;
    }
  });
  all.set(id, out = spans);
  return out;
}

// ---- Playing it ---------------------------------------------------------------------------------------------------

/** Days a second while the history plays, and while the next ranking is a long way off (more than GAP days). */
const PACE = 75;
const PACE_GAP = 900;

/** Where playing has got to, `seconds` after `at` (both in days, not whole ones): the last day at most. */
export function playFrom(tl: Timeline, at: number, seconds: number): number {
  const next = tl.from[rankingOn(tl, Math.floor(at)).frame + 1] ?? tl.last;
  if (next - at <= GAP) return Math.min(tl.last, at + seconds * PACE);
  return Math.min(next, at + seconds * PACE_GAP);
}

// ---- The chart's lines --------------------------------------------------------------------------------------------

export type Kind = 'pp' | 'position';

/** A piece of a player's line, through [day, value] points: solid where it was read, dashed where it's estimated. */
export interface Stretch {
  estimated: boolean;
  points: (readonly [day: number, value: number])[];
}

export interface Line {
  stretches: Stretch[];
  /** The readings too short a time to show as a line. */
  dots: { day: number; value: number; estimated: boolean }[];
  /** Where only a range is known, the edges of a band around the line: from the value before it to the one after. */
  bands: (readonly [day: number, low: number, high: number])[][];
}

/** A line breaks over more days than this without a reading. */
export const GAP = 45;
/** Fewer days than this are a dot: a line that short can't be seen on a chart of this many years. */
const SHORT = 20;

/** A player's row in a frame, as the chart draws it: one value from a day to another. */
interface Point {
  from: number;
  to: number;
  value: number;
  estimated: boolean;
  /** The range around the value, where that's all that's known; the value itself at both ends elsewhere. */
  low: number;
  high: number;
}

/**
 * What a row is on the chart: its position, or its pp, which is the middle of its range when only that is known. Null
 * for a pp that's another day's and for a range with an open end: the line joins the values around them instead.
 */
export function chartValue(row: Row, place: number, kind: Kind): number | null {
  const [id, pp, status, read] = row;
  if (!id) return null;
  if (kind === 'position') return place;
  if (status === 'e' && read) return null;
  if (!isRange(pp)) return pp;
  return pp[0] === null || pp[1] === null ? null : (pp[0] + pp[1]) / 2;
}

/**
 * Every player's line. A line runs while its player stays in the top 10; it breaks where they were out of it and over a
 * long time without readings.
 */
export function linesOf(tl: Timeline, kind: Kind): Map<number, Line> {
  const runs = new Map<number, Point[][]>();
  const lastFrame = new Map<number, number>();
  const broken = new Set<number>();
  tl.history.frames.forEach(([, , rows], k) => rows.forEach((row, i) => {
    const [id, pp, status] = row;
    if (!id) return;
    if (lastFrame.get(id) !== k - 1) broken.add(id);
    lastFrame.set(id, k);
    const value = chartValue(row, i + 1, kind);
    if (value === null) return;
    const estimated = status === 'e';
    // An estimated pp is that of its first day; the line moves on to the next from there.
    const point = { from: tl.from[k], to: kind === 'pp' && estimated ? tl.from[k] : tl.to[k], value, estimated, low: value, high: value };
    if (kind === 'pp' && isRange(pp)) [point.low, point.high] = [pp[0]!, pp[1]!];
    let mine = runs.get(id);
    if (!mine) runs.set(id, mine = []);
    const run = mine[mine.length - 1];
    if (!run || broken.has(id) || point.from - run[run.length - 1].to > GAP) mine.push([point]);
    else run.push(point);
    broken.delete(id);
  }));
  return new Map(Array.from(runs, ([id, mine]) => [id, lineThrough(mine, kind)]));
}

function lineThrough(runs: readonly Point[][], kind: Kind): Line {
  const line: Line = { stretches: [], dots: [], bands: [] };
  for (const run of runs) {
    const end = run[run.length - 1];
    if (end.to - run[0].from < SHORT) line.dots.push({ day: end.to, value: end.value, estimated: run.every(p => p.estimated) });
    let stretch: Stretch | null = null;
    let band: Line['bands'][number] | null = null;
    const go = (day0: number, value0: number, day1: number, value1: number, estimated: boolean) => {
      if (day0 === day1 && value0 === value1) return;
      if (!stretch || stretch.estimated !== estimated) line.stretches.push(stretch = { estimated, points: [[day0, value0]] });
      stretch.points.push([day1, value1]);
    };
    run.forEach((p, i) => {
      const before = run[i - 1];
      if (p.low < p.high && !band) line.bands.push(band = before ? [[before.to, before.low, before.high]] : []);
      band?.push([p.from, p.low, p.high]);
      if (p.low === p.high) band = null;
      if (before && kind === 'pp') go(before.to, before.value, p.from, p.value, before.estimated || p.estimated);
      // A position holds until the day it changes.
      if (before && kind === 'position') {
        go(before.to, before.value, p.from, before.value, before.estimated);
        go(p.from, before.value, p.from, p.value, p.estimated);
      }
      go(p.from, p.value, p.to, p.value, p.estimated);
    });
  }
  return line;
}
