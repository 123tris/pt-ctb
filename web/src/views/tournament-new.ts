// The organiser's form (/tournament/new, and /tournament/:id while it is still a draft): what kind of tournament it
// is, how teams form, when sign-ups close, the rounds with their dates, format and maps, and the bananas. Under the
// fields: what publishing it will cost, and each rule with a ✓ or ✕ before the one button (tournaments/rules.js
// draftChecks, which the endpoint runs again). Publishing starts the fee collection or opens sign-ups.
// The markup is here, pure, drawn from the form as it stands; tournament-new.mount.ts
// reads the fields, keeps the summary in step and sends.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Check, Full, Round } from '../client/tournaments.ts';
import {
  BANS, BEST_OF, LIMITS, PLACES, cleanDraft, dayOf, defaultStages, draftChecks, freshRounds, lisbonTime, matchTotal, addDays,
} from '../../../tournaments/rules.js';
import { slotsNeeded } from '../../../tournaments/pools.js';
import { empty } from '../ui/page.ts';
import { rowOf, type Players } from '../ui/players.ts';
import { bananas, signInButton, type Wallet } from '../ui/bananas.ts';
import { bansText, bestOfText, checkList, coversText, experimentalTag, mapsLine, placesText, roundName, sizeText } from '../ui/tournaments.ts';

export interface Data {
  players: Players;
  signInHere: boolean;
  /** The endpoints aren't on this copy ('off') or couldn't be reached ('down'). */
  trouble: 'off' | 'down' | null;
  /** This copy of the site moves bananas for tournaments (the endpoints' `bananas`). */
  bananas: boolean;
  /** The draft being changed; null for a new tournament. */
  draft: Full | null;
  /** Another unfinished tournament of the visitor's (its id), which has to end first; null for none. */
  other: number | null;
  /** The visitor's wallet (economy.json), or null: none yet. */
  wallet: Wallet | null;
  now: number;
}

/** A round as the form holds it. */
export interface RoundDraft { n: number; name: string; covers: string[]; first: string; last: string; bestOf: number; bans: number }

/** The form as it stands. Sign-ups close on a Lisbon day at a Lisbon time. */
export interface Form {
  name: string; note: string;
  size: number; bracket: 'se' | 'de'; places: number; third: boolean;
  seeding: string; mode: string;
  /** Only players ranked #N or lower in Portugal: on or off, and N as typed. */
  limited: boolean; rankLimit: string;
  closeDay: string; closeTime: string;
  fee: string; prize: string; split: number; extra: string;
  rounds: RoundDraft[];
  /** The rounds' dates still follow the day sign-ups close (nobody has typed one). */
  datesFollow: boolean;
}

export const title = ({ t }: Ctx, data: Data): string => (data.draft ? data.draft.name || t('A tournament’s draft') : t('Create a tournament'));

const clockOf = (t: number): string => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t * 1000));

/** The rounds a bracket starts with, keeping what the form had for a round in the same place. */
export function roundsFor(bracket: string, places: number, closeDay: string, old: readonly RoundDraft[] = []): RoundDraft[] {
  return (freshRounds(bracket, places, closeDay || (dayOf(Date.now() / 1000) as string)) as RoundDraft[]).map((r, i) => {
    const before = old[i];
    return before ? { ...r, name: before.name, first: before.first, last: before.last, bestOf: before.bestOf, bans: before.bans } : r;
  });
}

/** Move an untouched schedule without recreating the rounds. Grouped rounds, custom names and formats stay intact. */
export function moveDates(form: Form, previousDay: string): void {
  if (!form.datesFollow || !form.closeDay || !previousDay) return;
  const days = (Date.parse(form.closeDay) - Date.parse(previousDay)) / 86400000;
  if (!days) return;
  for (const round of form.rounds) {
    round.first = addDays(round.first, days);
    round.last = addDays(round.last, days);
  }
}

