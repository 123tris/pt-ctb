// The tournaments list (/tournaments): what waits for the visitor first, then tournaments with sign-ups open, the ones
// being played, the visitor's own that aren't open yet, and the finished ones. Everything comes from the site's
// endpoints (GET /api/tournaments), which a copy of the site may not have (the page says so); players' names and
// pictures from the core pack. render() is pure, and there's nothing to wire up after: every row is a link.

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Brief, ListBody, Waiting } from '../client/tournaments.ts';
import { empty } from '../ui/page.ts';
import { playerName, type Players } from '../ui/players.ts';
import { bananas } from '../ui/bananas.ts';
import { dayText, experimentalNote, experimentalTag, formatLine, LIMITS, statusText, untilText, whenText } from '../ui/tournaments.ts';

export interface Data {
  players: Players;
  /** The endpoints' answer; null when they aren't on this copy ('off') or couldn't be reached ('down'). */
  list: ListBody | null;
  trouble: 'off' | 'down' | null;
}

export const title = ({ t }: Ctx): string => t('Tournaments');

interface RowParts {
  href: string; name: Value; facts: Value; meta: Value[]; status: Value; mine?: boolean;
  progress?: { value: number; max: number; label: string }; action?: boolean;
}

const row = ({ href, name, facts, meta, status, mine, progress, action }: RowParts): Safe => html`<a class="row card-link tn-row ${mine ? 'me' : ''}" href="${href}">
    <span class="tn-row-main"><span class="tn-row-name">${name}</span><span class="tn-row-sub">${facts}</span></span>
    ${progress ? html`<span class="tn-progress">${progress.label}<progress aria-hidden="true" max="${progress.max}" value="${progress.value}"></progress></span>` : ''}
    <span class="tn-row-side">
      ${status ? html`<span class="${action ? 'tn-row-action' : ''}">${status}</span>` : ''}
      <span class="tn-row-sub">${meta.filter(Boolean).map((m, i) => html`${i ? ' · ' : ''}${m}`)}</span>
    </span>
  </a>`;

const section = (title: string, rows: Value[], note: Value = ''): Value => (rows.length ? html`<section class="section">
    <div class="section-head"><h2>${title}</h2></div>
    ${note}
    <div class="rows">${rows}</div>
  </section>` : '');

/** "2v2 · Double elimination · 8 teams · by Tris". */
const factsOf = (ctx: Ctx, players: Players, b: Brief): string =>
  `${formatLine(ctx, b)}${b.mode === 'draw' ? ` · ${ctx.t('teams are drawn')}` : ''} · ${ctx.t('by {name}', { name: playerName(players, b.creator) })}`;

/** What it costs to enter and what there is to win, for a row's side. */
function moneyOf(ctx: Ctx, b: Brief): Value[] {
  const { t } = ctx;
  return [
    b.fee ? t('{n} to enter', { n: bananas(ctx, b.fee) }) : t('Free'),
    b.pot > 0 ? t('{n} in prizes', { n: bananas(ctx, b.pot) }) : b.prize > 0 ? t('{n} in prizes', { n: bananas(ctx, b.prize) }) : b.extra ? b.extra : '',
  ];
}

