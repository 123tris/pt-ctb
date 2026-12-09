// Players' regions in the browser (regions/api.js, functions/api/regions/): everyone's, which any page can read, and
// the signed-in player's own, which Settings changes. ui/regions.ts draws them.
//
// Regions come from the site's own endpoint, not the data files, so no page waits for them: a page draws from
// knownRegions() (what this visit has read already, so moving between pages shows them at once) and its mount adds them
// when loadRegions() answers. Only an address that asks for a region (?region=porto) waits, since its first paint
// depends on them. A copy of the site without the endpoint has none: every page draws as it did before regions.

import { text } from './i18n.ts';
import { api } from './bananas.ts';
import { isRegion, type Regions } from '../ui/regions.ts';

/** How long what was read is shown before it's read again: a region changes rarely, and never by itself. */
const FRESH_MS = 5 * 60 * 1000;
/** How long the site gets to answer before a page goes on without regions. */
const READ_TIMEOUT_MS = 4000;

let known: Map<number, string> | null = null;
/** The players whose region is still the starting one from osu!world (regions/osuworld.js). */
let imported = new Set<number>();
let readAt = 0;
let reading: Promise<Regions | null> | null = null;

/** Everyone's regions as this visit last read them, or null when it hasn't (or the site has none). */
export const knownRegions = (): Regions | null => known;

/** Whether a player's region is the one osu!world gave them, which they haven't picked themself (as last read). */
export const isImported = (id: number): boolean => imported.has(id);

async function read(): Promise<Regions | null> {
  try {
    // A page that waits for the regions (Settings, Records, an address with ?region=) doesn't wait long.
    const res = await fetch('/api/regions', { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
    const body = res.ok ? await res.json() : null;
    if (!body || typeof body.regions !== 'object' || !body.regions) return known;
    const regions = new Map<number, string>();
    for (const [id, code] of Object.entries(body.regions)) if (isRegion(code)) regions.set(Number(id), code as string);
    known = regions;
    imported = new Set(Array.isArray(body.imported) ? body.imported.map(Number) : []);
    readAt = Date.now();
  } catch { /* offline, or no Function here (a static copy): what's known, if anything */ }
  return known;
}

/** Everyone's regions, read from the site unless that was done in the last few minutes; null when it has none. */
export function loadRegions(): Promise<Regions | null> {
  if (known && Date.now() - readAt < FRESH_MS) return Promise.resolve(known);
  reading ??= read().finally(() => { reading = null; });
  return reading;
}

/** The endpoint's refusals by code (regions/api.js), in words. */
const CODES: Readonly<Record<string, string>> = /* i18n */ {
  bad_region: 'Pick one of the regions on the list, or none.',
  data_unavailable: 'The site’s data couldn’t be read just now. Try again in a minute.',
  not_pt: 'Only PT players on the site have a region: your osu! account isn’t in its list of Portuguese players.',
};

/**
 * Keeps the signed-in player's region (a code on the list, or '' for none): { ok, message }, the message saying what
 * went wrong. Once kept, every page of this visit shows it.
 */
export async function saveRegion(me: number, code: string): Promise<{ ok: boolean; message: string }> {
  const { t } = text();
  const res = await api('/api/regions/mine', { method: 'PUT', body: { region: code || null } });
  if (res.ok) {
    if (code) known?.set(me, code); else known?.delete(me);
    imported.delete(me);
    return { ok: true, message: '' };
  }
  const said = typeof res.body?.code === 'string' ? res.body.code : '';
  const message = res.status === 401 ? t('Your sign-in has run out. Sign in with osu! again.')
    : res.status === 0 ? t('The site couldn’t be reached. Check your connection and try again.')
      : Object.hasOwn(CODES, said) ? t(CODES[said])
        : res.status === 503 || res.status === 404 ? t('Regions aren’t set up on this copy of the site.')
          : t('That didn’t go through. Try again in a moment.');
  return { ok: false, message };
}
