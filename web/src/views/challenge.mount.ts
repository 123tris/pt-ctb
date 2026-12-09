// A community challenge's page in the browser: asking the endpoint again while it still has map files to read (each
// answer is one step further, challenges/data.js), then drawing the page with the finished standings; "Copy as a
// Discord post"; and cancelling, which asks first, in place.

import type { Ctx } from '../kernel/ctx.ts';
import { challengesApi, problemText } from '../client/challenges.ts';
import { closeOnEscape } from '../client/bananas.ts';
import { toast } from '../client/fun.ts';
import { setTitle } from '../client/ui.ts';
import { discordText, type Full } from '../ui/challenge.ts';
import { cancelButton, cancelConfirm, render, title, type Data } from './challenge.ts';

/** How many times the page asks again for one visit: thirty maps are four answers, so this is a broken copy's limit. */
const MAX_ASKS = 8;

export function mount(root: HTMLElement, ctx: Ctx, data: Data, isCurrent: () => boolean, asks = 0): void {
  const { t } = ctx;
  const c = data.challenge;
  if (!c || c.title === null) return;
  const redraw = (next: Data, n = asks) => {
    if (!isCurrent()) return;
    setTitle(title(ctx, next));
    root.innerHTML = String(render(ctx, next));
    mount(root, ctx, next, isCurrent, n);
  };

  // More map files to read: the next answer has them (or the next few).
  if (c.status === 'open' && data.left > 0 && asks < MAX_ASKS) {
    void challengesApi(`/api/challenges/${data.id}`).then(res => {
      if (!isCurrent()) return;
      if (res.ok) redraw({ ...data, challenge: res.body.challenge as Full, left: res.body.left ?? 0, stale: Boolean(res.body.stale) }, asks + 1);
      else root.querySelector('#challenge-reading')?.replaceChildren(t('The latest plays couldn’t be read just now. Reload the page in a minute.'));
    });
  }

  const copy = root.querySelector<HTMLButtonElement>('#challenge-copy');
  copy?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(discordText(ctx, c, location.origin));
      copy.textContent = t('Copied!');
    } catch {
      copy.textContent = t('Couldn’t copy');
    }
  });

  const box = root.querySelector<HTMLElement>('#challenge-cancel');
  if (!box) return;
  const close = () => {
    box.innerHTML = String(cancelButton(ctx, c));
    box.querySelector<HTMLElement>('[data-cancel-open]')!.focus();
  };
  closeOnEscape(box, () => { if (box.querySelector('[data-cancel-no]')) close(); });
  box.addEventListener('click', async e => {
    const target = e.target as Element;
    if (target.closest('[data-cancel-open]')) {
      box.innerHTML = String(cancelConfirm(ctx, c));
      box.querySelector<HTMLElement>('[data-cancel-no]')!.focus();
      return;
    }
    if (target.closest('[data-cancel-no]')) { close(); return; }
    const yes = target.closest<HTMLButtonElement>('[data-cancel-yes]');
    if (!yes || yes.disabled) return;
    yes.disabled = true;
    const res = await challengesApi(`/api/challenges/${data.id}/cancel`, { method: 'POST', body: {} });
    if (res.ok) {
      toast(t('The challenge was cancelled.'));
      redraw({ ...data, challenge: res.body.challenge as Full, left: 0 });
    } else {
      yes.disabled = false;
      box.querySelector('[data-cancel-error]')!.textContent = problemText(res);
    }
  });
}