/** A new form, or a draft's as it was saved. */
export function formOf(data: Data): Form {
  const d = data.draft;
  if (d) {
    return {
      name: d.name, note: d.note, size: d.size, bracket: d.bracket, places: d.places, third: d.third, seeding: d.seeding, mode: d.mode,
      limited: d.rankLimit !== null, rankLimit: d.rankLimit !== null ? String(d.rankLimit) : '20',
      closeDay: d.close ? (dayOf(d.close) as string) : '', closeTime: d.close ? clockOf(d.close) : '22:00',
      fee: String(d.fee), prize: String(d.prize), split: d.split, extra: d.extra,
      rounds: d.rounds.map(r => ({ n: r.n, name: r.name, covers: [...r.covers], first: r.first ?? '', last: r.last ?? '', bestOf: r.bestOf, bans: r.bans })),
      datesFollow: false,
    };
  }
  const closeDay = addDays(dayOf(data.now) as string, 7) as string;
  return {
    name: '', note: '', size: 1, bracket: 'se', places: 8, third: false, seeding: 'pp', mode: 'captains', limited: false, rankLimit: '20',
    closeDay, closeTime: '22:00', fee: '0', prize: '0', split: 1, extra: '', rounds: roundsFor('se', 8, closeDay), datesFollow: true,
  };
}

/** When sign-ups close, as unix seconds, or null while the day or the time isn't one. */
export function closeOf(form: Pick<Form, 'closeDay' | 'closeTime'>): number | null {
  const clock = /^(\d{2}):(\d{2})/.exec(form.closeTime);
  return /^\d{4}-\d{2}-\d{2}$/.test(form.closeDay) && clock ? (lisbonTime(form.closeDay, Number(clock[1]), Number(clock[2])) as number) : null;
}

/** The form as the endpoints take it (POST and PUT /api/tournaments: { draft }). */
export function bodyOf(form: Form): Record<string, unknown> {
  return {
    name: form.name, note: form.note, size: form.size, bracket: form.bracket, places: form.places, third: form.third, seeding: form.seeding, mode: form.mode,
    rankLimit: form.limited ? Number(form.rankLimit) || null : null, close: closeOf(form),
    fee: Math.max(0, Math.trunc(Number(form.fee) || 0)), prize: Math.max(0, Math.trunc(Number(form.prize) || 0)), split: form.split, extra: form.extra,
    rounds: form.rounds.map(r => ({ name: r.name, covers: r.covers, first: r.first || null, last: r.last || null, bestOf: r.bestOf, bans: r.bans })),
  };
}

/** The saved round a form's round still is: the same place and the same bracket rounds. */
const savedRound = (data: Data, r: RoundDraft): Round | null => {
  const saved = data.draft?.rounds.find(x => x.n === r.n);
  return saved && saved.covers.join() === r.covers.join() ? saved : null;
};

/** Whether a form's round has maps that fit its format as the form now has it. */
export function roundReady(data: Data, r: RoundDraft): boolean {
  const saved = savedRound(data, r);
  if (!saved || !saved.maps) return false;
  if (saved.maps === 'rolled') return true;
  if (!saved.rules) return false;
  const other = Object.entries(saved.rules.counts).reduce((n, [mod, count]) => n + (mod === 'TB' ? 0 : count), 0);
  return Boolean(saved.pool?.length) && other >= (slotsNeeded(r.bestOf, r.bans) as number);
}

