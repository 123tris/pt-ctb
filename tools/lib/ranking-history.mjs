// The ranking history's file (Portugal's osu!catch top 10 day by day, /history): what a file needs to be fit for the
// site, and how a new one differs from the one that's there. tools/import-history.mjs runs both. The page reads the
// file with web/src/ui/ranking-history.ts, which relies on what's checked here.
//
//   { generated, start, last,            dates (YYYY-MM-DD): when it was made, the first and the last day it covers
//     follow,                            the osu! id picked out by default
//     recalc: [date, …],                 days osu! recalculated everyone's pp
//     approx: [source, …],               the sources whose pp is approximate (shown with ≈)
//     players: { id: { name, names: [[from date, name], …] } },
//     frames: [[first day, last day, rows], …],   in date order, ten rows each, best first
//     notes: [html, …],                  where the numbers come from; the page says it in its own words
//     plays: { id: { "YYYY-MM": n } },   optional: plays a month by player, from their osu! profile, up to
//     playsTo }                          this date (tools/import-history.mjs adds both from monthly_plays.json)
//
// A row is [osu! id or 0 for unknown, pp or [low, high], status, date of the reading or 0, source]: c confirmed that
// day, h confirmed up to 14 days before, e estimated; an unknown place is u (or e) with the id 0.

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A date as days since 1970, or NaN for anything that isn't a real date. */
export const dayNumber = date => {
  if (typeof date !== 'string' || !DATE.test(date)) return NaN;
  const ms = Date.parse(`${date}T00:00:00Z`);
  // 2026-02-30 parses as 2 March in some engines: the date has to come back as it went in.
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date ? NaN : ms / 864e5;
};

const isDate = date => !Number.isNaN(dayNumber(date));
const isName = name => typeof name === 'string' && name.trim() !== '' && name.length <= 40;
const isList = Array.isArray;
/** A pp value: a whole number or not, but one a player could have. */
const isPp = n => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 1e5;

const STATUSES = new Set(['c', 'h', 'e', 'u']);
/** How long a confirmed reading holds (status h), in days. */
const HOLDS = 14;

