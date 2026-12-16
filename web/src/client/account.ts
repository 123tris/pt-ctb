// Settings kept on the osu! account (economy/api.js, GET and POST /api/settings) rather than in one browser: where the
// bot's map links open, how the bot draws your score cards, and whether it DMs you a receipt for what you send from the
// site. The site keeps them and passes each change to the bot (a settings.set request); a change made in Discord
// (!maplinks, !scorestyle, !receipts) comes back with the bot's next ack. The bot keeps the same three
// (PT-CTB-Discord-Bot Data/AccountSettingsStore.cs).
//
// Map links also live in this browser's cookie, which /b/ reads (maplinks/maplinks.js): once a visit, a signed-in
// browser takes the account's choice, so one made on another device or in Discord applies here too.

import { api, session } from './bananas.ts';
import { choiceOf } from '../../../maplinks/maplinks.js';

export interface AccountSettings {
  mapLinks?: 'ptcatch' | 'osu';
  scoreStyle?: 'classic' | 'bathbot' | 'sleek';
  receipts?: 'on' | 'off';
}

/** The signed-in player's settings (only the ones they've chosen), or null signed out or when they can't be read. */
export async function readAccountSettings(): Promise<AccountSettings | null> {
  if (!session()) return null;
  const res = await api('/api/settings');
  return res.ok ? (res.body?.settings ?? {}) as AccountSettings : null;
}

/** Keeps one setting on the account: whether it went through. */
export async function saveAccountSetting<K extends keyof AccountSettings>(key: K, value: NonNullable<AccountSettings[K]>): Promise<boolean> {
  return (await api('/api/settings', { method: 'POST', body: { key, value } })).ok;
}

/** This tab's note that the map links have been compared with the account's this visit. */
const FOLLOWED = 'ptctb:maplinks-followed';

/**
 * Once a visit (this tab's session), signed in: this browser's map links take the account's choice (the server keeps
 * the cookie: POST /maplinks/<choice>), or, with none on the account yet, give it this browser's.
 */
export async function followAccountLinks(): Promise<void> {
  if (!session()) return;
  try {
    if (sessionStorage.getItem(FOLLOWED)) return;
    sessionStorage.setItem(FOLLOWED, '1');
  } catch {
    return; // storage blocked: not every page load
  }
  const settings = await readAccountSettings().catch(() => null);
  if (!settings) return;
  const here = choiceOf(document.cookie);
  if (settings.mapLinks && settings.mapLinks !== here) await fetch(`/maplinks/${settings.mapLinks}`, { method: 'POST' }).catch(() => {});
  else if (!settings.mapLinks && (here === 'osu' || here === 'ptcatch')) await saveAccountSetting('mapLinks', here).catch(() => false);
}
