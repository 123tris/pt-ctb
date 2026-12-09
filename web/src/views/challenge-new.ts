// The challenge creator (/challenge/new): the form a signed-in PT player fills in to make a community challenge, as
// the Discord used to run them by hand. A title, the maps (pasted as osu! links, a whole Discord post if need be), the
// points each grade gives, the target, which plays count, how long it runs, and one to three prizes: bananas, which the
// bot takes from the creator's wallet and holds, or something the creator hands over themselves (osu! supporter).
//
// The form shows what the challenge would look like before it's made: each map by name, the most its maps can give,
// who is closest right now (worked out in the browser with the endpoints' own scoring, challenges/score.js, from the
// maps' boards), the bananas it holds with the wallet before and after, and every rule as a checklist before the
// button. The endpoint checks it all again (challenges/api.js). The markup is here, pure; challenge-new.mount.ts
// reads the fields, loads the maps and sends it.

import { html, raw, type Safe, type Value } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { empty, pageHead } from '../ui/page.ts';
import { playerName, rowOf, type Players } from '../ui/players.ts';
import { mapLink, osuMap, type MapMeta } from '../ui/maps.ts';
import { bananas, signInButton, type Wallet } from '../ui/bananas.ts';
import { DEFAULT_POINTS, LIMITS, maxPoints } from '../../../challenges/score.js';
import { GRADE_KEYS, gradeOf, placeText, type GradeKey, type Points, type Prize, type Standing } from '../ui/challenge.ts';

export interface Data {
  players: Players;
  /** Signing in works on this address (client/bananas.ts signInHere()). */
  signInHere: boolean;
  /** The endpoints aren't on this copy ('off') or couldn't be reached ('down'). */
  trouble: 'off' | 'down' | null;
  /** Challenges can be made on this copy: the bot takes them, and their bananas (GET /api/challenges `bananas`). */
  bananas: boolean;
  /** The visitor's challenges that are running or waiting for the bot. */
  running: number;
  /** The visitor's wallet (economy.json), or null: signed out, or none yet. */
  wallet: Wallet | null;
}

/** A prize as the form holds it: what kind, and what's typed (an amount, or what it is). */
export interface PrizeDraft {
  kind: 'bananas' | 'text';
  value: string;
}

/** The form as read. */
export interface Draft {
  title: string;
  note: string;
  maps: [number, number | null][];
  points: Points;
  target: number;
  fresh: boolean;
  days: number;
  prizes: PrizeDraft[];
}

/** A map as the browser found it in its bucket: its details (null for one nobody here has played) and its board. */
export interface Board {
  m: MapMeta;
  /** [osu! id, grade, time] */
  s: [number, string, number][];
}

/** What the pasted text had besides maps (challenges/score.js parseMaps). */
export interface Pasted {
  maps: [number, number | null][];
  bad: string[];
  wrongMode: string[];
}

/** A rule: [met, text, short] (`short` says what's missing, for the line by the button). */
export type Check = [boolean, string, string];

export const title = ({ t }: Ctx): string => t('Create a challenge');

export const defaultPoints = (): Points => ({ ...DEFAULT_POINTS }) as Points;

/** The most the draft's maps can give. */
export const mostOf = (d: Pick<Draft, 'points' | 'maps'>): number => maxPoints(d.points, d.maps.length);

/** A target to start from: about seven tenths of what the maps can give (the Discord original's 50 of 69). */
export const suggestedTarget = (most: number): number => Math.max(1, Math.round(most * 0.7));

/** The draft's prizes as the endpoint takes them, or null while one isn't filled in right. */
export function prizesOf(d: Pick<Draft, 'prizes'>): Prize[] | null {
  const out: Prize[] = [];
  for (const p of d.prizes) {
    if (p.kind === 'bananas') {
      const amount = Number(p.value);
      if (!Number.isSafeInteger(amount) || amount < LIMITS.minPrize || amount > LIMITS.maxPrize) return null;
      out.push({ kind: 'bananas', amount });
    } else {
      const text = p.value.trim();
      if (!text) return null;
      out.push({ kind: 'text', text });
    }
  }
  return out.length ? out : null;
}

