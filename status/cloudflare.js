// The Cloudflare account's own usage against the free plan, for the status page (status/api.js). Read from Cloudflare's
// API with CF_API_TOKEN, for the account CF_ACCOUNT_ID (SETUP-HOSTING.md §10):
//
//   GraphQL Analytics (needs Account Analytics: Read)
//     workersInvocationsAdaptive               Workers requests per day and script, last 30 days
//     pagesFunctionsInvocationsAdaptiveGroups  Pages Functions requests per day, last 30 days
//     d1AnalyticsAdaptiveGroups                D1 rows read and written per day and database, last 30 days
//     d1StorageAdaptiveGroups                  each D1 database's size
//     r2OperationsAdaptiveGroups               R2 operations this month, by kind and bucket
//     r2StorageAdaptiveGroups                  each R2 bucket's size and objects
//   REST
//     GET /accounts/{id}/d1/database                          the databases' names and sizes (needs D1: Read)
//     GET /accounts/{id}/pages/projects/{name}/deployments     builds this month (needs Cloudflare Pages: Read)
//
// Each query runs on its own, so one the token can't make, or a field Cloudflare has renamed, costs only its own figures:
// it goes into `errors` and the rest still show. Where Cloudflare's docs don't show a field (the daily `date` of the
// Workers and Pages datasets, the bucket of an R2 operation) a plainer query that they do show stands in. The numbers
// are Cloudflare's analytics, which it samples and doesn't bill by, so they're close to what counts, not exact.
//
// Free plan (developers.cloudflare.com, 2026): Workers 100,000 requests a day, Pages Functions included, and D1 5,000,000
// rows read and 100,000 written a day, all starting over at 00:00 UTC; D1 5 GB for all databases and 500 MB each; R2
// 10 GB, 1,000,000 Class A and 10,000,000 Class B operations a month; Pages 500 builds a month. Sizes are counted here in
// decimal units (1 GB = 10^9 bytes), which errs towards the limit.

export const FREE = Object.freeze({
  requests: 100_000,
  d1Read: 5_000_000,
  d1Written: 100_000,
  d1Storage: 5e9,
  d1Database: 500e6,
  r2Storage: 10e9,
  r2ClassA: 1_000_000,
  r2ClassB: 10_000_000,
  builds: 500,
});

// R2's operation classes (developers.cloudflare.com/r2/pricing). One not named here counts as Class A, the scarcer.
const CLASS_B = new Set(['HeadBucket', 'HeadObject', 'GetObject', 'UsageSummary', 'GetBucketEncryption', 'GetBucketLocation', 'GetBucketCors', 'GetBucketLifecycleConfiguration']);
const FREE_OPERATIONS = new Set(['DeleteObject', 'DeleteObjects', 'DeleteBucket', 'AbortMultipartUpload']);
export const operationClass = action => (FREE_OPERATIONS.has(action) ? 'free' : CLASS_B.has(action) ? 'B' : 'A');

const GRAPHQL = 'https://api.cloudflare.com/client/v4/graphql';
const API = 'https://api.cloudflare.com/client/v4';
/** Days of history in the chart: today and the 29 before it. */
export const DAYS = 30;
/** How long an answer is kept in memory, so reloading the page doesn't ask Cloudflare again (300 queries per 5 minutes). */
const KEEP_SECONDS = 60;
/** The Pages deployments read at most, 25 a page: enough for a month of a few pushes a day. */
const DEPLOY_PAGES = 4;
const DEPLOY_PAGE_SIZE = 25;

const isoDay = t => new Date(t * 1000).toISOString().slice(0, 10);
const isoTime = t => new Date(t * 1000).toISOString().replace('.000Z', 'Z');
const short = text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);

/** The UTC day, month and their bounds at `now` (unix seconds). */
export function periods(now) {
  const d = new Date(now * 1000);
  const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
  const monthStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  return {
    day: isoDay(now), month: isoDay(now).slice(0, 7), dayStart, monthStart,
    nextDay: dayStart + 86400, nextMonth: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000,
    from: dayStart - (DAYS - 1) * 86400,
  };
}

