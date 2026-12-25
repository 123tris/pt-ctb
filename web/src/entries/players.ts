// /players for the app's router, drawn from the core pack. Data without packs goes to the old page. The players'
// regions come from the site's own endpoint (client/regions.ts), which only an address that asks for one waits for.

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { readCore } from '../gen/packs.ts';
import { CORE } from '../routes.ts';
import { knownRegions, loadRegions } from '../client/regions.ts';
import { regionParam } from '../ui/regions.ts';
import { PLAYER_TONES } from '../ui/tone.ts';
import { loadTones } from '../client/tones.ts';
import { readState, render, title } from '../views/players.ts';
import { mount } from '../views/players.mount.ts';

export default page({
  old: 'players',
  load: async (_, { query }) => {
    const [core, regions, tones] = await Promise.all([
      store.pack(CORE, readCore), regionParam(query.region) ? loadRegions() : knownRegions(), loadTones(PLAYER_TONES),
    ]);
    return { core, regions, tones };
  },
  title: ctx => title(ctx),
  render: (ctx, { core, regions, tones }, { query }) => render(ctx, core, readState(query), regions, tones),
  mount: (root, ctx, { core, regions, tones }, { query, isCurrent }) => mount(root, ctx, core, readState(query), regions, tones, isCurrent),
});
