// Made-up answers from Cloudflare's API, for `npm run serve -- --economy --cf-sample`: the admin panel's status tab
// (/admin?tab=status, status/cloudflare.js) with every Cloudflare figure filled in, without a token. The numbers are
// plausible for the site, with today's D1 reads past 70% so "Needs attention" has something in it. Anything that isn't
// Cloudflare's API goes to the real fetch. Not for production.

const DAY = 86400;
const isoDay = t => new Date(t * 1000).toISOString().slice(0, 10);
const isoTime = t => new Date(t * 1000).toISOString();
/** The same "random" number for the same day and salt, so a reload draws the same chart. */
const wobble = (day, salt) => {
  let h = 2166136261;
  for (const ch of `${day}|${salt}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

/** A fetch whose answers for api.cloudflare.com are made up for `now()` (unix seconds). */
export function cloudflareSample(now = () => Math.floor(Date.now() / 1000)) {
  return async (input, init = {}) => {
    const url = String(input);
    if (!url.startsWith('https://api.cloudflare.com/')) return fetch(input, init);
    const t = now();
    const today = isoDay(t);
    const dayStart = Date.parse(`${today}T00:00:00Z`) / 1000;
    const monthStart = Date.parse(`${today.slice(0, 7)}-01T00:00:00Z`) / 1000;
    const shareOfDay = (t - dayStart) / DAY;
    const days = Array.from({ length: 30 }, (_, i) => isoDay(dayStart - (29 - i) * DAY));
    // Today's figures are a part of a day's, as far as the day has got.
    const part = day => (day === today ? Math.max(0.05, shareOfDay) : 1);
    const ok = result => Response.json({ success: true, errors: [], result });

    if (url.endsWith('/graphql')) {
      const { query } = JSON.parse(init.body);
      const rows =
        query.includes('workersInvocationsAdaptive') ? days.map(day => ({ sum: { requests: Math.round(300 * part(day)), errors: 0 }, dimensions: { date: day, scriptName: 'ptcatch-redirects' } }))
          : query.includes('pagesFunctionsInvocationsAdaptiveGroups') ? days.map(day => ({ sum: { requests: Math.round((18_000 + 12_000 * wobble(day, 'req')) * part(day)) }, dimensions: { date: day } }))
            : query.includes('d1AnalyticsAdaptiveGroups') ? days.flatMap(day => [
              { sum: { rowsRead: Math.round((day === today ? 3_800_000 : 1_500_000 + 1_500_000 * wobble(day, 'read')) * (day === today ? 1 : part(day))), rowsWritten: Math.round((14_000 + 10_000 * wobble(day, 'write')) * part(day)) }, dimensions: { date: day, databaseId: 'sample-usage' } },
              { sum: { rowsRead: Math.round(40_000 * part(day)), rowsWritten: Math.round(600 * part(day)) }, dimensions: { date: day, databaseId: 'sample-economy' } },
            ])
              : query.includes('d1StorageAdaptiveGroups') ? [
                { max: { databaseSizeBytes: 121_400_000 }, dimensions: { date: today, databaseId: 'sample-usage' } },
                { max: { databaseSizeBytes: 3_150_000 }, dimensions: { date: today, databaseId: 'sample-economy' } },
                { max: { databaseSizeBytes: 905_000 }, dimensions: { date: today, databaseId: 'sample-economy-dev' } },
              ]
                : query.includes('r2OperationsAdaptiveGroups') ? [
                  { sum: { requests: Math.round(5_400 * (t - monthStart) / DAY) }, dimensions: { actionType: 'PutObject', bucketName: 'ptcatch-data' } },
                  { sum: { requests: Math.round(200 * (t - monthStart) / DAY) }, dimensions: { actionType: 'ListObjects', bucketName: 'ptcatch-data' } },
                  { sum: { requests: Math.round(110 * (t - monthStart) / DAY) }, dimensions: { actionType: 'PutObject', bucketName: 'ptcatch-state' } },
                  { sum: { requests: Math.round(31_000 * (t - monthStart) / DAY) }, dimensions: { actionType: 'GetObject', bucketName: 'ptcatch-data' } },
                  { sum: { requests: Math.round(96 * (t - monthStart) / DAY) }, dimensions: { actionType: 'GetObject', bucketName: 'ptcatch-state' } },
                  { sum: { requests: Math.round(900 * (t - monthStart) / DAY) }, dimensions: { actionType: 'DeleteObject', bucketName: 'ptcatch-data' } },
                ]
                  : query.includes('r2StorageAdaptiveGroups') ? [
                    { max: { objectCount: 1_318 + 220, payloadSize: 58_700_000, metadataSize: 410_000 }, dimensions: { bucketName: 'ptcatch-data', datetime: isoTime(t - 3600) } },
                    { max: { objectCount: 4, payloadSize: 16_900_000, metadataSize: 1_000 }, dimensions: { bucketName: 'ptcatch-state', datetime: isoTime(t - 3600) } },
                  ] : [];
      return Response.json({ data: { viewer: { accounts: [{ rows }] } }, errors: null });
    }
    if (url.includes('/d1/database')) {
      return ok([
        { uuid: 'sample-usage', name: 'ptctb-usage', file_size: 121_400_000 },
        { uuid: 'sample-economy', name: 'ptctb-economy', file_size: 3_150_000 },
        { uuid: 'sample-economy-dev', name: 'ptctb-economy-dev', file_size: 905_000 },
      ]);
    }
    if (url.includes('/deployments')) {
      const page = Number(new URL(url).searchParams.get('page') || 1), size = Number(new URL(url).searchParams.get('per_page') || 10);
      // Four or five deploys a day this month, every fifth to production.
      const all = Array.from({ length: Math.ceil((t - monthStart) / DAY * 4.5) }, (_, i) => ({
        created_on: isoTime(t - 2400 - i * Math.round(DAY / 4.5)), environment: i % 5 === 2 ? 'production' : 'preview', is_skipped: false,
        latest_stage: { name: 'deploy', status: i === 0 ? 'active' : 'success' },
        deployment_trigger: { type: 'github:push', metadata: { branch: i % 5 === 2 ? 'main' : 'dev', commit_hash: (0x1f30094 + i * 7919).toString(16).padStart(7, '0') + 'a'.repeat(33), commit_message: `Sample deploy ${i}` } },
      }));
      return ok(all.slice((page - 1) * size, page * size));
    }
    return Response.json({ success: false, errors: [{ message: 'Not in the sample.' }] }, { status: 404 });
  };
}