/** The rules as the site sees them now (tournaments/rules.js draftChecks), with the control that can fix each one. */
type ReviewCheck = [met: boolean, text: string, missing: string, target?: string];
export function checksOf(ctx: Ctx, data: Data, form: Form): ReviewCheck[] {
  const { t } = ctx;
  const draft = cleanDraft(bodyOf(form), { bananas: data.bananas });
  const ready = form.rounds.filter(r => roundReady(data, r)).map(r => r.n);
  const checks = draftChecks(draft, { ready, now: data.now, bananas: data.bananas, wallet: data.wallet?.b ?? null, other: data.other }) as Check[];
  const names = (list: number[]) => list.map(n => { const r = form.rounds.find(x => x.n === n); return r ? roundName(ctx, r, form) : ''; }).join(', ');
  const review = checks.map((c): ReviewCheck => {
    switch (c.code) {
      case 'name': return [c.ok, t('A name of 3 characters or more'), t('Use at least 3 characters for the tournament name.'), 'tn-name'];
      case 'close': return [c.ok, t('Sign-ups close at least 30 minutes from now, and within {max} days', { max: LIMITS.signupMaxDays }),
        t('Set the sign-up deadline at least 30 minutes from now and within {max} days.', { max: LIMITS.signupMaxDays }), form.closeDay && !form.closeTime ? 'tn-close-time' : 'tn-close-day'];
      case 'rounds': return [c.ok, t('The rounds cover the whole bracket'), t('The rounds don’t cover the bracket. Change the bracket or the places to start them over.'), 'tn-places'];
      case 'dates': return [c.ok, c.ok ? t('Every round has its dates, in order, after sign-ups close')
        : t('{round}: its dates are missing, out of order, before sign-ups close, or longer than {max} days', { round: names([Number(c.round)]) || t('A round'), max: LIMITS.roundMaxDays }), t('Fix the rounds’ dates.'), `tn-first-${c.round}`];
      case 'maps': return [c.ok, c.ok ? t('Every round has its maps') : t('Choose the maps for {rounds}.', { rounds: names(c.rounds as number[]) }),
        t('Opening a round’s maps saves your draft.'), `tn-maps-${(c.rounds as number[])[0]}`];
      case 'wallet': {
        const total = bananas(ctx, Number(c.cost));
        const short = t('Your wallet is short by {n}.', { n: bananas(ctx, Number(c.cost) - Number(c.have ?? 0)) });
        return [c.ok, !c.ok ? short : c.have === null ? t('The bot checks your wallet covers {total} when you publish', { total })
          : t('Your wallet covers {total} (you have {balance})', { total, balance: bananas(ctx, Number(c.have)) }), short, draft.prize > 0 ? 'tn-prize' : undefined];
      }
      default: return [c.ok, t('One tournament of yours at a time'), t('You have a tournament that isn’t finished yet.')];
    }
  });
  // The endpoint normalises out-of-range fields. Catch these before a rank restriction disappears or a fee changes.
  if (form.limited && draft.rankLimit !== Number(form.rankLimit)) {
    const text = t('Enter a whole rank from 2 to {max}.', { max: ctx.fmt.num(100000) });
    review.push([false, text, text, 'tn-rank']);
  }
  if (data.bananas) {
    for (const key of ['fee', 'prize'] as const) {
      if (draft[key] !== Number(form[key])) {
        const text = t('Enter a whole amount from 0 to {max}.', { max: bananas(ctx, LIMITS[key]) });
        review.push([false, text, text, `tn-${key}`]);
      }
    }
  }
  return review;
}

const choices = (attr: string, label: string, items: [string | number, Value][], current: string | number): Safe =>
  html`<fieldset class="tn-choice"><legend>${label}</legend><div class="choices">${items.map(([value, text]) =>
    html`<label class="choice"><input type="radio" name="${attr}" data-set="${attr}" value="${value}" data-key="${attr}-${value}"${value === current ? raw(' checked') : ''}><span class="btn btn-small"><span>${text}</span></span></label>`)}</div></fieldset>`;
const option = (value: string | number, label: string, current: string | number): Safe => html`<option value="${value}" ${String(value) === String(current) ? raw('selected') : ''}>${label}</option>`;

