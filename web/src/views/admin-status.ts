// /admin?tab=status: the owner's status page, from GET /api/admin/status (status/api.js says where each figure comes
// from). What needs an admin comes first, then the free plan's limits for the whole Cloudflare account with 30 days of
// requests and D1 rows, the databases, the bot and the data, the visitors and the usage counts' own caps, the players,
// the Top 10, and the setup. Anyone but an admin gets "Admins only" and no data, as on the other tabs.
//
// Everything here is pure; admin-status.mount.ts switches the chart's figure and refreshes.

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import { rowOf } from '../ui/players.ts';
import { chipGroup, col, dataTable, empty, pageHead } from '../ui/page.ts';
import { barChart } from '../ui/charts.ts';
import { adminTabs } from '../ui/admin-tabs.ts';
import { refusalText } from '../ui/admin.ts';
import { signInButton } from '../ui/bananas.ts';

// ---- The endpoint's answer ----------------------------------------------------------------------------------------------

/** A part the server couldn't read, in its own words. */
export interface Failed { error: string }

export type LimitKey = 'requests' | 'd1Read' | 'd1Written' | 'd1Storage' | 'd1Database' | 'r2Storage' | 'r2ClassA' | 'r2ClassB' | 'builds';
export interface Limit {
  key: LimitKey;
  used: number;
  limit: number;
  /** A day's or a month's count, which starts over at `resets`, or a size, which doesn't. */
  per: 'day' | 'month' | 'size';
  resets: number | null;
  /** The largest database's name. */
  name?: string;
  /** More builds than were read (only so many pages of deployments are). */
  atLeast?: boolean;
}
export interface Day { day: string; requests: number | null; rowsRead: number | null; rowsWritten: number | null }
export interface Build { at: number; env: string | null; branch: string | null; commit: string | null; message: string | null; status: string | null; stage: string | null }
export interface Cloudflare {
  day: string;
  month: string;
  monthStart: number;
  limits: Limit[];
  days: Day[];
  requests: { today: number | null; pages: number | null; scripts: { name: string; kind: string; requests: number; errors: number }[] };
  databases: { id: string; name: string | null; bytes: number | null; rowsRead: number | null; rowsWritten: number | null }[];
  buckets: { name: string; bytes: number | null; objects: number | null; classA: number | null; classB: number | null }[];
  builds: { project: string; month: number; capped: boolean; last: Build | null; production: Build | null } | null;
  /** The parts Cloudflare didn't give, each "what: why". */
  errors: string[];
  /** When the figures were read, if they're the server's from a minute ago. */
  cached?: number;
}
export interface Database { binding: string; bytes?: number | null; tables?: string[]; missing?: true; error?: string }
export interface Bot {
  clock: { last: number; next: number | null } | null;
  pending: { n: number; oldest: number | null; admin: number };
  week: { accepted: number; rejected: number; refusals: { code: string; n: number }[] };
}
export interface Players {
  signins: { total: number; active7: number; active30: number; new7: number; new30: number };
  daily: { day: string; played: number; solved: number };
  requests7: number;
}
export type Phase = 'before' | 'open' | 'closed' | 'revealed';
export interface Top10 {
  year: number;
  phase: Phase;
  opens: number;
  closes: number;
  reveal: number;
  ballots: Record<'year' | 'alltime', { submitted: number; draft: number; void: number }>;
  flagged: number;
  plays: number;
  finalized: string[];
}
export interface Usage {
  today: { day: string; events: number; writes: number; reads: number };
  caps: { events: number; writes: number; reads: number; source: number };
  days: { day: string; events: number; writes: number; reads: number }[];
  visitors: Partial<Record<'prod' | 'dev', { sessions: number; visitors: number; players: number }>>;
  errors: Record<'prod' | 'dev', { today: number; yesterday: number }>;
  kept: { events: number; since: string | null; days: number };
}
export interface DataInfo { url: string; generatedAt: number | null; dump: string | null; files: number; totals: { players?: number; scores?: number; maps?: number } }
export interface Domain { name: string; expires: number | null; registered: number | null; registrar: string | null }
export interface Report {
  at: number;
  site: 'prod' | 'dev' | 'preview';
  admins: { ids: number[]; fromDefault: boolean };
  setup: Record<string, boolean>;
  cloudflare: Cloudflare | Failed | null;
  databases: Database[];
  bot: Bot | Failed | null;
  players: Players | Failed | null;
  top10: Top10 | Failed | null;
  usage: Usage | Failed | null;
  data: DataInfo | Failed;
  domain: Domain | Failed;
  cost: { rowsRead: number };
}

export interface Data {
  /** Signing in works on this address (client/bananas.ts signInHere()). */
  signInHere: boolean;
  /** The endpoint's answer: 200, 401 signed out or run out, 403 not an admin, 503 no sign-in here, 0 offline. */
  status: number;
  /** What the endpoint said went wrong, when it did. */
  error: string;
  report: Report | null;
  /** The players, for the admins' names; null when it couldn't be read. */
  core: CorePack | null;
}

/** The chart's figure. */
export type Metric = 'requests' | 'rowsRead' | 'rowsWritten';

const isFailed = (v: unknown): v is Failed => typeof v === 'object' && v !== null && 'error' in v;
/** A part that was read, or null (not set up, or failed). */
const got = <T>(v: T | Failed | null | undefined): T | null => (v && !isFailed(v) ? v : null);

