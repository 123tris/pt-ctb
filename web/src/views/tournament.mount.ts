// A tournament's page in the browser: every button sends what it says to the endpoints (client/tournaments.ts) and
// the page is drawn again from the answer, which is the tournament whole. A step that needs a word first (a team's
// name, who to invite, why it's called off) opens in place, never in a dialog; a refusal shows by the button, with
// whatever was typed left as it was. While something is in motion (the bot taking a fee, a lobby open) the page asks
// again every minute.

import type { Ctx } from '../kernel/ctx.ts';
import { tournamentsApi, problemText, type Answer, type OneBody } from '../client/tournaments.ts';
import { toast } from '../client/fun.ts';
import { announce, go, writeQuery } from '../client/ui.ts';
import { pickedRow } from '../ui/pickers.ts';
import { poolText } from '../../../tournaments/pools.js';
import { clockText, currentRound, roundName, teamOf } from '../ui/tournaments.ts';
import { addDays, dayOf, lisbonTime } from '../../../tournaments/rules.js';
import { inner, type Data } from './tournament.ts';

/** How often the page asks again while something is in motion. */
const REFRESH = 60_000;

export function mount(root: HTMLElement, ctx: Ctx, data: Data, isCurrent: () => boolean, reload: () => void): void {
  const page = root.querySelector<HTMLElement>('#tn-page');
  if (!page || !data.body) return;
  const { t } = ctx;
  const base = `/api/tournaments/${data.id}`;
  let busy = false;

  const draw = (focus?: string) => {
    if (!isCurrent()) return;
    const toolsOpen = page.querySelector<HTMLDetailsElement>('.tn-tools')?.open;
    const scroll = [...page.querySelectorAll<HTMLElement>('.tn-bracket')].map(el => el.scrollLeft);
    const active = document.activeElement;
    const focusedLink = active instanceof HTMLAnchorElement && page.contains(active) ? active.getAttribute('href') : null;
    page.innerHTML = String(inner(ctx, data));
    if (toolsOpen) page.querySelector('.tn-tools')?.setAttribute('open', '');
    page.querySelectorAll<HTMLElement>('.tn-bracket').forEach((el, i) => { el.scrollLeft = scroll[i] ?? 0; });
    if (focus) page.querySelector<HTMLElement>(focus)?.focus();
    else if (focusedLink) [...page.querySelectorAll('a')].find(a => a.getAttribute('href') === focusedLink)?.focus({ preventScroll: true });
  };

  /** Sends a change; on a yes the page is drawn from the answer, on a no the reason shows by the button. */
  async function send(button: HTMLElement, path: string, body: unknown, done?: string, method = 'POST'): Promise<boolean> {
    if (busy) return false;
    busy = true;
    button.setAttribute('disabled', '');
    const res: Answer = await tournamentsApi(`${base}${path}`, { method, body });
    busy = false;
    if (!isCurrent()) return false;
    // A tournament that never opened is deleted outright when it's called off: nothing is left to show.
    if (res.ok && res.body?.deleted) { toast(t('The tournament was deleted.')); go('/tournaments', { replace: true }); return true; }
    if (res.ok && res.body?.tournament) {
      data.body = res.body as unknown as OneBody;
      data.open = null;
      if (done) toast(done);
      if (path === '/seeds') {
        const team = button.dataset.value;
        draw();
        const controls = `.tn-move [data-value="${team}"]:enabled`;
        (page!.querySelector<HTMLElement>(`${controls}[data-act="${button.dataset.act}"]`) ?? page!.querySelector<HTMLElement>(controls))?.focus();
      } else draw('#tn-you-title');
      schedule();
      return true;
    }
    button.removeAttribute('disabled');
    const where = button.closest('section, details')?.querySelector<HTMLElement>('[data-problem]') ?? page!.querySelector<HTMLElement>('[data-problem]');
    if (where) { where.textContent = problemText(res); where.hidden = false; } else toast(problemText(res));
    return false;
  }

  const typed = (selector: string): string => page.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)?.value.trim() ?? '';

  page.addEventListener('change', e => {
    const select = (e.target as Element).closest<HTMLSelectElement>('[data-jump-round]');
    if (!select?.value) return;
    const column = document.getElementById(`tn-${select.value}`);
    select.value = '';
    if (!column) return;
    column.scrollIntoView({ block: 'start', inline: 'start', behavior: 'instant' });
    const first = column.querySelector<HTMLElement>('a') ?? column.closest<HTMLElement>('.tn-bracket');
    first?.focus({ preventScroll: true });
    if (first && first.getBoundingClientRect().bottom > window.innerHeight) first.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  });

  page.addEventListener('click', e => {
    const target = e.target as Element;
    const body = data.body!;
    const tn = body.tournament;

    const filter = target.closest<HTMLElement>('[data-matches]');
    if (filter) {
      data.matches = filter.dataset.matches;
      writeQuery({ matches: data.matches }, { matches: 'all' });
      draw('[data-matches][aria-pressed="true"]');
      announce(filter.textContent ?? '');
      return;
    }
    const chip = target.closest<HTMLElement>('[data-round]');
    if (chip) {
      data.round = Number(chip.dataset.round);
      writeQuery({ round: data.round }, { round: currentRound(tn)?.n ?? tn.rounds[0]?.n });
      draw(`[data-round="${data.round}"]`);
      announce(page.querySelector('#tn-pool .tn-facts')?.textContent ?? '');
      return;
    }
    const copy = target.closest<HTMLButtonElement>('[data-copy-pool]');
    if (copy) {
      const round = tn.rounds.find(r => r.n === data.round) ?? currentRound(tn) ?? tn.rounds[0];
      const lines = `${tn.name} · ${round ? roundName(ctx, round, tn) : ''}\n${poolText(round?.pool ?? [])}`;
      const feedback = (message: string) => { copy.textContent = message; announce(message); };
      if (!navigator.clipboard) { feedback(t('Couldn’t copy')); return; }
      navigator.clipboard.writeText(lines).then(() => feedback(t('Copied!')), () => feedback(t('Couldn’t copy')));
      return;
    }

    const button = target.closest<HTMLButtonElement>('[data-act]');
    if (!button || button.disabled || busy) return;
    const value = button.dataset.value ?? '';
    switch (button.dataset.act) {
      case 'open':
        data.open = value;
        draw();
        // A second Enter on a confirmation should keep the team or the sign-ups intact.
        page.querySelector<HTMLElement>(`[data-box="${value}"] :is(input, textarea, [data-act="close"])`)?.focus();
        return;
      case 'close': {
        const was = data.open;
        data.open = null;
        draw(`[data-act="open"][data-value="${was}"]`);
        return;
      }
      case 'enter': void send(button, '/enter', {}, tn.fee && body.bananas ? t('Entered. The bot takes the fee within 15 minutes.') : t('You’re in.')); return;
      case 'withdraw': void send(button, '/withdraw', {}, t('You’re out of it.')); return;
      case 'start-send': {
        const field = page.querySelector<HTMLInputElement>('#tn-team-name');
        // Left empty, the team takes the name the field shows (in the visitor's language), cut to the longest a name can be.
        const name = typed('#tn-team-name') || (field?.placeholder ?? '').slice(0, field?.maxLength && field.maxLength > 0 ? field.maxLength : undefined).trim();
        void send(button, '/team', { name }, t('Your team is started. Invite your teammates.'));
        return;
      }
      case 'rename-send': void send(button, '/team/rename', { name: typed('#tn-team-name'), team: body.you?.team }); return;
      case 'invite-send': {
        const row = pickedRow(data.players, typed('#tn-invite'));
        if (row < 0) {
          const where = button.closest('section')?.querySelector<HTMLElement>('[data-problem]');
          if (where) { where.textContent = t('Pick a player from the list: that name isn’t a PT player on the site.'); where.hidden = false; }
          return;
        }
        void send(button, '/team/invite', { player: data.players.id[row] }, t('Invite sent. They answer it on this page.'));
        return;
      }
      case 'invite': void send(button, '/team/invite', { player: Number(value) }, t('Invite sent. They answer it on this page.')); return;
      case 'remove': void send(button, '/team/remove', { player: Number(value) }); return;
      case 'answer-yes': void send(button, '/team/answer', { team: Number(value), accept: true }, t('You joined {team}.', { team: teamOf(tn, Number(value))?.name ?? '' })); return;
      case 'answer-no': void send(button, '/team/answer', { team: Number(value), accept: false }); return;
      case 'looking': void send(button, '/looking', { on: value === '1' }); return;
      case 'draw': void send(button, '/close', {}, t('Sign-ups are closed and the bracket is drawn.')); return;
      case 'cancel-send': void send(button, '/cancel', { reason: typed('#tn-reason') }, t('The tournament was called off.')); return;
      case 'dates-today': {
        // Sign-ups close in an hour (on a 5-minute mark) and the first round starts that day; the rest keep their places.
        const close = Math.ceil((ctx.now() + 3600) / 300) * 300;
        const first = page.querySelector<HTMLInputElement>('[data-round-first]')?.value ?? '';
        const shift = first ? Math.round((Date.parse(`${dayOf(close)}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86400000) : 0;
        page.querySelectorAll<HTMLInputElement>('[data-round-first], [data-round-last]').forEach(input => { if (input.value) input.value = addDays(input.value, shift); });
        const day = page.querySelector<HTMLInputElement>('#tn-close-day'), clock = page.querySelector<HTMLInputElement>('#tn-close-time');
        if (day && clock) { day.value = dayOf(close); clock.value = clockText(ctx, close); }
        page.querySelector<HTMLElement>('[data-act="dates-send"]')?.focus();
        return;
      }
      case 'dates-send': {
        const rounds = [...page.querySelectorAll<HTMLInputElement>('[data-round-first]')].map(input => ({
          n: Number(input.dataset.roundFirst), first: input.value, last: page.querySelector<HTMLInputElement>(`[data-round-last="${input.dataset.roundFirst}"]`)?.value ?? '',
        }));
        const day = typed('#tn-close-day'), clock = typed('#tn-close-time');
        let close: number | undefined;
        if (day && clock) {
          const [hh, mm] = clock.split(':');
          close = lisbonTime(day, Number(hh), Number(mm));
          // A skipped hour at the spring clock change must never silently become another hour.
          if (clockText(ctx, close) !== clock.slice(0, 5)) {
            const where = button.closest('details')?.querySelector<HTMLElement>('[data-problem]');
            if (where) { where.textContent = t('The clocks change that day. Choose a different hour.'); where.hidden = false; }
            return;
          }
        }
        void send(button, '/dates', { close, rounds }, t('The dates are changed.'));
        return;
      }
      case 'seed-up':
      case 'seed-down': {
        // The order on the page, with the one team moved a place.
        const order = [...page.querySelectorAll<HTMLElement>('[data-act="seed-up"]')].map(b => Number(b.dataset.value));
        const at = order.indexOf(Number(value));
        const to = at + (button.dataset.act === 'seed-up' ? -1 : 1);
        if (at < 0 || to < 0 || to >= order.length) return;
        [order[at], order[to]] = [order[to]!, order[at]!];
        void send(button, '/seeds', { order });
        return;
      }
      default:
    }
  });

  // Enter in a box's field presses its first button; Escape closes it.
  page.addEventListener('keydown', e => {
    const field = (e.target as Element).closest?.('[data-box] input');
    if (busy || e.isComposing) return;
    if (e.key === 'Enter' && field) {
      e.preventDefault();
      field.closest('[data-box]')?.querySelector<HTMLButtonElement>('button[data-act]')?.click();
    } else if (e.key === 'Escape' && data.open) {
      e.preventDefault();
      const was = data.open;
      data.open = null;
      draw(`[data-act="open"][data-value="${was}"]`);
    }
  });

  // Something in motion: the bot taking a fee, sign-ups about to close, a lobby open.
  let timer = 0;
  const moving = (): boolean => {
    const body = data.body;
    if (!body) return false;
    const tn = body.tournament;
    if (tn.status === 'opening') return true;
    if (tn.status === 'playing') return tn.matches.some(m => m.status === 'live');
    return tn.status === 'signups' && (body.you?.state === 'paying' || tn.teams.some(team => team.players.some(p => p.state === 'paying'))
      || tn.solo.some(p => p.state === 'paying') || (tn.close !== null && tn.close - ctx.now() < 3600));
  };
  function schedule() {
    window.clearTimeout(timer);
    if (!moving()) return;
    timer = window.setTimeout(async () => {
      if (!isCurrent()) return;
      // Not while a box is open (something may be half typed) or the tab is out of sight.
      if (!data.open && !busy && document.visibilityState === 'visible') {
        const previous = data.body;
        const res = await tournamentsApi(base);
        if (!isCurrent()) return;
        if (res.ok && res.body?.tournament && !data.open && !busy && previous === data.body) {
          data.body = res.body as OneBody;
          // A declined payment restores the editable draft, with the bot’s reason.
          if (data.body.tournament.status === 'draft' && data.body.you?.organiser) { reload(); return; }
          const active = document.activeElement;
          draw(active?.matches('[data-matches]') ? '[data-matches][aria-pressed="true"]' : active?.matches('[data-round]') ? '[data-round][aria-pressed="true"]' : undefined);
        }
      }
      schedule();
    }, REFRESH);
  }
  schedule();
}