/** The rounds as rows: each with its name, what it covers, its days, its format and its maps. */
function roundsTable(ctx: Ctx, data: Data, form: Form): Safe {
  const { t } = ctx;
  const tn = { bracket: form.bracket, places: form.places, rounds: form.rounds };
  const label = t('Rounds');
  const standard = defaultStages(form.bracket, form.places) as { covers: string[] }[];
  const grouped = form.rounds.length !== standard.length || form.rounds.some((r, i) => r.covers.join() !== standard[i]?.covers.join());
  const lost = data.draft?.rounds.filter(saved => saved.maps && !form.rounds.some(r => savedRound(data, r) === saved)) ?? [];
  return html`<p class="small muted">${ctx.tn(matchTotal(form.bracket, form.places, form.third), '{n} match at most', '{n} matches at most')} · ${t('Opening a round’s maps saves your draft.')}</p>
    ${lost.length ? html`<label class="challenge-warn small"><input type="checkbox" id="tn-drop-maps" required>
      ${t('I understand that saving this bracket removes the saved maps for {rounds}.', { rounds: lost.map(r => roundName(ctx, r, data.draft!)).join(', ') })}</label>` : ''}
    <div class="table-wrap" data-label="${label}" data-ok role="region" aria-label="${label}" tabindex="0"><table class="table-compact tn-stages tn-stages-edit">
    <caption class="sr-only">${label}</caption>
    <thead><tr><th scope="col">${t('Round')}</th><th scope="col">${t('Played between')}</th><th scope="col">${t('Format')}</th><th scope="col">${t('Maps')}</th></tr></thead>
    <tbody>${form.rounds.map((r, i) => {
      const name = roundName(ctx, { ...r, name: '' }, tn);
      const covers = coversText(ctx, { ...r, name: 'x' }, tn);
      const saved = savedRound(data, r);
      const ready = roundReady(data, r);
      return html`<tr data-round-row="${r.n}">
        <td><input class="input tn-round-input" data-round-field="name" value="${r.name}" maxlength="${LIMITS.roundName}" placeholder="${name}" aria-label="${t('Name of {round}', { round: name })}">
          ${r.covers.length > 1 || r.name.trim() ? html`<div class="small muted">${covers}</div>` : ''}
          <div class="btn-row tn-round-shape">${i > 0 ? html`<button class="btn btn-small" type="button" data-merge="${r.n}" data-key="merge-${r.n}">${t('Join with the round above')}</button>` : ''}${
            r.covers.length > 1 ? html`<button class="btn btn-small" type="button" data-split="${r.n}" data-key="split-${r.n}">${t('Split it up')}</button>` : ''}</div></td>
        <td><span class="tn-dates"><input class="input" type="date" id="tn-first-${r.n}" data-round-field="first" value="${r.first}" aria-label="${t('{round}: first day', { round: name })}">
          <span class="faint">${t('to')}</span> <input class="input" type="date" data-round-field="last" value="${r.last}" aria-label="${t('{round}: last day', { round: name })}"></span></td>
        <td><select class="select" data-round-field="bestOf" aria-label="${t('{round}: format', { round: name })}">${(BEST_OF as number[]).map(n => option(n, bestOfText(ctx, n), r.bestOf))}</select>
          <select class="select" data-round-field="bans" aria-label="${t('{round}: bans', { round: name })}">${(BANS as number[]).map(n => option(n, bansText(ctx, n), r.bans))}</select></td>
        <td class="tn-round-maps">${saved?.maps ? html`<span>${mapsLine(ctx, saved)}</span>
          <div class="small challenge-warn" data-too-few${ready ? raw(' hidden') : ''}>${t('Too few maps for this format now')}</div>` : html`<span class="faint">${t('No maps yet')}</span>`}
          <div><button class="btn btn-small" type="button" id="tn-maps-${r.n}" data-maps="${r.n}">${saved?.maps ? t('Change the maps') : t('Choose the maps')}<span class="sr-only"> (${name})</span></button></div></td>
      </tr>`;
    })}</tbody>
  </table></div>
  <p class="small muted">${t('Players agree on a time within each round. The default is 21:00 Lisbon time on the last day. Allow several days for large rounds as the bot can run four lobbies at once, including duels.')}
    ${grouped ? html` <button class="btn btn-small" type="button" data-reset-rounds>${t('Back to the usual rounds')}</button>` : ''}</p>`;
}