// ---- Figures ----------------------------------------------------------------------------------------------------------

/** A share of a limit from here on is "getting close", and from BAD_AT "near the limit". */
export const WARN_AT = 0.7;
export const BAD_AT = 0.9;
/** The bot pulls the inbox every 15 minutes; this long without a pull, it's probably down. */
export const BOT_LATE = 45 * 60;
/** A request this old still waiting, with the bot pulling, means it pulls but doesn't answer. */
export const REQUEST_LATE = 45 * 60;
/** publish.ps1 runs every 15 minutes, and scores come in all day: a day with no change is worth a look. */
export const DATA_LATE = 24 * 3600;
/** The domain's registration: a warning this long before it runs out, and a problem from DOMAIN_SOON. */
export const DOMAIN_WARN = 60 * 86400;
export const DOMAIN_SOON = 30 * 86400;

export type Level = 'ok' | 'warn' | 'bad';
export const levelOf = (share: number): Level => (share >= BAD_AT ? 'bad' : share >= WARN_AT ? 'warn' : 'ok');

/** A number of units with one decimal below 10, where it isn't .0: 4.1, 5, 12. */
const units = (ctx: Ctx, value: number) => ctx.fmt.num(value, Math.abs(value) < 10 && Math.round(value * 10) % 10 !== 0 ? 1 : 0);

/** Bytes in decimal units, as Cloudflare gives its limits: 812 KB, 51 MB, 1.2 GB, 5 GB. */
export function bytes(ctx: Ctx, n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  for (const [size, unit] of [[1e12, 'TB'], [1e9, 'GB'], [1e6, 'MB'], [1e3, 'KB']] as const) {
    if (n >= size) return `${units(ctx, n / size)} ${unit}`;
  }
  return `${ctx.fmt.num(n)} B`;
}

/**
 * A count, shortened once it's big: 4,118 and 99,999, then 412K and 4.1M (412 mil and 4,1 M in Portuguese, as pt-PT
 * writes them). Not Intl's compact notation: en-GB's "5m" reads as minutes.
 */
export function count(ctx: Ctx, n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (Math.abs(n) < 100_000) return ctx.fmt.num(n);
  const [size, unit] = Math.abs(n) >= 1e6 ? [1e6, ctx.lang === 'pt' ? '\u00a0M' : 'M'] : [1e3, ctx.lang === 'pt' ? '\u00a0mil' : 'K'];
  return `${units(ctx, n / size)}${unit}`;
}

/** A share as a percentage, with a decimal below 10% where it isn't .0: 0%, 1.9%, 4%, 23%. */
const percent = (ctx: Ctx, share: number) => `${units(ctx, share * 100)}%`;

const SIZES: ReadonlySet<LimitKey> = new Set(['d1Storage', 'd1Database', 'r2Storage']);
const amount = (ctx: Ctx, l: Pick<Limit, 'key'>, n: number) => (SIZES.has(l.key) ? bytes(ctx, n) : count(ctx, n));

/** A month's use run on to the month's end at the pace so far; null for other limits, and in a month's first 3 days. */
export function projected(l: Limit, monthStart: number, now: number): number | null {
  if (l.per !== 'month' || !l.resets) return null;
  const elapsed = now - monthStart;
  return elapsed < 3 * 86400 ? null : (l.used * (l.resets - monthStart)) / elapsed;
}

const LIMIT_NAMES = /* i18n */ {
  requests: 'Functions requests today',
  d1Read: 'D1 rows read today',
  d1Written: 'D1 rows written today',
  d1Storage: 'D1 storage',
  d1Database: 'Largest D1 database',
  r2Storage: 'R2 storage',
  r2ClassA: 'R2 Class A operations this month',
  r2ClassB: 'R2 Class B operations this month',
  builds: 'Pages builds this month',
};

/** What happens past each limit, for the problems at the top. */
const PAST = /* i18n */ {
  requests: 'Past it, Cloudflare stops running the site’s Functions until midnight UTC: page addresses, sign-in and Bananas.',
  d1Read: 'Past it, every database query fails until midnight UTC: Bananas, the Top 10 and the usage counts stop.',
  d1Written: 'Past it, every database query fails until midnight UTC: Bananas, the Top 10 and the usage counts stop.',
  d1Storage: 'Past it, the databases take no more writes.',
  d1Database: 'Past it, that database takes no more writes.',
  r2Storage: 'Past it, R2 bills the extra storage.',
  r2ClassA: 'Past it, R2 bills each extra upload and list.',
  r2ClassB: 'Past it, R2 bills each extra read.',
  builds: 'Past it, pushes don’t build until the month starts over.',
};

