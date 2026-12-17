// The ranking history's days from 17 December 2026 on (/history), which the export adds itself, one a day: Portugal's
// osu!catch top 10 as osu! ranked it. The days before are in the file in the repo (assets/ranking-history/timeline.json,
// tools/import-history.mjs), and the page puts the two together (web/src/ui/ranking-history.ts joinDays). The engine does
// the same in Export/Build.RankingDays.cs.
//
//   ranking-days.json: { days: [[date, status, [[osu! id, pp], … ten, best first]], …], names: { id: [[from date, name], …] } }
//
// A day is a UTC day, and its ranking the last complete one read in it (status c): every place from 1 to 10 held by
// exactly one player, each with no more pp than the one above. While the day lasts, each new reading replaces it.
//
// When it was read: the bot asks osu! about the top 10 every half hour and the rest of the country daily, but stamps a
// player (`profile_updated`) only when something about them changed. So a top 10 player's own stamp can be days old
// with their rank read minutes ago, and it's the newest stamp in the country that says when the bot last read. A bot
// that's off, or that osu! doesn't answer, stamps nobody, and no day is added.
//
// A finished day without a complete reading gets status e: the players in order of the pp history.json has for that
// day, when there are ten. osu! ranks by pp too: over the 54 days to 16 December 2026, that gave 333 of 336 places that
// were read elsewhere, and the other 3 were read at another time of the day. It takes a day somebody's official pp
// changed, which shows the bot was reading: the export can run on old data. Any other day is left out.
//
// The whole record is kept in the exporter's state, which isn't published. The file has 0 for a restricted player, as
// they're in none of the site's files, and they're back in it when the restriction is lifted.

/** The first day the export adds: the one after the last in the repo's file when this started. */
export const RANKING_FROM = '2026-12-17';
const PLACES = 10;
const DATE = /^\d{4}-\d\d-\d\d/;

/** The ranking as last read, best first as [{ id, name, pp }], and the UTC day that was; null when it isn't complete. */
export function readRanking(people, today) {
  // Only profiles that came from osu! itself: a player without a stamp has the pp of an old file or the monthly dump.
  const live = people.filter(p => DATE.test(p.raw?.profile_updated ?? ''));
  let day = '';
  for (const p of live) {
    const stamped = p.raw.profile_updated.slice(0, 10);
    if (stamped > day && stamped <= today) day = stamped;
  }
  if (!day) return null;
  const rows = [];
  for (let place = 1; place <= PLACES; place++) {
    const held = live.filter(p => p.raw.pp_country_rank === place);
    if (held.length !== 1 || !(held[0].raw.pp_raw > 0) || held[0].raw.pp_raw > (rows[place - 2]?.pp ?? Infinity)) return null;
    rows.push({ id: held[0].id, name: held[0].name, pp: held[0].raw.pp_raw });
  }
  return { day, rows };
}

/**
 * The ten with the most official pp on history.json's day `index`, best first; null when fewer had any, or nobody's was
 * another than before.
 */
function rankingByPp(people, history, index) {
  const rows = [];
  let changed = false;
  for (const p of people) {
    if (!DATE.test(p.raw?.profile_updated ?? '')) continue;
    let pp = null;
    for (const point of history.series[p.id] ?? []) {
      if (point[0] > index) break;
      if (point[0] === index && pp > 0 && point[3] > 0 && point[3] !== pp) changed = true;
      pp = point[3];
    }
    if (pp > 0) rows.push({ id: p.id, name: p.name, pp });
  }
  if (!changed || rows.length < PLACES) return null;
  return rows.sort((a, b) => b.pp - a.pp || a.id - b.id).slice(0, PLACES);
}

/**
 * The record after this export, and the file made from it (null while there are no days). `kept` is the record so far,
 * `people` the country's players ({ id, name, raw }) without the restricted ones (`hidden`), `history` this export's
 * history.json and `today` the UTC day it runs on.
 */
export function rankingDays({ kept, people, hidden, history, today }) {
  const days = [...(kept?.days ?? [])];
  const names = { ...(kept?.names ?? {}) };
  const put = (day, status, rows) => {
    const entry = [day, status, rows.map(r => [r.id, Math.round(r.pp)])];
    const at = days.findIndex(d => d[0] >= day);
    if (at < 0) days.push(entry);
    else days.splice(at, days[at][0] === day ? 1 : 0, entry);
    for (const { id, name } of rows) {
      const had = names[id] ?? [];
      const last = had[had.length - 1];
      if (!last || (last[1] !== name && last[0] < day)) names[id] = [...had, [day, name]];
      else if (last[1] !== name && last[0] === day) names[id] = [...had.slice(0, -1), [day, name]];
    }
  };

  const read = readRanking(people, today);
  if (read && read.day >= RANKING_FROM) put(read.day, 'c', read.rows);
  history.days.forEach((day, index) => {
    if (day < RANKING_FROM || day >= today || days.some(d => d[0] === day)) return;
    const rows = rankingByPp(people, history, index);
    if (rows) put(day, 'e', rows);
  });

  return {
    record: { days, names },
    file: days.length ? {
      days: days.map(([day, status, rows]) => [day, status, rows.map(([id, pp]) => [hidden.has(id) ? 0 : id, pp])]),
      names: Object.fromEntries(Object.entries(names).filter(([id]) => !hidden.has(Number(id)))),
    } : null,
  };
}
