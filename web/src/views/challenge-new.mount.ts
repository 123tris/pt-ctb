// The challenge creator in the browser: reads the form, finds each pasted map in its bucket (the same files the
// endpoints read, a few at a time), scores the draft with the endpoints' own code to say who is closest right now, and
// keeps the summary and the checklist under the fields in step with every change. Sending makes the challenge and
// opens its page; a refusal shows by the button. Fields are drawn once (the prizes again when one is added, removed or
// changes kind), so nothing typed is lost.

import type { Ctx } from '../kernel/ctx.ts';
import { NotFound } from '../kernel/store.ts';
import { M, S } from '../kernel/model.ts';
import { store } from '../client/boot.ts';
import { go } from '../client/ui.ts';
import { toast } from '../client/fun.ts';
import { myRequests } from '../client/bananas.ts';
import { challengesApi, problemText } from '../client/challenges.ts';
import { mapBucket } from '../routes.ts';
import { pendingSpend, type WalletRequest } from '../ui/requests.ts';
import { parseMaps, standings } from '../../../challenges/score.js';
import { GRADE_KEYS, type Points, type Standing } from '../ui/challenge.ts';
import {
  checksOf, defaultPoints, mapsOut, mostOf, previewLine, prizeFields, prizesOf, suggestedTarget, summary,
  type Board, type Data, type Draft, type Pasted, type PrizeDraft,
} from './challenge-new.ts';

/** A map's entry in its bucket (views/map.ts MapEntry): the map tuple and the board, [osu! id, ...play]. */
interface BucketEntry {
  m?: readonly unknown[] | null;
  s?: readonly (readonly unknown[])[];
}

/** How long after the last key the pasted maps are read. */
const PASTE_WAIT = 300;

