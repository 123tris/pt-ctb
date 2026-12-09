// A community challenge's pieces, shared by the Community tab of Challenges (views/community.ts), a challenge's own
// page (views/challenge.ts) and the creator's form (views/challenge-new.ts): the shapes the endpoints answer with
// (challenges/api.js), a prize and a place in words, the points per grade, where a challenge stands, and the post a
// creator copies to Discord. The rules and the scoring themselves are challenges/score.js, which the endpoints run too.

import { html, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { M } from '../kernel/model.ts';
import { GRADES } from '../../../challenges/score.js';
import { bananas } from './bananas.ts';
import { gradeBadge } from './scores.ts';
import { timeLeft } from './hill.ts';
import type { MapMeta } from './maps.ts';

export type GradeKey = 'D' | 'C' | 'B' | 'A' | 'S' | 'SS';
export type Points = Record<GradeKey, number>;
export const GRADE_KEYS = GRADES as readonly GradeKey[];

export type Prize = { kind: 'bananas'; amount: number } | { kind: 'text'; text: string };
export type Status = 'pending' | 'open' | 'done' | 'ended' | 'refused' | 'cancelled';

export interface Winner {
  place: number;
  id: number;
  /** When their points reached the target, unix seconds. */
  at: number;
  points: number;
}

/** Where a player stands (challenges/score.js standings()). */
export interface Standing {
  id: number;
  points: number;
  /** Maps with a play that counts. */
  played: number;
  /** When they reached the target, or null. */
  at: number | null;
  last: number;
  /** Their grade on each map, in the maps' order. */
  grades: (GradeKey | null)[];
}

/** A challenge in the list (GET /api/challenges). */
export interface Brief {
  id: number;
  creator: number;
  title: string;
  /** How many maps. */
  maps: number;
  target: number;
  fresh: boolean;
  days: number;
  prizes: Prize[];
  /** The bananas of the prizes, which the creator puts up, and what posting it cost them. */
  stake: number;
  fee: number;
  /** Bananas for everyone who reaches the target after the prizes by place are gone; 0 for none. */
  rest: number;
  /** One of the site's own (challenges/house.js): the house pays its prizes. */
  house: boolean;
  status: Status;
  /** The bot's reason, for one it refused. */
  reason: string | null;
  created: number;
  opened: number | null;
  ends: number | null;
  closed: number | null;
  winners: Winner[];
  /** When the data the standings are from was made; 0 before they were first worked out. */
  stamp: number;
  /** Players with a play that counts, who leads and with how many points. */
  players: number;
  lead: number | null;
  lead_points: number | null;
}

/** [artist, title, version, set, stars, mapper], as the endpoints send a map's details. */
export type MapInfo = readonly [string | null, string | null, string | null, number | null, number | null, string | null];

/** A challenge with everything its page shows (GET /api/challenges/:id). One taken down has no text: `title` is null. */
export interface Full extends Omit<Brief, 'maps' | 'title'> {
  title: string | null;
  maps: [number, number | null][];
  mapInfo: Record<string, MapInfo>;
  note: string | null;
  points: Points;
  standings: Standing[];
  /** Every map has been read. */
  complete: boolean;
}

/** A map's details as the site's map helpers read them (ui/maps.ts), from the endpoints' short form. */
export function metaOf(info: MapInfo | null | undefined): MapMeta {
  if (!info) return null;
  const meta: unknown[] = [];
  meta[M.ARTIST] = info[0]; meta[M.TITLE] = info[1]; meta[M.VERSION] = info[2]; meta[M.SET] = info[3]; meta[M.STARS] = info[4]; meta[M.CREATOR] = info[5];
  return meta;
}

/** A prize in words: "500 🍌", or what the creator wrote. */
export const prizeText = (ctx: Ctx, prize: Prize): string => (prize.kind === 'bananas' ? bananas(ctx, prize.amount) : prize.text);

/** "1st place", "2.º lugar". */
export const placeText = (ctx: Ctx, place: number): string => ctx.t('{place} place', { place: ctx.fmt.ordinal(place) });

/** The prize for a place: the one listed for it, or the one for everyone after the listed places; null for none. */
export const prizeFor = (c: Pick<Brief, 'prizes' | 'rest'>, place: number): Prize | null =>
  c.prizes[place - 1] ?? (c.rest > 0 ? { kind: 'bananas', amount: c.rest } : null);

/** The prizes as tags, first place first, each with its place when there's more than one, then the one for everyone else. */
export const prizeTags = (ctx: Ctx, prizes: readonly Prize[], rest = 0): Safe | '' => (prizes.length
  ? html`<span class="prizes">${prizes.map((p, i) => html`<span class="prize">${prizes.length > 1 || rest > 0 ? html`<span class="prize-place">${ctx.fmt.ordinal(i + 1)}</span> ` : ''}${prizeText(ctx, p)}</span>`)}${rest > 0
    ? html`<span class="prize"><span class="prize-place">${ctx.t('everyone else')}</span> ${bananas(ctx, rest)}</span>` : ''}</span>`
  : '');

/** The grade badge for a challenge's grade key (SS is osu!'s X). */
export const gradeOf = (key: GradeKey): Safe => gradeBadge(key === 'SS' ? 'X' : key);

/** The points each grade gives, best grade first, leaving out the grades that give none: "SS 3  S 3  A 3  B 2  C 1". */
export const pointsLine = (ctx: Ctx, points: Points): Safe => html`<span class="grade-points">${[...GRADE_KEYS].reverse().filter(g => points[g] > 0)
  .map(g => html`<span>${gradeOf(g)} ${ctx.fmt.num(points[g])}</span>`)}</span>`;

/** The same as plain text, grades with the same points together: "C 1 · B 2 · A, S and SS 3". */
export function pointsText(points: Points): string {
  const groups = new Map<number, GradeKey[]>();
  for (const g of GRADE_KEYS) if (points[g] > 0) groups.set(points[g], [...(groups.get(points[g]) ?? []), g]);
  return [...groups].map(([p, grades]) => `${grades.join('/')} ${p}`).join(' · ');
}

/** Where a challenge stands, in a few words: "12d left", "waiting for the bot", "finished". */
export function statusText(ctx: Ctx, c: Pick<Brief, 'status' | 'ends'>): string {
  const { t } = ctx;
  switch (c.status) {
    case 'pending': return t('waiting for the bot');
    case 'open': return c.ends !== null && c.ends > ctx.now() ? timeLeft(ctx, c.ends) : t('time’s up');
    case 'done': return t('finished');
    case 'ended': return t('ended');
    case 'refused': return t('refused');
    case 'cancelled': return t('cancelled');
  }
}

/** "first to {n} points", the line every challenge has. */
export const targetText = (ctx: Ctx, target: number): string => ctx.tn(target, 'first to {n} point', 'first to {n} points');


/**
 * The challenge as a post for Discord, the way these used to be written by hand: the prizes, the points per grade, the
 * link, then the maps. Plain text in the visitor's language; `origin` is the site's address.
 */
export function discordText(ctx: Ctx, c: Full, origin: string): string {
  const { t } = ctx;
  const prizes = c.prizes.map((p, i) => (i === 0
    ? ctx.tn(c.target, 'The first to reach {n} point wins {prize}.', 'The first to reach {n} points wins {prize}.', { prize: prizeText(ctx, p) })
    : t('{place} to reach it wins {prize}.', { place: ctx.fmt.ordinal(i + 1), prize: prizeText(ctx, p) })));
  const grades = [...GRADE_KEYS].filter(g => c.points[g] > 0);
  const lines: string[] = [
    `**${c.title ?? ''}**`,
    ...prizes,
    ...(c.rest > 0 ? [t('Everyone else who reaches it wins {prize}.', { prize: bananas(ctx, c.rest) })] : []),
    '',
    t('You get points for your grade on each of the maps below:'),
    ...grades.map(g => `* ${g}: ${ctx.tn(c.points[g], '{n} point', '{n} points')}`),
    c.fresh ? t('Only plays set from now on count.') : t('Plays you already have count too.'),
    ...(c.ends ? [t('It runs until {date}.', { date: ctx.fmt.date(c.ends) })] : []),
    '',
    t('Standings: {link}', { link: `${origin}/challenge/${c.id}` }),
    '',
    ...c.maps.map(([id, set]) => (set ? `https://osu.ppy.sh/beatmapsets/${set}#fruits/${id}` : `https://osu.ppy.sh/beatmaps/${id}?mode=fruits`)),
  ];
  return lines.join('\n');
}
