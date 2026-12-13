// A tournament match's page in the browser: proposing a time and answering one, and the organiser's own two (setting a
// time, setting a result). Each sends to the endpoints and the page is drawn again from the answer. A time is typed on
// Lisbon's clock, which the tournament runs on; when the one asked for is taken (the bot runs only so many lobbies at
// once) the endpoint offers the nearest free ones, shown as buttons. While the match is being played, or about to be,
// the page asks again every minute.

import type { Ctx } from '../kernel/ctx.ts';
import { tournamentsApi, problemText, type OneBody } from '../client/tournaments.ts';
import { toast } from '../client/fun.ts';
import { lisbonTime } from '../../../tournaments/rules.js';
import { inner, type Data } from './tournament-match.ts';

const REFRESH = 60_000;

export function mount(root: HTMLElement, ctx: Ctx, data: Data, isCurrent: () => boolean, reload: () => void): void {
  const page = root.querySelector<HTMLElement>('#tn-page');
  if (!page || !data.body) return;
  const { t } = ctx;
  const base = `/api/tournaments/${data.id}/match/${data.n}`;
  let busy = false;

  const draw = (focus?: string) => {
    if (!isCurrent()) return;
    page.innerHTML = String(inner(ctx, data));
    if (focus) page.querySelector<HTMLElement>(focus)?.focus();
  };
  const match = () => data.body?.tournament.matches.find(m => m.n === data.n) ?? null;

  const say = (button: HTMLElement, text: string) => {
    const where = button.closest('section, details')?.querySelector<HTMLElement>('[data-problem]') ?? page.querySelector<HTMLElement>('[data-problem]');
    if (where) { where.textContent = text; where.hidden = false; } else toast(text);
  };

  async function send(button: HTMLElement, path: string, body: unknown, done?: string): Promise<void> {
    if (busy) return;
    busy = true;
    button.setAttribute('disabled', '');
    const was = match()?.status;
    const res = await tournamentsApi(`${base}${path}`, { method: 'POST', body });
    busy = false;
    if (!isCurrent()) return;
    if (res.ok && res.body?.tournament) {
      data.body = res.body as OneBody;
      data.open = null;
      data.free = [];
      // A result set by hand: the page has more to load now (nothing, but the bracket moved), so start it over.
      if (match()?.status !== was) { if (done) toast(done); reload(); return; }
      draw();
      if (done) toast(done);
      schedule();
      return;
    }
    button.removeAttribute('disabled');
    // Taken: the nearest free times come with the refusal.
    if (res.body?.code === 'busy' && Array.isArray(res.body.free)) {
      data.free = (res.body.free as unknown[]).filter((x): x is number => Number.isSafeInteger(x)).slice(0, 3);
      const [day, time] = [page!.querySelector<HTMLSelectElement>('#mk-day')?.value, page!.querySelector<HTMLInputElement>('#mk-time')?.value];
      draw();
      const dayBox = page!.querySelector<HTMLSelectElement>('#mk-day'), timeBox = page!.querySelector<HTMLInputElement>('#mk-time');
      if (dayBox && day) dayBox.value = day;
      if (timeBox && time) timeBox.value = time;
      return;
    }
    say(button, problemText(res));
  }

  /** The time typed into the open box, as unix seconds on Lisbon's clock, or null when it isn't one. */
  const typedTime = (): number | null => {
    const day = page.querySelector<HTMLSelectElement>('#mk-day')?.value ?? '';
    const clock = /^(\d{2}):(\d{2})/.exec(page.querySelector<HTMLInputElement>('#mk-time')?.value ?? '');
    if (!day || !clock) return null;
    // On a five-minute mark, as the endpoint wants it.
    return lisbonTime(day, Number(clock[1]), Math.floor(Number(clock[2]) / 5) * 5) as number;
  };

  page.addEventListener('click', e => {
    const button = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
    if (!button || button.disabled) return;
    const value = button.dataset.value ?? '';
    switch (button.dataset.act) {
      case 'open':
        data.open = value;
        data.free = [];
        draw();
        page.querySelector<HTMLElement>(`[data-box="${value}"] select, [data-box="${value}"] input`)?.focus();
        return;
      case 'close': {
        const was = data.open;
        data.open = null;
        data.free = [];
        draw(`[data-act="open"][data-value="${was}"]`);
        return;
      }
      case 'propose-send':
      case 'set-send': {
        const time = typedTime();
        if (time === null) { say(button, t('Pick a day and a time first.')); return; }
        if (button.dataset.act === 'propose-send') void send(button, '/propose', { time }, t('Proposed. The other side answers it on this page.'));
        else void send(button, '/set', { time }, t('The time is set.'));
        return;
      }
      case 'propose-at': void send(button, '/propose', { time: Number(value) }, t('Proposed. The other side answers it on this page.')); return;
      case 'set-at': void send(button, '/set', { time: Number(value) }, t('The time is set.')); return;
      case 'answer-yes': void send(button, '/answer', { accept: true }, t('Agreed: that’s the time.')); return;
      case 'answer-no': void send(button, '/answer', { accept: false }); return;
      case 'result-send': {
        const won = Number(page.querySelector<HTMLSelectElement>('#mk-won')?.value);
        const points = ['#mk-a', '#mk-b'].map(id => Math.max(0, Math.trunc(Number(page.querySelector<HTMLInputElement>(id)?.value) || 0)));
        if (points[won]! <= points[1 - won]!) { say(button, t('The winner needs more points than the other side.')); return; }
        void send(button, '/set', { won, points, reason: page.querySelector<HTMLInputElement>('#mk-reason')?.value.trim() ?? '' }, t('The result is set and the bracket has moved on.'));
        return;
      }
      default:
    }
  });

  page.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !data.open) return;
    e.preventDefault();
    const was = data.open;
    data.open = null;
    data.free = [];
    draw(`[data-act="open"][data-value="${was}"]`);
  });

  // Being played, or within the hour: ask again every minute, and start over when it ends (the duel may be there).
  let timer = 0;
  function schedule() {
    window.clearTimeout(timer);
    const m = match();
    if (!m || !(m.status === 'live' || (m.status === 'ready' && m.time !== null && m.time - ctx.now() < 3600))) return;
    timer = window.setTimeout(async () => {
      if (!isCurrent()) return;
      if (!data.open && !busy && document.visibilityState === 'visible') {
        const was = match()?.status;
        const res = await tournamentsApi(`/api/tournaments/${data.id}`);
        if (!isCurrent()) return;
        if (res.ok && res.body?.tournament && !data.open && !busy) {
          data.body = res.body as OneBody;
          if (match()?.status !== was && match()?.status !== 'live') { reload(); return; }
          draw();
        }
      }
      schedule();
    }, REFRESH);
  }
  schedule();
}
