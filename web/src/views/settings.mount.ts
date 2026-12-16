// The Settings page's browser half (settings.ts draws it): each control changes its setting at once and says so, with
// "Saved." beside its heading for a moment and through the live region. Map links ask the server, which keeps the
// choice as a cookie (POST /maplinks/<choice>: maplinks/maplinks.js), and the page stays as it is; should that fail,
// the address does it the long way round (GET /maplinks/<choice>, which comes back to /settings#map-links). Signed in,
// they go on the osu! account too, as do the score cards and receipts (client/account.ts). A language that changes the
// one shown reloads the page in it, back on the language with the focus there. The player's region asks the site's own
// endpoint (client/regions.ts), and goes back to what it was when that refuses.

import type { Ctx } from '../kernel/ctx.ts';
import { M } from '../kernel/model.ts';
import type { MapMeta } from '../ui/maps.ts';
import { store } from '../client/boot.ts';
import { announce, setMotion } from '../client/ui.ts';
import { lang, langShownBy, setLang } from '../client/i18n.ts';
import { hearVolume, setPreviewVolume } from '../client/preview.ts';
import { signOut } from '../client/you.ts';
import { myRequests, session, wireShield } from '../client/bananas.ts';
import { saveRegion } from '../client/regions.ts';
import { saveAccountSetting } from '../client/account.ts';
import { choiceOf } from '../../../maplinks/maplinks.js';
import { wireCounting } from './privacy.mount.ts';
import { countingSection, percent } from './settings.ts';

/** How long "Saved." stays beside a heading. */
const SAVED_MS = 3000;
/** How long a run of changes (arrow keys on a choice or the slider) has to stop before "Saved." is said aloud. */
const SAY_MS = 400;

/**
 * The setting the page reloads or comes back to (a language, or map links the long way round) and the value picked
 * there: this tab's storage, "language=pt".
 */
const BACK = 'ptctb:settings-back';
const BACK_TO = new Set(['map-links', 'language']);
function remember(id: string, value: string): void {
  try { sessionStorage.setItem(BACK, `${id}=${value}`); } catch { /* storage blocked: back at the top instead */ }
}
function takeBack(): { id: string; value: string } | null {
  try {
    const [id, value = ''] = (sessionStorage.getItem(BACK) ?? '').split('=');
    sessionStorage.removeItem(BACK);
    return BACK_TO.has(id) ? { id, value } : null;
  } catch { return null; }
}

/** After Sign out the page is drawn again in place (client/you.ts): the focus goes to the account's sign-in. */
let afterSignOut = false;

/** The map of the week's set, for the Listen beside the volume: challenges.json, as the Challenges pages read it. */
async function weekSet(): Promise<number | null> {
  const c = await store.json<{ week?: { map: number } | null; maps?: Record<string, MapMeta> }>('challenges.json');
  return (c.week && c.maps?.[c.week.map]?.[M.SET]) || null;
}

