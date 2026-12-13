// A tournament match's page in the browser: proposing a time and answering one, and the organiser's own two (setting a
// time, setting a result). Each sends to the endpoints and the page is drawn again from the answer. A time is typed on
// Lisbon's clock, which the tournament runs on; when the one asked for is taken (the bot runs only so many lobbies at
// once) the endpoint offers the nearest free ones, shown as buttons. While a proposal is pending or the match is
// being played or about to start, the page asks again every minute.

import type { Ctx } from '../kernel/ctx.ts';
import { tournamentsApi, problemText, type OneBody } from '../client/tournaments.ts';
import { toast } from '../client/fun.ts';
import { announce } from '../client/ui.ts';
import { lisbonTime, LIMITS } from '../../../tournaments/rules.js';
import { clockText } from '../ui/tournaments.ts';
import { inner, type Data } from './tournament-match.ts';

const REFRESH = 60_000;

export function mount(root: HTMLElement, ctx: Ctx, data: Data, isCurrent: () => boolean, reload: () => void): void {
  const page = root.querySelector<HTMLElement>('#tn-page');
  if (!page || !data.body) return;
  const { t } = ctx;
  const base = `/api/tournaments/${data.id}/match/${data.n}`;
  let busy = false;

  const draw = (focus?: string, preventScroll = false) => {
    if (!isCurrent()) return;
    const toolsOpen = !!page.querySelector('.tn-tools[open]');
    page.innerHTML = String(inner(ctx, data));
    if (toolsOpen) page.querySelector('.tn-tools')?.setAttribute('open', '');
    if (focus) page.querySelector<HTMLElement>(focus)?.focus({ preventScroll });
  };
  const match = () => data.body?.tournament.matches.find(m => m.n === data.n) ?? null;

  const say = (button: HTMLElement, text: string) => {
    const where = button.closest('section, details')?.querySelector<HTMLElement>('[data-problem]') ?? page.querySelector<HTMLElement>('[data-problem]');
    if (where) { where.textContent = text; where.hidden = false; } else toast(text);
  };

  async function send(button: HTMLElement, path: string, body: unknown, done?: string): Promise<void> {
    if (busy) return;
    busy = true;
    const controls = page!.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>('[data-act], .tn-propose input, .tn-propose select');
    for (const control of controls) control.disabled = true;
    page!.setAttribute('aria-busy', 'true');
    const was = match()?.status;
    const res = await tournamentsApi(`${base}${path}`, { method: 'POST', body });
    busy = false;
    if (!isCurrent()) return;
    page!.removeAttribute('aria-busy');
    if (res.ok && res.body?.tournament) {
      data.body = res.body as OneBody;
      data.open = null;
      data.free = [];
      // A result set by hand: the page has more to load now (nothing, but the bracket moved), so start it over.
      if (match()?.status !== was) { if (done) toast(done); reload(); return; }
      draw('.tn-when');
      if (done) toast(done);
      schedule();
      return;
    }
    for (const control of controls) control.disabled = false;
    button.focus({ preventScroll: true });
    // The slot can fill between proposing and accepting it. Offer a counterproposal in that case too.
    if (res.body?.code === 'busy' && Array.isArray(res.body.free)) {
      data.free = (res.body.free as unknown[]).filter((x): x is number => Number.isSafeInteger(x)).slice(0, 3);
      if (!data.free.length) { say(button, problemText(res)); return; }
      if (path === '/answer') data.open = 'propose';
      const [day, time] = [page!.querySelector<HTMLInputElement | HTMLSelectElement>('#mk-day')?.value, page!.querySelector<HTMLInputElement>('#mk-time')?.value];
      draw('[data-alternatives]');
      const dayBox = page!.querySelector<HTMLInputElement | HTMLSelectElement>('#mk-day'), timeBox = page!.querySelector<HTMLInputElement>('#mk-time');
      if (dayBox && day) dayBox.value = day;
      if (timeBox && time) timeBox.value = time;
      return;
    }
    say(button, problemText(res));
  }

  // Native validation checks the day, required fields and five-minute steps for keyboard and pointer alike.
  page.addEventListener('submit', e => {
    e.preventDefault();
    if (busy) return;
    const form = e.target as HTMLFormElement;
    const button = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    const day = form.querySelector<HTMLInputElement | HTMLSelectElement>('#mk-day')!.value;
    const clock = form.querySelector<HTMLInputElement>('#mk-time')!;
    const [hh, mm] = clock.value.split(':');
    const time = lisbonTime(day, Number(hh), Number(mm));
    const proposing = form.dataset.box === 'propose';
    // A skipped hour at the spring clock change must never silently become another hour.
    if (clockText(ctx, time) !== clock.value.slice(0, 5)) {
      say(button, t('The clocks change that day. Choose a different hour.'));
    } else if (proposing && time < data.body!.now + LIMITS.hourAhead) {
      say(button, t('Choose a time at least an hour ahead.'));
    } else if (proposing && time === match()?.time) {
      say(button, t('That time is already scheduled. Choose a different time.'));
    } else {
      if (proposing) void send(button, '/propose', { time }, t('Proposed. The other side answers it on this page.'));
      else void send(button, '/set', { time }, t('The time is set.'));
      return;
    }
    clock.focus();
  });

  // Setting a result is irreversible. First choose the winner, then adjust the suggested score if needed.
  page.addEventListener('change', e => {
    const box = e.target as HTMLSelectElement;
    if (box.id !== 'mk-won' || !box.value) return;
    const a = page.querySelector<HTMLInputElement>('#mk-a')!, b = page.querySelector<HTMLInputElement>('#mk-b')!;
    const [winner, loser] = box.value === '0' ? [a, b] : [b, a];
    if (!winner.value && !loser.value) { winner.value = winner.max; loser.value = '0'; }
    else if (winner.valueAsNumber < loser.valueAsNumber) [winner.value, loser.value] = [loser.value, winner.value];
  });

  page.addEventListener('input', e => {
    const problem = (e.target as Element).closest('section, details')?.querySelector<HTMLElement>('[data-problem]');
    if (problem) problem.hidden = true;
  });

  page.addEventListener('click', e => {
    const button = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
    if (!button || button.disabled || busy) return;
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
      case 'propose-at': void send(button, '/propose', { time: Number(value) }, t('Proposed. The other side answers it on this page.')); return;
      case 'set-at': void send(button, '/set', { time: Number(value) }, t('The time is set.')); return;
      case 'answer-yes': void send(button, '/answer', { accept: true }, t('Agreed: that’s the time.')); return;
      case 'answer-no': void send(button, '/answer', { accept: false }, t('Proposal declined.')); return;
      case 'result-send': {
        for (const field of page.querySelectorAll<HTMLSelectElement | HTMLInputElement>('[data-box="result"] :is(select, input)')) {
          if (!field.reportValidity()) return;
        }
        const won = Number(page.querySelector<HTMLSelectElement>('#mk-won')?.value);
        const points = ['#mk-a', '#mk-b'].map(id => page.querySelector<HTMLInputElement>(id)!.valueAsNumber);
        if (points[won]! <= points[1 - won]!) { say(button, t('The winner needs more points than the other side.')); return; }
        void send(button, '/set', { won, points, reason: page.querySelector<HTMLInputElement>('#mk-reason')?.value.trim() ?? '' }, t('The result is set and the bracket has moved on.'));
        return;
      }
      default:
    }
  });

  page.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !data.open || busy) return;
    e.preventDefault();
    const was = data.open;
    data.open = null;
    data.free = [];
    draw(`[data-act="open"][data-value="${was}"]`);
  });

  // Refresh the status without losing the keyboard position or announcing every poll.
  const refresh = () => {
    const active = document.activeElement;
    const focused = active && page.contains(active) ? active : null;
    const key = focused?.matches('a[href]') ? `a[href="${CSS.escape(focused.getAttribute('href')!)}"]`
      : focused?.matches('summary') ? '.tn-tools summary'
        : focused?.matches('[data-value]') ? `[data-value="${focused.getAttribute('data-value')}"]`
          : focused?.matches('[data-act]') ? `[data-act="${focused.getAttribute('data-act')}"]` : undefined;
    const status = () => Array.from(page.querySelectorAll<HTMLElement>('.duel-board-score, [data-phase], .tn-times'), el => el.innerText).join(' ');
    const before = status();
    draw(key, true);
    const after = status();
    if (before !== after) announce(after);
  };

  // Ask again every minute, and start over when it ends (the duel may be there).
  let timer = 0;
  function schedule() {
    window.clearTimeout(timer);
    const m = match();
    if (!m || data.body?.tournament.status !== 'playing') return;
    const soon = m.time !== null && m.time - ctx.now() < LIMITS.hourAhead;
    if (m.status !== 'live' && !(m.status === 'ready' && (m.proposal || soon))) return;
    timer = window.setTimeout(async () => {
      if (!isCurrent()) return;
      if (!data.open && !busy && document.visibilityState === 'visible') {
        const was = match()?.status, before = data.body;
        const res = await tournamentsApi(`/api/tournaments/${data.id}`);
        if (!isCurrent()) return;
        if (res.ok && res.body?.tournament && !data.open && !busy && data.body === before) {
          data.body = res.body as OneBody;
          if (match()?.status !== was && match()?.status !== 'live') { reload(); return; }
          refresh();
        }
      }
      schedule();
    }, REFRESH);
  }
  schedule();
}
