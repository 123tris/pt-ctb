// The Dan course, the Dan tab of Challenges (/challenges/dan, where /dan still leads), as assets/js/pages/dan.js draws
// it: the 19 stages as a staircase (ui/ladder.ts stairs()), the chosen stage's map and who passed it (?stage=3), then the
// Dan leaderboard and the Discord roles. From dan.json, with players from the core pack. dan.mount.ts picks a stage from the ladder.

import { html, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { S, M, DAN_STAGES, DAN_ROLES, danRole } from '../kernel/model.ts';
import { empty, rankCol, rankPlace } from '../ui/page.ts';
import { playerLinkId, playerName, rowOf, type Players } from '../ui/players.ts';
import type { MapMeta } from '../ui/maps.ts';
import { osuWays } from '../ui/map-head.ts';
import { stairs } from '../ui/ladder.ts';
import { scoreStats, type Play } from '../ui/scores.ts';
import { danName } from '../ui/events.ts';
import { danRoleLore } from '../ui/lore.ts';

/** A stage's map, its details, and who passed it ([player, ...play], best first). */
export interface DanStage {
  index: number;
  map: number;
  meta: MapMeta;
  passers: [number, ...unknown[]][];
}

/** dan.json: each stage, and the leaderboard ([player, points, stages passed, highest stage or -1]), most first. */
export interface Dan {
  stages: DanStage[];
  ladder: [number, number, number, number][];
}

/** A stage of the course (model.js DAN_STAGES, whose rows mix strings and numbers), typed. */
interface Stage {
  index: number;
  key: string;
  glyph: string;
  points: number;
  passAcc: number;
}
const STAGES = DAN_STAGES as unknown as readonly Stage[];

/** The tab's line under the tab strip. */
export const intro = ({ th }: Ctx): Safe => th('The Dan course is the community’s ladder of challenges: 19 maps, each harder than the last. Up to the 10th Dan you pass with 98% accuracy; from the Hebrew letters on (Aleph to Shin) you need 99%. Every stage gives points, and points give Discord roles. Use {updatedan} and {claimdanrole}.', {
  updatedan: html`<span class="kbd">/updatedan</span>`, claimdanrole: html`<span class="kbd">/claimdanrole</span>`,
});

/**
 * The stage shown: ?stage=, or else the highest anyone has passed. One that isn't a stage shows the first (the old
 * page broke on those).
 */
export function readStage(dan: Dan, query: Record<string, string | undefined>): number {
  const n = Number(query.stage ?? dan.stages.findLastIndex(s => s.passers.length)) || 0;
  return Number.isInteger(n) && n >= 0 && n < STAGES.length ? n : 0;
}

/** The open stage in words, in the staircase's empty corner: what it takes, its map, and who did best. */
export function stageSays(ctx: Ctx, dan: Dan, players: Players, selected: number): Safe {
  const { t, th, tn, fmt } = ctx;
  const stage = STAGES[selected], { map, meta, passers } = dan.stages[selected];
  const best = passers.reduce<DanStage['passers'][number] | null>((a, b) => (!a || (b[S.ACC + 1] as number) > (a[S.ACC + 1] as number) ? b : a), null);
  return html`<h2>${danName(ctx, stage.index)}</h2>
    <p>${t('{points} points · needs {acc}%', { points: fmt.num(stage.points), acc: fmt.num(stage.passAcc) })}${meta
      ? html`<br>★ ${fmt.num(meta[M.STARS], 2)} · ${fmt.duration(meta[M.LENGTH])} · ${fmt.num(meta[M.BPM])} BPM` : ''}</p>
    <p>${best ? html`<b>${tn(passers.length, '{n} player has passed it.', '{n} players have passed it.')}</b> ${th('{name} did best, with {acc}.', {
      name: html`<a href="/player/${best[0]}">${rowOf(players, best[0]) >= 0 ? playerName(players, best[0]) : `#${best[0]}`}</a>`, acc: fmt.acc(best[S.ACC + 1] as number),
    })}` : t('Nobody has passed this stage yet. Glory awaits.')}</p>
    <div class="btn-row">${osuWays(ctx, map)}<a class="btn" href="/map/${map}">${t('Map page')}</a></div>`;
}

/** Everyone who passed the open stage, best first; nothing for one nobody has. */
export function stageDetail(ctx: Ctx, dan: Dan, players: Players, selected: number): Safe {
  const { t, fmt } = ctx;
  const stage = STAGES[selected];
  const data = dan.stages[selected];
  if (!data.passers.length) return html``;
  return html`<h2>${t('Passed the {dan}', { dan: danName(ctx, stage.index) })}</h2>
    <div class="table-wrap" data-label="${t('Players who passed the {dan}', { dan: danName(ctx, stage.index) })}"><table class="table-compact">
      <thead><tr>${rankCol()}<th>${t('Player')}</th><th class="num col-opt">${t('Score')}</th><th class="col-opt">${t('Play')}</th><th class="num">${t('Date')}</th></tr></thead>
      <tbody>${data.passers.map(([uid, ...rest], i) => {
        const s = rest as Play;
        return html`<tr>
        <td class="rank">${rankPlace(i + 1)}</td>
        <td class="cell-player">${playerLinkId(ctx, players, uid)}<span class="cell-sub"><span class="score-line">${scoreStats(ctx, s)}</span></span></td>
        <td class="num col-opt">${fmt.num(s[S.SCORE])}</td>
        <td class="col-opt"><span class="score-line">${scoreStats(ctx, s)}</span></td><td class="num faint">${fmt.date(s[S.TIME])}</td>
      </tr>`;
      })}</tbody>
    </table></div>`;
}

/** The tab's panel: the staircase with `selected` open, who passed it, the leaderboard and the roles. */
export function render(ctx: Ctx, dan: Dan, players: Players, selected: number): Safe {
  const { t, fmt } = ctx;
  const lore = danRoleLore(ctx);
  const counts = dan.stages.map(s => s.passers.length);
  return html`
    <div class="dan-climb">
      <div class="dan-says" id="says" aria-live="polite">${stageSays(ctx, dan, players, selected)}</div>
      <div id="ladder" role="group" aria-label="${t('Dan stages')}">${stairs(ctx, players, counts, { picked: selected })}</div>
      <div class="dan-counts" aria-hidden="true">${counts.map(n => html`<span>${n || ''}</span>`)}</div>
    </div>
    <p class="small muted">${t('Everyone stands on the highest stage they’ve passed; the numbers are how many have passed each one.')} ${t('The Dan has run on the server since June 2018. Alphonse sleeps; the site doesn’t.')}</p>
    <section class="section" id="detail">${stageDetail(ctx, dan, players, selected)}</section>

    <section class="section grid grid-2">
      <div>
        <h2>${t('Dan leaderboard')}</h2>
        ${dan.ladder.length ? html`<div class="table-wrap"><table class="table-compact">
          <thead><tr>${rankCol()}<th>${t('Player')}</th><th class="num">${t('Points')}</th><th class="num col-opt">${t('Stages')}</th><th class="col-opt">${t('Highest')}</th></tr></thead>
          <tbody>${dan.ladder.map(([uid, points, count, highest], i) => html`<tr class="${uid === ctx.me ? 'me' : ''}">
            <td class="rank">${rankPlace(i + 1)}</td>
            <td class="cell-player">${playerLinkId(ctx, players, uid, 'avatar-sm')}<span class="cell-sub">${fmt.plural(count, 'stage')}${highest >= 0 ? ` · ${t('highest {dan}', { dan: danName(ctx, highest) })}` : ''}</span></td>
            <td class="num">${fmt.num(points)}</td>
            <td class="num col-opt">${count}</td><td class="col-opt">${highest >= 0 ? danName(ctx, highest) : '—'}</td>
          </tr>`)}</tbody>
        </table></div>` : empty(t('Nobody has Dan points yet.'))}
      </div>
      <div>
        <h2>${t('Roles')}</h2>
        <div class="table-wrap"><table class="table-compact">
          <thead><tr><th>${t('Role')}</th><th class="num">${t('Points')}</th><th class="num">${t('Players')}</th></tr></thead>
          <tbody>${[...DAN_ROLES].reverse().map(([min, name]) => {
            const holders = dan.ladder.filter(([, points]) => danRole(points) === name).length;
            const story = lore[name];
            const note = story && (holders === 0 && story.empty ? story.empty : story.text);
            return html`<tr>
              <td><span class="badge badge-gold">${name}</span>${note ? html`<div class="role-lore">${note}</div>` : ''}</td><td class="num">${fmt.num(min as number)}+</td>
              <td class="num">${holders}</td>
            </tr>`;
          })}</tbody>
        </table></div>
        <p class="mt-3 small muted">${t('Stages are worth from {min} (Zeroth Dan) to {max} (Shin) points. Each stage only counts once; replaying it for a higher score only improves your place on this page.', { min: fmt.num(STAGES[0].points), max: fmt.num(STAGES[18].points) })}</p>
      </div>
    </section>
  `;
}
