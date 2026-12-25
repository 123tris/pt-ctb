// /maps for the app's router: song select over every map with Portuguese plays, from the search pack, with the #1s'
// names from the core pack. Data without packs goes to the old page.
//
// The search pack is about 850 KB brotli. A first visit to the default view doesn't wait for it: its first maps come
// from maps-top.json (43 KB), and the search comes alive once the pack is in. When the pack is already in the browser's
// cache it's ready within a few milliseconds, so it gets a short head start and the page is drawn from it straight away.

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { loadTones } from '../client/tones.ts';
import { readCore, readSearch } from '../gen/packs.ts';
import { CORE, SEARCH } from '../routes.ts';
import { mapIndex, type MapIndex } from '../ui/map-search.ts';
import { SET_TONES } from '../ui/tone.ts';
import { isTopView, readState, render, type Data, type TopMaps } from '../views/maps.ts';
import type { Completion } from '../views/completion.ts';
import { mount } from '../views/maps.mount.ts';

/** How long the search pack gets to beat maps-top.json: enough to read it from the cache, not to download it. */
const HEAD_START_MS = 50;

/** The search pack's index on its way, for the page drawn from maps-top.json. */
let coming: Promise<MapIndex> | null = null;

export default page<Data>({
  old: 'maps',
  load: async (_, { query }) => {
    const state = readState(query);
    const core = store.pack(CORE, readCore), tones = loadTones(SET_TONES);
    const index = store.pack(SEARCH, readSearch).then(mapIndex);
    coming = null;
    const whole = async (): Promise<Data> => ({
      core: await core, index: await index, tones: await tones,
      goal: state.cat === 'o' ? await store.json<Completion>('completion.json') : null,
    });
    const defaultView = !state.q.trim() && !state.cat && state.sort === 'players';
    if (!defaultView) return whole();
    const top = store.json<TopMaps>('maps-top.json');
    const first = await Promise.race([
      index.then(() => null),
      top.then(t => new Promise<TopMaps>(done => setTimeout(() => done(t), HEAD_START_MS))),
    ]);
    if (!first || !isTopView(state, first)) return whole();
    coming = index;
    return { core: await core, index: null, top: first, tones: await tones };
  },
  title: ctx => ctx.t('Maps'),
  render: (ctx, data, { query }) => render(ctx, data, readState(query)),
  mount: (root, ctx, data, { query, isCurrent }) =>
    mount(root, ctx, data, readState(query), { rewrite: 'diff' in query || 'page' in query, isCurrent, coming: data.index ? null : coming }),
});
