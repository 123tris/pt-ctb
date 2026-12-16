// /history (Community's Ranking history) for the app's router: the history's file, which comes with the site and only
// this page loads, and the core pack, for profile links and today's names. The old app has no such page.

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { readCore } from '../gen/packs.ts';
import { RANKING_HISTORY } from '../gen/ranking-history.ts';
import { CORE } from '../routes.ts';
import { timeline, type RankingHistory, type Timeline } from '../ui/ranking-history.ts';
import { readState, render, type Data } from '../views/history.ts';
import { mount } from '../views/history.mount.ts';

let loaded: Promise<Timeline> | null = null;

/** The history, read once a visit. One that didn't come is asked for again the next time the page is opened. */
function history(): Promise<Timeline> {
  if (!loaded) {
    loaded = fetch(RANKING_HISTORY).then(async answer => {
      if (!answer.ok) throw new Error(`${answer.status} ${RANKING_HISTORY}`);
      return timeline(await answer.json() as RankingHistory);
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