/** One GraphQL query for the account; the account's part of the answer, or a throw with Cloudflare's own words. */
async function graphql(fetcher, env, fields, variables, types) {
  const query = `query (${['$account: string!', ...types].join(', ')}) { viewer { accounts(filter: { accountTag: $account }) { ${fields} } } }`;
  const res = await fetcher(GRAPHQL, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { account: env.CF_ACCOUNT_ID, ...variables } }),
    signal: AbortSignal.timeout(8000),
  });
  const body = await res.json().catch(() => null);
  const said = (body?.errors ?? []).map(e => e?.message).filter(Boolean).join('; ');
  if (!res.ok || said) throw new Error(said || `Cloudflare’s API answered ${res.status}.`);
  const account = body?.data?.viewer?.accounts?.[0];
  if (!account) throw new Error('Cloudflare knows no such account, or the token can’t read its analytics (it needs Account Analytics: Read).');
  return account;
}

/** The first of `tries` that answers; when none does, a throw naming each one's error. */
async function firstOf(tries) {
  const errors = [];
  for (const attempt of tries) {
    try {
      return await attempt();
    } catch (e) {
      errors.push(short(e?.message ?? e));
    }
  }
  throw new Error([...new Set(errors)].join(' Then: '));
}

/** A REST call's `result`, or a throw with Cloudflare's own words. */
async function rest(fetcher, env, path) {
  const res = await fetcher(`${API}${path}`, { headers: { authorization: `Bearer ${env.CF_API_TOKEN}` }, signal: AbortSignal.timeout(8000) });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.success === false) {
    const said = (body?.errors ?? []).map(e => e?.message).filter(Boolean).join('; ');
    const error = new Error(said || `Cloudflare’s API answered ${res.status}.`);
    error.status = res.status;
    throw error;
  }
  return body?.result ?? null;
}

// ---- The queries ------------------------------------------------------------------------------------------------------

/** Workers requests per day (and today's per script), last DAYS days. */
async function workers(fetcher, env, p, now) {
  const range = { from: isoTime(p.from), to: isoTime(now) };
  const today = { from: isoTime(p.dayStart), to: isoTime(now) };
  const types = ['$from: Time!', '$to: Time!'];
  return firstOf([
    async () => {
      const a = await graphql(fetcher, env, 'rows: workersInvocationsAdaptive(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) { sum { requests errors } dimensions { date scriptName } }', range, types);
      return { daily: true, rows: (a.rows ?? []).map(r => ({ day: r.dimensions?.date, script: r.dimensions?.scriptName ?? '', requests: r.sum?.requests ?? 0, errors: r.sum?.errors ?? 0 })) };
    },
    async () => {
      const a = await graphql(fetcher, env, 'rows: workersInvocationsAdaptive(limit: 1000, filter: { datetime_geq: $from, datetime_leq: $to }) { sum { requests errors } dimensions { scriptName } }', today, types);
      return { daily: false, rows: (a.rows ?? []).map(r => ({ day: p.day, script: r.dimensions?.scriptName ?? '', requests: r.sum?.requests ?? 0, errors: r.sum?.errors ?? 0 })) };
    },
  ]);
}

/** Pages Functions requests per day, last DAYS days (every Pages project of the account together). */
async function pagesFunctions(fetcher, env, p, now) {
  const range = { from: isoTime(p.from), to: isoTime(now) };
  const today = { from: isoTime(p.dayStart), to: isoTime(now) };
  const types = ['$from: Time!', '$to: Time!'];
  return firstOf([
    async () => {
      const a = await graphql(fetcher, env, 'rows: pagesFunctionsInvocationsAdaptiveGroups(limit: 1000, filter: { datetime_geq: $from, datetime_leq: $to }) { sum { requests } dimensions { date } }', range, types);
      return { daily: true, rows: (a.rows ?? []).map(r => ({ day: r.dimensions?.date, requests: r.sum?.requests ?? 0 })) };
    },
    async () => {
      const a = await graphql(fetcher, env, 'rows: pagesFunctionsInvocationsAdaptiveGroups(limit: 10, filter: { datetime_geq: $from, datetime_leq: $to }) { sum { requests } }', today, types);
      return { daily: false, rows: (a.rows ?? []).map(r => ({ day: p.day, requests: r.sum?.requests ?? 0 })) };
    },
  ]);
}

