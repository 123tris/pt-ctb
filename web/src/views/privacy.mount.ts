// The privacy page's browser half (privacy.ts draws it): the buttons that turn the usage counts off or on in this
// browser. After each, the "In this browser" section is drawn again with the new state and what was done. Settings
// has the same buttons (views/settings.mount.ts), wired here too.
//
// The listener is on that section, which stays: the old page put one on the page's root (#content), which outlives the
// page, so it added another on every visit and still answered [data-act] clicks on later pages.

import type { Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { browserSection, type Block } from './privacy.ts';
import { trackingBlock, optOut, optIn } from '../client/track.ts';
import { announce } from '../client/ui.ts';

/**
 * Wires the usage counting buttons browserSection() drew in `section`: each turns the counts off or on in this browser,
 * then `draw(block, said)` draws the section's inside again, with the new state and `said`, what was done. The button
 * pressed went with the old state, so the focus moves to the new one's line (not to the page's top), and `said` is
 * said aloud: a live region drawn with its text already in it isn't read out.
 */
export function wireCounting(section: HTMLElement, { t }: Ctx, draw: (block: Block, said: string) => Safe): void {
  const redraw = (said: string) => {
    section.innerHTML = String(draw(trackingBlock(), said));
    section.querySelector<HTMLElement>('#privacy-state')?.focus();
    announce(said);
  };
  section.addEventListener('click', e => {
    const act = (e.target as Element).closest?.<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'off') { optOut(); redraw(t('Done. Nothing more is recorded in this browser.')); }
    else if (act === 'erase') { optOut({ erase: true }); redraw(t('Done. Nothing more is recorded, and this browser’s records will be deleted within a day.')); }
    else if (act === 'on') { optIn(); redraw(t('Thanks. Counting is on again, with a new random id.')); }
  });
}

export function mount(root: HTMLElement, ctx: Ctx): void {
  const section = root.querySelector('#privacy-state')!.closest('section')!;
  wireCounting(section, ctx, (block, said) => browserSection(ctx, block, said));
}