/** What each binding and secret is for (status/api.js SETUP). */
const SETUP_TEXT = /* i18n */ {
  ECONOMY: 'Bananas, the Top 10 and account settings (D1)',
  USAGE: 'The usage counts and /stats (D1)',
  REPLAYS: 'Top 10 replay uploads (R2)',
  OSU_CLIENT_ID: 'Sign in with osu!',
  OSU_CLIENT_SECRET: 'Sign in with osu!, and knowing who’s signed in',
  DAILY_SEED: 'The paying daily game’s maps',
  ECONOMY_INBOX_KEY: 'The bot’s key to the inbox',
  STATS_PASSWORD: 'The /stats password',
  ADMIN_OSU_IDS: 'Who the admins are (unset: the default list)',
  CF_ACCOUNT_ID: 'Cloudflare’s figures on this page',
  CF_API_TOKEN: 'Cloudflare’s figures on this page',
};
/** What the release site can't do without; any of these missing there is a problem. */
const NEEDED = ['ECONOMY', 'USAGE', 'REPLAYS', 'OSU_CLIENT_ID', 'OSU_CLIENT_SECRET', 'DAILY_SEED', 'ECONOMY_INBOX_KEY'] as const;

/** A deploy's state in words (Cloudflare's latest_stage.status); a state it doesn't document stays as it came. */
const DEPLOY_STATES: Record<string, string> = /* i18n */ {
  success: 'succeeded',
  active: 'in progress',
  idle: 'waiting',
  failure: 'failed',
  canceled: 'canceled',
  skipped: 'skipped',
};
/** A deploy in a line: dev · e1e0b6e · 1 hour ago, and its state where there's one. */
const deployLine = (ctx: Ctx, b: Build, state = true) => [b.branch, b.commit, ctx.fmt.ago(b.at),
  state && b.status ? (DEPLOY_STATES[b.status] ? ctx.t(DEPLOY_STATES[b.status]) : b.status) : null].filter(Boolean).join(' · ');

/** A UTC day (2026-12-16) as a date in the visitor's language, read at noon so no time zone moves it. */
const dayDate = (ctx: Ctx, day: string) => ctx.fmt.date(Date.parse(`${day}T12:00:00Z`) / 1000);

// ---- What needs an admin ----------------------------------------------------------------------------------------------

export interface Issue {
  level: 'bad' | 'warn';
  text: Value;
}

/** Everything that needs looking at, problems first. */
export function issues(ctx: Ctx, r: Report): Issue[] {
  const { t, tn, fmt } = ctx;
  const now = r.at;
  const out: Issue[] = [];
  const add = (level: Issue['level'], text: Value) => out.push({ level, text });

  const cf = got(r.cloudflare);
  for (const l of cf?.limits ?? []) {
    const share = l.used / l.limit;
    const vars = { name: t(LIMIT_NAMES[l.key]), used: amount(ctx, l, l.used), limit: amount(ctx, l, l.limit), pct: percent(ctx, share) };
    if (share >= 1) add('bad', `${t('{name}: {used}, past the free plan’s {limit}.', vars)} ${t(PAST[l.key])}`);
    else if (share >= BAD_AT) add('bad', `${t('{name}: {used} of the free plan’s {limit} ({pct}).', vars)} ${t(PAST[l.key])}`);
    else if (share >= WARN_AT) add('warn', t('{name}: {used} of the free plan’s {limit} ({pct}).', vars));
    else {
      const run = projected(l, cf!.monthStart, now);
      if (run !== null && run >= l.limit) add('warn', t('{name}: at this pace, about {n} by the month’s end, past the free plan’s {limit}.', { ...vars, n: amount(ctx, l, run) }));
    }
  }
  if (isFailed(r.cloudflare)) add('warn', t('Cloudflare’s figures couldn’t be read: {error}', { error: r.cloudflare.error }));
  for (const error of cf?.errors ?? []) add('warn', t('Cloudflare didn’t give everything. {error}', { error }));
  const release = cf?.builds?.production, last = cf?.builds?.last;
  if (release?.status === 'failure') {
    add('bad', t('ptcatch.com’s last deploy failed: {what}. The site still runs the one before it; the build log is in the Pages project on Cloudflare.', { what: deployLine(ctx, release, false) }));
  }
  if (last?.status === 'failure' && last.at !== release?.at) {
    add('warn', t('The latest deploy failed: {what}. The build log is in the Pages project on Cloudflare.', { what: deployLine(ctx, last, false) }));
  }

  const bot = got(r.bot);
  if (bot && !bot.clock) add('warn', t('The bot hasn’t pulled the inbox yet, so requests from the site wait until it does.'));
  else if (bot?.clock && now - bot.clock.last > BOT_LATE) {
    add('bad', t('The bot last pulled the inbox {ago}. It looks every 15 minutes, so it may be down: requests from the site wait until it’s back.', { ago: fmt.ago(bot.clock.last) }));
  } else if (bot?.pending.oldest && now - bot.pending.oldest > REQUEST_LATE) {
    add('warn', tn(bot.pending.n, '{n} request has waited for the bot since {ago}, though it pulls the inbox.', '{n} requests have waited for the bot since {ago}, though it pulls the inbox.', { ago: fmt.ago(bot.pending.oldest) }));
  }

  const data = got(r.data);
  if (data?.generatedAt && now - data.generatedAt > DATA_LATE) {
    add('warn', t('The data last changed {ago}. publish.ps1 runs every 15 minutes: if scores have come in since, check its scheduled task.', { ago: fmt.ago(data.generatedAt) }));
  }

  const usage = got(r.usage);
  if (usage && (usage.today.events >= usage.caps.events || usage.today.writes >= usage.caps.writes)) {
    add('warn', t('Usage counting has stopped until midnight UTC: today reached its own cap, which keeps it far inside D1’s free plan.'));
  }

  const top = got(r.top10);
  const top10Link = html`<a href="/admin?tab=top10">${t('Open the Top 10 tab')}</a>`;
  if (top?.flagged) add('warn', html`${tn(top.flagged, '{n} flagged Top 10 write-up waits for a mod.', '{n} flagged Top 10 write-ups wait for a mod.')} ${top10Link}`);
  if (top && (top.phase === 'closed' || top.phase === 'revealed') && !top.finalized.length) {
    add('warn', html`${top.phase === 'closed'
      ? t('Top 10 {year}: voting has closed and the results aren’t finalized yet. They’re revealed {when}.', { year: top.year, when: fmt.ago(top.reveal) })
      : t('Top 10 {year}: the reveal has passed and the results aren’t finalized.', { year: top.year })} ${top10Link}`);
  }

  const domain = got(r.domain);
  if (domain?.expires && domain.expires - now < DOMAIN_WARN) {
    add(domain.expires - now < DOMAIN_SOON ? 'bad' : 'warn', t('{domain} runs out {when} ({date}). Renew it, or check that it renews by itself.', { domain: domain.name, when: fmt.ago(domain.expires), date: fmt.date(domain.expires) }));
  }

  if (r.site === 'prod') {
    for (const key of NEEDED) if (!r.setup[key]) add('warn', t('{name} isn’t set on this copy of the site. It’s for: {what}.', { name: key, what: t(SETUP_TEXT[key]) }));
  }

  const unread: [string, unknown][] = [
    [t('The bot and the players'), r.bot], [t('The Top 10'), r.top10], [t('The usage counts'), r.usage], [t('The data'), r.data], [t('The domain'), r.domain],
    ...r.databases.map((d): [string, unknown] => [d.binding, d]),
  ];
  for (const [what, part] of unread) if (isFailed(part)) add('warn', t('{what} couldn’t be read: {error}', { what, error: part.error }));

  return out.sort((a, b) => Number(a.level !== 'bad') - Number(b.level !== 'bad'));
}