/** The bananas the draft's prizes add up to (what the bot would hold), counting only the amounts that are numbers. */
export const stakeOf = (d: Pick<Draft, 'prizes'>): number =>
  d.prizes.reduce((n, p) => n + (p.kind === 'bananas' && Number.isSafeInteger(Number(p.value)) ? Math.max(0, Number(p.value)) : 0), 0);

/** What making the draft takes from the wallet: the posting fee, and the bananas of its prizes. */
export const costOf = (d: Pick<Draft, 'prizes'>): number => LIMITS.fee + stakeOf(d);

/**
 * The rules, as the site sees them now. `loaded` says the maps' boards are all in; `ahead` is whoever already has the
 * target (never the creator, who can't win); `free` is the wallet less what's waiting for the bot (null: no wallet),
 * which has to cover the posting fee and the prizes' bananas.
 */
export function checksOf(ctx: Ctx, d: Draft, { loaded, ahead, running, free, players }:
  { loaded: boolean; ahead: Standing | null; running: number; free: number | null; players: Players }): Check[] {
  const { t, fmt } = ctx;
  const most = mostOf(d);
  const cost = costOf(d);
  // Whether any grade gives points at all: with no maps yet the most is 0 whatever the grades give.
  const worth = maxPoints(d.points, 1) > 0;
  const checks: Check[] = [
    [d.title.trim().length >= 3, t('A title of 3 characters or more'), t('Give it a title first.')],
    [d.maps.length >= 1 && d.maps.length <= LIMITS.maps, t('1 to {max} maps (you have {n})', { max: LIMITS.maps, n: fmt.num(d.maps.length) }),
      d.maps.length ? t('That’s {n} maps: {max} at most.', { n: fmt.num(d.maps.length), max: LIMITS.maps }) : t('Add the maps first.')],
    [most > 0 && Number.isSafeInteger(d.target) && d.target >= 1 && d.target <= most,
      most > 0 ? t('A target from 1 to {most}, the most these maps can give', { most: fmt.num(most) }) : worth ? t('A target these maps can give') : t('At least one grade gives points'),
      most > 0 ? t('The target has to be between 1 and {most}.', { most: fmt.num(most) }) : worth ? t('Add the maps first.') : t('At least one grade has to give points.')],
    [loaded && !ahead, t('Nobody has reached the target already'),
      !loaded ? t('Still reading the maps…')
        : ahead ? t('{player} already has {points} points. Raise the target, or count only new plays.', { player: playerName(players, ahead.id), points: fmt.num(ahead.points) }) : ''],
    [prizesOf(d) !== null, t('A prize for each place (a banana prize is {min} or more)', { min: fmt.num(LIMITS.minPrize) }), t('Say what each prize is.')],
    [running < LIMITS.openAtOnce, t('Two challenges running at most (you have {n})', { n: fmt.num(running) }), t('You have two challenges running already.')],
  ];
  checks.push(free === null ? [false, t('A wallet with the bot'), t('The bot has no wallet for you yet. It makes one at its next update after your first sign-in.')]
    : [free >= cost, t('Your wallet covers {total} (you have {balance})', { total: bananas(ctx, cost), balance: bananas(ctx, free) }),
      t('Your wallet is short by {n}.', { n: bananas(ctx, cost - free) })]);
  return checks;
}

const checkList = (ctx: Ctx, checks: readonly Check[]): Safe => html`<ul class="checks-list">${checks.map(([ok, text]) => html`<li class="${ok ? 'ok' : 'no'}"><span aria-hidden="true">${ok ? '✓' : '✕'}</span> ${text}<span class="sr-only"> (${ok ? ctx.t('met') : ctx.t('not met')})</span></li>`)}</ul>`;