/** What publishing it costs and what the prizes come to, then each rule. */
export function summary(ctx: Ctx, data: Data, form: Form, checks: readonly ReviewCheck[]): Safe {
  const { t } = ctx;
  const { prize, fee } = cleanDraft({ prize: form.prize, fee: form.fee }, { bananas: data.bananas });
  const cost = LIMITS.postingFee + prize;
  const have = data.wallet?.b ?? null;
  const full = prize + fee * form.places * form.size;
  return html`${data.bananas ? html`<dl class="kv post-cost">
        <div><dt>${t('Posting fee')}</dt><dd>${bananas(ctx, LIMITS.postingFee)}</dd></div>
        ${prize ? html`<div><dt>${t('Held for the prizes')}</dt><dd>${bananas(ctx, prize)}</dd></div>` : ''}
        ${fee ? html`<div><dt>${t('Prize pool if it fills')}</dt><dd>${bananas(ctx, full)}</dd></div>` : ''}
        ${have === null ? '' : cost > have ? html`<div><dt>${t('Short by')}</dt><dd>${bananas(ctx, cost - have)}</dd></div>` : html`<div><dt>${t('Left after')}</dt><dd>${bananas(ctx, have - cost)}</dd></div>`}
      </dl>
      <p class="small muted">${t('The bot collects the posting fee and prize money when you publish. Players pay when they enter. If you cancel, the bot refunds the prize money and entry fees. The posting fee is non-refundable.')}</p>` : ''}
    ${checkList(ctx, checks.map(([ok, text, , target]) => [ok, !ok && target
      ? html`<button type="button" class="link-button" data-jump="${target}">${text}</button>` : text] as const))}`;
}

export function publishHint(ctx: Ctx, data: Data): string {
  return data.bananas ? ctx.t('Sign-ups open after the bot collects payment, usually within 15 minutes.') : ctx.t('Sign-ups open immediately.');
}

/** Shortcuts keep the next unfinished round and the publishing checklist in reach on a long form. */
export function mapProgress(ctx: Ctx, data: Data, form: Form): string {
  return ctx.t('Maps {done}/{total}', { done: form.rounds.filter(r => roundReady(data, r)).length, total: form.rounds.length });
}

/** A warning when sign-ups close sooner than LIMITS.signupDays: allowed (for tests and quick events), but advised against. */
export function shortNotice(ctx: Ctx, data: Data, form: Form): string {
  const close = closeOf(form);
  return close !== null && close >= data.now && close < data.now + LIMITS.signupDays * 86400 - 3600
    ? ctx.t('Sign-ups close in less than {n} days, so players may not see the tournament in time. Allow {n} days or more unless it’s a test.', { n: LIMITS.signupDays })
    : '';
}

export function rankHint(ctx: Ctx, form: Form): string {
  const n = Number(form.rankLimit);
  return Number.isInteger(n) && n >= 2 && n <= 100000
    ? ctx.t('#{n} and everyone below can enter; the players above can’t.', { n: ctx.fmt.num(n) })
    : ctx.t('Enter a whole rank from 2 to {max}.', { max: ctx.fmt.num(100000) });
}