const levelWord = (ctx: Ctx, level: Level, share: number): Value => (level === 'bad'
  ? html`<span class="badge badge-red">${share >= 1 ? ctx.t('Over the limit') : ctx.t('Near the limit')}</span>`
  : level === 'warn' ? html`<span class="badge badge-accent">${ctx.t('Getting close')}</span>` : '');

function attention(ctx: Ctx, r: Report): Safe {
  const { t } = ctx;
  const list = issues(ctx, r);
  return html`<section class="section" id="status-issues" aria-labelledby="status-issues-h">
    <h2 id="status-issues-h">${t('Needs attention')}</h2>
    ${list.length ? html`<ul class="status-issues">${list.map(i => html`<li>${i.level === 'bad'
      ? html`<span class="badge badge-red">${t('Problem')}</span>` : html`<span class="badge badge-accent">${t('Check')}</span>`}<span>${i.text}</span></li>`)}</ul>`
      : html`<p class="notice">${t('Nothing needs you right now.')}</p>`}
  </section>`;
}

// ---- Meters -------------------------------------------------------------------------------------------------------------

interface Meter {
  name: string;
  used: number;
  limit: number;
  /** How the figures are written. */
  show: (n: number) => string;
  /** "12 or more": more than were counted. */
  atLeast?: boolean;
  /** Smaller notes after the share: what it's about, when it starts over, where it's headed. */
  notes?: string[];
}

/** One limit as a meter: its name and "used of limit" above, the share and the notes under it. */
function meterRow(ctx: Ctx, m: Meter): Safe {
  const { t } = ctx;
  const share = m.limit > 0 ? m.used / m.limit : 0;
  const level = levelOf(share);
  const used = m.atLeast ? t('{n} or more', { n: m.show(m.used) }) : m.show(m.used);
  return html`<li class="status-limit">
    <div class="status-limit-head"><span>${m.name}</span><span class="status-figure">${t('{used} of {limit}', { used, limit: m.show(m.limit) })}</span></div>
    <div class="goal-bar${level === 'bad' ? ' status-bar-bad' : ''}" role="meter" aria-label="${m.name}" aria-valuemin="0" aria-valuemax="${m.limit}"
      aria-valuenow="${Math.min(m.used, m.limit)}" aria-valuetext="${t('{pct} of the limit', { pct: percent(ctx, share) })}" style="--done:${Math.min(100, share * 100).toFixed(2)}%"><span></span></div>
    <div class="status-limit-foot">${levelWord(ctx, level, share)}<span>${percent(ctx, share)}</span>${(m.notes ?? []).filter(Boolean).map(n => html`<span>${n}</span>`)}</div>
  </li>`;
}

function limitMeter(ctx: Ctx, l: Limit, cf: Cloudflare, now: number): Safe {
  const { t, fmt } = ctx;
  const run = projected(l, cf.monthStart, now);
  return meterRow(ctx, {
    name: t(LIMIT_NAMES[l.key]), used: l.used, limit: l.limit, show: n => amount(ctx, l, n), atLeast: l.atLeast,
    notes: [
      l.key === 'd1Database' && l.name ? l.name : '',
      l.resets ? t('starts over {when}', { when: fmt.ago(l.resets) }) : '',
      run !== null && run > l.used ? t('about {n} by the month’s end at this pace', { n: amount(ctx, l, run) }) : '',
    ],
  });
}