/** Under the fields: what posting costs, what the bot would hold and the wallet after, who hands over the rest, each rule. */
export function summary(ctx: Ctx, d: Draft, free: number | null, checks: readonly Check[]): Safe {
  const { t } = ctx;
  const stake = stakeOf(d);
  const cost = costOf(d);
  const anyText = d.prizes.some(p => p.kind === 'text');
  return html`
      <dl class="kv post-cost">
        <div><dt>${t('Posting fee')}</dt><dd>${bananas(ctx, LIMITS.fee)}</dd></div>
        ${stake > 0 ? html`<div><dt>${t('Held for the prizes')}</dt><dd>${bananas(ctx, stake)}</dd></div>` : ''}
        ${free === null ? '' : cost > free ? html`<div><dt>${t('Short by')}</dt><dd>${bananas(ctx, cost - free)}</dd></div>`
          : html`<div><dt>${t('Left after')}</dt><dd>${bananas(ctx, free - cost)}</dd></div>`}
      </dl>
      <p class="small muted">${stake > 0
        ? t('The bot takes both when it accepts the challenge. It pays each winner from what it holds and gives back whatever nobody won when it ends. The fee doesn’t come back, even if you cancel.')
        : t('The bot takes the fee when it accepts the challenge. It doesn’t come back, even if you cancel.')}</p>
      ${anyText ? html`<p class="small muted">${t('Prizes that aren’t bananas are yours to hand over: the site shows who won, under your name.')}</p>` : ''}
      ${checkList(ctx, checks)}`;
}

/** What the pasted text came to: how many maps, what was left out and why, then each map by name. */
export function mapsOut(ctx: Ctx, pasted: Pasted, boards: ReadonlyMap<number, Board>): Value {
  const { t, tn } = ctx;
  const { maps, bad, wrongMode } = pasted;
  if (!maps.length && !bad.length && !wrongMode.length) return '';
  const unplayed = maps.filter(([id]) => boards.has(id) && !boards.get(id)!.m).length;
  return html`
    <p class="small ${maps.length > LIMITS.maps ? 'challenge-warn' : 'muted'}">${tn(maps.length, '{n} map', '{n} maps')}${maps.length > LIMITS.maps ? html`: ${t('{max} at most.', { max: LIMITS.maps })}` : ''}${
      unplayed ? html` · ${tn(unplayed, '{n} that nobody here has played yet (it still counts)', '{n} that nobody here has played yet (they still count)')}` : ''}</p>
    ${wrongMode.length ? html`<p class="small challenge-warn">${tn(wrongMode.length, '{n} link is a taiko or mania difficulty, which can’t be played in osu!catch: left out.', '{n} links are taiko or mania difficulties, which can’t be played in osu!catch: left out.')}</p>` : ''}
    ${bad.length ? html`<p class="small challenge-warn">${tn(bad.length, '{n} link names no map: {list}', '{n} links name no map: {list}', { list: bad.slice(0, 3).join(', ') })}</p>` : ''}
    ${maps.length ? html`<div class="rows challenge-maps">${maps.map(([id]) => {
      const board = boards.get(id);
      return html`<div class="row">
        <div>${board?.m ? mapLink(ctx, id, board.m) : html`<a href="${osuMap(id)}" target="_blank" rel="noopener">${t('Map #{id}', { id })}</a>`}</div>
        <div class="row-meta">${!board ? html`<span class="faint">${t('Loading…')}</span>`
          : board.m ? html`<span>${board.s.length ? tn(board.s.length, '{n} player', '{n} players') : t('nobody yet')}</span>`
            : html`<span class="faint">${t('nobody here has played it')}</span>`}</div>
      </div>`;
    })}</div>` : ''}`;
}

/** Who is closest to the target right now, for the line under it. */
export function previewLine(ctx: Ctx, d: Draft, rows: readonly Standing[] | null, players: Players): Value {
  const { t, fmt } = ctx;
  if (!d.maps.length || rows === null) return '';
  if (d.fresh) return t('Everyone starts from zero when it opens.');
  const others = rows.filter(r => r.id !== ctx.me);
  const top = [...others].sort((a, b) => b.points - a.points)[0];
  if (!top || !top.points) return t('Nobody has points on these maps yet.');
  const ahead = others.find(r => r.at !== null);
  if (ahead) {
    return html`<span class="challenge-warn">${t('{player} already has {points} points, so they’d win before anyone plays. Raise the target above {points}, or count only new plays.', {
      player: playerName(players, ahead.id), points: fmt.num(Math.max(ahead.points, top.points)),
    })}</span>`;
  }
  return t('Closest right now: {player}, with {points} points.', { player: playerName(players, top.id), points: fmt.num(top.points) });
}

