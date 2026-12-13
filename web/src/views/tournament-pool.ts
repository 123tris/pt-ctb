// The pool builder (/tournament/:id/pool/:round): how one round gets its maps. Either a pool with bans and picks, built
// four ways that mix freely (a preset shape, a deal from the maps catch tournaments have played, one past tournament's
// own pool, or the organiser's maps pasted one by one or whole), or no pool at all: the bot rolls each map as it does
// in a duel. The deal runs here in the browser from pools.json (tournaments/pools.js), so a reroll is instant; the
// endpoint checks the pool again when it is saved. The markup is pure, drawn from the builder's state;
// tournament-pool.mount.ts holds that state and changes it.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Check, Full, OneBody, PoolRules, PoolSlot, Rolled, Round } from '../client/tournaments.ts';
import { POOL_LIMITS, SHAPES, SLOT_MODS, candidates, checkPool, cleanCounts, modOf, slotsNeeded, slotsOf } from '../../../tournaments/pools.js';
import { LIMITS, ROLLED_MODS } from '../../../tournaments/rules.js';
import { empty } from '../ui/page.ts';
import { bansText, bestOfText, checkList, coversText, experimentalTag, mayEditPool, poolCheckText, poolTable, roundName, troubleText, type Trouble } from '../ui/tournaments.ts';

/** pools.json: the maps catch tournaments have played, their pools, and what the bot won't play (tournaments/pools.js). */
export interface PoolsFile { stamp?: number; maps: unknown[][]; tournaments: [number, string, [number, string][]][]; banned: number[] }

export interface Data {
  id: number;
  n: number;
  /** The endpoints' answer; null when they aren't on this copy ('off') or couldn't be reached ('down'). */
  body: OneBody | null;
  trouble: Trouble;
  /** pools.json, or null where the site's data has none (the deal has nothing to draw from; pasting still works). */
  pools: PoolsFile | null;
}

/** The builder as it stands. */
export interface State {
  kind: 'pool' | 'rolled';
  rules: PoolRules;
  /** One entry a slot of the shape, in order; an empty slot is { slot, mod, map: null }. */
  pool: PoolSlot[];
  show: Round['show'];
  rolled: Rolled;
  /** A rolled round's stars: fit to the two teams, or the band typed. */
  band: 'fit' | 'set';
  bandStars: [number, number];
  /** The slot whose "Replace…" box is open. */
  replace: string | null;
  replacement: string;
  /** One step back for a deal, resize or paste. Map edits replace their slots, so the old rows are safe to reuse. */
  undo: { pool: PoolSlot[]; counts: Record<string, number>; unknown: string[] } | null;
  pasteOpen: boolean;
  pasteText: string;
  /** Slots whose map the endpoints couldn't use. */
  unknown: string[];
  /** What the last paste or lookup did, in words. */
  said: string;
}

const LONGEST = [180, 240, 300, 360];

export const findRound = (data: Data): { tn: Full; round: Round } | null => {
  const tn = data.body?.tournament;
  const round = tn?.rounds.find(r => r.n === data.n);
  return tn && round ? { tn, round } : null;
};

/** Whether the visitor may change this round's maps: its organiser until players can see them, an admin always. */
export function mayChange(data: Data): boolean {
  const found = findRound(data);
  return !!found && mayEditPool(found.tn, found.round, data.body?.you ?? null);
}

/** The beatmap sets in earlier rounds' pools. */
export const earlierSets = (tn: Full, n: number): number[] => tn.rounds.filter(r => r.n < n && r.pool).flatMap(r => r.pool!.filter(s => s.map && s.set).map(s => s.set!));

/** A shape's slots, holding what the pool had for each. */
export function fitPool(counts: Record<string, number>, pool: readonly PoolSlot[]): PoolSlot[] {
  const had = new Map(pool.filter(s => s.map).map(s => [s.slot, s]));
  return (slotsOf(counts) as string[]).map(slot => had.get(slot) ?? { slot, mod: modOf(slot) as string, map: null });
}

