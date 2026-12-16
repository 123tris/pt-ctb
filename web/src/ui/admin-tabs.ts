// The admin panel's tabs (/admin): the bot's settings and actions, Top 10 (?tab=top10, views/top10-admin.ts), and the
// site's status (?tab=status, views/admin-status.ts).

import { html, raw, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';

export type AdminTab = 'bot' | 'top10' | 'status';

const tab = (ctx: Ctx, href: string, label: string, on: boolean): Safe =>
  html`<a href="${href}" class="${on ? 'active' : ''}" ${on ? raw('aria-current="page"') : ''}>${label}</a>`;

export const adminTabs = (ctx: Ctx, current: AdminTab): Safe => html`<nav class="tabs" aria-label="${ctx.t('Admin')}">
  ${tab(ctx, '/admin', ctx.t('Bot'), current === 'bot')}${tab(ctx, '/admin?tab=top10', ctx.t('Top 10'), current === 'top10')}${tab(ctx, '/admin?tab=status', ctx.t('Status'), current === 'status')}</nav>`;
