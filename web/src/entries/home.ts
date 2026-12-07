// / for the app's router: the home page, from the core pack and the engine's home.json (packs.json lists both). The
// panel's wall needs every map, so completion.json is fetched after the page is drawn, when the browser is idle, and the
// wall takes the goal's meter's place once it's in.

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { CONFIG } from '../client/config.ts';
import { go, openSearch } from '../client/ui.ts';
import { signInHere } from '../client/bananas.ts';
import { readCore } from '../gen/packs.ts';
import { CORE, HOME } from '../routes.ts';
import { render, type Data, type Home } from '../views/home.ts';
import type { Completion } from '../views/completion.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { wall } from '../client/wall.ts';

const decoder = new TextDecoder();

/** Draws the wall in the panel, unless the visitor asked their browser to save data or the file can't be had. */
function homeWall(root: HTMLElement, ctx: Ctx, isCurrent: () => boolean): void {
  const host = root.querySelector<HTMLElement>('#home-wall');
  if (!host) return;
  // No wall: the meter stays, without the space kept for the wall.
  const none = () => host.classList.add('is-none');
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return none();
  const idle = (run: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 1500 }) : setTimeout(run, 200));
  idle(() => {
    store.json<Completion>('completion.json').then(goal => {
      if (!isCurrent() || !host.isConnected) return;
      if (!goal?.total) return none();
      wall(host, ctx, goal, { onYear: year => { if (year !== null) go(`/challenges/completion?year=${year}`); } });
    }).catch(none);
  });
}

export default page<Data>({
  old: 'home',
  load: async () => {
    const [core, home] = await Promise.all([store.pack(CORE, readCore), store.pack(HOME, b => JSON.parse(decoder.decode(b)) as Home)]);
    return { core, home, invite: CONFIG.discordInvite ?? '', signIn: Boolean(signInHere()) };
  },
  // The site's own name, as the old page sets it (ui.js setTitle('')).
  title: () => '',
  render: (ctx, data) => render(ctx, data),
  mount: (root, ctx, _data, { isCurrent }) => {
    root.querySelector('[data-find]')?.addEventListener('click', openSearch);
    homeWall(root, ctx, isCurrent);
  },
});