/** The smallest preset with room for a format. */
function shapeFor(bestOf: number, bans: number): Record<string, number> {
  const need = slotsNeeded(bestOf, bans) as number;
  const shapes = SHAPES as Record<string, Record<string, number>>;
  const other = (c: Record<string, number>) => Object.entries(c).reduce((n, [mod, count]) => n + (mod === 'TB' ? 0 : count), 0);
  const fit = ['small', 'standard', 'large'].find(name => other(shapes[name]!) >= need + 1) ?? 'large';
  const counts = { ...shapes[fit]! };
  // A long format with two bans outgrows the largest preset: more nomod slots make up the rest.
  while (other(counts) < need && counts.NM! < POOL_LIMITS.perMod) counts.NM!++;
  for (const mod of ['HD', 'HR', 'DT']) while (other(counts) < need && counts[mod]! < POOL_LIMITS.perMod) counts[mod]!++;
  return counts;
}

/** The builder for a round: what it has saved, or a start that fits its format and follows the round before. */
export function stateOf(data: Data): State | null {
  const found = findRound(data);
  if (!found) return null;
  const { tn, round } = found;
  const before = tn.rounds.filter(r => r.n < round.n && r.rules).at(-1)?.rules ?? null;
  const step = (x: number) => Math.min(POOL_LIMITS.starsMax, Math.round((x + 0.3) * 10) / 10);
  const rules: PoolRules = round.rules ? { ...round.rules, counts: cleanCounts(round.rules.counts) as Record<string, number>, stars: [...round.rules.stars] }
    : {
      counts: shapeFor(round.bestOf, round.bans), stars: before ? [step(before.stars[0]), step(before.stars[1])] : [4.5, 5.8], longest: before ? before.longest : 300,
      source: before?.source === 'one' ? 'one' : 'otr', tournament: before?.source === 'one' ? before.tournament : null,
      converts: before?.converts ?? false, preferFresh: before?.preferFresh ?? false, avoidEarlier: true,
    };
  if (rules.source === 'ranked') rules.source = 'otr';
  const rolled: Rolled = round.rolled ? { ...round.rolled } : { stars: null, mods: [...(ROLLED_MODS as string[])], converts: 'some', rerolls: 1 };
  return {
    kind: round.maps === 'rolled' ? 'rolled' : 'pool', rules, pool: fitPool(rules.counts, round.pool ?? []), show: round.show ?? 'before', rolled,
    band: rolled.stars ? 'set' : 'fit', bandStars: rolled.stars ? [...rolled.stars] : [4.5, 6],
    replace: null, replacement: '', undo: null, pasteOpen: false, pasteText: '', unknown: [], said: '',
  };
}

/** A fixed band must fit the dealer's limits, even if every slot happens to pass the map checks. */
export function bandProblem({ t, fmt }: Ctx, state: State): string {
  if (state.kind === 'rolled' && state.band === 'fit') return '';
  const [lo, hi] = state.kind === 'pool' ? state.rules.stars : state.bandStars;
  const { starsMin, starsMax, bandMin } = POOL_LIMITS;
  return lo >= starsMin && hi <= starsMax && hi - lo >= bandMin - 1e-9 ? ''
    : t('Choose between {min} and {max} stars, with at least {gap} between them.', { min: starsMin, max: starsMax, gap: fmt.num(bandMin, 1) });
}

/** The pool's checks as the site sees them now (the endpoint runs them again on saving). */
export function checksOf(data: Data, state: State): Check[] {
  const found = findRound(data)!;
  const { tn, round } = found;
  return checkPool(state.pool, {
    counts: state.rules.counts, rules: state.rules, format: { bestOf: round.bestOf, bans: round.bans },
    earlier: state.rules.avoidEarlier && round.n > 1 ? earlierSets(tn, round.n) : null, banned: data.pools?.banned ?? [], unknown: state.unknown,
  }) as Check[];
}

