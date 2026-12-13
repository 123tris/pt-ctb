// The tournaments list (/tournaments): what waits for the visitor first, then tournaments with sign-ups open, the ones
// being played, the visitor's own that aren't open yet, and the finished ones. Everything comes from the site's
// endpoints (GET /api/tournaments), which a copy of the site may not have (the page says so); players' names and
// pictures from the core pack. render() is pure, and there's nothing to wire up after: every row is a link.

import { html, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Brief, ListBody, Waiting } from '../client/tournaments.ts';
import { empty, pageHead, placeTabs } from '../ui/page.ts';
import { challengesPlace } from '../ui/challenge-tabs.ts';
import { playerName, type Players } from '../ui/players.ts';
import { bananas } from '../ui/bananas.ts';
import { dayText, experimentalNote, formatLine, statusText, untilText, whenText } from '../ui/tournaments.ts';

export interface Data {
  players: Players;
  /** The endpoints' answer; null when they aren't on this copy ('off') or couldn't be reached ('down'). */
  list: ListBody | null;
  trouble: 'off' | 'down' | null;
}

export const title = ({ t }: Ctx): string => t('Tournaments');

interface RowParts { href: string; name: Value; facts: Value; meta: Value[]; status: Value; mine?: boolean }

const row = ({ href, name, facts, meta, status, mine }: RowParts): Safe => html`<a class="row card-link tn-row ${mine ? 'me' : ''}" href="${href}">
    <span class="tn-row-main"><span class="tn-row-name">${name}</span><span class="tn-row-sub">${facts}</span></span>
    <span class="row-meta">${meta.filter(Boolean).map((m, i) => html`${i ? html`<span class="sep"></span>` : ''}<span>${m}</span>`)}${meta.some(Boolean) ? html`<span class="sep"></span>` : ''}<span class="faint">${status}</span></span>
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
function waitingRow(ctx: Ctx, players: Players, w: Waiting): Safe {
  const { t } = ctx;
  const base = `/tournament/${w.tournament}`;
  switch (w.kind) {
    case 'invite': return row({ href: base, name: t('{name} invited you to {team}', { name: playerName(players, w.by), team: w.name }), facts: w.title, meta: [], status: t('Answer it'), mine: true });
    case 'proposal': return row({ href: `${base}/match/${w.match}`, name: t('A new time proposed for your match against {team}', { team: w.versus }), facts: w.title, meta: [whenText(ctx, w.time)], status: t('Accept it or keep the current one'), mine: true });
    case 'match': return row({
      href: `${base}/match/${w.match}`, name: t('Your match against {team}', { team: w.versus }), facts: w.title,
      meta: [w.time ? whenText(ctx, w.time) : t('No time yet')], status: w.time ? t('The bot opens the lobby 10 minutes before') : t('Propose a time'), mine: true,
    });
    case 'returned': return row({ href: base, name: t('{name} was sent back to you', { name: w.title }), facts: t('An admin left a note. Change it and send it again.'), meta: [], status: t('Open the draft'), mine: true });
    default: return row({ href: base, name: t('{name} waits for approval', { name: w.title }), facts: t('Look it over, then approve it or send it back with a note.'), meta: [], status: t('Review it') });
  }
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t, tn, fmt } = ctx;
  const head = html`${pageHead({ title: t('Challenges') })}
    ${placeTabs(challengesPlace(ctx), t('Challenges'))}
    <p class="muted tabs-intro">${t('Brackets the community runs for itself: 1v1, 2v2 or 3v3, played as duels in lobbies the bot referees. Any PT player on the site can set one up; an admin checks it before sign-ups open.')}</p>
    <p class="page-links"><a href="/tournament/new">${t('Create a tournament')}</a><a href="/challenges/duels">${t('Duels')}</a></p>`;
  if (!data.list) {
    return html`${head}${empty(data.trouble === 'off' ? t('Tournaments aren’t set up on this copy of the site.') : t('The tournaments couldn’t be loaded just now. Try again in a minute.'))}`;
  }
  const { tournaments: all, you } = data.list;
  const players = data.players;
  const now = data.list.now;
  const of = (...statuses: string[]) => all.filter(b => statuses.includes(b.status));

  const signups = of('signups').map(b => row({
    href: `/tournament/${b.id}`, name: b.name, facts: factsOf(ctx, players, b), mine: b.yours,
    meta: [
      b.mode === 'draw' ? t('{n} of {of} signed up', { n: fmt.num(b.entered), of: fmt.num(b.places * b.size) }) : t('{n} of {of} in', { n: fmt.num(b.entered), of: fmt.num(b.places) }),
      ...moneyOf(ctx, b),
    ],
    status: b.close ? (b.close > now ? t('Closes {when}', { when: untilText(ctx, b.close - now) }) : t('Closing now')) : '',
  }));
  const playing = of('playing').map(b => row({
    href: `/tournament/${b.id}`, name: b.name, facts: factsOf(ctx, players, b), mine: b.yours,
    meta: [b.round ? t('Round {n} of {of}', { n: b.round, of: b.rounds }) : '', t('{done} of {total} matches played', { done: b.done, total: b.total }), b.pot > 0 ? t('{n} in prizes', { n: bananas(ctx, b.pot) }) : ''],
    status: b.yours ? t('You’re in it') : b.last ? t('Until {day}', { day: dayText(ctx, b.last) }) : '',
  }));
  const notOpen = of('draft', 'waiting', 'opening').filter(b => b.creator === ctx.me || you?.admin).map(b => row({
    href: `/tournament/${b.id}`, name: b.name || t('A tournament without a name'), facts: factsOf(ctx, players, b), mine: b.creator === ctx.me, meta: [],
    status: b.status === 'draft' ? t('Draft: only you see it') : b.status === 'waiting' ? t('Waiting for an admin') : t('Approved: waiting for the bot to take the fee'),
  }));
  const over = of('finished', 'cancelled').map(b => row({
    href: `/tournament/${b.id}`, name: b.name, facts: formatLine(ctx, b), mine: false,
    meta: [
      b.status === 'cancelled' ? statusText(ctx, b.status) : b.winner ? t('Won by {name}', { name: b.size === 1 && b.winner.players[0] ? playerName(players, b.winner.players[0]) : b.winner.name }) : '',
      b.status === 'finished' && b.pot > 0 ? t('{n} paid out', { n: bananas(ctx, b.pot) }) : '',
    ],
    status: b.ended ? ctx.fmt.date(b.ended) : b.last ? dayText(ctx, b.last) : '',
  }));
  const waiting = (you?.waiting ?? []).map(w => waitingRow(ctx, players, w));
  const nothing = !signups.length && !playing.length && !notOpen.length && !over.length && !waiting.length;

  return html`${head}
    ${experimentalNote(ctx)}
    ${section(t('Waiting for you'), waiting)}
    ${section(t('Sign-ups open'), signups)}
    ${section(t('Being played'), playing)}
    ${section(t('Not open yet'), notOpen, html`<p class="small muted">${you?.admin ? t('Drafts are their organiser’s alone; the ones that wait are yours to approve.') : t('Yours alone until an admin approves it.')}</p>`)}
    ${section(t('Finished'), over)}
    ${nothing ? empty(html`<p>${t('No tournament yet. The first one is yours to make.')}</p><p><a class="btn btn-primary" href="/tournament/new">${t('Create a tournament')}</a></p>`) : ''}
    ${!nothing && !signups.length && !playing.length ? html`<p class="small muted mt-3">${tn(over.length, '{n} tournament so far.', '{n} tournaments so far.')} ${t('Nothing is open right now.')}</p>` : ''}`;
}
