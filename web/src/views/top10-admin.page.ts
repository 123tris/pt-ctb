// /admin?tab=top10 for the app's router: the admin panel's Top 10 tab (entries/admin.ts loads it for that tab only,
// so the bot's tab doesn't carry it). Signed out, nothing loads; signed in, the queue from the endpoint, which answers
// 403 to anyone who isn't an admin.

import { store } from '../client/boot.ts';
import { signInHere } from '../client/bananas.ts';
import { top10Api, top10Rates } from '../client/top10.ts';
import { readCore } from '../gen/packs.ts';
import { CORE } from '../routes.ts';
import { kindOf, troubleOf } from '../ui/top10.ts';
import { top10Page } from '../client/top10-page.ts';
import { render, type Data, type Queue } from './top10-admin.ts';
import { mount } from './top10-admin.mount.ts';

export default top10Page<Data>({
  load: async (ctx, { query }) => {
    const kind = kindOf(query.kind);
    const [c, rates] = await Promise.all([store.pack(CORE, readCore), top10Rates()]);
    if (ctx.me === null) return { kind, core: c, rates, signInHere: signInHere(), status: 401, trouble: 'signin', queue: null };
    const res = await top10Api(`/api/top10/admin/queue?kind=${kind}`);
    return { kind, core: c, rates, signInHere: signInHere(), status: res.status, trouble: troubleOf(res.status), queue: res.ok ? res.body as Queue : null };
  },
  title: ctx => `${ctx.t('Admin')} · ${ctx.t('Top 10')}`,
  render: (ctx, d) => render(ctx, d),
  mount: (root, ctx, d) => mount(root, ctx, d),
});
