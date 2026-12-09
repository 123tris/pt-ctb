// The community challenges' endpoints in the browser (challenges/api.js, functions/api/challenges/): the list and a
// challenge's page, which anyone can read, and making or cancelling one, which need the session. Each answer is
// { ok, status, body }, as client/top10.ts gives them: 503 is a copy of the site without the endpoints, 401 a sign-in
// that ran out, 0 a site that couldn't be reached.

import { prefs } from './ui.ts';
import { text } from './i18n.ts';
import { session, type Answer } from './bananas.ts';

export type { Answer };

/** Asks the challenges' endpoints. Signed in, the session goes along; a refused session is forgotten. */
export async function challengesApi(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<Answer> {
  const s = session();
  if (method !== 'GET' && !s) return { ok: false, status: 401, body: {} };
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { ...(s ? { Authorization: `Bearer ${s.token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, body: {} };
  }
  const data = await res.json().catch(() => ({}));
  // Pages Functions not deployed on this copy: the static 404 (or the edge's HTML) instead of the endpoint's JSON.
  const status = res.status === 404 && !(data && typeof data === 'object' && 'error' in data) ? 503 : res.status;
  if (status === 401 && s) prefs.set('osuSession', null);
  return { ok: res.ok, status, body: data };
}

/**
 * The endpoints' refusals by code (challenges/api.js), in words: the server's own message is English and often more
 * exact (it names the limit), so English shows that, and Portuguese shows these.
 */
const CODES: Readonly<Record<string, string>> = /* i18n */ {
  bad_challenge: 'Something in the challenge isn’t right. Check the fields and try again.',
  not_yet: 'Challenges can’t be made here yet: the bot doesn’t take them on this copy of the site.',
  data_unavailable: 'The site’s data couldn’t be read just now. Try again in a minute.',
  not_pt: 'Only PT players on the site can make a challenge: your osu! account isn’t in its list of Portuguese players.',
  open_limit: 'You have 2 challenges running already. Wait for one to end, or cancel one.',
  day_limit: 'That’s 5 challenges today. Try again tomorrow.',
  not_found: 'There’s no such challenge.',
  not_yours: 'Only the player who made a challenge can cancel it.',
  over: 'That challenge is over already.',
  has_winners: 'Someone has won a prize in it already, so it runs to its end.',
};

/** What went wrong with a call, in words. */
export function problemText(res: Answer): string {
  const { t, lang } = text();
  if (res.status === 401) return t('Your sign-in has run out. Sign in with osu! again.');
  if (res.status === 503 && !res.body?.code) return t('Community challenges aren’t set up on this copy of the site.');
  if (res.status === 0) return t('The site couldn’t be reached. Check your connection and try again.');
  if (res.status === 429 && res.body?.code === 'requests_cap') return t('You have several requests waiting for the bot already. It takes them every 15 minutes; try again after.');
  const said = typeof res.body?.error === 'string' ? res.body.error : '';
  const code = typeof res.body?.code === 'string' ? res.body.code : '';
  if (lang !== 'en' && Object.hasOwn(CODES, code)) return t(CODES[code]);
  if (said) return said;
  if (Object.hasOwn(CODES, code)) return t(CODES[code]);
  return res.status === 403 ? t('You can’t do that.') : t('That didn’t go through. Try again in a moment.');
}
