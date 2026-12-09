// /challenge/:id for the app's router: a community challenge's own page (views/challenge.ts), and /challenge/new, the
// form that makes one (views/challenge-new.ts). The challenge, the list and the creator's limits come from the site's
// endpoints (client/challenges.ts), which a copy of the site may not have (each page says so); players from the core
// pack; the creator's wallet from economy.json. The new client's only: there's no old page for either.

import { page, type RouterPage } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { signInHere } from '../client/bananas.ts';
import { challengesApi } from '../client/challenges.ts';
import { NotFound } from '../kernel/store.ts';
import { readCore } from '../gen/packs.ts';
import { CORE } from '../routes.ts';
import type { Wallet } from '../ui/bananas.ts';
import type { Brief, Full } from '../ui/challenge.ts';
import * as view from '../views/challenge.ts';
import { mount } from '../views/challenge.mount.ts';
import * as creator from '../views/challenge-new.ts';
import { mount as mountCreator } from '../views/challenge-new.mount.ts';

const players = () => store.pack(CORE, readCore).then(core => core.players);

/** economy.json's wallets once the bot has started Bananas; null before that, or when it can't be read. */
const wallets = (): Promise<{ players?: Record<string, Wallet> } | null> => store.hasJson('economy.json')
  .then(has => (has ? store.json<{ players?: Record<string, Wallet> }>('economy.json') : null)).catch(() => null);

const one = page<view.Data>({
  load: async (_, { params }) => {
    if (!/^[1-9]\d{0,8}$/.test(params.id ?? '')) throw new NotFound(`challenge ${params.id}`);
    const id = Number(params.id);
    const [list, res] = await Promise.all([players(), challengesApi(`/api/challenges/${id}`)]);
    if (res.status === 404) throw new NotFound(`challenge ${id}`);
    if (!res.ok) return { players: list, id, challenge: null, trouble: res.status === 503 ? 'off' : 'down', left: 0, stale: false };
    return { players: list, id, challenge: res.body.challenge as Full, trouble: null, left: res.body.left ?? 0, stale: Boolean(res.body.stale) };
  },
  title: (ctx, data) => view.title(ctx, data),
  render: (ctx, data) => view.render(ctx, data),
  mount: (root, ctx, data, { isCurrent }) => mount(root, ctx, data, isCurrent),
});

const create = page<creator.Data>({
  load: async ctx => {
    const me = ctx.me;
    // Signed out, the page only asks for a sign-in: nothing to read but the players.
    const [list, res, economy] = await Promise.all([players(), me !== null ? challengesApi('/api/challenges') : null, me !== null ? wallets() : null]);
    const mine = res?.ok ? (res.body.challenges as Brief[]).filter(c => c.creator === me && !c.house && (c.status === 'open' || c.status === 'pending')).length : 0;
    return {
      players: list, signInHere: Boolean(signInHere()), trouble: !res || res.ok ? null : res.status === 503 ? 'off' : 'down',
      bananas: Boolean(res?.ok && res.body.bananas), running: mine, wallet: me !== null ? economy?.players?.[me] ?? null : null,
    };
  },
  title: ctx => creator.title(ctx),
  render: (ctx, data) => creator.render(ctx, data),
  mount: (root, ctx, data, { isCurrent }) => mountCreator(root, ctx, data, isCurrent),
});

const route: RouterPage = (root, args) => (args.params.id === 'new' ? create(root, args) : one(root, args));
export default route;
