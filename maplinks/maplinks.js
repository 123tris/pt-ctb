// The bot's map links. Instead of osu!'s address the bot posts https://ptcatch.com/b/<map id> (functions/b/[id].js),
// and whoever clicks it decides where it takes them, since Discord can't tell anyone who clicked: the map's page here
// (the default), or osu!'s page for it. The choice is this browser's `maplinks` cookie, which /maplinks/<osu|ptcatch>
// sets (functions/maplinks/[choice].js): from a map page the first time a bot link lands there (?via=bot), from the
// link the bot's !maplinks gives, opened from Discord so it lands in the browser Discord opens links in, or from the
// Settings page, which asks with a POST and stays where it is. A cookie, so the /b/ Function can read it and answer with
// a redirect at once; set by the server rather than by script, so Safari keeps it longer than 7 days. Nothing on the
// site writes document.cookie: Settings reads the choice there and switches it through /maplinks/<choice> too.
//
// A map the site has nothing on (no plays here, no challenge running on it) goes to osu! whatever the choice: the page
// here would be empty, a detour on the way to osu!.
//
// The bot's link also says why it was posted: ?from=<reason> (a score card, an overtake, a bounty…) and, for a play,
// ?p=<osu! id> of whose it is. Both go on to the map's page here, which says where the visitor came from and marks that
// player's row (web/src/views/map.ts); osu! is given neither.

import { hashedName } from '../assets/js/core/data-name.js';

export const COOKIE = 'maplinks';

/** Where map links can go: the map's page here, or osu!'s. */
export const CHOICES = Object.freeze(['ptcatch', 'osu']);

/** 400 days, the longest a browser keeps a cookie. Each click on a bot link starts it again. */
export const MAX_AGE = 400 * 86400;

/** osu!'s page for a map (a difficulty), in the catch ruleset, so a convert shows its catch leaderboard. */
export const osuMap = id => `https://osu.ppy.sh/beatmaps/${id}?mode=fruits`;

/** Why the bot posted a map link (PT-CTB-Discord-Bot Services/MapLinks.cs, the From* names). */
export const REASONS = Object.freeze(['card', 'board', 'overtake', 'bounty', 'hill', 'week', 'duel', 'preview']);

/** A map id from an address's text: 1 to 10 digits, above 0 and within osu!'s ids (32-bit); else null. */
export function mapId(text) {
  const s = String(text ?? '');
  if (!/^\d{1,10}$/.test(s)) return null;
  const id = Number(s);
  return id > 0 && id <= 2147483647 ? id : null;
}

/** The visitor's choice from a Cookie header (or document.cookie): 'osu', 'ptcatch', or null for none. */
export function choiceOf(cookies) {
  for (const part of String(cookies ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === COOKIE) {
      const value = part.slice(at + 1).trim();
      return CHOICES.includes(value) ? value : null;
    }
  }
  return null;
}

