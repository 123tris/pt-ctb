// "Sign in with osu!", the one ptcatch.com has (signin/oauth.js is the server's side of it, shared by every copy of the
// site): /auth/login sends the browser to osu!, which sends it back to /#signin?id=…&name=…&state=…. The answer only
// counts with the one-time `state` this browser has just made, so a crafted link can't sign anyone in as someone else.
// It also carries a session for the site's own endpoints. Nothing here asks those for anything, so it isn't kept.

import { read, write } from './state.js';

const FOR = 15 * 60 * 1000;

/** Only where the build says so (build.mjs): osu! sends people back to the site's own addresses and no other. */
export const canSignIn = document.documentElement.dataset.canSignIn === '1';

export function signIn() {
  const state = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  write('signin', { state, back: location.pathname + location.search, at: Date.now() });
  location.assign(`/auth/login?state=${state}`);
}

/** When the page has just come back from osu!: who that was, { id, name }, or { error }. Puts the page they left in the address. */
export function backFromOsu() {
  if (!location.hash.startsWith('#signin?')) return null;
  const said = new URLSearchParams(location.hash.slice('#signin?'.length)), asked = read('signin', null), id = Number(said.get('id'));
  write('signin', undefined);
  try { history.replaceState(null, '', asked?.back || '/'); } catch { history.replaceState(null, '', '/'); }
  if (!asked || asked.state !== said.get('state') || Date.now() - asked.at > FOR) return { error: 'stale' };
  if (said.get('error')) return { error: said.get('error') };
  return Number.isSafeInteger(id) && id > 0 ? { id, name: said.get('name') ?? '' } : { error: 'osu' };
}
