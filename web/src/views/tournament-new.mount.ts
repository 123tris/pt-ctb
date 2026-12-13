// The organiser's form in the browser: holds the form as it stands, reads every field into it as it's typed, and
// keeps the cost and the check list under the fields in step. A choice that changes what the form asks (the bracket,
// the places, a side's size, joining two rounds) draws the fields again from what's held, so nothing typed is lost.
// Saving makes or changes the draft; choosing a round's maps saves first and opens the pool builder; sending saves,
// then hands it to an admin.

import type { Ctx } from '../kernel/ctx.ts';
import { tournamentsApi, problemText, type Answer, type Full } from '../client/tournaments.ts';
import { go } from '../client/ui.ts';
import { toast } from '../client/fun.ts';
import { bodyOf, checksOf, fields, formOf, roundsFor, summary, type Data, type Form, type RoundDraft } from './tournament-new.ts';

const NUMBERS = new Set(['places', 'bestOf', 'bans']);

export function mount(root: HTMLElement, ctx: Ctx, data: Data, isCurrent: () => boolean, reload: () => void): void {
  const box = root.querySelector<HTMLElement>('#tn-form-box');
  if (!box) return;
  const { t } = ctx;
  const form: Form = formOf(data);
  let sending = false;

  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => box.querySelector<T>(selector);

  // Back from a round's maps: the rounds' table, not the top of the form (tournament-pool.mount.ts leaves the note).
  try {
    if (data.draft && sessionStorage.getItem('tn-rounds') === String(data.draft.id)) {
      sessionStorage.removeItem('tn-rounds');
      setTimeout(() => box.querySelector('#tn-rounds')?.scrollIntoView({ block: 'center', behavior: 'instant' }), 0);
    }
  } catch { /* no storage */ }

  /** Every field on the page into the form. */
  function read(): void {
    box!.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-field]').forEach(el => {
      const key = el.dataset.field as keyof Form;
      (form as unknown as Record<string, unknown>)[key] = NUMBERS.has(key) ? Number(el.value) : el.value;
    });
    box!.querySelectorAll<HTMLElement>('[data-round-row]').forEach(row => {
      const round = form.rounds.find(r => r.n === Number(row.dataset.roundRow));
      if (!round) return;
      row.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-round-field]').forEach(el => {
        const key = el.dataset.roundField as keyof RoundDraft;
        (round as unknown as Record<string, unknown>)[key] = NUMBERS.has(key) ? Number(el.value) : el.value;
      });
    });
  }

  function drawSummary(): void {
    const checks = checksOf(ctx, data, form);
    const failing = checks.find(c => !c[0]);
    const sum = $('#tn-sum');
    if (sum) sum.innerHTML = String(summary(ctx, data, form, checks));
    const send = $<HTMLButtonElement>('[data-send]');
    if (send) send.disabled = Boolean(failing) || sending;
    const why = $('#tn-why');
    if (why && !sending) why.textContent = failing ? failing[2] : t('An admin looks it over before sign-ups open.');
  }

  function drawAll(focus?: string): void {
    if (!isCurrent()) return;
    box!.innerHTML = String(fields(ctx, data, form));
    drawSummary();
    if (focus) box!.querySelector<HTMLElement>(focus)?.focus();
  }

  const renumber = () => form.rounds.forEach((r, i) => { r.n = i + 1; });
  /** The rounds start over from the bracket, keeping what each place had; their dates too, once someone has typed one. */
  const freshRounds = () => { form.rounds = roundsFor(form.bracket, form.places, form.closeDay, form.datesFollow ? [] : form.rounds); };

  const say = (text: string) => {
    const where = $('[data-problem]');
    if (where) { where.textContent = text; where.hidden = !text; }
  };

  /** Saves the form as a draft: the tournament as the endpoint has it now, or null (the reason shows by the buttons). */
  async function save(): Promise<Full | null> {
    read();
    say('');
    const id = data.draft?.id;
    const res: Answer = await tournamentsApi(id ? `/api/tournaments/${id}` : '/api/tournaments', { method: id ? 'PUT' : 'POST', body: { draft: bodyOf(form) } });
    if (!isCurrent()) return null;
    if (!res.ok || !res.body?.tournament) { say(problemText(res)); return null; }
    data.draft = res.body.tournament as Full;
    return data.draft;
  }

  /** One thing at a time: the buttons wait while something is being sent. */
  async function busy<T>(button: HTMLButtonElement, work: () => Promise<T>): Promise<T | null> {
    if (sending) return null;
    sending = true;
    button.disabled = true;
    try { return await work(); } finally {
      sending = false;
      if (isCurrent() && button.isConnected) { button.disabled = false; drawSummary(); }
    }
  }

  box.addEventListener('input', e => {
    const el = e.target as HTMLElement;
    const wasDay = form.closeDay;
    read();
    if (el.matches('[data-round-field="first"], [data-round-field="last"]')) form.datesFollow = false;
    // The rounds' dates follow the day sign-ups close until one of them is typed.
    if (el.matches('[data-field="closeDay"]') && form.datesFollow && form.closeDay && form.closeDay !== wasDay) {
      freshRounds();
      const rounds = $('#tn-rounds');
      if (rounds) { const all = document.createElement('div'); all.innerHTML = String(fields(ctx, data, form)); rounds.innerHTML = all.querySelector('#tn-rounds')?.innerHTML ?? ''; }
    }
    drawSummary();
  });

  box.addEventListener('change', e => {
    const el = e.target as HTMLElement;
    if (!el.matches('[data-redraw]')) return;
    read();
    freshRounds();
    drawAll(`#${el.id}`);
  });

  box.addEventListener('click', e => {
    const target = e.target as Element;
    const set = target.closest<HTMLElement>('[data-set]');
    if (set) {
      read();
      const { set: key, value = '' } = set.dataset;
      if (key === 'size') { form.size = Number(value); if (form.size === 1) form.mode = 'captains'; }
      else if (key === 'bracket') { form.bracket = value === 'de' ? 'de' : 'se'; if (form.bracket === 'de') form.third = false; freshRounds(); }
      else if (key === 'mode') form.mode = value;
      else if (key === 'limited') form.limited = value === '1';
      else if (key === 'split') form.split = Number(value);
      drawAll(`[data-key="${set.dataset.key}"]`);
      return;
    }
    if (target.closest('[data-toggle="third"]')) { read(); form.third = !form.third; drawAll('[data-key="third"]'); return; }
    const merge = target.closest<HTMLElement>('[data-merge]');
    if (merge) {
      read();
      const at = form.rounds.findIndex(r => r.n === Number(merge.dataset.merge));
      if (at > 0) {
        const [gone] = form.rounds.splice(at, 1);
        const above = form.rounds[at - 1]!;
        above.covers.push(...gone!.covers);
        if (gone!.last > above.last) above.last = gone!.last;
        renumber();
      }
      drawAll(`[data-round-row="${Math.max(1, at)}"] input`);
      return;
    }
    const split = target.closest<HTMLElement>('[data-split]');
    if (split) {
      read();
      const at = form.rounds.findIndex(r => r.n === Number(split.dataset.split));
      const round = form.rounds[at];
      if (round && round.covers.length > 1) {
        form.rounds.splice(at, 1, ...round.covers.map((key, i) => ({ ...round, name: i ? '' : round.name, covers: [key] })));
        renumber();
      }
      drawAll(`[data-round-row="${at + 1}"] input`);
      return;
    }
    if (target.closest('[data-reset-rounds]')) { read(); form.rounds = roundsFor(form.bracket, form.places, form.closeDay, form.rounds); drawAll('#tn-rounds input'); return; }

    const maps = target.closest<HTMLButtonElement>('[data-maps]');
    if (maps) {
      const n = Number(maps.dataset.maps);
      void busy(maps, async () => { const saved = await save(); if (saved && isCurrent()) go(`/tournament/${saved.id}/pool/${n}`); });
      return;
    }
    const saveButton = target.closest<HTMLButtonElement>('[data-save]');
    if (saveButton) {
      const fresh = !data.draft;
      void busy(saveButton, async () => {
        const saved = await save();
        if (!saved || !isCurrent()) return;
        toast(t('Draft saved. Only you can see it.'));
        if (fresh) go(`/tournament/${saved.id}`, { replace: true }); else drawAll('[data-save]');
      });
      return;
    }
    const send = target.closest<HTMLButtonElement>('[data-send]');
    if (send && !send.disabled) {
      void busy(send, async () => {
        const saved = await save();
        if (!saved || !isCurrent()) return;
        const res = await tournamentsApi(`/api/tournaments/${saved.id}/send`, { method: 'POST', body: {} });
        if (!isCurrent()) return;
        if (!res.ok) { say(problemText(res)); drawAll(); return; }
        toast(t('Sent. An admin looks it over before sign-ups open.'));
        if (location.pathname === `/tournament/${saved.id}`) reload(); else go(`/tournament/${saved.id}`, { replace: true });
      });
      return;
    }
    const discard = $('#tn-discard');
    const opener = $<HTMLButtonElement>('[data-discard]');
    if (target.closest('[data-discard]') && discard && opener) {
      discard.hidden = false;
      opener.setAttribute('aria-expanded', 'true');
      discard.querySelector<HTMLElement>('[data-discard-no]')?.focus();
      return;
    }
    if (target.closest('[data-discard-no]') && discard && opener) { discard.hidden = true; opener.setAttribute('aria-expanded', 'false'); opener.focus(); return; }
    const yes = target.closest<HTMLButtonElement>('[data-discard-yes]');
    if (yes && data.draft) {
      void busy(yes, async () => {
        const res = await tournamentsApi(`/api/tournaments/${data.draft!.id}/cancel`, { method: 'POST', body: {} });
        if (!isCurrent()) return;
        if (!res.ok) { say(problemText(res)); return; }
        toast(t('The draft was deleted.'));
        go('/tournaments', { replace: true });
      });
    }
  });

  drawSummary();
}
