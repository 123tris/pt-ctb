// Everything under /tournament for the app's router:
//   /tournament/new               the organiser's form (views/tournament-new.ts)
//   /tournament/:id               a tournament: its overview, and /bracket, /pools, /teams (views/tournament.ts).
//                                 While it is still its organiser's draft, the organiser gets the form here instead.
//   /tournament/:id/match/:n      a match (views/tournament-match.ts)
//   /tournament/:id/pool/:round   the pool builder for a round (views/tournament-pool.ts)
// The tournament comes from the site's endpoints (client/tournaments.ts), which a copy of the site may not have (each
// page says so); players from the core pack; a played match's maps and scores from its duel's file; the builder's maps
// from pools.json; a wallet from economy.json. The new client's only: there's no old page for any of them.

import { page, type RouterPage } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { signInHere } from '../client/bananas.ts';
import { tournamentsApi, type Brief, type ListBody, type OneBody } from '../client/tournaments.ts';
import { NotFound } from '../kernel/store.ts';
import { duelFile } from '../kernel/model.ts';
import { readCore } from '../gen/packs.ts';
import { CORE } from '../routes.ts';
import type { Wallet } from '../ui/bananas.ts';
import type { DuelPage } from '../ui/duels.ts';
import type { Tab, Trouble } from '../ui/tournaments.ts';
import * as view from '../views/tournament.ts';
import { mount as mountView } from '../views/tournament.mount.ts';
import * as creator from '../views/tournament-new.ts';
import { mount as mountCreator } from '../views/tournament-new.mount.ts';
import * as matchView from '../views/tournament-match.ts';
import { mount as mountMatch } from '../views/tournament-match.mount.ts';
import * as poolView from '../views/tournament-pool.ts';
import { mount as mountPool } from '../views/tournament-pool.mount.ts';

const players = () => store.pack(CORE, readCore).then(core => core.players);

/** The visitor's wallet from economy.json, or null: signed out, no bananas yet, or it can't be read. */
const wallet = (me: number | null): Promise<Wallet | null> => (me === null ? Promise.resolve(null) : store.hasJson('economy.json')
  .then(has => (has ? store.json<{ players?: Record<string, Wallet> }>('economy.json') : null)).then(file => file?.players?.[me] ?? null).catch(() => null));

/** The page again from the start, with what the endpoints have now. */
const reload = () => { window.dispatchEvent(new Event('routechange')); };

const idOf = (v: string | undefined, what: string): number => {
  if (!/^[1-9]\d{0,8}$/.test(v ?? '')) throw new NotFound(`${what} ${v}`);
  return Number(v);
};

/** A tournament as the endpoints have it: the body, or what kept it from loading (a 404 is "none to show you"). */
async function one(id: number): Promise<{ body: OneBody | null; trouble: Trouble }> {
  const res = await tournamentsApi(`/api/tournaments/${id}`);
  // None by that number, or none this visitor may see (a draft, or one waiting for the bot): the page says so itself.
  if (res.status === 404) return { body: null, trouble: 'none' };
  if (!res.ok || !res.body?.tournament) return { body: null, trouble: res.status === 503 ? 'off' : 'down' };
  return { body: res.body as unknown as OneBody, trouble: null };
}

/** Another tournament of the visitor's that isn't over (one at a time), from the list. */
const otherOf = (list: ListBody | null, me: number | null, but: number | null): number | null =>
  ((list?.tournaments ?? []) as Brief[]).find(b => b.creator === me && b.id !== but && b.status !== 'finished' && b.status !== 'cancelled')?.id ?? null;

// ---- /tournament/:id and its tabs; a draft is its organiser's form ---------------------------------------------------

type Shown = { form: false; data: view.Data } | { form: true; data: creator.Data };
const TABS: readonly string[] = ['bracket', 'pools', 'teams'];