/** D1 rows read and written per day and database, last DAYS days. */
async function d1Rows(fetcher, env, p) {
  const a = await graphql(fetcher, env, 'rows: d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date_geq: $from, date_leq: $to }) { sum { rowsRead rowsWritten } dimensions { date databaseId } }',
    { from: isoDay(p.from), to: p.day }, ['$from: Date!', '$to: Date!']);
  return (a.rows ?? []).map(r => ({ day: r.dimensions?.date, id: r.dimensions?.databaseId ?? '', read: r.sum?.rowsRead ?? 0, written: r.sum?.rowsWritten ?? 0 }));
}

/** Each D1 database's latest size (yesterday's and today's reports; the newest wins). */
async function d1Sizes(fetcher, env, p) {
  const a = await graphql(fetcher, env, 'rows: d1StorageAdaptiveGroups(limit: 10000, filter: { date_geq: $from, date_leq: $to }) { max { databaseSizeBytes } dimensions { date databaseId } }',
    { from: isoDay(p.dayStart - 86400), to: p.day }, ['$from: Date!', '$to: Date!']);
  const latest = new Map();
  for (const r of a.rows ?? []) {
    const id = r.dimensions?.databaseId ?? '', day = r.dimensions?.date ?? '';
    if (!latest.has(id) || latest.get(id).day < day) latest.set(id, { day, bytes: r.max?.databaseSizeBytes ?? null });
  }
  return new Map([...latest].map(([id, v]) => [id, v.bytes]));
}

/** The account's D1 databases by id: name and size (the REST list; it needs D1: Read). */
async function d1List(fetcher, env) {
  const list = await rest(fetcher, env, `/accounts/${encodeURIComponent(env.CF_ACCOUNT_ID)}/d1/database?per_page=100`);
  return new Map((Array.isArray(list) ? list : []).map(d => [d.uuid, { name: typeof d.name === 'string' ? d.name : null, bytes: Number.isFinite(d.file_size) ? d.file_size : null }]));
}

/** R2 operations this month by class and bucket (or for the whole account, where the bucket can't be asked for). */
async function r2Operations(fetcher, env, p, now) {
  const vars = { from: isoTime(p.monthStart), to: isoTime(now) };
  const types = ['$from: Time!', '$to: Time!'];
  const tally = rows => {
    const buckets = new Map();
    for (const r of rows) {
      const name = r.dimensions?.bucketName ?? '';
      const kind = operationClass(r.dimensions?.actionType ?? '');
      if (kind === 'free') continue;
      const b = buckets.get(name) ?? { classA: 0, classB: 0 };
      b[kind === 'A' ? 'classA' : 'classB'] += r.sum?.requests ?? 0;
      buckets.set(name, b);
    }
    return buckets;
  };
  return firstOf([
    async () => ({ split: true, buckets: tally((await graphql(fetcher, env, 'rows: r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) { sum { requests } dimensions { actionType bucketName } }', vars, types)).rows ?? []) }),
    async () => ({ split: false, buckets: tally((await graphql(fetcher, env, 'rows: r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) { sum { requests } dimensions { actionType } }', vars, types)).rows ?? []) }),
  ]);
}

/** Each R2 bucket's latest size and object count (the last two days' reports; the newest wins). */
async function r2Storage(fetcher, env, p, now) {
  const a = await graphql(fetcher, env, 'rows: r2StorageAdaptiveGroups(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) { max { objectCount payloadSize metadataSize } dimensions { bucketName datetime } }',
    { from: isoTime(now - 2 * 86400), to: isoTime(now) }, ['$from: Time!', '$to: Time!']);
  const latest = new Map();
  for (const r of a.rows ?? []) {
    const name = r.dimensions?.bucketName ?? '', at = r.dimensions?.datetime ?? '';
    if (!latest.has(name) || latest.get(name).at < at) {
      latest.set(name, { at, bytes: (r.max?.payloadSize ?? 0) + (r.max?.metadataSize ?? 0), objects: r.max?.objectCount ?? null });
    }
  }
  return latest;
}

/**
 * The Pages project's deployments this month (each one a build, except those Cloudflare skipped), newest first, read a
 * page at a time until one starts before the month. `capped` when there were more than DEPLOY_PAGES pages of them.
 */
