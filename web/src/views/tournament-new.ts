// The organiser's form (/tournament/new, and /tournament/:id while it is still a draft): what kind of tournament it
// is, how teams form, when sign-ups close, the rounds with their dates, format and maps, and the bananas. Under the
// fields: what sending it will cost, and each rule with a ✓ or ✕ before the one button (tournaments/rules.js
// draftChecks, which the endpoint runs again). A draft is its organiser's alone until it is sent; an admin then looks
// it over before sign-ups open. The markup is here, pure, drawn from the form as it stands; tournament-new.mount.ts
// reads the fields, keeps the summary in step and sends.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { Check, Full, Round } from '../client/tournaments.ts';
import {
  BANS, BEST_OF, LIMITS, PLACES, bracketRounds, cleanDraft, dayOf, defaultStages, draftChecks, freshRounds, lisbonTime, matchTotal, addDays,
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
    return before ? { ...r, first: before.first, last: before.last, bestOf: before.bestOf, bans: before.bans } : r;
  });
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
  return saved.ready && other >= (slotsNeeded(r.bestOf, r.bans) as number);
}

/** The rules as the site sees them now (tournaments/rules.js draftChecks), each with its words: [met, text, what's missing]. */
export function checksOf(ctx: Ctx, data: Data, form: Form): [boolean, string, string][] {
  const { t } = ctx;
  const draft = cleanDraft(bodyOf(form), { bananas: data.bananas });
  const ready = form.rounds.filter(r => roundReady(data, r)).map(r => r.n);
  const checks = draftChecks(draft, { ready, now: data.now, bananas: data.bananas, wallet: data.wallet?.b ?? null, other: data.other }) as Check[];
  const names = (list: number[]) => list.map(n => { const r = form.rounds.find(x => x.n === n); return r ? roundName(ctx, r, { ...form, rounds: form.rounds }) : ''; }).join(', ');
  return checks.map(c => {
    switch (c.code) {
      case 'name': return [c.ok, t('A name of 3 characters or more'), t('Give it a name first.')];
      case 'close': return [c.ok, t('Sign-ups stay open for at least {n} days, and close within {max} days', { n: LIMITS.signupDays, max: LIMITS.signupMaxDays }), t('Move the day sign-ups close: {n} days from now at the earliest.', { n: LIMITS.signupDays })];
      case 'rounds': return [c.ok, t('The rounds cover the whole bracket'), t('The rounds don’t cover the bracket. Change the bracket or the places to start them over.')];
      case 'dates': return [c.ok, c.ok ? t('Every round has its dates, in order, after sign-ups close')
        : t('{round}: its dates are missing, out of order, before sign-ups close, or longer than {max} days', { round: names([Number(c.round)]) || t('A round'), max: LIMITS.roundMaxDays }), t('Fix the rounds’ dates.')];
      case 'maps': return [c.ok, c.ok ? t('Every round has its maps') : t('Every round has its maps: still to choose for {rounds}', { rounds: names(c.rounds as number[]) }),
        data.draft ? t('Choose the maps for {rounds}.', { rounds: names(c.rounds as number[]) }) : t('Save the draft, then choose each round’s maps.')];
      case 'wallet': return [c.ok, c.have === null ? t('The bot checks your wallet covers {total} when an admin approves it', { total: bananas(ctx, Number(c.cost)) })
        : t('Your wallet covers {total} (you have {balance})', { total: bananas(ctx, Number(c.cost)), balance: bananas(ctx, Number(c.have)) }),
        t('Your wallet is short by {n}.', { n: bananas(ctx, Number(c.cost) - Number(c.have ?? 0)) })];
      default: return [c.ok, t('One tournament of yours at a time'), t('You have a tournament that isn’t finished yet.')];
    }
  });
}

const chip = (attr: string, value: string | number, label: Value, on: boolean): Safe =>
  html`<button class="chip ${on ? 'active' : ''}" type="button" data-set="${raw(attr)}" data-value="${value}" data-key="${raw(attr)}-${value}" aria-pressed="${on ? 'true' : 'false'}">${label}</button>`;
const chips = (attr: string, labelId: string, items: [string | number, Value][], current: string | number): Safe =>
  html`<div class="chips" role="group" aria-labelledby="${labelId}">${items.map(([value, text]) => chip(attr, value, text, String(value) === String(current)))}</div>`;
