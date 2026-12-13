// /tournaments for the app's router: the list of tournaments (views/tournaments.ts), from the site's endpoints
// (client/tournaments.ts), which a copy of the site may not have (the page says so); players from the core pack. The
// new client's only: there's no old page.

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { tournamentsApi, type ListBody } from '../client/tournaments.ts';
import { readCore } from '../gen/packs.ts';
import { CORE } from '../routes.ts';
import { render, title, type Data } from '../views/tournaments.ts';

export default page<Data>({
  load: async () => {
    const [core, res] = await Promise.all([store.pack(CORE, readCore), tournamentsApi('/api/tournaments')]);
    if (!res.ok || !Array.isArray(res.body?.tournaments)) return { players: core.players, list: null, trouble: res.status === 503 ? 'off' : 'down' };
    return { players: core.players, list: res.body as unknown as ListBody, trouble: null };
  },
  title: ctx => title(ctx),
  render: (ctx, data) => render(ctx, data),
});