export function mount(root: HTMLElement, ctx: Ctx, isCurrent: () => boolean): void {
  const { t } = ctx;

  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let saying: ReturnType<typeof setTimeout> | undefined;
  /** "Saved." beside the setting `id`'s heading for a moment, said aloud once a run of changes stops. */
  const saved = (id: string) => {
    const mark = root.querySelector(`#${id} .saved`);
    if (mark) {
      mark.classList.add('on');
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => mark.classList.remove('on'), SAVED_MS));
    }
    clearTimeout(saying);
    saying = setTimeout(() => { if (isCurrent()) announce(t('Saved.')); }, SAY_MS);
  };
  /** Calls `pick(value)` when a radio of the group in `id` is checked. */
  const onPick = (id: string, pick: (value: string) => void) => root.querySelector(`#${id}`)?.addEventListener('change', e => {
    const input = e.target as HTMLInputElement;
    if (input.type === 'radio' && input.checked) pick(input.value);
  });

  // Map links: only the server sets the cookie (Safari keeps a script's 7 days, the server's 400). One ask at a time,
  // so the last choice is the one kept; anything but its 204 with the cookie in place goes the long way round.
  let asking = Promise.resolve();
  onPick('map-links', value => {
    asking = asking.then(async () => {
      // On the account first (signed in), so the long way round below can't lose it.
      if (session() && root.querySelector('#score-style')) await saveAccountSetting('mapLinks', value === 'osu' ? 'osu' : 'ptcatch').catch(() => false);
      try {
        const res = await fetch(`/maplinks/${value}`, { method: 'POST' });
        if (res.status === 204 && choiceOf(document.cookie) === value) return saved('map-links');
      } catch { /* offline, or no Function here (a static copy): the address tries */ }
      if (!isCurrent()) return;
      remember('map-links', value);
      location.assign(`/maplinks/${value}`);
    }).catch(() => {});
  });

  // The language: a choice that changes the one shown reloads the page, so the arrow keys only move between the choices,
  // and Space, Enter or a click picks one (selection doesn't follow the focus where it changes the whole page).
  const languages = root.querySelector<HTMLElement>('#language');
  languages?.addEventListener('keydown', e => {
    const radios = [...languages.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    const at = radios.indexOf(document.activeElement as HTMLInputElement);
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key];
    if (at < 0 || e.altKey || e.ctrlKey || e.metaKey || (!step && e.key !== 'Enter')) return;
    e.preventDefault();
    if (step) radios[(at + step + radios.length) % radios.length].focus();
    else radios[at].click();
  });
  onPick('language', value => {
    const reloads = langShownBy(value) !== lang;
    if (reloads) remember('language', value);
    setLang(value);
    if (!reloads) saved('language');
  });

  onPick('motion', value => {
    setMotion(value === 'reduce' ? 'reduce' : null);
    saved('motion');
  });

  // The volume follows the thumb on screen and in a clip playing now, and is kept once it's let go.
  const volume = root.querySelector<HTMLInputElement>('#preview-volume');
  const out = root.querySelector<HTMLElement>('#preview-volume-out');
  volume?.addEventListener('input', () => {
    const n = Number(volume.value);
    const text = percent(ctx, n);
    volume.closest<HTMLElement>('.range')?.style.setProperty('--hi', `${n}%`);
    volume.setAttribute('aria-valuetext', text);
    if (out) out.textContent = text;
    hearVolume(n / 100);
  });
  volume?.addEventListener('change', () => {
    setPreviewVolume(Number(volume.value) / 100);
    saved('previews');
  });
  // Listen beside it plays the map of the week's clip (client/preview.ts takes the click), once its set is known.
  // Without one (no week yet, or the data out of reach) the button goes.
  const sample = root.querySelector<HTMLButtonElement>('#preview-try');
  if (sample) {
    weekSet().catch(() => null).then(set => {
      if (!set) return sample.remove();
      sample.dataset.preview = String(set);
      sample.disabled = false;
    });
  }

  // Signing out draws the page again, signed out (client/you.ts); the focus goes to what's in the account's place.
  root.querySelector('[data-signout]')?.addEventListener('click', () => {
    afterSignOut = true;
    signOut();
  });
  if (afterSignOut) {
    afterSignOut = false;
    const account = root.querySelector<HTMLElement>('#account');
    const target = account?.querySelector<HTMLElement>('[data-signin]') ?? account?.querySelector<HTMLElement>('h2');
    if (target && !target.matches('button')) target.tabIndex = -1;
    target?.focus();
  }

  // The region: kept as it's picked, one ask at a time so the last pick is the one kept. A refusal puts the picker back
  // on what the site has and says why under it.
  const region = root.querySelector<HTMLSelectElement>('#region-pick');
  const regionError = root.querySelector<HTMLElement>('#region-error');
  let keeping = Promise.resolve();
  region?.addEventListener('change', () => {
    const picked = region.value;
    keeping = keeping.then(async () => {
      if (!ctx.me || picked === region.dataset.was) return;
      const kept = await saveRegion(ctx.me, picked);
      if (!isCurrent()) return;
      if (regionError) { regionError.textContent = kept.message; regionError.hidden = kept.ok; }
      if (kept.ok) {
        region.dataset.was = picked;
        // Theirs now, whatever it started as.
        root.querySelector('#region-from')?.remove();
        saved('region');
      } else if (region.value === picked) region.value = region.dataset.was ?? '';
    }).catch(() => {});
  });
  // A link to the picker (a profile's "Add your region"): the focus on it, and the # dropped as for map links.
  if (location.hash === '#region' && region) {
    history.replaceState(history.state, '', location.pathname + location.search);
    region.scrollIntoView({ block: 'center' });
    region.focus({ preventScroll: true });
  }

  // The snipe shield, as the profile has it: off limits while a change waits for the bot, read from the player's
  // requests.
  const shield = wireShield(root, ctx);
  if (shield) {
    const read = async () => {
      if (!isCurrent()) { window.removeEventListener('ptctb:requests', read); return; }
      const list = await myRequests();
      if (isCurrent() && list) shield.update(list);
    };
    read();
    window.addEventListener('ptctb:requests', read);
  }

  // Score cards and receipts, kept on the osu! account (and passed to the bot). A change that doesn't go through puts
  // the choice back and says so in the setting's note.
  const failed = (id: string) => {
    const note = root.querySelector<HTMLElement>(`#${id} .small.faint`);
    if (note) note.textContent = t('That didn’t go through. Try again in a moment.');
  };
  let lastStyle = root.querySelector<HTMLInputElement>('#score-style input:checked')?.value ?? 'classic';
  onPick('score-style', value => {
    saveAccountSetting('scoreStyle', value as 'classic' | 'bathbot' | 'sleek').catch(() => false).then(ok => {
      if (!isCurrent()) return;
      if (ok) { lastStyle = value; saved('score-style'); return; }
      const back = root.querySelector<HTMLInputElement>(`#score-style input[value="${lastStyle}"]`);
      if (back) back.checked = true;
      failed('score-style');
    });
  });
  const receipts = root.querySelector<HTMLButtonElement>('#receipts-switch');
  receipts?.addEventListener('click', async () => {
    if (receipts.getAttribute('aria-disabled') === 'true') return;
    const on = receipts.getAttribute('aria-checked') !== 'true';
    receipts.setAttribute('aria-disabled', 'true');
    const ok = await saveAccountSetting('receipts', on ? 'on' : 'off').catch(() => false);
    if (!isCurrent()) return;
    receipts.removeAttribute('aria-disabled');
    if (!ok) return failed('receipts');
    receipts.setAttribute('aria-checked', on ? 'true' : 'false');
    receipts.querySelector('.switch-state')!.textContent = on ? t('On') : t('Off');
    saved('receipts');
  });

  // Usage counting, as the privacy page has it.
  const counting = root.querySelector<HTMLElement>('#counting');
  if (counting) wireCounting(counting, ctx, (block, said) => countingSection(ctx, block, said));

  // Back from a reload this page asked for (a language), or from map links the long way round: the focus on the choice,
  // and "Saved." if what's checked now is what was picked (storage or cookies can be blocked). From /maplinks/<choice>
  // with no map to show (the bot's !maplinks), "Saved." on map links: the server lands there only once it's kept the
  // choice. The address drops the #, so a reload doesn't say it again.
  const back = takeBack();
  if (back) {
    const checked = root.querySelector<HTMLInputElement>(`#${back.id} input:checked`);
    checked?.focus();
    if (checked?.value === back.value) saved(back.id);
  }
  if (location.hash === '#map-links') {
    history.replaceState(history.state, '', location.pathname + location.search);
    if (!back) saved('map-links');
  }
}