export const title = (ctx: Ctx, data: Data): string => {
  const found = findRound(data);
  return found ? ctx.t('Maps for {round}', { round: roundName(ctx, found.round, found.tn) }) : ctx.t('Maps for a round');
};

const chip = (attr: string, value: string | number, label: Value, on: boolean): Safe =>
  html`<button class="chip ${on ? 'active' : ''}" type="button" data-set="${raw(attr)}" data-value="${value}" data-key="${raw(attr)}-${value}" aria-pressed="${on ? 'true' : 'false'}">${label}</button>`;
const chips = (attr: string, labelId: string, items: [string | number, Value][], current: string | number): Safe =>
  html`<div class="chips" role="group" aria-labelledby="${labelId}">${items.map(([value, text]) => chip(attr, value, text, String(value) === String(current)))}</div>`;
const toggle = (key: string, label: string, on: boolean, { t }: Ctx): Safe =>
  html`<button class="btn btn-small" type="button" role="switch" aria-checked="${String(on)}" data-toggle="${raw(key)}" data-key="toggle-${raw(key)}">${label} <span class="switch-state">${on ? t('On') : t('Off')}</span></button>`;

const total = (counts: Record<string, number>): number => Object.values(counts).reduce((a, b) => a + b, 0);
const sameCounts = (a: Record<string, number>, b: Record<string, number>): boolean => (SLOT_MODS as string[]).every(mod => (a[mod] ?? 0) === (b[mod] ?? 0));