async function builds(fetcher, env, p) {
  const project = env.CF_PAGES_PROJECT || 'pt-ctb';
  const base = `/accounts/${encodeURIComponent(env.CF_ACCOUNT_ID)}/pages/projects/${encodeURIComponent(project)}/deployments`;
  let size = DEPLOY_PAGE_SIZE;
  const seen = [];
  let capped = true;
  for (let page = 1; page <= DEPLOY_PAGES; page++) {
    let list;
    try {
      list = await rest(fetcher, env, `${base}?page=${page}&per_page=${size}`);
    } catch (e) {
      // A page size the endpoint won't take: ask again with its documented 10.
      if (page === 1 && size !== 10 && e.status === 400) { size = 10; page = 0; continue; }
      throw e;
    }
    const items = Array.isArray(list) ? list : [];
    seen.push(...items);
    const oldest = Date.parse(items.at(-1)?.created_on ?? '') / 1000;
    if (items.length < size || !(oldest >= p.monthStart)) { capped = false; break; }
  }
  const at = d => Math.floor(Date.parse(d.created_on ?? '') / 1000);
  const view = d => d && ({
    at: at(d),
    env: d.environment ?? null,
    branch: d.deployment_trigger?.metadata?.branch ?? null,
    commit: typeof d.deployment_trigger?.metadata?.commit_hash === 'string' ? d.deployment_trigger.metadata.commit_hash.slice(0, 7) : null,
    message: short(d.deployment_trigger?.metadata?.commit_message?.split('\n')[0]).slice(0, 120) || null,
    status: d.latest_stage?.status ?? null,
    stage: d.latest_stage?.name ?? null,
  });
  return {
    project,
    month: seen.filter(d => at(d) >= p.monthStart && !d.is_skipped).length,
    capped,
    last: view(seen[0]) ?? null,
    production: view(seen.find(d => d.environment === 'production')) ?? null,
  };
}

// ---- Putting it together ----------------------------------------------------------------------------------------------

const settle = promise => promise.then(value => ({ value }), e => ({ error: short(e?.message ?? e) }));