// ---- Sections -----------------------------------------------------------------------------------------------------------

const METRICS: readonly Metric[] = ['requests', 'rowsRead', 'rowsWritten'];

/** 30 days of one figure as bars, with chips for the others Cloudflare gave. */
export function daysChart(ctx: Ctx, cf: Cloudflare, metric: Metric): Safe | '' {
  const { t, fmt } = ctx;
  const have = METRICS.filter(m => cf.days.some(d => d[m] !== null));
  if (!have.length) return '';
  const shown = have.includes(metric) ? metric : have[0];
  const names: Record<Metric, string> = { requests: t('Functions requests'), rowsRead: t('D1 rows read'), rowsWritten: t('D1 rows written') };
  const bars = cf.days.map(d => {
    const date = dayDate(ctx, d.day);
    return { label: date, value: d[shown] ?? 0, title: `${date}: ${fmt.num(d[shown] ?? 0)}` };
  });
  const peak = cf.days.reduce((best, d) => ((d[shown] ?? 0) > (best[shown] ?? 0) ? d : best), cf.days[0]);
  const label = t('{figure} per day, {from} to {to}; most on {day}: {n}', {
    figure: names[shown], from: bars[0].label, to: bars.at(-1)!.label, day: dayDate(ctx, peak.day), n: fmt.num(peak[shown] ?? 0),
  });
  return html`<div class="status-chart" data-days>
    <div class="section-head"><h3 class="card-h">${t('Last 30 days')}</h3>${have.length > 1 ? chipGroup(t('Show'), 'metric', have.map(m => [m, names[m]]), shown) : html`<span class="small muted">${names[shown]}</span>`}</div>
    ${barChart(ctx, bars, { height: 160, every: 7, label })}
  </div>`;
}

function limitsSection(ctx: Ctx, r: Report, metric: Metric): Safe {
  const { t, th } = ctx;
  const cf = r.cloudflare;
  let body: Value;
  if (cf === null) {
    body = html`<p class="notice">${th('Cloudflare’s own figures for the account show here once the Pages project has {account} and {token}: an API token that can read Account Analytics, and D1 and Cloudflare Pages for the databases’ names and the builds. SETUP-HOSTING.md §10 has the steps. Until then, this page shows what the site counts itself.',
      { account: html`<code>CF_ACCOUNT_ID</code>`, token: html`<code>CF_API_TOKEN</code>` })}</p>`;
  } else if (isFailed(cf)) {
    body = html`<p class="notice">${t('Cloudflare’s figures couldn’t be read: {error}', { error: cf.error })}</p>`;
  } else {
    const requests = cf.requests;
    body = html`<p class="small muted">${t('For the whole Cloudflare account, from its analytics, which are close to what counts but not exact. Daily limits start over at midnight UTC, monthly ones on the 1st.')}</p>
      ${cf.limits.length ? html`<ul class="status-limits">${cf.limits.map(l => limitMeter(ctx, l, cf, r.at))}</ul>` : html`<p class="notice">${t('Cloudflare answered, but with none of the figures.')}</p>`}
      ${requests.scripts.length ? html`<p class="small muted">${t('Requests today: {pages} to Pages Functions, {workers} to Workers ({names}).', {
        pages: count(ctx, requests.pages ?? 0), workers: count(ctx, requests.scripts.reduce((sum, s) => sum + s.requests, 0)), names: requests.scripts.map(s => s.name || '?').join(', '),
      })}</p>` : ''}
      ${daysChart(ctx, cf, metric)}`;
  }
  return html`<section class="section card" id="status-limits" aria-labelledby="status-limits-h">
    <h2 class="card-h" id="status-limits-h">${t('Free plan limits')}</h2>${body}</section>`;
}

/** The binding's job, under its name. */
const BINDING_TEXT = /* i18n */ { ECONOMY: 'Bananas, the Top 10, settings', USAGE: 'Usage counts' };
const bindingText = (ctx: Ctx, binding: string) => (Object.hasOwn(BINDING_TEXT, binding) ? ctx.t(BINDING_TEXT[binding as keyof typeof BINDING_TEXT]) : '');
const setupText = (ctx: Ctx, key: string) => (Object.hasOwn(SETUP_TEXT, key) ? ctx.t(SETUP_TEXT[key as keyof typeof SETUP_TEXT]) : '');

