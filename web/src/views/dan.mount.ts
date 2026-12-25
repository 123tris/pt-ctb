// The Dan tab's browser half: a step pressed on the staircase opens its stage beside it and below, and in the address (?stage=).

import type { Ctx } from '../kernel/ctx.ts';
import type { Players } from '../ui/players.ts';
import { stageDetail, stageSays, type Dan } from './dan.ts';

export function mount(panel: HTMLElement, ctx: Ctx, dan: Dan, players: Players, start: number): void {
  let selected = start;
  const ladderEl = panel.querySelector<HTMLElement>('#ladder')!;
  const detail = panel.querySelector<HTMLElement>('#detail')!;
  ladderEl.addEventListener('click', e => {
    const button = (e.target as Element).closest<HTMLElement>('[data-stage]');
    if (!button) return;
    selected = Number(button.dataset.stage);
    ladderEl.querySelectorAll<HTMLElement>('[data-stage]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    panel.querySelector('#says')!.innerHTML = String(stageSays(ctx, dan, players, selected));
    detail.innerHTML = String(stageDetail(ctx, dan, players, selected));
    history.replaceState(null, '', `/challenges/dan?stage=${selected}`);
  });
}
