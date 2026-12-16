// /settings for the app's router: this browser's settings (views/settings.ts), all of them the browser's to say, so
// read here. Nothing to fetch for a visitor who isn't signed in; signed in, the players the top bar loads for them
// anyway (client/players.ts: their name and avatar), economy.json (their wallet, for the snipe shield) and the players'
// regions (client/regions.ts, for their own). The new client's only: there's no old page, and nothing here needs packs.

import { page } from '../client/page.ts';
import { store } from '../client/boot.ts';
import { shellPlayers } from '../client/players.ts';
import { signInHere } from '../client/bananas.ts';
import { isImported, loadRegions } from '../client/regions.ts';
import { readAccountSettings } from '../client/account.ts';
import { trackingBlock } from '../client/track.ts';
import { browserLanguage, savedLang } from '../client/i18n.ts';
import { motionSetting } from '../client/ui.ts';
import { previewVolume } from '../client/preview.ts';
import { choiceOf } from '../../../maplinks/maplinks.js';
import { rowOf } from '../ui/players.ts';
import type { Wallet } from '../ui/bananas.ts';
import { render, title, type Account, type Data } from '../views/settings.ts';
import { mount } from '../views/settings.mount.ts';

/** economy.json's wallets once the bot has started Bananas; null before that, or when it can't be read. */
const wallets = (): Promise<{ players?: Record<string, Wallet> } | null> => store.hasJson('economy.json')
  .then(has => (has ? store.json<{ players?: Record<string, Wallet> }>('economy.json') : null)).catch(() => null);

/** The signed-in visitor (`me`) as Settings shows them, or null when nobody is signed in. */
async function account(me: number | null): Promise<Account | null> {
  if (!me) return null;
  const [players, economy, regions, settings] = await Promise.all([
    shellPlayers(), wallets(), loadRegions(), readAccountSettings().catch(() => null),
  ]);
  const wallet = economy?.players?.[me];
  // The shield is the wallet's once it's signed in, as the profile shows it (views/player.ts bananaSection()).
  return {
    players, row: players ? rowOf(players, me) : -1, shield: wallet?.s ? Boolean(wallet.sh) : null,
    region: regions ? regions.get(me) ?? '' : null, regionImported: isImported(me), settings,
  };
}

export default page<Data>({
  load: async ctx => ({
    // No cookie yet is the map's page here, as /b/ treats it (maplinks/maplinks.js destination()). Signed in, this
    // browser follows the account's choice once a visit (client/account.ts), so the two only differ for a moment.
    mapLinks: choiceOf(document.cookie) === 'osu' ? 'osu' : 'ptcatch',
    lang: savedLang(),
    browserLang: browserLanguage(),
    volume: previewVolume(),
    motion: motionSetting(),
    deviceReduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    account: await account(ctx.me),
    signInHere: signInHere(),
    block: trackingBlock(),
  }),
  title: ctx => title(ctx),
  render: (ctx, data) => render(ctx, data),
  mount: (root, ctx, _data, { isCurrent }) => mount(root, ctx, isCurrent),
});