function databasesSection(ctx: Ctx, r: Report): Safe {
  const { t, fmt } = ctx;
  const cf = got(r.cloudflare);
  const listed = cf?.databases ?? [];
  const perDb = 500e6;
  const table = listed.length ? dataTable(t('D1 databases'),
    html`${col(t('Database'))}${col(t('Size'), 'num')}${col(t('Of 500 MB'), 'num')}${col(t('Rows read today'), 'num')}${col(t('Rows written today'), 'num')}`,
    listed.map(d => html`<tr><td>${d.name ?? html`<code>${d.id.slice(0, 8)}</code>`}</td><td class="num">${bytes(ctx, d.bytes)}</td>
      <td class="num">${d.bytes === null ? '—' : percent(ctx, d.bytes / perDb)}</td><td class="num">${count(ctx, d.rowsRead)}</td><td class="num">${count(ctx, d.rowsWritten)}</td></tr>`)) : '';
  const bound = r.databases.filter(d => !d.missing);
  return html`<section class="section card status-tables" id="status-databases" aria-labelledby="status-databases-h">
    <h2 class="card-h" id="status-databases-h">${t('Databases')}</h2>
    ${bound.length ? html`<dl class="kv kv-strip">${bound.map(d => html`<div><dt>${d.binding} <span class="faint">${bindingText(ctx, d.binding)}</span></dt>
      <dd>${isFailed(d) ? '—' : bytes(ctx, d.bytes)}</dd>
      ${d.tables ? html`<dd class="small muted">${tableCount(ctx, d.tables.length)}</dd>` : ''}</div>`)}</dl>` : html`<p class="notice">${t('No D1 database is bound to this copy of the site.')}</p>`}
    ${table}
    ${!listed.length && bound.length ? html`<p class="small muted">${t('Each D1 database may hold up to 500 MB on the free plan, and all of them together 5 GB.')}</p>` : ''}
    ${cf?.buckets.length ? dataTable(t('R2 buckets'),
      html`${col(t('Bucket'))}${col(t('Size'), 'num')}${col(t('Files'), 'num')}${col(t('Class A this month'), 'num')}${col(t('Class B this month'), 'num')}`,
      cf.buckets.map(b => html`<tr><td>${b.name || t('All buckets')}</td><td class="num">${bytes(ctx, b.bytes)}</td><td class="num">${b.objects === null ? '—' : fmt.num(b.objects)}</td>
        <td class="num">${count(ctx, b.classA)}</td><td class="num">${count(ctx, b.classB)}</td></tr>`)) : ''}
  </section>`;
}

const tableCount = (ctx: Ctx, n: number) => ctx.tn(n, '{n} table', '{n} tables');

/** A refusal code in words where the admin panel has them (ui/admin.ts), else the code as the bot sent it. */
function refusalWords(ctx: Ctx, code: string): Value {
  if (!code) return ctx.t('without a code');
  const words = refusalText(ctx, code, null);
  return words === refusalText(ctx, null, null) ? html`<code>${code}</code>` : words;
}

function botSection(ctx: Ctx, r: Report): Safe | '' {
  const { t, fmt } = ctx;
  if (r.bot === null) return '';
  const bot = got(r.bot);
  const when = (at: number | null) => (at ? html`<time datetime="${new Date(at * 1000).toISOString()}" title="${fmt.dateTime(at)}">${fmt.ago(at)}</time>` : '—');
  const refusals = bot?.week.refusals ?? [];
  const next = bot?.clock?.next ?? null;
  return html`<section class="section card" id="status-bot" aria-labelledby="status-bot-h">
    <h2 class="card-h" id="status-bot-h">${t('The bot')}</h2>
    ${bot ? html`<dl class="kv kv-strip">
      <div><dt>${t('Last inbox pull')}</dt><dd>${when(bot.clock?.last ?? null)}</dd></div>
      <div><dt>${t('Next pull')}</dt><dd>${next !== null && next < r.at - 60 ? ctx.th('due {ago}', { ago: when(next) }) : when(next)}</dd></div>
      <div><dt>${t('Waiting for it')}</dt><dd>${fmt.num(bot.pending.n)}</dd>${bot.pending.oldest ? html`<dd class="small muted">${t('oldest {ago}', { ago: fmt.ago(bot.pending.oldest) })}</dd>` : ''}</div>
      <div><dt>${t('Accepted, 7 days')}</dt><dd>${fmt.num(bot.week.accepted)}</dd></div>
      <div><dt>${t('Refused, 7 days')}</dt><dd>${fmt.num(bot.week.rejected)}</dd></div>
    </dl>
    ${refusals.length ? html`<p class="small muted">${ctx.th('Refused: {list}.', { list: refusals.map((x, i) => html`${i ? ', ' : ''}${refusalWords(ctx, x.code)} (${fmt.num(x.n)})`) })}</p>` : ''}`
      : html`<p class="notice">${t('The bot’s side of the inbox couldn’t be read.')}</p>`}
  </section>`;
}

function dataSection(ctx: Ctx, r: Report): Safe {
  const { t, fmt } = ctx;
  const data = got(r.data);
  const domain = got(r.domain);
  const dump = data?.dump && /^\d{4}_\d\d_\d\d$/.test(data.dump) ? dayDate(ctx, data.dump.replaceAll('_', '-')) : data?.dump ?? '—';
  return html`<section class="section card" id="status-data" aria-labelledby="status-data-h">
    <h2 class="card-h" id="status-data-h">${t('Site data')}</h2>
    ${data ? html`<dl class="kv kv-strip">
      <div><dt>${t('Last change')}</dt><dd>${data.generatedAt ? html`<time datetime="${new Date(data.generatedAt * 1000).toISOString()}" title="${fmt.dateTime(data.generatedAt)}">${fmt.ago(data.generatedAt)}</time>` : '—'}</dd></div>
      <div><dt>${t('osu! data dump')}</dt><dd>${dump}</dd></div>
      <div><dt>${t('Files')}</dt><dd>${fmt.num(data.files)}</dd></div>
      <div><dt>${t('Players')}</dt><dd>${fmt.num(data.totals.players)}</dd></div>
      <div><dt>${t('Scores')}</dt><dd>${fmt.num(data.totals.scores)}</dd></div>
      <div><dt>${t('Maps')}</dt><dd>${fmt.num(data.totals.maps)}</dd></div>
    </dl>
    <p class="small muted">${t('The data changes only when an export finds something new; publish.ps1 looks every 15 minutes.')}</p>`
      : html`<p class="notice">${t('The data’s meta.json couldn’t be read.')}</p>`}
    ${domain?.expires ? html`<p>${domain.registrar
      ? t('{domain} is registered until {date} ({when}), with {registrar}.', { domain: domain.name, date: fmt.date(domain.expires), when: fmt.ago(domain.expires), registrar: domain.registrar.replace(/\.$/, '') })
      : t('{domain} is registered until {date} ({when}).', { domain: domain.name, date: fmt.date(domain.expires), when: fmt.ago(domain.expires) })}</p>` : ''}
  </section>`;
}

