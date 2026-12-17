// /history (Community's Ranking history) for the app's router: the history's file, which comes with the site and only
// this page loads, the days since then that the export adds (ranking-days.json), and the core pack, for profile links and
// today's names. The old app has no such page.

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { readCore } from '../gen/packs.ts';
import { RANKING_HISTORY } from '../gen/ranking-history.ts';
import { CORE, RANKING_DAYS } from '../routes.ts';
import { joinDays, timeline, type RankingHistory, type SiteDays, type Timeline } from '../ui/ranking-history.ts';
import { readState, render, type Data } from '../views/history.ts';
import { mount } from '../views/history.mount.ts';

let loaded: Promise<Timeline> | null = null;

/** The site's own days; none when the data has none yet, or they can't be read: the file does without them. */
const siteDays = (): Promise<SiteDays | null> =>
  store.hasJson(RANKING_DAYS).then(has => (has ? store.json<SiteDays>(RANKING_DAYS) : null)).catch(() => null);

/** The history, read once a visit. One that didn't come is asked for again the next time the page is opened. */
function history(): Promise<Timeline> {
  if (!loaded) {
    const file = fetch(RANKING_HISTORY).then(answer => {
      if (!answer.ok) throw new Error(`${answer.status} ${RANKING_HISTORY}`);
      return answer.json() as Promise<RankingHistory>;
    });
    loaded = Promise.all([file, siteDays()]).then(([history, days]) => {
      try {
        return timeline(joinDays(history, days));
      } catch {
        return timeline(history); // days of another shape than this page knows
      }
    });
    loaded.catch(() => { loaded = null; });
  }
  return loaded;
}

export default page<Data>({
  load: async () => {
    // Without the packs (or with ones of another layout) the names are there all the same, only not as links.
    const [tl, core] = await Promise.all([history(), store.pack(CORE, readCore).catch(() => null)]);
    return { tl, core };
  },
  title: ctx => ctx.t('Ranking history'),
  render: (ctx, data, { query }) => render(ctx, data, readState(data, query)),
  mount: (root, ctx, data, { query }) => mount(root, ctx, data, readState(data, query)),
});