/** A pool with bans and picks: its shape, where its maps come from, the maps, and when players see them. */
function poolParts(ctx: Ctx, data: Data, state: State, tn: Full, round: Round): Safe {
  const { t, tn: plural, fmt } = ctx;
  const { rules } = state;
  const shapes = SHAPES as Record<string, Record<string, number>>;
  const shape = Object.keys(shapes).find(name => sameCounts(shapes[name]!, rules.counts)) ?? '';
  const need = slotsNeeded(round.bestOf, round.bans) as number;
  const filled = state.pool.filter(s => s.map).length;
  const kept = state.pool.filter(s => s.map && s.kept).length;
  const checks = checksOf(data, state);
  const problem = bandProblem(ctx, state);
  const sound = !problem && checks.every(c => c.ok);
  const empty = state.pool.find(s => !s.map);
  const issues = checks.filter(c => !c.ok && c.code !== 'filled');
  const problemSlots = new Set(issues.flatMap(c => Array.isArray(c.off) ? c.off.map(item => typeof item === 'string' ? item : item.slot) : []));
  const jump = problem ? '#pb-min' : issues[0]?.code === 'size' ? '[data-count=NM]' : issues[0]?.code === 'tb' ? '[data-count=TB]'
    : issues.length ? '[data-fix]' : empty ? `[data-key=replace-${empty.slot}]` : '';
  const before = tn.rounds.filter(r => r.n < round.n && r.rules).at(-1);
  const modLabel = (mod: string) => (mod === 'TB' ? t('Tiebreaker') : mod === 'FM' ? t('Free mod') : mod);
  const picked = rules.source === 'one' ? data.pools?.tournaments.find(x => x[0] === rules.tournament) ?? null : null;
  const canDeal = !!data.pools && !problem && (rules.source !== 'one' || !!picked);
  // How many of the one tournament's maps fit any slot of this shape.
  const fitting = picked && data.pools ? new Set((SLOT_MODS as string[]).filter(mod => rules.counts[mod]).flatMap(mod =>
    (candidates(data.pools, mod, rules) as unknown[][]).map(tuple => tuple[0]))).size : 0;
  const slotActions = (s: PoolSlot): Safe => html`<span class="btn-row" role="group" aria-label="${s.slot}">
      ${data.pools ? html`<button class="btn btn-small" type="button" data-reroll="${s.slot}" data-key="reroll-${s.slot}" ${canDeal ? '' : raw('disabled')}>${s.map ? t('Reroll') : t('Deal')}<span class="sr-only"> ${s.slot}</span></button>
        ${s.map ? html`<button class="btn btn-small" type="button" data-keep="${s.slot}" data-key="keep-${s.slot}" aria-pressed="${s.kept ? 'true' : 'false'}">${t('Keep')}<span class="sr-only"> ${s.slot}</span></button>` : ''}` : ''}
      <button class="btn btn-small" type="button" data-replace="${s.slot}" data-key="replace-${s.slot}" aria-expanded="${state.replace === s.slot ? 'true' : 'false'}" ${problemSlots.has(s.slot) ? raw('data-fix') : ''}>${s.map ? t('Replace…') : t('Paste…')}<span class="sr-only"> ${s.slot}</span></button></span>
      ${problemSlots.has(s.slot) ? html`<span class="small challenge-warn">${t('Check this map')}</span>` : ''}
      ${state.replace === s.slot ? html`<div class="tn-paste" data-box="replace"><label class="small muted" for="pb-paste">${t('A map for {slot}: its osu! link or beatmap id', { slot: s.slot })}</label>
        <input class="input" id="pb-paste" autocomplete="off" spellcheck="false" placeholder="https://osu.ppy.sh/b/2397952" value="${state.replacement}">
        <button class="btn btn-small" type="button" data-use="${s.slot}">${t('Use it')}</button><button class="btn btn-small" type="button" data-replace="${s.slot}">${t('Cancel')}</button>
        <span class="small challenge-warn" id="pb-replace-error" role="alert"></span></div>` : ''}`;
  const dealLabel = !filled ? t('Deal the pool') : empty ? t('Fill empty slots') : kept ? t('Reroll unkept maps') : t('Reroll them all');

  return html`<div class="tn-pool-setup">
    <section class="challenge-part">
      <h2>${t('Pool setup')}</h2>
      <div class="field"><span class="field-label" id="pb-shape-l">${t('Size')}</span><div id="pb-shape-chips" data-live>${chips('shape', 'pb-shape-l', Object.entries(shapes).map(([name, counts]) => [name,
        `${name === 'small' ? t('Small') : name === 'standard' ? t('Standard') : t('Large')} · ${plural(total(counts), '{n} map', '{n} maps')}`] as [string, string]), shape)}</div></div>
      <div class="field"><span class="field-label" id="pb-counts-l">${t('Maps for each mod')}</span>
        <div class="tn-counts" role="group" aria-labelledby="pb-counts-l">${(SLOT_MODS as string[]).map(mod => html`<label class="tn-count">${modLabel(mod)}<input class="input" type="number" inputmode="numeric" min="0" max="${mod === 'TB' ? 1 : POOL_LIMITS.perMod}" step="1"
          value="${rules.counts[mod] ?? 0}" data-count="${mod}" data-key="count-${mod}"></label>`)}</div></div>
      <p class="small muted">${t('You need at least {need} maps plus a tiebreaker. Free mod lets each player choose their mods.', { need })}</p>
      <div class="tn-field-row">
        <div class="field"><label for="pb-min">${t('Min stars')}</label><input class="input tn-num" id="pb-min" type="number" inputmode="decimal" min="${POOL_LIMITS.starsMin}" max="${POOL_LIMITS.starsMax}" step="0.1" value="${rules.stars[0]}" data-key="pb-min"></div>
        <div class="field"><label for="pb-max">${t('Max stars')}</label><input class="input tn-num" id="pb-max" type="number" inputmode="decimal" min="${POOL_LIMITS.starsMin}" max="${POOL_LIMITS.starsMax}" step="0.1" value="${rules.stars[1]}" data-key="pb-max"></div>
        <div class="field"><label for="pb-longest">${t('Longest map')}</label><select class="select" id="pb-longest" data-key="pb-longest">${LONGEST.map(s => html`<option value="${s}" ${rules.longest === s ? raw('selected') : ''}>${fmt.duration(s)}</option>`)}
          <option value="" ${rules.longest === null || !LONGEST.includes(rules.longest) ? raw('selected') : ''}>${t('Any length')}</option></select></div>
      </div>
      <p id="pb-stars" data-live class="small muted" aria-live="polite">${problem ? html`<span class="challenge-warn">${problem}</span>` : t('Stars and length include the slot’s mod.')}${
        before?.rules ? html` ${t('{round} used {band}.', { round: roundName(ctx, before, tn), band: `${fmt.num(before.rules.stars[0], 1)}–${fmt.num(before.rules.stars[1], 1)}★` })}` : ''}</p>
    </section>

    <section class="challenge-part">
      <h2>${t('Map source')}</h2>
      ${data.pools ? html`<div class="field"><span class="field-label" id="pb-source-l">${t('Deal from')}</span>${chips('source', 'pb-source-l', [['otr', t('All tournaments')], ['one', t('One tournament')]], rules.source)}</div>
        ${rules.source === 'one' ? html`<div class="tn-otr"><div class="field"><label for="pb-otr">${t('Tournament')}</label><select class="select" id="pb-otr" data-key="pb-otr">
            <option value="" ${rules.tournament === null ? raw('selected') : ''}>${t('Choose a tournament…')}</option>
            ${[...data.pools.tournaments].sort((a, b) => a[1].localeCompare(b[1], ctx.locale)).map(([id, name]) => html`<option value="${id}" ${rules.tournament === id ? raw('selected') : ''}>${name}</option>`)}</select></div>
          <div id="pb-otr-fit" data-live>${picked ? html`<p class="small muted">${t('It played {n}: {fit} fit this shape and these stars, each under the mod it was played with. What fits no slot stays out.', { n: plural(picked[2].length, '{n} map', '{n} maps'), fit: fmt.num(fitting) })}</p>` : ''}</div></div>`
          : html`<p class="small muted">${t('{maps} maps from {tournaments} osu!catch tournaments on o!TR. Each slot favours maps played with its mod.', {
            maps: fmt.num(data.pools.maps.length), tournaments: fmt.num(data.pools.tournaments.length) })}</p>`}
        <div class="tn-switches">
          ${round.n > 1 ? toggle('avoidEarlier', t('Exclude earlier rounds'), rules.avoidEarlier, ctx) : ''}
          ${toggle('preferFresh', t('Prefer fewer PT scores'), rules.preferFresh, ctx)}
          ${toggle('converts', t('Allow converts'), rules.converts, ctx)}
        </div>`
        : html`<p class="notice">${t('This copy of the site’s data has no tournament maps to deal from yet. Paste your own maps below: one by one, or the whole pool.')}</p>`}
    </section>
    </div>

    <section class="challenge-part tn-part-wide" id="pb-pool" data-live>
      <div class="tn-pool-bar">
        <h2>${t('The pool')}</h2>
        <p class="small muted" id="pb-progress">${t('{have} of {of} slots have a map', { have: filled, of: state.pool.length })}${kept ? ` · ${plural(kept, '{n} kept', '{n} kept')}` : ''}</p>
        <div class="btn-row">
          ${data.pools ? html`<button class="btn ${empty && canDeal ? 'btn-primary' : ''}" type="button" data-deal data-key="deal" ${canDeal && kept < state.pool.length ? '' : raw('disabled')}>${dealLabel}</button>` : ''}
          <button class="btn ${!canDeal && empty ? 'btn-primary' : ''}" type="button" data-open-paste aria-controls="pb-paste-all" aria-expanded="${String(state.pasteOpen)}">${t('Paste maps…')}</button>
          ${state.undo ? html`<button class="btn" type="button" data-undo>${t('Undo')}</button>` : ''}
          ${sound ? html`<button class="link-button small" type="button" data-jump="#pb-show-l">${t('Review and save')}</button>` : ''}
        </div>
      </div>
      ${data.pools && filled ? html`<p class="small muted">${t('Keep protects a map when you reroll the pool.')}</p>` : ''}
      <div id="pb-paste-all" class="tn-sum" ${state.pasteOpen ? '' : raw('hidden')}>
        <div class="field"><label for="pb-all">${t('Paste one osu! difficulty link or beatmap ID per line. Include a slot (NM1 2397952) to replace that map, or leave it out to fill the next empty slot.')}</label>
          <textarea class="input" id="pb-all" rows="5" spellcheck="false">${state.pasteText}</textarea></div>
        <div class="btn-row"><button class="btn btn-small" type="button" data-paste-all>${t('Add maps')}</button>
          <button class="btn btn-small" type="button" data-open-paste>${t('Cancel')}</button></div>
      </div>
      <p class="small ${state.said ? '' : 'sr-only'}" id="pb-said" tabindex="-1" role="status">${state.said}</p>
      ${issues.length ? checkList(ctx, issues.map(c => [false, poolCheckText(ctx, c)] as const)) : ''}
      ${poolTable(ctx, state.pool, { actions: slotActions, label: t('The pool') })}
    </section>

    <section class="challenge-part" id="pb-foot" data-live>
      <div class="field"><span class="field-label" id="pb-show-l" tabindex="-1">${t('Players see this pool')}</span>${chips('show', 'pb-show-l', [['approval', t('When sign-ups open')],
        ['before', round.n > 1 ? t('When the round before ends') : t('When the bracket is drawn')], ['start', t('When this round starts')]], state.show)}</div>
      ${sound ? html`<details class="history"><summary><h3 class="card-h">${t('All pool checks passed')}</h3><span class="history-toggle"></span></summary>
        <div class="history-body">${checkList(ctx, checks.map(c => [c.ok, poolCheckText(ctx, c)] as const))}</div></details>`
        : html`<div class="btn-row small" aria-live="polite"><span>${problem || (issues.length ? poolCheckText(ctx, issues[0]!) : t('Fill all slots before saving.'))}</span>
          <button class="link-button" type="button" data-jump="${jump}">${t('Go to issue')}</button></div>`}
      <p class="challenge-warn small" role="alert" data-problem hidden></p>
      <div class="btn-row"><button class="btn ${sound ? 'btn-primary' : ''}" type="button" data-save ${sound ? '' : raw('disabled')}>${t('Save the pool')}</button><a class="btn" href="/tournament/${tn.id}">${t('Back to the tournament')}</a></div>
    </section>`;
}