export function mount(root: HTMLElement, ctx: Ctx, data: Data, isCurrent: () => boolean): void {
  const form = root.querySelector<HTMLFormElement>('#challenge-form');
  if (!form) return;
  const { t, fmt } = ctx;
  const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) => form.querySelector<T>(selector)!;

  const choice: { fresh: boolean; days: number; prizes: PrizeDraft[] } = { fresh: false, days: Number(form.querySelector<HTMLElement>('[data-days].active')?.dataset.days), prizes: [{ kind: 'text', value: '' }] };
  let pasted: Pasted = { maps: [], bad: [], wrongMode: [] };
  const boards = new Map<number, Board>();
  let requests: WalletRequest[] = [];
  let targetTouched = false;
  let sending = false;
  const free = () => (data.wallet ? data.wallet.b - pendingSpend(requests) : null);

  /** The prizes as typed, read back from their rows before anything redraws them. */
  const readPrizes = () => {
    form.querySelectorAll<HTMLElement>('[data-prize]').forEach(row => {
      const p = choice.prizes[Number(row.dataset.prize)];
      if (p) p.value = row.querySelector<HTMLInputElement>('[data-prize-value]')!.value;
    });
  };
  const readPoints = (): Points => {
    const points = defaultPoints();
    for (const g of GRADE_KEYS) {
      const n = Number($(`[data-grade="${g}"]`).value);
      points[g] = Number.isSafeInteger(n) && n >= 0 ? n : 0;
    }
    return points;
  };
  const read = (): Draft => {
    readPrizes();
    return {
      title: $('#ch-title').value, note: $<HTMLTextAreaElement>('#ch-note').value, maps: pasted.maps, points: readPoints(),
      target: Math.round(Number($('#ch-target').value)), fresh: choice.fresh, days: choice.days, prizes: choice.prizes,
    };
  };

  /** Everyone's standing on the draft, once every map's board is in; null before. */
  const rowsOf = (d: Draft): Standing[] | null => {
    if (!d.maps.length || d.maps.some(([id]) => !boards.has(id))) return null;
    const plain = Object.fromEntries(d.maps.map(([id]) => [id, boards.get(id)!.s]));
    return standings({ maps: d.maps, points: d.points, target: d.target || Infinity, since: d.fresh ? ctx.now() : null }, plain) as Standing[];
  };

  function draw() {
    let d = read();
    const most = mostOf(d);
    // A target to start from, until the creator types their own.
    if (!targetTouched && most > 0) {
      $('#ch-target').value = String(suggestedTarget(most));
      d = read();
    }
    $('#ch-target').max = String(Math.max(1, most));
    $<HTMLElement>('#ch-target-hint').textContent = most > 0 ? t('of {most} possible', { most: fmt.num(most) }) : '';
    $<HTMLElement>('#ch-fresh-note').hidden = !choice.fresh;
    const rows = rowsOf(d);
    $<HTMLElement>('#ch-preview').innerHTML = String(previewLine(ctx, d, rows, data.players) ?? '');
    const ahead = rows?.find(r => r.at !== null && r.id !== ctx.me) ?? null;
    const checks = checksOf(ctx, d, { loaded: rows !== null || !d.maps.length, ahead, running: data.running, free: free(), players: data.players });
    const failing = checks.find(c => !c[0]);
    $<HTMLElement>('#ch-sum').innerHTML = String(summary(ctx, d, free(), checks));
    $<HTMLButtonElement>('[type=submit]').disabled = Boolean(failing) || sending;
    if (!sending) {
      $<HTMLElement>('#ch-why').textContent = failing ? failing[2] : t('The bot checks your wallet and answers within 15 minutes; the challenge opens then.');
    }
  }

  const drawMaps = () => { $<HTMLElement>('#ch-maps-out').innerHTML = String(mapsOut(ctx, pasted, boards) ?? ''); };

  /** Finds the pasted maps the browser hasn't looked up yet, a bucket file each (several maps can share one). */
  let reading = 0;
  async function loadBoards() {
    const turn = ++reading;
    const missing = pasted.maps.map(([id]) => id).filter(id => !boards.has(id));
    const buckets = new Map<string, number[]>();
    for (const id of missing) buckets.set(mapBucket(id), [...(buckets.get(mapBucket(id)) ?? []), id]);
    await Promise.all([...buckets].map(async ([name, ids]) => {
      let bucket: Record<string, BucketEntry> | null;
      try {
        bucket = await store.json<Record<string, BucketEntry>>(name);
      } catch (e) {
        // No such file: none of its maps has a play here. Anything else: left unread, and tried again at the next change.
        if (!(e instanceof NotFound)) return;
        bucket = {};
      }
      for (const id of ids) {
        const entry = bucket[id];
        const s = (entry?.s ?? []).filter(row => typeof row[0] === 'number' && typeof row[1 + S.GRADE] === 'string' && typeof row[1 + S.TIME] === 'number')
          .map((row): [number, string, number] => [row[0] as number, row[1 + S.GRADE] as string, row[1 + S.TIME] as number]);
        boards.set(id, { m: entry?.m?.[M.TITLE] ? entry.m : null, s });
      }
    }));
    if (!isCurrent() || turn !== reading) return;
    drawMaps();
    draw();
  }

  let wait: ReturnType<typeof setTimeout> | undefined;
  const readPaste = () => {
    const found = parseMaps($<HTMLTextAreaElement>('#ch-maps').value);
    pasted = { maps: found.maps as [number, number | null][], bad: found.bad, wrongMode: found.wrongMode };
    drawMaps();
    draw();
    void loadBoards();
  };

  form.addEventListener('input', e => {
    const target = e.target as HTMLElement;
    if (target.id === 'ch-target') targetTouched = (target as HTMLInputElement).value !== '';
    if (target.id === 'ch-maps') {
      clearTimeout(wait);
      wait = setTimeout(() => { if (isCurrent()) readPaste(); }, PASTE_WAIT);
      return;
    }
    draw();
  });
  // A paste is read at once: it's the whole list, not a key on the way to one.
  $('#ch-maps').addEventListener('paste', () => { clearTimeout(wait); wait = setTimeout(() => { if (isCurrent()) readPaste(); }, 0); });

  form.addEventListener('change', e => {
    const kind = (e.target as Element).closest<HTMLSelectElement>('[data-prize-kind]');
    if (!kind) return;
    readPrizes();
    const i = Number(kind.closest<HTMLElement>('[data-prize]')!.dataset.prize);
    choice.prizes[i] = { kind: kind.value === 'bananas' ? 'bananas' : 'text', value: '' };
    $<HTMLElement>('#ch-prizes').innerHTML = String(prizeFields(ctx, choice.prizes));
    form.querySelector<HTMLInputElement>(`[data-prize="${i}"] [data-prize-value]`)?.focus();
    draw();
  });

  form.addEventListener('click', e => {
    const target = e.target as Element;
    const chip = target.closest<HTMLElement>('[data-fresh], [data-days]');
    if (chip) {
      const attr = chip.dataset.fresh !== undefined ? 'fresh' : 'days';
      if (attr === 'fresh') choice.fresh = chip.dataset.fresh === '1'; else choice.days = Number(chip.dataset.days);
      form.querySelectorAll<HTMLElement>(`[data-${attr}]`).forEach(c => {
        const on = c === chip;
        c.classList.toggle('active', on);
        c.setAttribute('aria-pressed', String(on));
      });
      draw();
      return;
    }
    const add = target.closest('[data-prize-add]');
    const remove = target.closest('[data-prize-remove]');
    if (!add && !remove) return;
    readPrizes();
    if (add) choice.prizes.push({ kind: choice.prizes.at(-1)?.kind ?? 'text', value: '' });
    else choice.prizes.splice(Number(remove!.closest<HTMLElement>('[data-prize]')!.dataset.prize), 1);
    $<HTMLElement>('#ch-prizes').innerHTML = String(prizeFields(ctx, choice.prizes));
    // Focus goes to the new prize, or stays with the prizes when one is taken away.
    (add ? form.querySelector<HTMLElement>(`[data-prize="${choice.prizes.length - 1}"] [data-prize-value]`)
      : form.querySelector<HTMLElement>('[data-prize-add]') ?? form.querySelector<HTMLElement>('[data-prize-value]'))?.focus();
    draw();
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const d = read();
    const prizes = prizesOf(d);
    const submit = $<HTMLButtonElement>('[type=submit]');
    if (sending || submit.disabled || !prizes) return;
    // Off while it's on its way, so a second press can't make it twice.
    sending = true;
    submit.disabled = true;
    $<HTMLElement>('#ch-why').textContent = t('Creating…');
    const res = await challengesApi('/api/challenges', {
      method: 'POST',
      body: { title: d.title.trim(), note: d.note.trim() || null, maps: d.maps, points: d.points, target: d.target, fresh: d.fresh, days: d.days, prizes },
    });
    if (!isCurrent()) return;
    if (res.ok && res.body?.challenge?.id) {
      toast(t('Sent to the bot. It answers within 15 minutes; your wallet shows the result.'));
      window.dispatchEvent(new CustomEvent('ptctb:requests'));
      go(`/challenge/${res.body.challenge.id}`);
      return;
    }
    sending = false;
    draw();
    $<HTMLElement>('#ch-why').textContent = problemText(res);
  });

  // What's already waiting for the bot comes off the wallet shown.
  if (data.wallet) {
    void myRequests<WalletRequest>().then(list => {
      if (!list || !isCurrent()) return;
      requests = list;
      draw();
    });
  }
  draw();
}
