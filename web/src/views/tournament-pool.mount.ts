// The pool builder in the browser: holds the builder's state (views/tournament-pool.ts State), deals and rerolls from
// pools.json with tournaments/pools.js, asks the endpoints about maps the site's data doesn't have (a pasted link),
// and saves. A click draws the builder again from the state; typing in a field only refreshes what depends on it (the
// pool's table, the checks, the buttons), so a field never loses its focus or what's half typed in it.

import type { Ctx } from '../kernel/ctx.ts';
import { tournamentsApi, problemText, type Check, type LookupBody, type PoolSlot } from '../client/tournaments.ts';
import { announce, go } from '../client/ui.ts';
import { toast } from '../client/fun.ts';
import { POOL_LIMITS, SHAPES, cleanCounts, deal, groupOf, parsePool, slotFrom } from '../../../tournaments/pools.js';
import { bandProblem, builder, earlierSets, findRound, fitPool, stateOf, type Data, type State } from './tournament-pool.ts';

export function mount(root: HTMLElement, ctx: Ctx, data: Data, isCurrent: () => boolean): void {
  const box = root.querySelector<HTMLElement>('#pb-box');
  const found = findRound(data);
  const start = stateOf(data);
  if (!box || !found || !start) return;
  const state: State = start;
  const { tn, round } = found;
  const { t, tn: plural } = ctx;
  let busy = false;

  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => box.querySelector<T>(selector);
  const value = (selector: string): string | undefined => $<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector)?.value;

  function remember(): void {
    state.undo = { pool: state.pool, counts: state.rules.counts, unknown: state.unknown };
    state.said = '';
  }

  function resize(counts: Record<string, number>): void {
    if (Object.keys(counts).every(mod => counts[mod] === state.rules.counts[mod])) return;
    remember();
    state.rules.counts = counts;
    state.pool = fitPool(counts, state.pool);
    state.unknown = state.unknown.filter(slot => state.pool.some(s => s.slot === slot));
    if (!state.pool.some(s => s.slot === state.replace)) state.replace = null;
  }

  /** The fields on the page into the state. A number that isn't one yet (half typed) leaves what was there. */
  function read(): void {
    const counts: Record<string, number> = { ...state.rules.counts };
    box!.querySelectorAll<HTMLInputElement>('[data-count]').forEach(el => { if (el.value !== '') counts[el.dataset.count!] = Number(el.value); });
    resize(cleanCounts(counts) as Record<string, number>);
    const band = (lo: string, hi: string, into: [number, number]) => {
      const min = Number(value(lo)), max = Number(value(hi));
      if (value(lo) !== undefined && value(lo) !== '' && Number.isFinite(min)) into[0] = Math.round(min * 10) / 10;
      if (value(hi) !== undefined && value(hi) !== '' && Number.isFinite(max)) into[1] = Math.round(max * 10) / 10;
    };
    band('#pb-min', '#pb-max', state.rules.stars);
    band('#pb-rmin', '#pb-rmax', state.bandStars);
    const longest = value('#pb-longest');
    if (longest !== undefined) state.rules.longest = longest === '' ? null : Number(longest);
    const picked = value('#pb-otr');
    if (picked !== undefined) state.rules.tournament = picked === '' ? null : Number(picked);
  }

  function draw(focus?: string): void {
    if (!isCurrent()) return;
    box!.innerHTML = String(builder(ctx, data, state));
    if (focus) box!.querySelector<HTMLElement>(focus)?.focus();
  }

  /** Refreshes what depends on the fields (the parts marked data-live), leaving the fields themselves alone. */
  function live(): void {
    const fresh = document.createElement('div');
    fresh.innerHTML = String(builder(ctx, data, state));
    box!.querySelectorAll<HTMLElement>('[data-live]').forEach(el => {
      const next = fresh.querySelector<HTMLElement>(`#${el.id}`);
      if (next) el.innerHTML = next.innerHTML;
    });
  }

  const say = (text: string) => {
    const where = $('[data-problem]');
    if (where) { where.textContent = text; where.hidden = !text; }
  };

  /** Keep the focus on the action and avoid changing the target slots while a lookup is in flight. */
  function waiting(button: HTMLButtonElement, label: string): () => void {
    busy = true;
    button.setAttribute('aria-disabled', 'true');
    const original = button.textContent;
    button.textContent = label;
    announce(label);
    const inputs = box!.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
    const selects = box!.querySelectorAll<HTMLSelectElement>('select');
    inputs.forEach(el => { el.readOnly = true; });
    selects.forEach(el => { el.disabled = true; });
    return () => {
      busy = false;
      button.removeAttribute('aria-disabled');
      button.textContent = original;
      inputs.forEach(el => { el.readOnly = false; });
      selects.forEach(el => { el.disabled = false; });
    };
  }

  const avoid = (): number[] => (state.rules.avoidEarlier ? earlierSets(tn, round.n) : []);

  /** Deals into some slots (all that aren't kept, when none are named), keeping the rest. A slot rerolled by name lets go of its map, kept or not. */
  function dealInto(only: string[] | null): void {
    if (!data.pools) return;
    const keep = state.pool.filter(s => s.map && s.kept && !only?.includes(s.slot));
    const slots = only ?? state.pool.filter(s => !(s.map && s.kept)).map(s => s.slot);
    const next = deal(data.pools, { counts: state.rules.counts, rules: state.rules, keep, only: slots, pool: state.pool, avoid: avoid() }) as PoolSlot[];
    if (next.some((s, i) => s.map !== state.pool[i]!.map || s.kept !== state.pool[i]!.kept)) remember();
    state.unknown = state.unknown.filter(slot => next.find(s => s.slot === slot)?.map === state.pool.find(s => s.slot === slot)?.map);
    state.pool = next;
    const empty = state.pool.filter(s => slots.includes(s.slot) && !s.map).map(s => s.slot);
    state.said = empty.length ? t('Nothing fits {slots}: widen the stars, allow longer maps, or paste a map of your own.', { slots: empty.join(', ') }) : '';
    announce(state.said || t('{have} of {of} slots have a map', { have: state.pool.filter(s => s.map).length, of: state.pool.length }));
  }

  // The maps the site's own data has, by id; anything else is asked of the endpoints.
  let byId: Map<number, unknown[]> | null = null;
  const known = (): Map<number, unknown[]> => (byId ??= new Map((data.pools?.maps ?? []).map(tuple => [Number(tuple[0]), tuple])));

  const WHY: Record<string, string> = /* i18n */ {
    not_found: 'isn’t a map on osu!',
    mode: 'can’t be played in osu!catch',
    unranked: 'isn’t ranked',
    unavailable: 'osu! couldn’t be asked just now',
  };

  /** Each map as a pools.json tuple, or why it can't be used. */
  async function resolve(ids: number[]): Promise<Map<number, { tuple: unknown[] | null; why: string }>> {
    const out = new Map<number, { tuple: unknown[] | null; why: string }>();
    const ask: number[] = [];
    for (const id of new Set(ids)) { const tuple = known().get(id); if (tuple) out.set(id, { tuple, why: '' }); else ask.push(id); }
    if (ask.length) {
      const res = await tournamentsApi('/api/tournaments/lookup', { method: 'POST', body: { maps: ask } });
      const answered = res.ok ? ((res.body as unknown as LookupBody).maps ?? []) : [];
      for (const id of ask) {
        const got = answered.find(m => m.id === id);
        out.set(id, got?.tuple ? { tuple: got.tuple, why: '' } : { tuple: null, why: res.ok ? t(WHY[got?.why ?? 'not_found'] ?? WHY.not_found!) : problemText(res) });
      }
    }
    return out;
  }

  const place = (slot: string, tuple: unknown[]): void => {
    const filled = slotFrom(tuple, slot, { from: 'own', kept: true }) as PoolSlot;
    state.pool = state.pool.map(s => (s.slot === slot ? filled : s));
    state.unknown = state.unknown.filter(x => x !== slot);
  };

  /** One map, pasted for a slot. */
  async function use(slot: string, button: HTMLButtonElement): Promise<void> {
    const input = $<HTMLInputElement>('#pb-paste')!;
    const fail = (text: string) => {
      $('#pb-replace-error')!.textContent = text;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'pb-replace-error');
      input.focus();
    };
    const id = (parsePool(input.value) as { maps: { map: number }[] }).maps[0]?.map;
    if (!id) return fail(t('That isn’t a map’s link or id. A set’s link needs its difficulty: open the difficulty on osu! and copy that address.'));
    const done = waiting(button, t('Checking maps…'));
    const got = (await resolve([id]).finally(done)).get(id);
    if (!isCurrent()) return;
    if (!got?.tuple) return fail(t('That map {why}.', { why: got?.why ?? '' }));
    read();
    remember();
    place(slot, got.tuple);
    state.replace = null;
    announce(plural(1, '{n} map put in.', '{n} maps put in.'));
    draw(`[data-key="replace-${slot}"]`);
  }

  /** A whole pool, pasted: each line into its slot (growing the shape where it names one the shape lacks), the rest into the empty ones. */
  async function pasteAll(button: HTMLButtonElement): Promise<void> {
    read();
    const { maps, skipped } = parsePool(state.pasteText) as { maps: { slot: string | null; map: number }[]; skipped: number };
    if (!maps.length) { state.said = t('No line there names a map: each needs an osu! link to a difficulty, or a beatmap id.'); draw('#pb-all'); announce(state.said); return; }
    const done = waiting(button, t('Checking maps…'));
    const got = await resolve(maps.map(m => m.map)).finally(done);
    if (!isCurrent()) return;
    remember();
    const counts = { ...state.rules.counts };
    for (const { slot } of maps) {
      if (!slot) continue;
      const group = groupOf(slot) as string;
      counts[group] = group === 'TB' ? 1 : Math.min(POOL_LIMITS.perMod, Math.max(counts[group] ?? 0, Number(slot.slice(2))));
    }
    state.rules.counts = cleanCounts(counts) as Record<string, number>;
    state.pool = fitPool(state.rules.counts, state.pool);
    const taken = new Set<string>();
    const bad: string[] = [];
    let put = 0, noRoom = 0;
    const has = (slot: string) => state.pool.some(s => s.slot === slot);
    for (const { slot, map } of maps.filter(m => m.slot)) {
      const answer = got.get(map);
      if (!answer?.tuple) { bad.push(`${map} (${answer?.why ?? ''})`); continue; }
      if (!has(slot!) || taken.has(slot!)) { noRoom++; continue; }
      place(slot!, answer.tuple); taken.add(slot!); put++;
    }
    for (const { map } of maps.filter(m => !m.slot)) {
      const answer = got.get(map);
      if (!answer?.tuple) { bad.push(`${map} (${answer?.why ?? ''})`); continue; }
      const free = state.pool.find(s => !s.map && !taken.has(s.slot));
      if (!free) { noRoom++; continue; }
      place(free.slot, answer.tuple); taken.add(free.slot); put++;
    }
    state.said = [
      plural(put, '{n} map put in.', '{n} maps put in.'),
      skipped ? plural(skipped, '{n} line named no map.', '{n} lines named no map.') : '',
      noRoom ? plural(noRoom, '{n} had no slot to go in: add slots, or name each line’s slot.', '{n} had no slot to go in: add slots, or name each line’s slot.') : '',
      bad.length ? t('Left out: {list}.', { list: bad.join(', ') }) : '',
    ].filter(Boolean).join(' ');
    if (put && !bad.length && !noRoom) { state.pasteText = ''; state.pasteOpen = false; }
    draw('#pb-said');
  }

  async function save(button: HTMLButtonElement): Promise<void> {
    read();
    say('');
    const problem = bandProblem(ctx, state);
    if (problem) { say(problem); return; }
    const done = waiting(button, t('Saving…'));
    const body = state.kind === 'pool'
      ? { maps: 'pool', rules: state.rules, show: state.show, pool: state.pool.filter(s => s.map).map(s => ({ slot: s.slot, map: s.map, from: s.from ?? 'deal', kept: Boolean(s.kept) })) }
      : { maps: 'rolled', rolled: { ...state.rolled, stars: state.band === 'set' ? state.bandStars : null } };
    const res = await tournamentsApi(`/api/tournaments/${data.id}/pool/${data.n}`, { method: 'PUT', body }).finally(done);
    if (!isCurrent()) return;
    if (res.ok) {
      toast(state.kind === 'pool' ? t('The pool is saved.') : t('Saved: the bot rolls this round’s maps.'));
      go(tn.status === 'draft' ? `/tournament/${data.id}` : `/tournament/${data.id}/pools?round=${data.n}`);
      return;
    }
    // The server can replace an estimated mod rating with the actual one. Re-run the checks with its map data so
    // the rejected slots are marked in the table, even when they passed the local check before saving.
    const checks = Array.isArray(res.body?.checks) ? (res.body.checks as Check[]) : [];
    const off = checks.find(c => c.code === 'playable' && !c.ok)?.off;
    if (Array.isArray(off)) state.unknown = off.filter((x): x is string => typeof x === 'string');
    if (Array.isArray(res.body?.pool)) {
      const checked = res.body.pool as PoolSlot[];
      state.pool = state.pool.map(s => checked.find(c => c.slot === s.slot && c.map === s.map && c.stars !== undefined) ?? s);
    }
    draw();
    say(problemText(res));
    const problemLine = $('[data-problem]');
    if (problemLine) { problemLine.tabIndex = -1; problemLine.focus(); }
  }

  // Typing: into the state, and only what depends on it is drawn again.
  box.addEventListener('input', e => {
    const el = e.target as HTMLInputElement;
    if (el.id === 'pb-paste') {
      state.replacement = el.value;
      $('#pb-replace-error')!.textContent = '';
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-describedby');
      return;
    }
    if (el.id === 'pb-all') { state.pasteText = el.value; return; }
    read();
    state.said = '';
    live();
  });

  // On commit, show the count or rating we kept. Replacing live sections here would lose a pending button click.
  box.addEventListener('change', e => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.count) el.value = String(state.rules.counts[el.dataset.count]);
    else if (el.type === 'number') {
      const stars = state.kind === 'pool' ? state.rules.stars : state.bandStars;
      el.value = String(stars[el.id.endsWith('min') ? 0 : 1]);
    }
  });

  box.addEventListener('keydown', e => {
    const el = e.target as HTMLElement;
    if (busy) return;
    if (e.key === 'Enter' && el.id === 'pb-paste') { e.preventDefault(); $<HTMLButtonElement>('[data-use]')?.click(); }
    else if (e.key === 'Enter' && el.matches('input')) e.preventDefault();
    else if (e.key === 'Escape' && state.pasteOpen && (el.id === 'pb-all' || !state.replace)) { e.preventDefault(); state.pasteOpen = false; draw('[data-open-paste]'); }
    else if (e.key === 'Escape' && state.replace) { e.preventDefault(); const slot = state.replace; read(); state.replace = null; draw(`[data-key="replace-${slot}"]`); }
  });

  // A draft's organiser comes from the rounds' table of its form, and goes back to it: the form's mount reads this.
  if (tn.status === 'draft') { try { sessionStorage.setItem('tn-rounds', String(data.id)); } catch { /* no storage: the form opens at its top */ } }

  box.addEventListener('click', e => {
    if (busy) return;
    const target = e.target as Element;
    const key = (el: HTMLElement) => `[data-key="${el.dataset.key}"]`;

    const jump = target.closest<HTMLElement>('[data-jump]');
    if (jump) {
      const destination = $(jump.dataset.jump!);
      destination?.focus({ preventScroll: true });
      destination?.scrollIntoView({ block: 'center' });
      return;
    }
    if (target.closest('[data-open-paste]')) {
      state.pasteOpen = !state.pasteOpen;
      state.said = '';
      draw(state.pasteOpen ? '#pb-all' : '[data-open-paste]');
      return;
    }
    if (target.closest('[data-undo]') && state.undo) {
      state.pool = state.undo.pool;
      state.rules.counts = state.undo.counts;
      state.unknown = state.undo.unknown;
      state.undo = null;
      state.replace = null;
      state.said = t('Restored the previous pool.');
      draw('#pb-said');
      return;
    }
    const set = target.closest<HTMLElement>('[data-set]');
    if (set) {
      read();
      const { set: name, value: v = '' } = set.dataset;
      if (name === 'kind') state.kind = v === 'rolled' ? 'rolled' : 'pool';
      else if (name === 'shape') resize({ ...(SHAPES as Record<string, Record<string, number>>)[v]! });
      else if (name === 'source') state.rules.source = v === 'one' ? 'one' : 'otr';
      else if (name === 'show') state.show = v as State['show'];
      else if (name === 'band') state.band = v === 'set' ? 'set' : 'fit';
      else if (name === 'converts') state.rolled.converts = v as State['rolled']['converts'];
      else if (name === 'rerolls') state.rolled.rerolls = Number(v);
      draw(key(set));
      return;
    }
    const mod = target.closest<HTMLElement>('[data-mod]');
    if (mod) {
      read();
      const name = mod.dataset.mod!;
      const mods = state.rolled.mods.includes(name) ? state.rolled.mods.filter(m => m !== name) : [...state.rolled.mods, name];
      // One mod at least stays in the mix.
      if (mods.length) state.rolled.mods = mods;
      draw(key(mod));
      return;
    }
    const toggle = target.closest<HTMLElement>('[data-toggle]');
    if (toggle) {
      read();
      const name = toggle.dataset.toggle as 'avoidEarlier' | 'preferFresh' | 'converts';
      state.rules[name] = !state.rules[name];
      draw(key(toggle));
      return;
    }
    if (target.closest('[data-deal]')) {
      read();
      const empty = state.pool.filter(s => !s.map).map(s => s.slot);
      dealInto(empty.length && empty.length < state.pool.length ? empty : null);
      draw('[data-key="deal"]');
      return;
    }
    const reroll = target.closest<HTMLElement>('[data-reroll]');
    if (reroll) { read(); dealInto([reroll.dataset.reroll!]); draw(key(reroll)); return; }
    const keep = target.closest<HTMLElement>('[data-keep]');
    if (keep) {
      read();
      remember();
      state.pool = state.pool.map(s => (s.slot === keep.dataset.keep && s.map ? { ...s, kept: !s.kept } : s));
      draw(key(keep));
      return;
    }
    const use_ = target.closest<HTMLButtonElement>('[data-use]');
    if (use_) { void use(use_.dataset.use!, use_); return; }
    const replace = target.closest<HTMLElement>('[data-replace]');
    if (replace) {
      read();
      const slot = replace.dataset.replace!;
      state.replace = state.replace === slot ? null : slot;
      state.replacement = '';
      state.said = '';
      draw(state.replace ? '#pb-paste' : `[data-key="replace-${slot}"]`);
      return;
    }
    const all = target.closest<HTMLButtonElement>('[data-paste-all]');
    if (all) { void pasteAll(all); return; }
    const saveButton = target.closest<HTMLButtonElement>('[data-save]');
    if (saveButton && !saveButton.disabled) void save(saveButton);
  });
}
