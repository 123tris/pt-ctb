// The pp calculator (/calculator): the map, the play on it, its pp, and what that play would do for a player's total.
// render() draws the page with the pp already worked out for its starting values, so the first paint is final;
// calculator.mount.ts recalculates as the fields change, finds maps by name and works out the player's new total.

import { html, raw, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import { M, MOD, catchPp, adjustedAr } from '../kernel/model.ts';
import { CALC_PRESETS } from '../../../assets/js/core/presets.js';
import { mapLink, mapsHead, type MapMeta } from '../ui/maps.ts';
import { ppText, rowOf } from '../ui/players.ts';
import { playerPicker } from '../ui/pickers.ts';

export const CALC_MODS = ['EZ', 'HD', 'HR', 'DT', 'HT', 'FL', 'NF'] as const;
/** Mods that can't go together: picking one drops the other. */
export const EXCLUSIVE: Record<string, string> = { EZ: 'HR', HR: 'EZ', DT: 'HT', HT: 'DT' };
/** The accuracies a full combo is worked out for: one below 98% is rare in catch. */
const ACC_STEPS = [98, 99, 99.5, 100];
/** The mods that change the star rating. */
export const STAR_MODS = MOD.EZ | MOD.HR | MOD.DT | MOD.HT;

export interface Data {
  core: CorePack;
  /** The preset or linked map (?map=), with its details when the data has them. */
  mapId: number | null;
  meta: MapMeta;
}

/** The calculator's fields. */
export interface Inputs {
  stars: number;
  ar: number;
  maxCombo: number;
  combo: number;
  acc: number;
  misses: number;
  mods: number;
}

/** The fields' starting values: the map's, or a 5★ AR9 map of 1,000 combo. */
export function startInputs(meta: MapMeta): Inputs {
  const maxCombo = Number(meta?.[M.MAX_COMBO]) || 1000;
  return { stars: meta ? Number(meta[M.STARS]) || 0 : 5, ar: meta ? Number(meta[M.AR]) || 0 : 9, maxCombo, combo: maxCombo, acc: 99, misses: 0, mods: 0 };
}

/** The calculator's results for `inputs`: the pp, what's said of a play worth none, the note on its mods, and a full combo's pp by accuracy. */
export function results(ctx: Ctx, inputs: Inputs): { pp: string; value: number; quip: string; mods: string; steps: Safe } {
  const { t, fmt } = ctx;
  const ar = adjustedAr(inputs.ar, inputs.mods);
  const base = { stars: inputs.stars, ar, maxCombo: inputs.maxCombo, mods: inputs.mods, comboHits: undefined };
  const pp = catchPp({ ...base, combo: Math.min(inputs.combo, inputs.maxCombo), misses: inputs.misses, acc: inputs.acc });
  const quip = pp === 0 ? t('Time to quit this game instead.') : '';
  const mods = inputs.mods & STAR_MODS
    ? t('These mods change the star rating: put the one osu! shows with them in Map values. The AR is worked out here: {ar}. Copium included.', { ar: fmt.num(ar, 2) }) : '';
  const steps = html`${ACC_STEPS.map(a => html`<div><span>${fmt.num(a, a % 1 ? 1 : 0)}%</span> ${ppText(ctx, catchPp({ ...base, combo: base.maxCombo, acc: a }))}</div>`)}`;
  return { pp: `${fmt.num(pp, 2)} pp`, value: pp, quip, mods, steps };
}

/** The map's values in short, as the closed Map values shows them. */
export const factsLine = ({ t, fmt }: Ctx, { stars, ar, maxCombo }: Pick<Inputs, 'stars' | 'ar' | 'maxCombo'>): string =>
  t('{stars}★ · AR {ar} · {combo}x', { stars: fmt.num(stars, 2), ar: fmt.num(ar, ar % 1 ? 1 : 0), combo: fmt.num(maxCombo) });

export function render(ctx: Ctx, { core, mapId, meta }: Data): Safe {
  const { t } = ctx;
  const start = startInputs(meta);
  const first = results(ctx, start);
  const me = ctx.me === null ? -1 : rowOf(core.players, ctx.me);
  const num = (id: string, label: string, value: string | number, more = '') =>
    html`<div class="field"><label for="${id}">${label}</label><input class="input" id="${id}" type="number" inputmode="decimal" value="${value}" ${raw(more)}></div>`;
  return html`
    ${mapsHead(ctx, 'calculator')}
    <p class="muted tabs-intro">${t('What a play is worth, by the formula the bot uses, and what it would do for a player’s total. Do the maths before the next rework.')}</p>

    <section class="calc">
      <div class="calc-in">
        <div class="field calc-pick"><label for="calc-map">${t('Map')}</label>
          <input class="input" id="calc-map" type="text" placeholder="${t('Title, artist or map link')}" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="calc-maps">
          <div class="calc-found" id="calc-found" hidden><div id="calc-maps" role="listbox" aria-label="${t('Maps')}"></div><p class="small muted" id="calc-status" role="status"></p></div>
        </div>
        ${meta ? html`<div class="calc-map">${mapLink(ctx, mapId!, meta)}</div>` : html`<nav class="chips calc-try" aria-label="${t('Preset maps')}">
          <span class="chips-label small faint">${t('Try:')}</span>
          ${CALC_PRESETS.map(([id, label]) => html`<a class="chip" href="/calculator?map=${id}">${label}</a>`)}</nav>`}
        <details class="calc-facts" ${meta ? '' : raw('open')}>
          <summary>${t('Map values')} <span class="calc-facts-now">${factsLine(ctx, start)}</span></summary>
          <div class="calc-three">
            ${num('stars', t('Stars, with mods'), start.stars, 'step="0.01" min="0"')}
            ${num('ar', t('AR, without mods'), start.ar, 'step="0.1" min="0" max="11"')}
            ${num('maxcombo', t('Max combo'), start.maxCombo, 'min="1"')}
          </div>
        </details>
        <h2 class="calc-h">${t('The play')}</h2>
        <div class="calc-three">
          ${num('acc', t('Accuracy, %'), 99, 'step="0.01" min="0" max="100"')}
          ${num('miss', t('Misses'), 0, 'min="0"')}
          ${num('combo', t('Combo'), start.maxCombo, 'min="0"')}
        </div>
        <div class="field calc-mods">
          <span class="field-label" id="mods-label">${t('Mods')}</span>
          <div class="chips" id="mods" role="group" aria-labelledby="mods-label">${CALC_MODS.map(m => html`<button class="chip" type="button" data-mod="${m}" aria-pressed="false">${m}</button>`)}</div>
        </div>
        <p class="m-0 small faint" id="mods-note" hidden></p>
      </div>

      <div class="calc-now">
        <div class="result-big" id="pp">${first.pp}</div>
        <div class="calc-gain" id="gain" aria-live="polite">${first.quip}</div>
      </div>

      <div class="calc-out">
        <h2 class="calc-h">${t('What it would do')}</h2>
        <div class="calc-two">
          <div class="field"><label for="who">${t('Player')}</label>${playerPicker(core.players, 'who', me, ctx.t('Player name…'))}</div>
          <div class="field"><label for="board">${t('Leaderboard')}</label>
            <select class="select" id="board"><option value="c">${t('Converts')}</option><option value="u">${t('Loved & Unranked')}</option></select></div>
        </div>
        <div id="whatif">${me < 0 ? html`<p class="faint">${t('Pick a player to see their total with this play.')}</p>` : ''}</div>
        <h2 class="calc-h">${t('A full combo, by accuracy')}</h2>
        <div class="calc-steps" id="acc-steps">${first.steps}</div>
      </div>
    </section>
  `;
}

/** A player's place on a board (`key`: cv or ul, hundredths): everyone above 0 pp, best first, as the old page ranks it. */
export function boardOrder(core: CorePack, key: 'cv' | 'ul'): number[] {
  const values = core.players[key];
  const rows: number[] = [];
  for (let row = 0; row < core.players.rows; row++) if (values[row] > 0) rows.push(row);
  return rows.sort((a, b) => values[b] - values[a]);
}