/** A chip of the form; its group's chips get pressed as the choice changes. */
const chip = (attr: string, value: string | number, label: string, on: boolean): Safe =>
  html`<button class="chip ${on ? 'active' : ''}" type="button" data-${raw(attr)}="${value}" aria-pressed="${on ? 'true' : 'false'}">${label}</button>`;

/** The prizes' rows, first place first; drawn again when one is added, removed or changes kind. */
export function prizeFields(ctx: Ctx, prizes: readonly PrizeDraft[]): Safe {
  const { t } = ctx;
  return html`${prizes.map((p, i) => html`<div class="prize-row" data-prize="${i}">
      <span class="field-label" id="ch-prize-${i}">${placeText(ctx, i + 1)}</span>
      <select class="select" data-prize-kind aria-label="${t('Kind of prize for {place}', { place: placeText(ctx, i + 1) })}">
        <option value="text" ${p.kind === 'text' ? raw('selected') : ''}>${t('Something I’ll hand over')}</option>
        <option value="bananas" ${p.kind === 'bananas' ? raw('selected') : ''}>${t('Bananas')}</option>
      </select>
      ${p.kind === 'bananas'
        ? html`<input class="input" data-prize-value type="number" inputmode="numeric" min="${LIMITS.minPrize}" step="50" value="${p.value}" aria-labelledby="ch-prize-${i}" placeholder="${LIMITS.minPrize}">`
        : html`<input class="input" data-prize-value maxlength="${LIMITS.prizeText}" value="${p.value}" aria-labelledby="ch-prize-${i}" list="ch-prize-ideas" autocomplete="off" placeholder="${i === 0 ? t('1 year of osu! supporter') : t('1 month of osu! supporter')}">`}
      ${i > 0 ? html`<button class="btn btn-small" type="button" data-prize-remove aria-label="${t('Remove the prize for {place}', { place: placeText(ctx, i + 1) })}">${t('Remove')}</button>` : html`<span></span>`}
    </div>`)}
    ${prizes.length < LIMITS.places ? html`<div><button class="btn btn-small" type="button" data-prize-add>${t('Add a prize for {place}', { place: placeText(ctx, prizes.length + 1) })}</button></div>` : ''}`;
}