function visitorsSection(ctx: Ctx, r: Report): Safe | '' {
  const { t, fmt } = ctx;
  if (r.usage === null) return '';
  const u = got(r.usage);
  if (!u) return html`<section class="section card" id="status-visitors" aria-labelledby="status-visitors-h"><h2 class="card-h" id="status-visitors-h">${t('Visitors and usage counts')}</h2>
    <p class="notice">${t('The usage counts couldn’t be read.')}</p></section>`;
  const prod = u.visitors.prod ?? { sessions: 0, visitors: 0, players: 0 };
  const dev = u.visitors.dev ?? { sessions: 0, visitors: 0, players: 0 };
  const reset = t('starts over {when}', { when: fmt.ago(Date.parse(`${u.today.day}T00:00:00Z`) / 1000 + 86400) });
  return html`<section class="section card" id="status-visitors" aria-labelledby="status-visitors-h">
    <h2 class="card-h" id="status-visitors-h">${t('Visitors and usage counts')}</h2>
    <dl class="kv kv-strip">
      <div><dt>${t('Visitors today')}</dt><dd>${fmt.num(prod.visitors)}</dd></div>
      <div><dt>${t('Signed-in players')}</dt><dd>${fmt.num(prod.players)}</dd></div>
      <div><dt>${t('Sessions')}</dt><dd>${fmt.num(prod.sessions)}</dd></div>
      <div><dt>${t('Errors today')}</dt><dd>${fmt.num(u.errors.prod.today)}</dd></div>
      <div><dt>${t('Errors yesterday')}</dt><dd>${fmt.num(u.errors.prod.yesterday)}</dd></div>
    </dl>
    <p class="small muted">${t('On ptcatch.com, today (UTC). Errors are the JavaScript errors browsers reported.')}
      ${t('dev.ptcatch.com today: {visitors} and {errors}.', { visitors: ctx.tn(dev.visitors, '{n} visitor', '{n} visitors'), errors: ctx.tn(u.errors.dev.today, '{n} error', '{n} errors') })}</p>
    <h3 class="card-h status-sub">${t('The usage counts’ own caps')}</h3>
    <p class="small muted">${t('The usage counts stop for the day at these, all sites together, to stay far inside D1’s free plan.')}</p>
    <ul class="status-limits">
      ${meterRow(ctx, { name: t('Events counted today'), used: u.today.events, limit: u.caps.events, show: n => count(ctx, n), notes: [reset] })}
      ${meterRow(ctx, { name: t('Rows written today, estimated'), used: u.today.writes, limit: u.caps.writes, show: n => count(ctx, n), notes: [reset] })}
      ${meterRow(ctx, { name: t('Rows /stats read today'), used: u.today.reads, limit: u.caps.reads, show: n => count(ctx, n), notes: [reset] })}
    </ul>
    <p class="small"><a href="/stats">${t('Open the usage dashboard')}</a> <span class="muted">${t('(its own password: STATS_PASSWORD)')}</span></p>
  </section>`;
}

function playersSection(ctx: Ctx, r: Report): Safe | '' {
  const { t, fmt } = ctx;
  const p = got(r.players);
  if (!p) return '';
  return html`<section class="section card" id="status-players" aria-labelledby="status-players-h">
    <h2 class="card-h" id="status-players-h">${t('Players on the site')}</h2>
    <dl class="kv kv-strip">
      <div><dt>${t('Signed in, ever')}</dt><dd>${fmt.num(p.signins.total)}</dd></div>
      <div><dt>${t('Active, 7 days')}</dt><dd>${fmt.num(p.signins.active7)}</dd></div>
      <div><dt>${t('New, 7 days')}</dt><dd>${fmt.num(p.signins.new7)}</dd></div>
      <div><dt>${t('Active, 30 days')}</dt><dd>${fmt.num(p.signins.active30)}</dd></div>
      <div><dt>${t('Daily game today')}</dt><dd>${fmt.num(p.daily.played)}</dd><dd class="small muted">${ctx.tn(p.daily.solved, '{n} solved', '{n} solved')}</dd></div>
      <div><dt>${t('Requests, 7 days')}</dt><dd>${fmt.num(p.requests7)}</dd></div>
    </dl>
    <p class="small muted">${t('Active means signed in on the site; the daily game counts Lisbon days.')}</p>
  </section>`;
}

