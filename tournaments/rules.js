// A tournament's rules, the pure part: what a tournament can be (sizes, brackets, places), the bracket's rounds and how
// they group into the tournament's rounds, the form's limits and its check before sending, the prize split, and the
// Lisbon clock a round's days are kept in. The browser's form runs these as you type, and the endpoints run them again
// on what arrives (tournaments/api.js). No DOM, no fetches, no clock of its own.
//
// A bracket round has a key: w1, w2, … for the winners' bracket (the only one in single elimination; the last is its
// final), l1, l2, … for the losers' bracket, gf for the grand final. Two matches ride with another round and have no
// round of their own: the match for third place (key 3rd, with the final) and the grand final's second match (key
// gf2, with gf, made only if the losers' side wins the first).

export const SIZES = [1, 2, 3];
export const BRACKETS = ['se', 'de'];
export const PLACES = [4, 8, 16, 32];
export const SEEDINGS = ['pp', 'rating', 'random', 'manual'];
export const TEAM_MODES = ['captains', 'draw'];
export const BEST_OF = [3, 5, 7, 9, 11];
export const BANS = [0, 1, 2];
export const SPLITS = [1, 3, 4];
export const SHOWS = ['approval', 'before', 'start'];
export const ROLLED_MODS = ['NM', 'HD', 'HR', 'DT'];
export const CONVERTS = ['some', 'none', 'only'];

export const LIMITS = {
  name: [3, 60], note: 400, extra: 80, teamName: [3, 24], roundName: 40,
  fee: 5000, // an entry fee at most, each player
  prize: 1000000, // the organiser's own prize money at most
  postingFee: 2000, // what the bot keeps for posting one, as a challenge's
  minTeams: 4, // fewer complete teams when sign-ups close, and it's called off
  signupMin: 15 * 60, // sign-ups close at least this long after it's sent (seconds)
  signupDays: 2, // closing sooner than this is allowed, with a warning: players may not see it in time
  signupMaxDays: 60, // and close at most this far ahead
  roundMaxDays: 21, // a round's window at most
  hourAhead: 3600, // a proposed time is at least this far ahead
  forfeitAfter: 15 * 60, // a team short of its side this long after the time forfeits
  lobbyOpens: 10 * 60, // the bot opens the lobby this long before
  slotGap: 45 * 60, // matches closer together than this count as at once
  slotMax: 2, // tournament matches at once at most: the bot runs four lobbies, duels included
  rerolls: 3,
};

// ---- Lisbon days ----------------------------------------------------------------------------------------------------

const lisbonParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const partsOf = t => Object.fromEntries(lisbonParts.formatToParts(new Date(t * 1000)).map(p => [p.type, p.value]));