/** Everything that keeps a file off the site, in words; none for a good one. */
export function problemsIn(data) {
  const out = [];
  const say = text => out.push(text);
  if (!data || typeof data !== 'object' || isList(data)) return ['It isn’t a JSON object.'];

  for (const key of ['generated', 'start', 'last']) if (!isDate(data[key])) say(`${key} isn’t a date (YYYY-MM-DD): ${JSON.stringify(data[key])}`);
  if (dayNumber(data.start) > dayNumber(data.last)) say(`start (${data.start}) is after last (${data.last})`);
  if (!isList(data.recalc) || !data.recalc.every(isDate)) say('recalc isn’t a list of dates');
  if (!isList(data.approx) || !data.approx.every(Number.isInteger)) say('approx isn’t a list of source numbers');
  if (!isList(data.notes) || !data.notes.every(n => typeof n === 'string')) say('notes isn’t a list of texts');

  const players = data.players;
  if (!players || typeof players !== 'object' || isList(players)) return [...out, 'players is missing'];
  for (const [id, player] of Object.entries(players)) {
    if (!/^[1-9]\d*$/.test(id)) say(`player ${JSON.stringify(id)}: not an osu! id`);
    if (!isName(player?.name)) say(`player ${id}: no name`);
    if (!isList(player?.names)) { say(`player ${id}: names isn’t a list`); continue; }
    let before = -Infinity;
    for (const entry of player.names) {
      const from = isList(entry) ? dayNumber(entry[0]) : NaN;
      if (Number.isNaN(from) || !isName(entry[1])) say(`player ${id}: a past name isn’t [date, name]: ${JSON.stringify(entry)}`);
      else if (from <= before) say(`player ${id}: past names out of order at ${entry[0]}`);
      before = from;
    }
  }
  if (!Object.hasOwn(players, String(data.follow))) say(`follow (${data.follow}) isn’t one of the players`);
  checkPlays(data, say);

  if (!isList(data.frames) || !data.frames.length) return [...out, 'there are no frames'];
  let end = -Infinity;
  for (const [i, frame] of data.frames.entries()) {
    const [first, last, rows] = isList(frame) ? frame : [];
    const at = `frame ${i + 1} (${first})`;
    const from = dayNumber(first), to = dayNumber(last);
    if (Number.isNaN(from) || Number.isNaN(to)) { say(`${at}: its days aren’t dates`); continue; }
    if (i === 0 && from > dayNumber(data.start)) say(`${at}: nothing for the days before it, from ${data.start}`);
    if (to < from) say(`${at}: it ends (${last}) before it starts`);
    if (from <= end) say(`${at}: it starts before the frame above it ends`);
    end = Math.max(end, to);
    if (to < dayNumber(data.start) || to > dayNumber(data.last)) say(`${at}: outside ${data.start} to ${data.last}`);
    if (!isList(rows) || rows.length !== 10) { say(`${at}: ${isList(rows) ? rows.length : 'no'} rows, not 10`); continue; }
    checkRows(rows, { at, from, to, players, say });
  }
  return out;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The plays a month, when the file has them: everyone's a player of its own, with whole numbers up to playsTo. */
function checkPlays({ plays, playsTo, players }, say) {
  if (plays === undefined && playsTo === undefined) return;
  if (!isDate(playsTo)) say(`playsTo isn’t a date (YYYY-MM-DD): ${JSON.stringify(playsTo)}`);
  if (!plays || typeof plays !== 'object' || isList(plays)) return say('plays isn’t an object of players');
  for (const [id, months] of Object.entries(plays)) {
    if (!Object.hasOwn(players, id)) say(`plays: player ${id} isn’t in players`);
    if (!months || typeof months !== 'object' || isList(months)) { say(`plays: player ${id}’s months aren’t an object`); continue; }
    for (const [month, n] of Object.entries(months)) {
      if (!MONTH.test(month) || (isDate(playsTo) && month > playsTo.slice(0, 7))) say(`plays: player ${id}: ${JSON.stringify(month)} isn’t a month up to playsTo`);
      if (!Number.isInteger(n) || n <= 0) say(`plays: player ${id}, ${month}: ${JSON.stringify(n)} isn’t a number of plays`);
    }
  }
}

/** One ranking's ten rows: each row on its own, nobody twice, and nobody with more pp than the place above. */
function checkRows(rows, { at, from, to, players, say }) {
  const seen = new Set();
  let above = Infinity;
  for (const [i, row] of rows.entries()) {
    const here = `${at}, #${i + 1}`;
    if (!isList(row) || row.length !== 5) { say(`${here}: not [player, pp, status, date, source]`); continue; }
    const [id, pp, status, read, source] = row;
    if (id !== 0) {
      if (!Object.hasOwn(players, String(id))) say(`${here}: player ${id} isn’t in players`);
      if (seen.has(id)) say(`${here}: player ${id} is in this ranking twice`);
      seen.add(id);
    }
    if (!STATUSES.has(status)) say(`${here}: unknown status ${JSON.stringify(status)}`);
    if (id === 0 ? status === 'c' || status === 'h' : status === 'u') say(`${here}: status ${status} ${id === 0 ? 'without' : 'with'} a player`);
    if (!Number.isInteger(source)) say(`${here}: its source isn’t a number`);

    const range = isList(pp);
    if (range) {
      const [low, high] = pp;
      if (pp.length !== 2 || ![low, high].every(n => n === null || isPp(n)) || (low === null && high === null)) say(`${here}: a pp range isn’t [low, high]: ${JSON.stringify(pp)}`);
      else if (low !== null && high !== null && low > high) say(`${here}: a pp range upside down: ${low} to ${high}`);
      if (status === 'c' || status === 'h') say(`${here}: confirmed, with only a pp range`);
      if (low !== null && low > above) say(`${here}: at least ${low} pp, more than the place above (${above})`);
    } else if (!isPp(pp)) {
      say(`${here}: its pp isn’t a number: ${JSON.stringify(pp)}`);
    } else {
      if (pp > above) say(`${here}: ${pp} pp, more than the place above (${above})`);
      above = pp;
    }

    if (read !== 0 && read !== null && !isDate(read)) say(`${here}: the reading’s date isn’t one: ${JSON.stringify(read)}`);
    const readOn = dayNumber(read);
    if (status === 'h' && !(readOn <= from && readOn >= to - HOLDS)) say(`${here}: confirmed by a reading from ${read}, which isn’t in the ${HOLDS} days before`);
    if (status === 'c' && read) say(`${here}: confirmed that day, with another day’s reading (${read})`);
  }
}

const percent = (n, total) => `${((n / total) * 100).toFixed(1)}%`;

/** A file in figures: its days, players and rankings, and how many of the positions are confirmed. */
export function figures(data) {
  let days = 0, confirmed = 0;
  for (const [first, last, rows] of data.frames) {
    const length = dayNumber(last) - dayNumber(first) + 1;
    days += length;
    confirmed += length * rows.filter(r => r[0] && (r[2] === 'c' || r[2] === 'h')).length;
  }
  return {
    from: data.start,
    to: data.last,
    players: Object.keys(data.players).length,
    frames: data.frames.length,
    // Of every position on every day from the first to the last, days without a reading included.
    days: percent(days, dayNumber(data.last) - dayNumber(data.start) + 1),
    confirmed: percent(confirmed, 10 * (dayNumber(data.last) - dayNumber(data.start) + 1)),
  };
}

/**
 * What to say about a new file, a line each: its figures beside the old file's (`before`, or null for the first one),
 * the players it adds and drops, and what on the page needs a look. `named` is the approximate sources the page has
 * words for (web/src/ui/ranking-history.ts).
 */
export function report(before, after, named) {
  const now = figures(after), then = before && figures(before);
  const was = key => (then && then[key] !== now[key] ? ` (was ${then[key].toLocaleString('en-GB')})` : '');
  const lines = [
    `${now.from} to ${now.to}${then && (then.from !== now.from || then.to !== now.to) ? ` (was ${then.from} to ${then.to})` : ''}`,
    `${now.frames.toLocaleString('en-GB')} rankings${was('frames')}, for ${now.days} of the days${was('days')}`,
    `${now.confirmed} of all positions confirmed${was('confirmed')}`,
    `${now.players} players${was('players')}`,
    after.plays
      ? `plays a month for ${Object.keys(after.plays).length} of them, to ${after.playsTo}`
      : `no plays a month${before?.plays ? ' (the file before had them)' : ''}: nobody shows as inactive`,
  ];
  const names = (ids, from) => ids.map(id => `${from.players[id].name} (${id})`).join(', ');
  if (before) {
    const added = Object.keys(after.players).filter(id => !Object.hasOwn(before.players, id));
    const gone = Object.keys(before.players).filter(id => !Object.hasOwn(after.players, id));
    if (added.length) lines.push(`new: ${names(added, after)}`);
    if (gone.length) lines.push(`gone: ${names(gone, before)}`);
    if (JSON.stringify(before.notes) !== JSON.stringify(after.notes)) {
      lines.push('The notes changed. The page explains the sources in its own words, in English and Portuguese: check that they still hold (sources() in web/src/views/history.ts).');
    }
  }
  const unnamed = after.approx.filter(source => !named.includes(source));
  if (unnamed.length) {
    lines.push(`The page has no words for the approximate source ${unnamed.join(' and ')}: it says “Estimated”, with ≈. Add them in howKnown() (web/src/views/history.ts).`);
  }
  return lines;
}