/** The Set-Cookie header that keeps `choice` in this browser for MAX_AGE; `secure` is off only for plain http (localhost). */
export const choiceCookie = (choice, secure = true) =>
  `${COOKIE}=${choice}; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;

/**
 * Whether the site has a page worth opening for map `id`, from the published data at `base` (CONFIG.data) read with
 * `fetchJson(url)`: plays on it (its bucket, maps/<id % 128>.json), or a challenge running on it (the map of the week,
 * King of the hill's pool, an open bounty). Rejects when meta.json or the bucket can't be read.
 */
export async function siteHasMap(id, base, fetchJson) {
  const meta = await fetchJson(new URL('meta.json', base).href);
  if (meta?.week?.map === id || (meta?.hill?.pool ?? []).some(slot => Array.isArray(slot) && slot[2] === id)) return true;
  const read = name => (meta?.files?.[name] ? fetchJson(new URL(hashedName(name, meta.files[name]), base).href) : Promise.resolve(null));
  if ((await read(`maps/${id % 128}.json`))?.[id]) return true;
  return Boolean((await read('bounties.json').catch(() => null))?.maps?.[id]);
}

/** The bot's reason for a link, { from, p }, from its address's ?from= and ?p=: each only when it's one the site knows. */
export function reasonOf(searchParams) {
  const from = searchParams?.get('from'), p = mapId(searchParams?.get('p'));
  return { from: REASONS.includes(from) ? from : null, p: from && REASONS.includes(from) ? p : null };
}

/**
 * Where /b/<id> sends a visitor whose choice is `choice` ('osu', 'ptcatch' or null): osu!'s page for 'osu'; otherwise the
 * map's page here, unless `has()` (siteHasMap) says the site has nothing on the map, or can't say: then osu!'s too. A
 * visitor who hasn't chosen gets ?via=bot, so the map page offers them the choice (web/src/views/map.ts). The bot's
 * reason (`reason`, reasonOf()) goes with them to the map's page.
 */
export async function destination(id, choice, has, reason = {}) {
  if (choice === 'osu') return osuMap(id);
  const known = await Promise.resolve().then(has).catch(() => false);
  if (!known) return osuMap(id);
  const query = new URLSearchParams();
  if (choice !== 'ptcatch') query.set('via', 'bot');
  if (reason.from) query.set('from', reason.from);
  if (reason.from && reason.p) query.set('p', String(reason.p));
  return query.size ? `/map/${id}?${query}` : `/map/${id}`;
}

/** A redirect to `to` (a path here or another site's address), never cached, setting `cookie` when there is one. */
function redirect(to, base, cookie) {
  const headers = new Headers({ Location: new URL(to, base).href, 'Cache-Control': 'private, no-store' });
  if (cookie) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}

/**
 * GET /b/<id> (functions/b/[id].js, and tools/serve.mjs locally): a redirect to the map's page here or osu!'s, with
 * `data` the data's address and `fetchJson` how to read it. Never cached, since it depends on the visitor's cookie; their
 * choice is set again with it, so it lasts 400 days from their last click. Null for an id that's no map id.
 */
export async function mapLink(request, id, { data, fetchJson }) {
  const map = mapId(id);
  if (map === null) return null;
  const url = new URL(request.url);
  const choice = choiceOf(request.headers.get('Cookie'));
  const to = await destination(map, choice, () => siteHasMap(map, data, fetchJson), reasonOf(url.searchParams));
  return redirect(to, url, choice && choiceCookie(choice, url.protocol === 'https:'));
}

/**
 * Where /maplinks/<choice> lands without a map to show, once it's kept the choice: the Settings page's map links, which
 * show it and say it's saved (web/src/views/settings.mount.ts reads the #).
 */
export const LANDING = '/settings#map-links';

/**
 * /maplinks/<choice> (functions/maplinks/[choice].js, and tools/serve.mjs locally) keeps the choice in this browser.
 * A GET, a link followed (?map=<id> from a map page, or the bot's !maplinks), then shows it at work: the map by the new
 * choice (/b/<id>, with the bot's ?from= and ?p= when the map page passed them on) when ?map= names one, else the
 * Settings page (LANDING). An unknown choice changes nothing, and lands
 * on Settings as it is.
 * A POST is the Settings page switching in place: 204 and the cookie, nothing to show; 404 for an unknown choice.
 */
export function chooseLinks(request, choice) {
  const url = new URL(request.url);
  const cookie = CHOICES.includes(choice) ? choiceCookie(choice, url.protocol === 'https:') : null;
  if (request.method === 'POST') {
    const headers = new Headers({ 'Cache-Control': 'private, no-store' });
    if (cookie) headers.append('Set-Cookie', cookie);
    return new Response(null, { status: cookie ? 204 : 404, headers });
  }
  const map = mapId(url.searchParams.get('map'));
  // The bot's reason, when the map page asked on the way in, goes on with the map.
  const { from, p } = reasonOf(url.searchParams);
  const reason = from ? `?${new URLSearchParams({ from, ...(p ? { p: String(p) } : {}) })}` : '';
  return redirect(map ? `/b/${map}${reason}` : cookie ? LANDING : '/settings', url, cookie);
}
