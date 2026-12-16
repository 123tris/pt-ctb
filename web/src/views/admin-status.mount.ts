// /admin?tab=status in the browser: the chart's chips switch its figure, and Refresh asks the server again and redraws
// the page in place, keeping the chart's figure.

import type { Ctx } from '../kernel/ctx.ts';
import { setPressed } from '../client/dom.ts';
import { announce } from '../client/ui.ts';
import { toast } from '../client/fun.ts';
import { daysChart, render, type Data, type Metric } from './admin-status.ts';
import { readStatus } from './admin-status.page.ts';

export function mount(root: HTMLElement, ctx: Ctx, d: Data): void {
  if (!d.report) return;
  const { t } = ctx;
  let metric: Metric = 'requests';

  root.addEventListener('click', async ev => {
    const el = (ev.target as Element).closest<HTMLButtonElement>('button');
    if (!el) return;
    if (el.dataset.metric) {
      const cf = d.report?.cloudflare;
      if (!cf || 'error' in cf) return;
      metric = el.dataset.metric as Metric;
      root.querySelector('[data-days]')!.outerHTML = String(daysChart(ctx, cf, metric));
      setPressed(root, 'metric', metric);
      root.querySelector<HTMLButtonElement>(`[data-metric="${metric}"]`)?.focus();
      return;
    }
    if (el.hasAttribute('data-refresh')) {
      el.disabled = true;
      const next = await readStatus();
      if (!next.report) {
        el.disabled = false;
        toast(next.status === 0 ? t('The site couldn’t be reached. Check your connection and try again.') : t('The status couldn’t be read. Try again in a moment.'));
        return;
      }
      Object.assign(d, next);
      root.innerHTML = String(render(ctx, d, metric));
      root.querySelector<HTMLButtonElement>('[data-refresh]')?.focus();
      announce(t('Status updated.'));
    }
  });
}