function top10Section(ctx: Ctx, r: Report): Safe | '' {
  const { t, fmt } = ctx;
  const top = got(r.top10);
  if (!top) return '';
  const line = top.phase === 'before' ? t('Top 10 {year}: voting opens {date}.', { year: top.year, date: fmt.date(top.opens) })
    : top.phase === 'open' ? t('Top 10 {year}: voting is open until {date}.', { year: top.year, date: fmt.date(top.closes) })
      : top.phase === 'closed' ? t('Top 10 {year}: voting has closed; the results are revealed {date}.', { year: top.year, date: fmt.date(top.reveal) })
        : t('Top 10 {year}: the results are out.', { year: top.year });
  const ballots = (b: Top10['ballots']['year']) => html`<dd>${fmt.num(b.submitted)}</dd><dd class="small muted">${ctx.tn(b.draft, '{n} draft', '{n} drafts')}</dd>`;
  return html`<section class="section card" id="status-top10" aria-labelledby="status-top10-h">
    <h2 class="card-h" id="status-top10-h">${t('Top 10')}</h2>
    <p>${line} <a href="/admin?tab=top10">${t('Open the Top 10 tab')}</a></p>
    <dl class="kv kv-strip">
      <div><dt>${t('Yearly ballots')}</dt>${ballots(top.ballots.year)}</div>
      <div><dt>${t('All-time ballots')}</dt>${ballots(top.ballots.alltime)}</div>
      <div><dt>${t('Showcase plays')}</dt><dd>${fmt.num(top.plays)}</dd></div>
      <div><dt>${t('Flagged write-ups')}</dt><dd>${fmt.num(top.flagged)}</dd></div>
    </dl>
  </section>`;
}

function setupSection(ctx: Ctx, r: Report, core: CorePack | null): Safe {
  const { t } = ctx;
  const nameOf = (id: number) => {
    const row = core ? rowOf(core.players, id) : -1;
    return row >= 0 ? core!.players.name.at(row) : `#${id}`;
  };
  const admins = r.admins.ids.map(nameOf).join(', ');
  const cf = got(r.cloudflare);
  const build = cf?.builds?.production ?? null;
  const last = cf?.builds?.last ?? null;
  return html`<section class="section card" id="status-setup" aria-labelledby="status-setup-h">
    <h2 class="card-h" id="status-setup-h">${t('Setup')}</h2>
    <p>${r.admins.fromDefault ? t('Admins: {names}. That’s the default list: ADMIN_OSU_IDS isn’t set.', { names: admins }) : t('Admins: {names}, from ADMIN_OSU_IDS.', { names: admins })}</p>
    ${build || last ? html`<p class="small muted">${[
      build ? t('ptcatch.com’s last deploy: {what}.', { what: deployLine(ctx, build) }) : '',
      last && (!build || last.at !== build.at) ? t('Latest deploy: {what}.', { what: deployLine(ctx, last) }) : '',
    ].filter(Boolean).join(' ')}</p>` : ''}
    ${dataTable(t('Bindings and secrets'), html`${col(t('Name'))}${col(t('State'))}${col(t('For'))}`,
      Object.entries(r.setup).map(([key, set]) => html`<tr><td><code>${key}</code></td><td>${set ? t('Set') : html`<span class="faint">${t('Not set|setup')}</span>`}</td>
        <td>${setupText(ctx, key)}</td></tr>`))}
    <p class="small muted">${t('Only whether each is set, never its value. They’re in the Pages project’s settings on Cloudflare.')}</p>
  </section>`;
}

// ---- The page -----------------------------------------------------------------------------------------------------------

export function render(ctx: Ctx, d: Data, metric: Metric = 'requests'): Safe {
  const { t, fmt } = ctx;
  const head = pageHead({
    title: t('Admin'),
    intro: t('How the site is doing: the free plan’s limits, the databases, the bot and the data.'),
    extra: adminTabs(ctx, 'status'),
  });
  if (ctx.me === null || d.status === 401) return html`${head}${empty(html`<p>${t('Admins only.')}</p>${signInButton(ctx, d.signInHere)}`)}`;
  if (d.status === 403) return html`${head}${empty(html`<p>${t('Admins only.')}</p>`)}`;
  const r = d.report;
  if (!r) {
    return html`${head}${empty(d.status === 503 ? t('The status needs sign-in set up on this copy of the site, to know who’s an admin.')
      : d.status === 0 ? t('The site couldn’t be reached. Check your connection and try again.')
        : t('The status couldn’t be read. Try again in a moment.'))}`;
  }
  const cached = got(r.cloudflare)?.cached;
  return html`${head}
    ${attention(ctx, r)}
    ${limitsSection(ctx, r, metric)}
    ${databasesSection(ctx, r)}
    ${botSection(ctx, r)}
    ${dataSection(ctx, r)}
    ${visitorsSection(ctx, r)}
    ${playersSection(ctx, r)}
    ${top10Section(ctx, r)}
    ${setupSection(ctx, r, d.core)}
    <p class="small faint status-foot">${t('Read {when}; this page read {rows} rows from D1.', { when: fmt.dateTime(r.at), rows: fmt.num(r.cost.rowsRead) })}${cached ? ` ${t('Cloudflare’s figures were read {ago}.', { ago: fmt.ago(cached) })}` : ''}
      <button class="link-button" type="button" data-refresh>${t('Refresh')}</button></p>`;
}