/** The answer the status page gets: the limits with what's used, 30 days of history, and the parts by name. */
export async function readUsage(env, now, fetcher) {
  const p = periods(now);
  const [w, pf, rows, sizes, list, ops, storage, deploys] = await Promise.all([
    settle(workers(fetcher, env, p, now)), settle(pagesFunctions(fetcher, env, p, now)), settle(d1Rows(fetcher, env, p)),
    settle(d1Sizes(fetcher, env, p)), settle(d1List(fetcher, env)), settle(r2Operations(fetcher, env, p, now)),
    settle(r2Storage(fetcher, env, p, now)), settle(builds(fetcher, env, p)),
  ]);
  const errors = [];
  const note = (what, r) => { if (r.error) errors.push(`${what}: ${r.error}`); };
  note('Workers requests', w); note('Pages Functions requests', pf); note('D1 rows', rows); note('D1 sizes', sizes);
  note('D1 database names (the token needs D1: Read)', list); note('R2 operations', ops); note('R2 storage', storage);
  note('Pages builds (the token needs Cloudflare Pages: Read)', deploys);

  // The chart: every day of the range, with null where a source didn't answer or has no days.
  const days = [];
  for (let t = p.from; t <= p.dayStart; t += 86400) days.push({ day: isoDay(t), requests: null, rowsRead: null, rowsWritten: null });
  const byDay = new Map(days.map(d => [d.day, d]));
  const add = (day, field, n) => { const d = byDay.get(day); if (d) d[field] = (d[field] ?? 0) + n; };
  const requestsDaily = (w.value?.daily ?? true) && (pf.value?.daily ?? true) && (w.value || pf.value);
  if (requestsDaily) {
    for (const d of days) d.requests = 0;
    for (const r of w.value?.rows ?? []) add(r.day, 'requests', r.requests);
    for (const r of pf.value?.rows ?? []) add(r.day, 'requests', r.requests);
  }
  if (rows.value) {
    for (const d of days) { d.rowsRead = 0; d.rowsWritten = 0; }
    for (const r of rows.value) { add(r.day, 'rowsRead', r.read); add(r.day, 'rowsWritten', r.written); }
  }

  // Today's requests by where they went: each Worker, and the Pages projects' Functions as one line.
  const scripts = new Map();
  for (const r of (w.value?.rows ?? []).filter(r => r.day === p.day)) {
    const s = scripts.get(r.script) ?? { name: r.script, kind: 'worker', requests: 0, errors: 0 };
    s.requests += r.requests; s.errors += r.errors;
    scripts.set(r.script, s);
  }
  const pagesToday = (pf.value?.rows ?? []).filter(r => r.day === p.day).reduce((sum, r) => sum + r.requests, 0);
  const requestsToday = w.value || pf.value ? [...scripts.values()].reduce((sum, s) => sum + s.requests, 0) + pagesToday : null;

  // The databases: every id any source named, with its name where the list says.
  const ids = new Set([...(list.value?.keys() ?? []), ...(sizes.value?.keys() ?? []), ...(rows.value ?? []).map(r => r.id)]);
  const databases = [...ids].filter(Boolean).map(id => {
    const today = (rows.value ?? []).filter(r => r.id === id && r.day === p.day);
    return {
      id, name: list.value?.get(id)?.name ?? null,
      bytes: list.value?.get(id)?.bytes ?? sizes.value?.get(id) ?? null,
      rowsRead: rows.value ? today.reduce((sum, r) => sum + r.read, 0) : null,
      rowsWritten: rows.value ? today.reduce((sum, r) => sum + r.written, 0) : null,
    };
  }).sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
  const d1Bytes = databases.some(d => d.bytes !== null) ? databases.reduce((sum, d) => sum + (d.bytes ?? 0), 0) : null;
  const largest = databases.find(d => d.bytes !== null) ?? null;

  // The buckets: every name either R2 source named. Where operations couldn't be split by bucket, a bucket's own are
  // unknown (null) and one more line, named '', has the whole account's.
  const split = ops.value?.split ?? false;
  const names = new Set([...(storage.value?.keys() ?? []), ...(ops.value?.buckets.keys() ?? [])]);
  const opsOf = (name, field) => (!ops.value ? null : split || name === '' ? ops.value.buckets.get(name)?.[field] ?? 0 : null);
  const buckets = [...names].map(name => ({
    name, bytes: storage.value?.get(name)?.bytes ?? null, objects: storage.value?.get(name)?.objects ?? null,
    classA: opsOf(name, 'classA'), classB: opsOf(name, 'classB'),
  })).sort((a, b) => (a.name === '') - (b.name === '') || (b.bytes ?? 0) - (a.bytes ?? 0) || a.name.localeCompare(b.name));
  const sumOf = field => buckets.reduce((sum, b) => sum + (b[field] ?? 0), 0);

  const limits = [];
  const limit = (key, used, per, extra = {}) => {
    if (used === null || used === undefined) return;
    limits.push({ key, used, limit: FREE[key], per, resets: per === 'day' ? p.nextDay : per === 'month' ? p.nextMonth : null, ...extra });
  };
  limit('requests', requestsToday, 'day');
  const todayRows = byDay.get(p.day);
  limit('d1Read', rows.value ? todayRows.rowsRead : null, 'day');
  limit('d1Written', rows.value ? todayRows.rowsWritten : null, 'day');
  limit('d1Storage', d1Bytes, 'size');
  if (largest) limit('d1Database', largest.bytes, 'size', { name: largest.name ?? largest.id });
  limit('r2Storage', storage.value ? sumOf('bytes') : null, 'size');
  limit('r2ClassA', ops.value ? sumOf('classA') : null, 'month');
  limit('r2ClassB', ops.value ? sumOf('classB') : null, 'month');
  limit('builds', deploys.value ? deploys.value.month : null, 'month', deploys.value?.capped ? { atLeast: true } : {});

  return {
    day: p.day, month: p.month, monthStart: p.monthStart,
    limits,
    days,
    requests: { today: requestsToday, pages: pf.value ? pagesToday : null, scripts: [...scripts.values()].sort((a, b) => b.requests - a.requests) },
    databases,
    buckets,
    builds: deploys.value ?? null,
    errors,
  };
}

const kept = new WeakMap(); // per fetch function: { at, account, value }

/** readUsage(), kept KEEP_SECONDS per worker instance, so reloading the page doesn't ask Cloudflare again. */
export async function cloudflareUsage(env, now, fetcher = fetch) {
  const memo = kept.get(fetcher);
  if (memo && memo.account === env.CF_ACCOUNT_ID && now - memo.at < KEEP_SECONDS && now >= memo.at) return { ...memo.value, cached: memo.at };
  const value = await readUsage(env, now, fetcher);
  // Only a full answer is kept: one with errors is asked again, so a token fixed in the dashboard shows at once.
  if (!value.errors.length) kept.set(fetcher, { at: now, account: env.CF_ACCOUNT_ID, value });
  return value;
}