export const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
/** The Lisbon day (yyyy-MM-dd) of a time in unix seconds. */
export const dayOf = t => { const p = partsOf(t); return `${p.year}-${p.month}-${p.day}`; };
/** A Lisbon day and time of day as unix seconds. Lisbon is UTC or UTC+1; the hour that the clocks skip lands after it. */
export function lisbonTime(day, hour = 0, minute = 0) {
  const naive = Date.parse(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`) / 1000;
  for (const offset of [0, 3600]) {
    const p = partsOf(naive - offset);
    if (`${p.year}-${p.month}-${p.day}` === day && Number(p.hour) === hour && Number(p.minute) === minute) return naive - offset;
  }
  return naive - 3600;
}
/** A day some days after another. */
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** A round's window: from its first day's start to its last day's end, Lisbon time, as [from, to] in unix seconds. */
export const windowOf = round => [lisbonTime(round.first, 0, 0), lisbonTime(round.last, 23, 59) + 59];
/** The time a match gets before its captains agree one: the last evening of its round, 21:00 Lisbon. */
export const defaultTime = round => lisbonTime(round.last, 21, 0);

// ---- The bracket's rounds -------------------------------------------------------------------------------------------

/** How many rounds the winners' bracket has: 2 for 4 places, 5 for 32. */
export const depthOf = places => Math.round(Math.log2(places));

/**
 * A bracket's rounds in the order they can be played: each one only needs results from the ones before it. Any way of
 * cutting this list into runs is a valid set of tournament rounds.
 */
export function bracketRounds(bracket, places) {
  const k = depthOf(places);
  if (bracket === 'se') return Array.from({ length: k }, (_, i) => `w${i + 1}`);
  const out = ['w1', 'l1'];
  for (let i = 2; i <= k; i++) {
    out.push(`w${i}`, `l${2 * i - 2}`);
    if (i < k) out.push(`l${2 * i - 1}`);
  }
  out.push('gf');
  return out;
}

/** How many matches a bracket round has. */
export function matchesIn(key, bracket, places) {
  const k = depthOf(places);
  if (key === 'gf' || key === 'gf2' || key === '3rd') return 1;
  const n = Number(key.slice(1));
  if (key[0] === 'w') return places / 2 ** n;
  // Losers' rounds come in pairs of the same size: l1 and l2 have places / 4 matches, l3 and l4 half that.
  return key[0] === 'l' && n >= 1 && n <= 2 * (k - 1) ? places / 2 ** (Math.ceil(n / 2) + 1) : 0;
}

/** Every match a full bracket has, the ones that ride along included (the grand final's second match counts once). */
export function matchTotal(bracket, places, third = false) {
  return bracketRounds(bracket, places).reduce((sum, key) => sum + matchesIn(key, bracket, places), 0) + (bracket === 'se' && third ? 1 : 0);
}

/**
 * A bracket round's name in English, for the bot's lobby and Discord lines (the pages have their own, translated:
 * web/src/ui/tournaments.ts).
 */
export function roundLabel(key, bracket, places) {
  const k = depthOf(places);
  if (key === 'gf') return 'Grand final';
  if (key === 'gf2') return 'Grand final, second match';
  if (key === '3rd') return 'Match for third place';
  const n = Number(key.slice(1));
  if (key[0] === 'l') return n === 2 * (k - 1) ? 'Losers’ final' : `Losers’ round ${n}`;
  const left = places / 2 ** (n - 1); // teams still in at this round
  const side = bracket === 'de' ? 'Winners’ ' : '';
  if (left === 2) return bracket === 'de' ? 'Winners’ final' : 'Final';
  if (left === 4) return `${side}semifinals`.replace(/^s/, 'S');
  if (left === 8 && bracket === 'se') return 'Quarterfinals';
  return bracket === 'de' ? `Winners’ round ${n}` : `Round of ${left}`;
}

/**
 * The tournament's rounds a bracket starts with, one play window each: [{ covers: [bracket round keys] }]. Single
 * elimination: one per bracket round. Double: the winners' round with the losers' rounds its losers feed, so round 1
 * is w1 and l1, round 2 is w2, l2 and l3, and the last is the winners' final, the losers' final and the grand final.
 */
export function defaultStages(bracket, places) {
  const keys = bracketRounds(bracket, places);
  if (bracket === 'se') return keys.map(key => ({ covers: [key] }));
  const k = depthOf(places);
  const out = [];
  for (let i = 1; i <= k; i++) {
    const covers = keys.filter(key => {
      if (key === 'gf') return i === k;
      const n = Number(key.slice(1));
      if (key[0] === 'w') return n === i;
      return i === 1 ? n === 1 : i === k ? n === 2 * k - 2 : n === 2 * i - 2 || n === 2 * i - 1;
    });
    out.push({ covers });
  }
  return out;
}

/** Whether a set of rounds covers the bracket: every bracket round once, in the order they can be played. */
export function coversBracket(rounds, bracket, places) {
  const flat = rounds.flatMap(r => (Array.isArray(r.covers) ? r.covers : []));
  const keys = bracketRounds(bracket, places);
  return rounds.every(r => Array.isArray(r.covers) && r.covers.length > 0) && flat.length === keys.length && flat.every((key, i) => key === keys[i]);
}

/** The tournament round (its n) a bracket round is played in; the two that ride along go with their host. */
export function roundOf(rounds, key) {
  const host = key === 'gf2' ? 'gf' : key === '3rd' ? rounds.flatMap(r => r.covers).filter(c => c[0] === 'w').at(-1) : key;
  return rounds.find(r => r.covers.includes(host))?.n ?? null;
}

// ---- Prizes ---------------------------------------------------------------------------------------------------------

/** The share of the pool each place gets, in percent. */
export const sharesOf = split => (split === 4 ? [50, 25, 15, 10] : split === 3 ? [60, 30, 10] : [100]);

/**
 * A pool split by place, then equally inside a team: [{ place, team (the team's total), each (per player) }]. What whole
 * numbers leave over goes to first place's players, one banana each from the first until it's gone.
 */
export function prizesFor(pool, split, size) {
  const shares = sharesOf(split);
  const rows = shares.map((share, i) => {
    const each = Math.floor(Math.floor(pool * share / 100) / size);
    return { place: i + 1, each, team: each * size };
  });
  const left = pool - rows.reduce((sum, r) => sum + r.team, 0);
  // The leftover is under `size` per place, so a few bananas: first place's, spread from its first player.
  rows[0].extra = Math.max(0, left);
  rows[0].team += rows[0].extra;
  return rows;
}

/** What each player of a placed team is paid: prizesFor's `each`, with first place's leftover a banana at a time. */
export function payouts(pool, split, size) {
  return prizesFor(pool, split, size).map(row => Array.from({ length: size }, (_, i) => row.each + (row.place === 1 ? Math.floor((row.extra ?? 0) / size) + (i < (row.extra ?? 0) % size ? 1 : 0) : 0)));
}

// ---- The form -------------------------------------------------------------------------------------------------------

const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const lines = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
const whole = (v, min, max) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min; };
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);

/** The rounds a fresh form shows for a bracket: the default grouping, a week each from the day after sign-ups close. */
export function freshRounds(bracket, places, closeDay) {
  return defaultStages(bracket, places).map((stage, i) => ({
    n: i + 1, name: '', covers: stage.covers, first: addDays(closeDay, 1 + i * 7), last: addDays(closeDay, 7 + i * 7), bestOf: i === 0 ? 5 : 7, bans: 1,
  }));
}

/**
 * A draft as the endpoints keep it, from whatever was sent: every field present and of its kind, numbers inside their
 * limits, text trimmed. It doesn't judge (draftChecks does): a draft can be saved unfinished.
 *   { name, note, size, bracket, places, third, seeding, mode, rankLimit, close, fee, prize, split, extra, rounds }
 * `mode` is how teams form: 'captains' (a captain brings a team) or 'draw' (players sign up alone and are dealt).
 * `rankLimit` N lets in only players ranked #N or lower in Portugal; null is everyone.
 * `bananas` false zeroes the fee and the prize money: a copy of the site without them has neither.
 */
export function cleanDraft(body, { bananas = true } = {}) {
  const size = oneOf(Number(body?.size), SIZES, 1);
  const bracket = oneOf(body?.bracket, BRACKETS, 'se');
  const places = oneOf(Number(body?.places), PLACES, 8);
  const rounds = (Array.isArray(body?.rounds) ? body.rounds : []).slice(0, 12).map((r, i) => ({
    n: i + 1, name: line(r?.name, LIMITS.roundName),
    covers: (Array.isArray(r?.covers) ? r.covers : []).filter(c => typeof c === 'string' && /^(?:[wl]\d{1,2}|gf)$/.test(c)).slice(0, 12),
    first: isDay(r?.first) ? r.first : null, last: isDay(r?.last) ? r.last : null,
    bestOf: oneOf(Number(r?.bestOf), BEST_OF, 5), bans: oneOf(Number(r?.bans), BANS, 0),
  }));
  const rank = Math.trunc(Number(body?.rankLimit));
  return {
    name: line(body?.name, LIMITS.name[1]), note: lines(body?.note, LIMITS.note),
    size, bracket, places, third: bracket === 'se' && body?.third === true,
    seeding: oneOf(body?.seeding, SEEDINGS, 'pp'),
    // 1v1 has no teams to form.
    mode: size === 1 ? 'captains' : oneOf(body?.mode, TEAM_MODES, 'captains'),
    rankLimit: Number.isFinite(rank) && rank >= 2 && rank <= 100000 ? rank : null,
    close: Number.isSafeInteger(body?.close) && body.close > 0 ? body.close : null,
    fee: bananas ? whole(body?.fee, 0, LIMITS.fee) : 0, prize: bananas ? whole(body?.prize, 0, LIMITS.prize) : 0,
    split: oneOf(Number(body?.split), SPLITS, 1), extra: line(body?.extra, LIMITS.extra),
    rounds,
  };
}

/**
 * What a draft has to pass before it can be published, as a list the form shows with ✓ and ✕:
 *   name     3 characters or more
 *   close    sign-ups close between LIMITS.signupMin and LIMITS.signupMaxDays from now             { short }
 *            (short: they close sooner than LIMITS.signupDays, which the form warns about but allows)
 *   rounds   the rounds cover the bracket
 *   dates    every round has its days, none longer than LIMITS.roundMaxDays, the first starts after sign-ups close
 *            and each starts no earlier than the one before it                                    { round } (the first that's off)
 *   maps     every round has its maps                                                             { rounds: [n] } (the ones without)
 *   wallet   the wallet covers the posting fee and the prize money (bananas only)                 { cost, have }
 *   one      no other unfinished tournament of yours                                              { other } (its id)
 *
 *   draft    cleanDraft's
 *   ready    the rounds (their n) whose maps are saved and pass for their format
 *   now      unix seconds
 *   bananas  whether this copy of the site moves bananas
 *   wallet   the organiser's bananas, or null when unknown (the check is then left to the bot)
 *   other    another unfinished tournament of the organiser's (its id), or null
 *
 * @param {any} draft
 * @param {{ ready?: number[], now: number, bananas?: boolean, wallet?: number | null, other?: number | null }} about
 */
export function draftChecks(draft, { ready = [], now, bananas = false, wallet = null, other = null }) {
  const out = [{ code: 'name', ok: draft.name.length >= LIMITS.name[0] }];
  const closeOk = draft.close !== null && draft.close >= now + LIMITS.signupMin && draft.close <= now + LIMITS.signupMaxDays * 86400;
  out.push({ code: 'close', ok: closeOk, short: draft.close !== null && draft.close < now + LIMITS.signupDays * 86400 - 3600 });
  const covered = coversBracket(draft.rounds, draft.bracket, draft.places);
  out.push({ code: 'rounds', ok: covered });
  const off = datesOff(draft.rounds, draft.close);
  out.push({ code: 'dates', ok: draft.rounds.length > 0 && off === null, round: off });
  const without = draft.rounds.filter(r => !ready.includes(r.n)).map(r => r.n);
  out.push({ code: 'maps', ok: draft.rounds.length > 0 && !without.length, rounds: without });
  if (bananas) {
    const cost = LIMITS.postingFee + draft.prize;
    out.push({ code: 'wallet', ok: wallet === null || wallet >= cost, cost, have: wallet });
  }
  out.push({ code: 'one', ok: other === null, other });
  return out;
}

/**
 * The first round (its n) whose days don't work, or null: every round has its days, none longer than
 * LIMITS.roundMaxDays, the first one's first day ends after sign-ups `close` (null: not checked), and each starts and
 * ends no earlier than the one before it.
 */
export function datesOff(rounds, close) {
  for (const [i, r] of rounds.entries()) {
    const span = isDay(r.first) && isDay(r.last) ? (Date.parse(r.last) - Date.parse(r.first)) / 86400000 : -1;
    const before = rounds[i - 1];
    if (span < 0 || span >= LIMITS.roundMaxDays) return r.n;
    if (i === 0 && close !== null && lisbonTime(r.first) + 86400 <= close) return r.n; // its first day ends before sign-ups close
    if (before?.first && r.first < before.first) return r.n;
    if (before?.last && r.last < before.last) return r.n;
  }
  return null;
}

export const passes = checks => checks.every(c => c.ok);

/** A team's name as kept: trimmed, one line, or null when it's too short. */
export function teamName(v) {
  const name = line(v, LIMITS.teamName[1]);
  return name.length >= LIMITS.teamName[0] ? name : null;
}

/** Rolled-map settings as kept: { stars: [min, max] or null (fit to the teams), mods, converts, rerolls }. */
export function cleanRolled(v) {
  const min = Number(v?.stars?.[0]), max = Number(v?.stars?.[1]);
  const band = Number.isFinite(min) && Number.isFinite(max) && min >= 1 && max <= 10 && max - min >= 0.3;
  const mods = ROLLED_MODS.filter(m => Array.isArray(v?.mods) && v.mods.includes(m));
  return {
    stars: band ? [Math.round(min * 10) / 10, Math.round(max * 10) / 10] : null,
    mods: mods.length ? mods : [...ROLLED_MODS],
    converts: oneOf(v?.converts, CONVERTS, 'some'),
    rerolls: whole(v?.rerolls ?? 1, 0, LIMITS.rerolls),
  };
}