/** The form's fields, from the form as it stands. */
export function fields(ctx: Ctx, data: Data, form: Form): Safe {
  const { t } = ctx;
  const d = data.draft;
  const checks = checksOf(ctx, data, form);
  const failing = checks.find(c => !c[0]);
  const short = shortNotice(ctx, data, form);
  return html`<form class="challenge-form tn-form" id="tn-form" novalidate>
    <section class="challenge-part tn-part-wide tn-intro">
      <div class="field"><label for="tn-name">${t('Name')} · ${t('At least 3 characters')}</label><input class="input" id="tn-name" data-field="name" minlength="${LIMITS.name[0]}" maxlength="${LIMITS.name[1]}" autocomplete="off" value="${form.name}" placeholder="${t('Winter cup 2v2')}"></div>
      <div class="field"><label for="tn-note">${t('About it (optional)')}</label><textarea class="input" id="tn-note" data-field="note" rows="2" maxlength="${LIMITS.note}" placeholder="${t('Anything players should know before they enter.')}">${form.note}</textarea></div>
    </section>

    <div class="tn-columns">
      <section class="challenge-part">
        <h2>${t('Who plays')}</h2>
        ${choices('size', t('Each side'), [1, 2, 3].map(n => [n, sizeText(n)] as [number, string]), form.size)}
        ${form.size > 1 ? html`${choices('mode', t('How teams form'), [['captains', t('Captains invite players')], ['draw', t('Draw balanced teams')]], form.mode)}
          <p class="small muted">${form.mode === 'draw' ? t('When sign-ups close, the site sorts everyone by ranked pp and deals them into teams so the averages come out close.')
            : t('A captain starts a team and invites teammates, who each accept on the site. Players without a team can ask for one.')}</p>` : ''}
        ${choices('limited', t('Who can enter'), [[0, t('Any PT player on the site')], [1, t('Set a rank limit')]], form.limited ? 1 : 0)}
        ${form.limited ? html`<div class="tn-field-row"><div class="field"><label for="tn-rank">${t('Ranked this or lower in Portugal')}</label>
          <input class="input tn-num" id="tn-rank" data-field="rankLimit" type="number" inputmode="numeric" min="2" max="100000" step="1" required value="${form.rankLimit}" aria-describedby="tn-rank-hint"></div></div>
          <p class="small muted" id="tn-rank-hint">${rankHint(ctx, form)}</p>` : ''}
      </section>

      <section class="challenge-part">
        <h2>${t('Format')}</h2>
        ${choices('bracket', t('Bracket'), [['se', t('Single elimination')], ['de', t('Double elimination')]], form.bracket)}
        <p class="small muted">${form.bracket === 'de' ? t('The first loss moves you to the losers’ bracket. A second loss knocks you out.') : t('Single elimination: lose and you’re out.')}</p>
        ${form.bracket === 'se' ? html`<div class="tn-switches"><button class="btn btn-small" type="button" role="switch" aria-checked="${String(form.third)}" data-toggle="third" data-key="third">${t('A match for third place')} <span class="switch-state">${form.third ? t('On') : t('Off')}</span></button></div>` : ''}
        <div class="tn-field-row">
          <div class="field"><label for="tn-places">${t('Places')}</label><select class="select" id="tn-places" data-field="places" data-redraw>${(PLACES as number[]).map(n => option(n, placesText(ctx, form.size, n), form.places))}</select></div>
          <div class="field"><label for="tn-seeding">${t('Seeds')}</label><select class="select" id="tn-seeding" data-field="seeding">
            ${option('pp', form.size === 1 ? t('By ranked pp') : t('By ranked pp, the team’s average'), form.seeding)}${option('rating', t('By 1v1 duel rating'), form.seeding)}
            ${option('random', t('Drawn at random'), form.seeding)}${option('manual', t('I’ll set them'), form.seeding)}</select></div>
        </div>
        <p class="small muted">${t('With fewer than that when sign-ups close, the top seeds skip the first round. Under {n}, it’s called off and everything goes back.', { n: placesText(ctx, form.size, LIMITS.minTeams) })}</p>
      </section>
    </div>

    <section class="challenge-part tn-part-wide">
      <h2>${t('Dates and rounds')}</h2>
      <div class="tn-field-row">
        <div class="field"><label for="tn-close-day">${t('Sign-ups close')}</label><input class="input" id="tn-close-day" data-field="closeDay" type="date" min="${dayOf(data.now + LIMITS.signupMin)}" max="${dayOf(data.now + LIMITS.signupMaxDays * 86400)}" value="${form.closeDay}" aria-describedby="tn-close-warn"></div>
        <div class="field"><label for="tn-close-time">${t('At (Lisbon time)')}</label><input class="input tn-num" id="tn-close-time" data-field="closeTime" type="time" step="900" value="${form.closeTime}" aria-describedby="tn-close-warn"></div>
      </div>
      <p class="challenge-warn small" id="tn-close-warn"${short ? '' : raw(' hidden')}>${short}</p>
      <div id="tn-rounds">${roundsTable(ctx, data, form)}</div>
    </section>

    <div class="tn-columns">
      <section class="challenge-part">
        <h2>${t('Prizes')}</h2>
        ${data.bananas ? html`<div class="tn-field-row">
            <div class="field"><label for="tn-fee">${t('Entry fee, each player')}</label><input class="input tn-num" id="tn-fee" data-field="fee" type="number" inputmode="numeric" min="0" max="${LIMITS.fee}" step="1" value="${form.fee}"></div>
            <div class="field"><label for="tn-prize">${t('You add to the prizes')}</label><input class="input tn-num" id="tn-prize" data-field="prize" type="number" inputmode="numeric" min="0" max="${LIMITS.prize}" step="1" value="${form.prize}"></div>
          </div>
          ${choices('split', t('The prize pool goes to'), [[1, form.size === 1 ? t('The winner') : t('The winners')], [3, t('Top 3: 60, 30, 10%')], [4, t('Top 4: 50, 25, 15, 10%')]], form.split)}`
          : html`<p class="small muted">${t('This copy of the site doesn’t move bananas for tournaments yet, so there’s no entry fee and no banana prize here.')}</p>`}
        <div class="field"><label for="tn-extra">${t('Anything else you’ll hand over (optional)')}</label><input class="input" id="tn-extra" data-field="extra" maxlength="${LIMITS.extra}" value="${form.extra}" placeholder="${t('1 month of osu! supporter for the winner')}"></div>
      </section>

      <section class="challenge-part">
        <h2 tabindex="-1" id="tn-review">${t('Review')}</h2>
        <div id="tn-sum" class="tn-sum">${summary(ctx, data, form, checks)}</div>
        <div class="btn-row">
          <button class="btn${failing ? '' : ' btn-primary'}" type="button" data-send${failing ? raw(' disabled') : ''} aria-describedby="tn-why">${t('Publish tournament')}</button>
          <span class="small muted" id="tn-why" aria-live="polite">${failing ? failing[2] : publishHint(ctx, data)}</span>
        </div>
      </section>
    </div>
    ${d ? html`<section class="challenge-part">
      <div><button class="btn btn-small" type="button" data-discard aria-expanded="false" aria-controls="tn-discard">${t('Delete the draft…')}</button></div>
      <div id="tn-discard" hidden><p class="small">${t('The draft and its pools are deleted. This can’t be undone.')}</p>
        <div class="btn-row"><button class="btn btn-small" type="button" data-discard-yes>${t('Yes, delete it')}</button><button class="btn btn-small" type="button" data-discard-no>${t('No, keep it')}</button></div></div>
    </section>` : ''}
    <div class="tn-draft-bar">
      <p class="challenge-warn small" role="alert" tabindex="-1" data-problem hidden></p>
      <button class="link-button" type="button" data-next-maps>${mapProgress(ctx, data, form)}</button>
      <button class="link-button" type="button" data-jump="tn-review">${t('Review')}</button>
      <span class="small muted" role="status" data-draft-state>${d ? t('Saved.') : ''}</span>
      <button class="btn${failing ? ' btn-primary' : ''}" type="button" data-save>${t('Save the draft')}</button>
    </div>
  </form>`;
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  const d = data.draft;
  const head = html`<header class="page-head tn-head">
      <span class="eyebrow"><a href="/tournaments">${t('Tournaments')}</a>${d ? html` · ${t('Draft')}` : ''} ${experimentalTag(ctx)}</span>
      <h1 id="tn-draft-title">${title(ctx, data)}</h1>
      <p>${t('Save a private draft at any time. Choose maps for each round, then publish to open sign-ups.')}
        ${data.bananas ? t('The posting fee is {fee}.', { fee: bananas(ctx, LIMITS.postingFee) }) : ''}</p>
    </header>`;
  if (data.trouble) {
    return html`${head}${empty(data.trouble === 'off' ? t('Tournaments aren’t set up on this copy of the site.') : t('The tournaments couldn’t be loaded just now. Try again in a minute.'))}`;
  }
  if (ctx.me === null) {
    return html`${head}<div class="empty"><p>${t('Sign in with osu! to make a tournament: it goes up under your name.')}</p>${signInButton(ctx, data.signInHere)}</div>`;
  }
  if (!d && rowOf(data.players, ctx.me) < 0) {
    return html`${head}${empty(t('Only PT players on the site can make a tournament: your osu! account isn’t in its list of Portuguese players.'))}`;
  }
  if (!d && data.other !== null) {
    return html`${head}${empty(html`<p>${t('You have a tournament that isn’t finished yet. One at a time: it has to end, or be called off, before you make another.')}</p>
      <p><a class="btn btn-primary" href="/tournament/${data.other}">${t('Open it')}</a></p>`)}`;
  }
  return html`${head}
    ${d?.reason ? html`<p class="notice">${t('Your tournament is still a draft. “{note}” Review it and publish again.', { note: d.reason })}</p>` : ''}
    <div id="tn-form-box">${fields(ctx, data, formOf(data))}</div>`;
}