const option = (value: string | number, label: string, current: string | number): Safe => html`<option value="${value}" ${String(value) === String(current) ? raw('selected') : ''}>${label}</option>`;

/** The rounds as rows: each with its name, what it covers, its days, its format and its maps. */
function roundsTable(ctx: Ctx, data: Data, form: Form): Safe {
  const { t } = ctx;
  const tn = { bracket: form.bracket, places: form.places, rounds: form.rounds };
  const label = t('Rounds');
  const standard = (defaultStages(form.bracket, form.places) as { covers: string[] }[]).length;
  return html`<div class="table-wrap" data-label="${label}" data-ok role="region" aria-label="${label}" tabindex="0"><table class="table-compact tn-stages tn-stages-edit">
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
        <td><span class="tn-dates"><input class="input" type="date" data-round-field="first" value="${r.first}" aria-label="${t('{round}: first day', { round: name })}">
          <span class="faint">${t('to')}</span> <input class="input" type="date" data-round-field="last" value="${r.last}" aria-label="${t('{round}: last day', { round: name })}"></span></td>
        <td><select class="select" data-round-field="bestOf" aria-label="${t('{round}: format', { round: name })}">${(BEST_OF as number[]).map(n => option(n, bestOfText(ctx, n), r.bestOf))}</select>
          <select class="select" data-round-field="bans" aria-label="${t('{round}: bans', { round: name })}">${(BANS as number[]).map(n => option(n, bansText(ctx, n), r.bans))}</select></td>
        <td class="tn-round-maps">${saved?.maps ? html`<span class="${ready ? '' : 'challenge-warn'}">${mapsLine(ctx, saved)}</span>${ready ? '' : html`<div class="small challenge-warn">${t('Too few maps for this format now')}</div>`}` : html`<span class="faint">${t('No maps yet')}</span>`}
          <div><button class="btn btn-small" type="button" data-maps="${r.n}" data-key="maps-${r.n}">${saved?.maps ? t('Change the maps') : t('Choose the maps')}</button></div></td>
      </tr>`;
    })}</tbody>
  </table></div>
  <p class="small muted">${t('The rounds come from the bracket and the places: {n} matches in all. Inside a round’s dates the two sides agree when to play; without a time it’s the last evening at 21:00, Lisbon time. The bot runs four lobbies at once at most, duels included, so a round with many matches needs several days.', {
    n: matchTotal(form.bracket, form.places, form.third) as number,
  })}${form.rounds.length !== standard ? html` <button class="btn btn-small" type="button" data-reset-rounds data-key="reset-rounds">${t('Back to the usual rounds')}</button>` : ''}</p>`;
}

/** What sending it costs and what the prizes come to, then each rule. */
export function summary(ctx: Ctx, data: Data, form: Form, checks: readonly (readonly [boolean, string, string])[]): Safe {
  const { t } = ctx;
  const prize = Math.max(0, Math.trunc(Number(form.prize) || 0));
  const fee = Math.max(0, Math.trunc(Number(form.fee) || 0));
  const cost = LIMITS.postingFee + prize;
  const have = data.wallet?.b ?? null;
  const full = prize + fee * form.places * form.size;
  return html`${data.bananas ? html`<dl class="kv post-cost">
        <div><dt>${t('Posting fee')}</dt><dd>${bananas(ctx, LIMITS.postingFee)}</dd></div>
        ${prize ? html`<div><dt>${t('Held for the prizes')}</dt><dd>${bananas(ctx, prize)}</dd></div>` : ''}
        ${fee ? html`<div><dt>${t('Prize pool if it fills')}</dt><dd>${bananas(ctx, full)}</dd></div>` : ''}
        ${have === null ? '' : cost > have ? html`<div><dt>${t('Short by')}</dt><dd>${bananas(ctx, cost - have)}</dd></div>` : html`<div><dt>${t('Left after')}</dt><dd>${bananas(ctx, have - cost)}</dd></div>`}
      </dl>
      <p class="small muted">${t('Nothing is taken until an admin approves it. Then the bot takes the fee and your prize money, and each player’s entry fee as they enter. It pays the prizes when the last match ends. If the tournament is called off, the prize money and every entry fee go back; the posting fee doesn’t.')}</p>` : ''}
    ${checkList(ctx, checks.map(([ok, text]) => [ok, text] as const))}`;
}

/** The form's fields, from the form as it stands. */
export function fields(ctx: Ctx, data: Data, form: Form): Safe {
  const { t } = ctx;
  const d = data.draft;
  const keys = bracketRounds(form.bracket, form.places) as string[];
  return html`<form class="challenge-form tn-form" id="tn-form" novalidate>
    <section class="challenge-part">
      <div class="field"><label for="tn-name">${t('Name')}</label><input class="input" id="tn-name" data-field="name" maxlength="${LIMITS.name[1]}" autocomplete="off" value="${form.name}" placeholder="${t('Winter cup 2v2')}"></div>
      <div class="field"><label for="tn-note">${t('About it (optional)')}</label><textarea class="input" id="tn-note" data-field="note" rows="2" maxlength="${LIMITS.note}" placeholder="${t('Anything players should know before they enter.')}">${form.note}</textarea></div>
    </section>

    <section class="challenge-part">
      <h2>${t('Format')}</h2>
      <div class="field"><span class="field-label" id="tn-size-l">${t('Each side')}</span>${chips('size', 'tn-size-l', [1, 2, 3].map(n => [n, sizeText(n)] as [number, string]), form.size)}</div>
      <div class="field"><span class="field-label" id="tn-bracket-l">${t('Bracket')}</span>${chips('bracket', 'tn-bracket-l', [['se', t('Single elimination')], ['de', t('Double elimination')]], form.bracket)}</div>
      <p class="small muted">${form.bracket === 'de' ? t('Double elimination: lose once and you drop to a second bracket; lose there and you’re out. About twice the matches.')
        : t('Single elimination: lose and you’re out.')}</p>
      ${form.bracket === 'se' ? html`<div class="tn-switches"><button class="btn btn-small" type="button" role="switch" aria-checked="${String(form.third)}" data-toggle="third" data-key="third">${t('A match for third place')} <span class="switch-state">${form.third ? t('On') : t('Off')}</span></button></div>` : ''}
      <div class="tn-field-row">
        <div class="field"><label for="tn-places">${t('Places')}</label><select class="select" id="tn-places" data-field="places" data-redraw>${(PLACES as number[]).map(n => option(n, placesText(ctx, form.size, n), form.places))}</select></div>
        <div class="field"><label for="tn-seeding">${t('Seeds')}</label><select class="select" id="tn-seeding" data-field="seeding">
          ${option('pp', form.size === 1 ? t('By ranked pp') : t('By ranked pp, the team’s average'), form.seeding)}${option('rating', t('By 1v1 duel rating'), form.seeding)}
          ${option('random', t('Drawn at random'), form.seeding)}${option('manual', t('I’ll set them'), form.seeding)}</select></div>
      </div>
      <p class="small muted">${t('With fewer than that when sign-ups close, the top seeds skip the first round. Under {n}, it’s called off and everything goes back.', { n: placesText(ctx, form.size, LIMITS.minTeams) })}
        ${keys.length ? '' : ''}</p>
    </section>

    <section class="challenge-part">
      <h2>${t('Who plays')}</h2>
      ${form.size > 1 ? html`<div class="field"><span class="field-label" id="tn-mode-l">${t('How teams form')}</span>${chips('mode', 'tn-mode-l', [['captains', t('Captains bring their team')], ['draw', t('Players sign up alone, teams are drawn')]], form.mode)}</div>
        <p class="small muted">${form.mode === 'draw' ? t('When sign-ups close, the site sorts everyone by ranked pp and deals them into teams so the averages come out close.')
          : t('A captain starts a team and invites teammates, who each accept on the site. Players without a team can ask for one.')}</p>` : ''}
      <div class="field"><span class="field-label" id="tn-who-l">${t('Who can enter')}</span>${chips('limited', 'tn-who-l', [[0, t('Any PT player on the site')], [1, t('Only below a rank in Portugal…')]], form.limited ? 1 : 0)}</div>
      ${form.limited ? html`<div class="tn-field-row"><div class="field"><label for="tn-rank">${t('Ranked this or lower in Portugal')}</label>
        <input class="input tn-num" id="tn-rank" data-field="rankLimit" type="number" inputmode="numeric" min="2" step="1" value="${form.rankLimit}"></div></div>
        <p class="small muted">${t('#{n} and everyone below can enter; the players above can’t.', { n: Number(form.rankLimit) || 0 })}</p>` : ''}
    </section>

    <section class="challenge-part tn-part-wide">
      <h2>${t('Dates and rounds')}</h2>
      <div class="tn-field-row">
        <div class="field"><label for="tn-close-day">${t('Sign-ups close')}</label><input class="input" id="tn-close-day" data-field="closeDay" type="date" value="${form.closeDay}"></div>
        <div class="field"><label for="tn-close-time">${t('At (Lisbon time)')}</label><input class="input tn-num" id="tn-close-time" data-field="closeTime" type="time" step="900" value="${form.closeTime}"></div>
      </div>
      <div id="tn-rounds">${roundsTable(ctx, data, form)}</div>
    </section>

    <section class="challenge-part">
      <h2>${t('Prizes')}</h2>
      ${data.bananas ? html`<div class="tn-field-row">
          <div class="field"><label for="tn-fee">${t('Entry fee, each player')}</label><input class="input tn-num" id="tn-fee" data-field="fee" type="number" inputmode="numeric" min="0" max="${LIMITS.fee}" step="10" value="${form.fee}"></div>
          <div class="field"><label for="tn-prize">${t('You add to the prizes')}</label><input class="input tn-num" id="tn-prize" data-field="prize" type="number" inputmode="numeric" min="0" step="100" value="${form.prize}"></div>
        </div>
        <div class="field"><span class="field-label" id="tn-split-l">${t('The prize pool goes to')}</span>${chips('split', 'tn-split-l', [[1, form.size === 1 ? t('The winner') : t('The winners')], [3, t('Top 3: 60, 30, 10%')], [4, t('Top 4: 50, 25, 15, 10%')]], form.split)}</div>`
        : html`<p class="small muted">${t('This copy of the site doesn’t move bananas for tournaments yet, so there’s no entry fee and no banana prize here.')}</p>`}
      <div class="field"><label for="tn-extra">${t('Anything else you’ll hand over (optional)')}</label><input class="input" id="tn-extra" data-field="extra" maxlength="${LIMITS.extra}" value="${form.extra}" placeholder="${t('1 month of osu! supporter for the winner')}"></div>
    </section>

    <section class="challenge-part">
      <div id="tn-sum" class="tn-sum"></div>
      <p class="challenge-warn small" role="alert" data-problem hidden></p>
      <div class="btn-row">
        <button class="btn btn-primary" type="button" data-send disabled>${t('Send for approval')}</button>
        <button class="btn" type="button" data-save>${t('Save the draft')}</button>
        ${d ? html`<button class="btn" type="button" data-discard aria-expanded="false">${t('Delete the draft…')}</button>` : ''}
        <span class="small muted" id="tn-why" aria-live="polite"></span>
      </div>
      <div id="tn-discard" hidden><p class="small">${t('The draft and its pools are deleted. This can’t be undone.')}</p>
        <div class="btn-row"><button class="btn btn-small" type="button" data-discard-yes>${t('Yes, delete it')}</button><button class="btn btn-small" type="button" data-discard-no>${t('No, keep it')}</button></div></div>
    </section>
  </form>`;
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  const d = data.draft;
  const head = html`<header class="page-head">
      ${d ? html`<span class="eyebrow"><a href="/tournaments">${t('Tournaments')}</a> · ${t('Draft')}</span>` : ''}
      <h1>${d ? d.name || t('A tournament’s draft') : t('Create a tournament')} ${experimentalTag(ctx)}</h1>
      <p>${t('Say who plays whom and on what. When you send it, an admin looks it over; once approved, sign-ups open under your name and the bot runs every match.')}</p>
      ${d ? '' : html`<p class="page-links"><a href="/tournaments">${t('Tournaments')}</a></p>`}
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
    ${d?.reason ? html`<p class="notice">${t('An admin sent it back: “{note}” Change what’s needed and send it again.', { note: d.reason })}</p>` : ''}
    <div id="tn-form-box">${fields(ctx, data, formOf(data))}</div>`;
}