/** Something that waits for the visitor, as a row. */
function waitingRow(ctx: Ctx, players: Players, w: Waiting, current?: number | null): Safe {
  const { t } = ctx;
  const base = `/tournament/${w.tournament}`;
  switch (w.kind) {
    case 'invite': return row({ href: base, name: t('{name} invited you to {team}', { name: playerName(players, w.by), team: w.name }), facts: w.title, meta: [], status: t('Review invite'), mine: true, action: true });
    case 'proposal': return row({
      href: `${base}/match/${w.match}`, name: t('Your match against {team}', { team: w.versus }),
      facts: html`${w.title} · ${t('Proposed for {when}', { when: whenText(ctx, w.time) })}`,
      meta: [current ? t('Scheduled for {when}', { when: whenText(ctx, current) }) : ''], status: t('Review new time'), mine: true, action: true,
    });
    case 'match': return row({
      href: `${base}/match/${w.match}`, name: t('Your match against {team}', { team: w.versus }), facts: w.title,
      meta: [w.time ? whenText(ctx, w.time) : t('No time yet')], status: w.time ? t('Open the match') : t('Propose a time'), mine: true, action: true,
    });
    case 'returned': return row({ href: base, name: t('{name} needs your attention', { name: w.title }), facts: t('Open your draft to see why it didn’t publish.'), meta: [], status: t('Open the draft'), mine: true, action: true });
  }
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t, tn } = ctx;
  const own = data.list?.tournaments.find(b => b.id === data.list?.you?.draft)
    ?? data.list?.tournaments.find(b => b.creator === ctx.me && b.status !== 'finished' && b.status !== 'cancelled');
  const head = html`<header class="page-head tn-directory">
      <div><h1>${t('Tournaments')} ${experimentalTag(ctx)}</h1>
        <p>${t('Play 1v1, 2v2 or 3v3 in community brackets. The bot referees each match.')}</p></div>
      <div class="btn-row">
        ${own ? html`<a class="btn btn-primary" href="/tournament/${own.id}">${own.status === 'draft' ? t('Continue draft') : t('Your tournament')}</a>`
          : data.list && data.list.you?.pt !== false ? html`<a class="btn btn-primary" href="/tournament/new">${t('Create a tournament')}</a>` : ''}
        <a class="btn" href="/challenges/duels">${t('Duels')}</a>
      </div>
    </header>`;
  if (!data.list) {
    return html`${head}${empty(data.trouble === 'off' ? t('Tournaments aren’t set up on this copy of the site.') : t('The tournaments couldn’t be loaded just now. Try again in a minute.'))}`;
  }
  const { tournaments: all, you } = data.list;
  const players = data.players;
  const now = data.list.now;
  const of = (...statuses: string[]) => all.filter(b => statuses.includes(b.status));

  const signups = of('signups').sort((a, b) => Number(b.yours) - Number(a.yours) || (a.close ?? Infinity) - (b.close ?? Infinity)).map(b => {
    const max = b.mode === 'draw' ? b.places * b.size : b.places;
    const label = b.mode === 'draw' || b.size === 1 ? t('{n} of {of} players', { n: b.entered, of: max }) : t('{n} of {of} teams', { n: b.entered, of: max });
    return row({
      href: `/tournament/${b.id}`, name: b.name, facts: factsOf(ctx, players, b), mine: b.yours,
      progress: { value: b.entered, max, label }, meta: moneyOf(ctx, b),
      status: b.entered >= max ? t('Full') : b.close ? (b.close > now ? t('Closes {when}', { when: untilText(ctx, b.close - now) }) : t('Closing now')) : '',
    });
  });
  const playing = of('playing').map(b => row({
    href: `/tournament/${b.id}`, name: b.name, facts: factsOf(ctx, players, b), mine: b.yours,
    progress: b.total ? { value: b.done, max: b.total, label: t('{done} of {total} matches played', { done: b.done, total: b.total }) } : undefined,
    meta: [b.last ? t('Until {day}', { day: dayText(ctx, b.last) }) : '', b.pot > 0 ? t('{n} in prizes', { n: bananas(ctx, b.pot) }) : ''],
    status: b.round ? t('Round {n} of {of}', { n: b.round, of: b.rounds }) : t('Being played'),
  }));
  const notOpen = of('draft', 'opening').filter(b => b.creator === ctx.me || you?.admin).map(b => row({
    href: `/tournament/${b.id}`, name: b.name || t('A tournament without a name'), facts: factsOf(ctx, players, b), mine: b.creator === ctx.me, meta: [],
    status: b.status === 'draft' ? t('Private draft') : t('Waiting for the bot to take the fee'),
  }));
  const over = of('finished', 'cancelled').map(b => row({
    href: `/tournament/${b.id}`, name: b.name, facts: formatLine(ctx, b), mine: false,
    meta: [
      b.status === 'cancelled' ? statusText(ctx, b.status) : b.winner ? t('Won by {name}', { name: b.size === 1 && b.winner.players[0] ? playerName(players, b.winner.players[0]) : b.winner.name }) : '',
      b.status === 'finished' && b.pot > 0 ? t('{n} paid out', { n: bananas(ctx, b.pot) }) : '',
    ],
    status: b.ended ? ctx.fmt.date(b.ended) : b.last ? dayText(ctx, b.last) : '',
  }));
  // A proposal and a match reminder can point to the same game. Show the two times together, with one action.
  const tasks = (you?.waiting ?? []).filter(w => w.kind !== 'proposal' || w.time >= now + LIMITS.lobbyOpens);
  const waiting = tasks.flatMap(w => {
    if (w.kind === 'match' && tasks.some(p => p.kind === 'proposal' && p.tournament === w.tournament && p.match === w.match)) return [];
    const scheduled = w.kind === 'proposal' && tasks.find(p => p.kind === 'match' && p.tournament === w.tournament && p.match === w.match);
    return [waitingRow(ctx, players, w, scheduled && scheduled.kind === 'match' ? scheduled.time : null)];
  });
  const nothing = !signups.length && !playing.length && !notOpen.length && !over.length && !waiting.length;

  return html`${head}
    ${section(t('Waiting for you'), waiting)}
    ${section(t('Sign-ups open'), signups)}
    ${section(t('Being played'), playing)}
    ${section(t('Not open yet'), notOpen)}
    ${section(t('Finished'), over)}
    ${nothing ? empty(t('No tournaments yet. Any PT player on the site can publish one.')) : ''}
    ${!nothing && !signups.length && !playing.length ? html`<p class="small muted mt-3">${over.length ? tn(over.length, '{n} tournament so far.', '{n} tournaments so far.') : ''} ${t('Nothing is open right now.')}</p>` : ''}
    ${experimentalNote(ctx)}`;
}
