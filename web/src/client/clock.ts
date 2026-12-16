// The bot's clock: when it last looked (for new plays and for what the site sent it) and when it looks next. The bot
// tells the site with each 15-minute inbox pull (economy/api.js keeps it; GET /api/clock reads it). The footer says it,
// and so do the request lists and the note after sending one, so nobody has to guess why a play or a purchase isn't
// showing yet. Read once per page load; null where the site can't say (no Bananas here, or the bot hasn't pulled yet).

import type { Ctx } from '../kernel/ctx.ts';

export interface Clock {
  /** When the bot last pulled the inbox, unix seconds. */
  last: number;
  /** When it said it looks next, unix seconds; null when it didn't say. */
  next: number | null;
}

let asked: Promise<Clock | null> | null = null;

/** The bot's clock, fetched once per page load. */
export function botClock(): Promise<Clock | null> {
  asked ??= fetch('/api/clock')
    .then(r => (r.ok ? r.json() : null))
    .then(body => (Number.isFinite(body?.clock?.last) ? body.clock as Clock : null))
    .catch(() => null);
  return asked;
}

/**
 * The next look while it's still to come (two minutes' grace for the import's own run). A next look well past means the
 * bot is late or down: then only the last look is worth saying.
 */
export const upcoming = (clock: Clock | null, now = Date.now() / 1000): number | null =>
  clock?.next && clock.next > now - 120 ? clock.next : null;

/** "21:15", in the visitor's time and language. */
export const hm = ({ locale }: Pick<Ctx, 'locale'>, t: number): string =>
  new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(t * 1000));

/** The footer's line: "The bot looked for new plays at 21:00 and looks again at 21:15." */
export function clockLine(ctx: Pick<Ctx, 't' | 'locale'>, clock: Clock | null, now = Date.now() / 1000): string {
  if (!clock) return '';
  const next = upcoming(clock, now);
  return next
    ? ctx.t('The bot looked for new plays at {last} and looks again at {next}.', { last: hm(ctx, clock.last), next: hm(ctx, next) })
    : ctx.t('The bot last looked for new plays at {last}.', { last: hm(ctx, clock.last) });
}