/** No pool: what the bot rolls from. */
function rolledParts(ctx: Ctx, state: State, tn: Full): Safe {
  const { t, tn: plural } = ctx;
  const r = state.rolled;
  const problem = bandProblem(ctx, state);
  return html`<section class="challenge-part">
      <h2>${t('What the bot rolls')}</h2>
      <p class="notice">${t('The bot picks a map and mod each game. There are no bans, player picks or practice maps.')}</p>
      <div class="field"><span class="field-label" id="pb-band-l">${t('Stars')}</span>${chips('band', 'pb-band-l', [['fit', tn.size === 1 ? t('Fit to the two players, as duels do') : t('Fit to the two teams, as duels do')], ['set', t('A fixed band…')]], state.band)}</div>
      ${state.band === 'set' ? html`<div class="tn-field-row">
        <div class="field"><label for="pb-rmin">${t('Min stars')}</label><input class="input tn-num" id="pb-rmin" type="number" inputmode="decimal" min="1" max="10" step="0.1" value="${state.bandStars[0]}" data-key="pb-rmin"></div>
        <div class="field"><label for="pb-rmax">${t('Max stars')}</label><input class="input tn-num" id="pb-rmax" type="number" inputmode="decimal" min="1" max="10" step="0.1" value="${state.bandStars[1]}" data-key="pb-rmax"></div></div>` : ''}
      <div class="field"><span class="field-label" id="pb-mods-l">${t('Mods in the mix')}</span><div class="chips" role="group" aria-labelledby="pb-mods-l">${(ROLLED_MODS as string[]).map(mod =>
        html`<button class="chip ${r.mods.includes(mod) ? 'active' : ''}" type="button" data-mod="${mod}" data-key="mod-${mod}" aria-pressed="${r.mods.includes(mod) ? 'true' : 'false'}">${mod}</button>`)}</div></div>
      <p class="small muted">${t('Nomod comes up most; a mod that was just played is less likely next, as in duels.')}</p>
      <div class="field"><span class="field-label" id="pb-conv-l">${t('Converts')}</span>${chips('converts', 'pb-conv-l', [['some', t('Some (1 map in 5)')], ['none', t('None')], ['only', t('Only converts')]], r.converts)}</div>
      <div class="field"><span class="field-label" id="pb-rerolls-l">${t('Rerolls')}</span>${chips('rerolls', 'pb-rerolls-l',
        Array.from({ length: (LIMITS.rerolls as number) + 1 }, (_, n) => [n, n ? plural(n, '{n} for each side', '{n} for each side') : t('None')] as [number, string]), r.rerolls)}</div>
    </section>
    <section class="challenge-part" id="pb-rolled-foot" data-live>
      <p class="challenge-warn small" role="alert" data-problem hidden></p>
      ${problem ? html`<p class="challenge-warn small" role="alert">${problem}</p>` : ''}
      <div class="btn-row"><button class="btn btn-primary" type="button" data-save ${problem ? raw('disabled') : ''}>${t('Save')}</button><a class="btn" href="/tournament/${tn.id}">${t('Back to the tournament')}</a></div>
    </section>`;
}