const tournament = page<Shown>({
  load: async (ctx, { params, query }) => {
    const id = idOf(params.id, 'tournament');
    if (params.tab !== undefined && !TABS.includes(params.tab)) throw new NotFound(`tournament ${id}/${params.tab}`);
    if (params.sub !== undefined) throw new NotFound(`tournament ${id}/${params.tab}/${params.sub}`);
    // Only entry and draft actions use the wallet. Don't wait for economy.json to switch tabs.
    const [list, { body, trouble }, purse] = await Promise.all([players(), one(id), params.tab ? null : wallet(ctx.me)]);
    if (body && body.tournament.status === 'draft' && body.you?.organiser) {
      // Its organiser's draft: the form. The list says whether another tournament of theirs is still going.
      const all = await tournamentsApi('/api/tournaments');
      return {
        form: true,
        data: {
          players: list, signInHere: Boolean(signInHere()), trouble: null, bananas: body.bananas, draft: body.tournament,
          other: otherOf(all.ok ? (all.body as unknown as ListBody) : null, ctx.me, id), wallet: params.tab ? await wallet(ctx.me) : purse, now: body.now,
        },
      };
    }
    const round = Number(query.round);
    return {
      form: false,
      data: {
        players: list, id, body, trouble, tab: (params.tab ?? 'overview') as Tab, round: Number.isSafeInteger(round) && round > 0 ? round : null,
        signInHere: Boolean(signInHere()), wallet: purse, matches: query.matches,
      },
    };
  },
  title: (ctx, shown) => (shown.form ? creator.title(ctx, shown.data) : view.title(ctx, shown.data)),
  render: (ctx, shown) => (shown.form ? creator.render(ctx, shown.data) : view.render(ctx, shown.data)),
  mount: (root, ctx, shown, { isCurrent }) => (shown.form ? mountCreator(root, ctx, shown.data, isCurrent, reload) : mountView(root, ctx, shown.data, isCurrent, reload)),
});

// ---- /tournament/new ---------------------------------------------------------------------------------------------------

const create = page<creator.Data>({
  load: async (ctx, { params }) => {
    if (params.tab !== undefined) throw new NotFound(`tournament new/${params.tab}`);
    const me = ctx.me;
    // Signed out, the page only asks for a sign-in: nothing to read but the players.
    const [list, res, purse] = await Promise.all([players(), me !== null ? tournamentsApi('/api/tournaments') : null, wallet(me)]);
    const body = res?.ok ? (res.body as unknown as ListBody) : null;
    return {
      players: list, signInHere: Boolean(signInHere()), trouble: !res || res.ok ? null : res.status === 503 ? 'off' : 'down',
      bananas: Boolean(body?.bananas), draft: null, other: otherOf(body, me, null), wallet: purse, now: body?.now ?? ctx.now(),
    };
  },
  title: (ctx, data) => creator.title(ctx, data),
  render: (ctx, data) => creator.render(ctx, data),
  mount: (root, ctx, data, { isCurrent }) => mountCreator(root, ctx, data, isCurrent, reload),
});

// ---- /tournament/:id/match/:n ------------------------------------------------------------------------------------------

const match = page<matchView.Data>({
  load: async (_, { params }) => {
    const id = idOf(params.id, 'tournament');
    const n = idOf(params.sub, 'match');
    const [list, { body, trouble }] = await Promise.all([players(), one(id)]);
    // A played match's maps and scores are its duel's, once the bot's update has published it.
    const duelId = body?.tournament.matches.find(m => m.n === n)?.duel ?? null;
    const name = duelId ? duelFile(duelId) : null;
    const file = name ? await store.hasJson(name).then(has => (has ? store.json<DuelPage>(name) : null)).catch(() => null) : null;
    return { players: list, id, n, body, trouble, duel: (duelId && file?.duels[duelId]) || null, maps: file?.maps ?? {} };
  },
  title: (ctx, data) => matchView.title(ctx, data),
  render: (ctx, data) => matchView.render(ctx, data),
  mount: (root, ctx, data, { isCurrent }) => mountMatch(root, ctx, data, isCurrent, reload),
});

// ---- /tournament/:id/pool/:round ---------------------------------------------------------------------------------------

const pool = page<poolView.Data>({
  load: async (_, { params }) => {
    const id = idOf(params.id, 'tournament');
    const n = idOf(params.sub, 'round');
    const [{ body, trouble }, pools] = await Promise.all([
      one(id),
      store.hasJson('pools.json').then(has => (has ? store.json<poolView.PoolsFile>('pools.json') : null)).catch(() => null),
    ]);
    return { id, n, body, trouble, pools: pools && Array.isArray(pools.maps) ? { ...pools, tournaments: pools.tournaments ?? [], banned: pools.banned ?? [] } : null };
  },
  title: (ctx, data) => poolView.title(ctx, data),
  render: (ctx, data) => poolView.render(ctx, data),
  mount: (root, ctx, data, { isCurrent }) => mountPool(root, ctx, data, isCurrent),
});

const route: RouterPage = (root, args) => {
  const { id, tab } = args.params;
  if (id === 'new') return create(root, args);
  if (tab === 'match') return match(root, args);
  if (tab === 'pool') return pool(root, args);
  return tournament(root, args);
};
export default route;