/** The form's fields, as a new form has them. */
function fields(ctx: Ctx): Safe {
  const { t } = ctx;
  const points = defaultPoints();
  return html`<form class="challenge-form" id="challenge-form" novalidate>
    <section class="challenge-part">
      <div class="field"><label for="ch-title">${t('Title')}</label>
        <input class="input" id="ch-title" maxlength="${LIMITS.title}" autocomplete="off" placeholder="${t('Grade race to 50 points')}"></div>
      <div class="field"><label for="ch-note">${t('Note (optional)')}</label>
        <textarea class="input" id="ch-note" rows="2" maxlength="${LIMITS.note}" placeholder="${t('Anything players should know.')}"></textarea></div>
    </section>

    <section class="challenge-part">
      <h2>${t('Maps')}</h2>
      <div class="field"><label for="ch-maps">${t('osu! links or beatmap ids, one per line (up to {max})', { max: LIMITS.maps })}</label>
        <textarea class="input" id="ch-maps" rows="6" spellcheck="false" placeholder="https://osu.ppy.sh/beatmapsets/1148570#fruits/2397952"></textarea></div>
      <p class="small muted">${t('A whole Discord post works too: the links are picked out of it.')}</p>
      <div id="ch-maps-out" aria-live="polite"></div>
    </section>

    <section class="challenge-part">
      <h2>${t('Points')}</h2>
      <div class="field"><span class="field-label" id="ch-points-label">${t('Points for your grade on each map')}</span>
        <div class="grade-fields" role="group" aria-labelledby="ch-points-label">${[...GRADE_KEYS].reverse().map((g: GradeKey) => html`<label class="grade-field">${gradeOf(g)}
          <input class="input" type="number" inputmode="numeric" min="0" max="${LIMITS.gradePoints}" step="1" value="${points[g]}" data-grade="${g}" aria-label="${t('Points for {grade}', { grade: g })}"></label>`)}</div></div>
      <div class="field"><label for="ch-target">${t('Target: the points that win')}</label>
        <div class="challenge-target"><input class="input" id="ch-target" type="number" inputmode="numeric" min="1" step="1" aria-describedby="ch-target-hint">
          <span class="small muted" id="ch-target-hint"></span></div></div>
      <div class="field"><span class="field-label" id="ch-fresh-label">${t('Plays that count')}</span>
        <div class="chips" role="group" aria-labelledby="ch-fresh-label">${chip('fresh', 0, t('Any play, old ones too'), true)}${chip('fresh', 1, t('Only plays from when it opens'), false)}</div></div>
      <p class="small muted" id="ch-fresh-note" hidden>${t('The site keeps each player’s best play on a map. With this on, someone who has played a map before has to beat their own play for it to count.')}</p>
      <p class="small" id="ch-preview" aria-live="polite"></p>
    </section>

    <section class="challenge-part">
      <h2>${t('Time and prizes')}</h2>
      <div class="field"><span class="field-label" id="ch-days-label">${t('Runs for')}</span>
        <div class="chips" role="group" aria-labelledby="ch-days-label">${LIMITS.days.map((d: number) => chip('days', d, t('{n} days', { n: d }), d === LIMITS.defaultDays))}</div></div>
      <div class="field"><span class="field-label">${t('Prizes, for the first to reach the target')}</span>
        <div class="prize-rows" id="ch-prizes">${prizeFields(ctx, [{ kind: 'text', value: '' }])}</div></div>
      <datalist id="ch-prize-ideas">
        <option value="${t('1 month of osu! supporter')}"></option>
        <option value="${t('3 months of osu! supporter')}"></option>
        <option value="${t('1 year of osu! supporter')}"></option>
      </datalist>
    </section>

    <section class="challenge-part">
      <div id="ch-sum"></div>
      <div class="btn-row">
        <button class="btn btn-primary" type="submit" disabled>${t('Create challenge')}</button>
        <span class="small muted" id="ch-why" aria-live="polite"></span>
      </div>
    </section>
  </form>`;
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t } = ctx;
  const head = pageHead({
    title: t('Create a challenge'),
    intro: t('Pick the maps, say what each grade is worth and how many points win, and put up a prize. The first players to reach the target win, in the order they get there. Posting one costs {fee}.', { fee: bananas(ctx, LIMITS.fee) }),
    extra: html`<p class="page-links"><a href="/challenges/community">${t('Community challenges')}</a></p>`,
  });
  if (data.trouble) {
    return html`${head}${empty(data.trouble === 'off' ? t('Community challenges aren’t set up on this copy of the site.')
      : t('The challenges couldn’t be loaded just now. Try again in a minute.'))}`;
  }
  if (ctx.me === null) {
    return html`${head}<div class="empty"><p>${t('Sign in with osu! to make a challenge: it goes up under your name.')}</p>${signInButton(ctx, data.signInHere)}</div>`;
  }
  if (rowOf(data.players, ctx.me) < 0) {
    return html`${head}${empty(t('Only PT players on the site can make a challenge: your osu! account isn’t in its list of Portuguese players.'))}`;
  }
  // Posting costs bananas, which only the bot can take: a copy where it doesn't take challenges can't make one.
  if (!data.bananas) {
    return html`${head}${empty(t('Challenges can’t be made here yet: the bot doesn’t take them on this copy of the site.'))}`;
  }
  return html`${head}${fields(ctx)}`;
}