/** The builder, from its state. */
export function builder(ctx: Ctx, data: Data, state: State): Safe {
  const { t } = ctx;
  const { tn, round } = findRound(data)!;
  return html`<form class="challenge-form tn-form tn-form-wide" id="pb-form" novalidate>
    <section class="challenge-part"><div class="field"><span class="field-label" id="pb-kind-l">${t('How this round gets its maps')}</span>
      ${chips('kind', 'pb-kind-l', [['pool', `${t('Map pool')} · ${bansText(ctx, round.bans)}`], ['rolled', `${t('Rolled by the bot')} · ${t('No bans or picks')}`]], state.kind)}</div></section>
    ${state.kind === 'pool' ? poolParts(ctx, data, state, tn, round) : rolledParts(ctx, state, tn)}
  </form>`;
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  const found = findRound(data);
  if (!data.body || !found) {
    return html`<header class="page-head"><span class="eyebrow"><a href="/tournaments">${t('Tournaments')}</a></span><h1>${t('Maps for a round')}</h1></header>
      ${empty(!data.body ? html`<p>${troubleText(ctx, data.trouble)}</p><p><a class="btn" href="/tournaments">${t('All tournaments')}</a></p>`
        : html`<p>${t('This tournament has no such round.')}</p><p><a class="btn" href="/tournament/${data.id}">${t('Back to the tournament')}</a></p>`)}`;
  }
  const { tn, round } = found;
  const head = html`<header class="page-head tn-head">
      <span class="eyebrow"><a href="/tournament/${tn.id}">${tn.name || t('A tournament’s draft')}</a> · ${t('Round {n} of {of}', { n: round.n, of: tn.rounds.length })} ${experimentalTag(ctx)}</span>
      <h1>${t('Maps for {round}', { round: roundName(ctx, round, tn) })}</h1>
      <p>${[coversText(ctx, { ...round, name: 'x' }, tn), bestOfText(ctx, round.bestOf)].filter(Boolean).join(' · ')}</p>
    </header>`;
  if (!mayChange(data)) {
    const you = data.body.you;
    return html`${head}${empty(html`<p>${you?.organiser ? t('Players can see this pool already, so only an admin can change it now.') : t('Only the tournament’s organiser chooses its maps.')}</p>
      <p><a class="btn" href="/tournament/${tn.id}/pools?round=${round.n}">${t('The map pools')}</a></p>`)}`;
  }
  const state = stateOf(data)!;
  return html`${head}<div id="pb-box">${builder(ctx, data, state)}</div>`;
}
