// /admin?tab=status for the app's router: the admin panel's status tab (entries/admin.ts loads it for that tab only).
// Signed out, nothing loads; signed in, GET /api/admin/status, which answers 403 to anyone who isn't an admin, and the
// core pack for the admins' names (the page does without it).

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { api, signInHere } from '../client/bananas.ts';
import { readCore } from '../gen/packs.ts';
import { CORE } from '../routes.ts';
import { render, type Data, type Report } from './admin-status.ts';
import { mount } from './admin-status.mount.ts';

/** The endpoint's answer, as the page keeps it. */
export async function readStatus(): Promise<Pick<Data, 'status' | 'error' | 'report'>> {
  const res = await api('/api/admin/status');
  return { status: res.status, error: typeof res.body?.error === 'string' ? res.body.error : '', report: res.ok ? res.body as Report : null };
}

export default page<Data>({
  load: async ctx => {
    const here = Boolean(signInHere());
    if (ctx.me === null) return { signInHere: here, status: 401, error: '', report: null, core: null };
    const [answer, core] = await Promise.all([readStatus(), store.pack(CORE, readCore).catch(() => null)]);
    return { signInHere: here, ...answer, core };
  },
  title: ctx => `${ctx.t('Admin')} · ${ctx.t('Status')}`,
  render: (ctx, d) => render(ctx, d),
  mount: (root, ctx, d) => mount(root, ctx, d),
});
