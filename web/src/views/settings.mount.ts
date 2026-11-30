// The Settings page's browser half (settings.ts draws it): each control changes its setting at once. Map links go
// through the server, which keeps the choice as a cookie and comes back here (maplinks/maplinks.js), and a language
// that changes the one shown reloads the page in it; everything else changes in place.

import type { Ctx } from '../kernel/ctx.ts';
import { setPressed } from '../client/dom.ts';
import { setLang } from '../client/i18n.ts';
import { setMotion } from '../client/ui.ts';
import { setPreviewVolume } from '../client/preview.ts';
import { signOut } from '../client/you.ts';
import { myRequests, wireShield } from '../client/bananas.ts';
import { wireCounting } from './privacy.mount.ts';
import { countingSection, percent } from './settings.ts';

/** Calls `pick(value)` for a click on a choice that isn't the current one, in the section `id`, then presses it. */
function onChoice(root: HTMLElement, id: string, attr: string, pick: (value: string) => void): void {
  const section = root.querySelector<HTMLElement>(`#${id}`);
  const key = attr.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
  section?.addEventListener('click', e => {
    const button = (e.target as Element).closest?.<HTMLButtonElement>(`button[data-${attr}]`);
    if (!button || button.getAttribute('aria-pressed') === 'true') return;
    const value = button.dataset[key]!;
    pick(value);
    setPressed(section, attr, value);
  });
}

export function mount(root: HTMLElement, ctx: Ctx, isCurrent: () => boolean): void {
  // Only the server sets the cookie (Safari keeps it 400 days then, not 7): /maplinks/<choice> keeps it and comes back.
  onChoice(root, 'map-links', 'links', value => location.assign(`/maplinks/${value}`));
  onChoice(root, 'language', 'language', setLang);
  onChoice(root, 'motion', 'motion-pick', value => setMotion(value === 'reduce' ? 'reduce' : null));

  // The volume follows the thumb on screen, and is kept once it's let go.
  const volume = root.querySelector<HTMLInputElement>('#preview-volume');
  const out = root.querySelector<HTMLElement>('#preview-volume-out');
  volume?.addEventListener('input', () => {
    const text = percent(ctx, Number(volume.value));
    volume.closest<HTMLElement>('.range')?.style.setProperty('--hi', `${volume.value}%`);
    volume.setAttribute('aria-valuetext', text);
    if (out) out.textContent = text;
  });
  volume?.addEventListener('change', () => setPreviewVolume(Number(volume.value) / 100));

  // Signing out draws the page again, signed out (client/you.ts).
  root.querySelector('[data-signout]')?.addEventListener('click', signOut);

  // The snipe shield, as the profile has it: off while a change waits for the bot, read from the player's requests.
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

  // Usage counting, as the privacy page has it.
  const counting = root.querySelector<HTMLElement>('#counting');
  if (counting) wireCounting(counting, ctx, (block, said) => countingSection(ctx, block, said));
}
