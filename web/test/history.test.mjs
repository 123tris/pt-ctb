// node --test web/test/history.test.mjs
// Community's ranking history (/history) drawn in Node, from a small history of its own: the ranking a day shows, the
// names people had then, how each position is known, the changes, who was #1, time in the top 10, playing, and the
// chart's lines. Then every ranking in the site's own file, in both languages.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import {
  activityOn, changeFrom, dateOf, dayOf, inactiveSpans, joinDays, leaders, linesOf, nameOn, playFrom, rankingOn, stays, timeline,
} from '../src/ui/ranking-history.ts';
import { dayMark, plotOf, rankingChart } from '../src/ui/ranking-chart.ts';
import {
  chartLabel, chartSentence, chartTip, dayText, dayTile, inactiveWhy, legend, playerStats, queryOf, rankingRows, readState, render,
} from '../src/views/history.ts';
import { PT } from '../../assets/js/core/pt.js';
import { problemsIn } from '../../tools/lib/ranking-history.mjs';
import { firstData } from '../src/routes.ts';

const NOW = Date.UTC(2020, 4, 1) / 1000;
function contextIn(lang, me = null) {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => NOW }), now: () => NOW, data: 'https://data.example/', me };
}
const en = contextIn('en'), pt = contextIn('pt');
/** Markup as what it says: without its tags, and with one space where there's any. */
const said = markup => String(markup).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ---- A small history ----

/** Ten rows: the ones given, then others (ids from 21) with less pp than the last of them. */
const ten = (...first) => [...first, ...Array.from({ length: 10 - first.length }, (_, i) => [21 + i, 1000 - i * 10, 'c', 0, 1])];

const history = {
  generated: '2020-05-01', start: '2020-01-01', last: '2020-04-30', follow: 1, recalc: ['2020-04-02'], approx: [8, 9, 10, 11, 12, 14, 42],
  players: {
    1: { name: 'Ana', names: [['2020-01-11', 'Ana Velha'], ['2020-04-02', 'Ana']] },
    2: { name: 'Bo', names: [] },
    3: { name: '<b>Zé</b>', names: [['2020-01-01', '<b>Zé</b>']] },
    ...Object.fromEntries([21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 33, 34, 35, 36].map(id => [id, { name: `Player ${id}`, names: [] }])),
  },
  frames: [
    ['2020-01-01', '2020-01-05', ten([1, 5000, 'c', 0, 1], [2, 4000, 'c', 0, 1], [3, 3000, 'c', 0, 1])],
    ['2020-01-06', '2020-01-10', ten([1, 5100, 'c', 0, 1], [2, 4100, 'c', 0, 1], [3, 3000, 'h', '2020-01-05', 1])],
    // Bo passes Ana; then ten weeks with nothing read, and a day that was only worked out, with people seen only then.
    ['2020-01-11', '2020-01-20', ten([2, 5200, 'c', 0, 1], [1, 5100, 'h', '2020-01-10', 1], [3, 3000, 'h', '2020-01-10', 1])],
    ['2020-04-01', '2020-04-01', ten([2, 5300, 'e', 0, 8], [1, 5200, 'e', 0, 9], [3, 4000, 'e', 0, 10], [31, 3900, 'e', 0, 42],
      [32, 3800, 'e', '2020-01-20', 1], [33, 3700, 'e', '2020-04-20', 8], [34, [3000, 3600], 'e', '2020-01-20', 1], [35, [null, 2900], 'e', '2020-01-20', 1],
      [36, [2000, null], 'e', '2020-01-20', 1], [0, [null, 1900], 'u', null, -1])],
    // Ana is out of it, then back.
    ['2020-04-02', '2020-04-10', ten([2, 5000, 'c', 0, 1], [3, 3100, 'c', 0, 1])],
    ['2020-04-11', '2020-04-30', ten([1, 6000, 'c', 0, 1], [2, 5000, 'c', 0, 1], [3, 3100, 'c', 0, 1])],
  ],
  notes: [],
};
const tl = timeline(history);
const day = date => dayOf(date);

/** A stand-in for the site's players: Ana, who has a newer name there, and Bo. */
const site = {
  players: {
    rows: 2, id: [1, 2], name: { at: row => ['Ana do Site', 'Bo'][row] }, avatar64: { at: () => '' }, avatar128: { at: () => '' },
    colour: [0, 0], colourUntil: [0, 0],
  },
};
const data = { tl, core: site };
const rowsOn = (ctx, date, from = data) => rankingRows(ctx, from, { day: day(date), player: 1, chart: 'pp' }).map(String);

test('The address has the day, the player and the chart; anything else is the default', () => {
  const start = { day: day('2020-04-30'), player: 1, chart: 'pp' };
  assert.deepEqual(readState(data, {}), start);
  assert.deepEqual(readState(data, { date: '2020-01-12', player: '2', chart: 'position' }), { day: day('2020-01-12'), player: 2, chart: 'position' });
  for (const query of [{ date: 'soon' }, { date: '2020-13-40' }, { player: '99' }, { player: '__proto__' }, { chart: 'x' }]) assert.deepEqual(readState(data, query), start);
  assert.equal(readState(data, { date: '2013-01-01' }).day, day('2020-01-01'));
  assert.equal(readState(data, { date: '2033-01-01' }).day, day('2020-04-30'));
  const { query, defaults } = queryOf(data, start);
  assert.deepEqual(query, defaults);
});

test('A day shows its ranking; one without readings shows the latest before it, and says so', () => {
  assert.deepEqual([rankingOn(tl, day('2020-01-08')).frame, rankingOn(tl, day('2020-01-08')).ago], [1, 0]);
  const gap = rankingOn(tl, day('2020-03-01'));
  assert.deepEqual([gap.frame, dateOf(gap.day), gap.ago], [2, '2020-01-20', 41]);

  assert.deepEqual(dayText(en, data, day('2020-01-08')), { title: 'Ranking on 8 Jan 2020', status: '10 of 10 positions confirmed.' });
  assert.equal(dayText(en, data, day('2020-01-21')).status, 'No reading on this day: the ranking is from 20 Jan 2020, 1 day earlier. 10 of 10 positions confirmed.');
  assert.equal(dayText(en, data, day('2020-04-01')).status, '0 of 10 positions confirmed.');
  const { title, status } = dayText(pt, data, day('2020-03-01'));
  assert.match(title, /^Classificação a 1 mar\. 2020$/);
  assert.match(status, /^Sem leituras neste dia: a classificação é de 20 jan\. 2020, 41 dias antes\. 10 de 10 posições confirmadas\.$/);
});

test('Names are the ones they had then, with today’s beside an older one', () => {
  assert.equal(nameOn(tl, 1, day('2020-01-15')), 'Ana Velha');
  assert.equal(nameOn(tl, 1, day('2020-01-02')), 'Ana Velha', 'before the first page with a name, the first one');
  assert.equal(nameOn(tl, 1, day('2020-04-02')), 'Ana');
  assert.equal(nameOn(tl, 2, day('2020-01-02')), 'Bo', 'no page at all: today’s');

  assert.match(rowsOn(en, '2020-01-15')[1], /Ana Velha<\/span><\/a><span class="rh-now">now Ana do Site<\/span>/);
  assert.match(rowsOn(pt, '2020-01-15')[1], /agora Ana do Site/);
  assert.match(rowsOn(en, '2020-04-20', { tl, core: null })[0], /Ana<\/span><\/span><\/div>/, 'the same name then and now is said once');
});

test('A position that isn’t confirmed says how it’s known, or that it isn’t; a confirmed one says nothing', () => {
  const how = row => row.match(/<td class="col-opt rh-how">(.*?)<\/td>/)[1];
  const pp = row => said(row.match(/<td class="num">(.*?)<\/td>/)[1]);
  const rows = rowsOn(en, '2020-04-01');
  assert.deepEqual(rows.map(how), [
    'Estimated from world rank', 'Estimated from score dates', 'Estimated between two readings',
    'Estimated', // a source the page has no words for yet
    'Estimated, pp from 20 Jan 2020', 'Estimated, pp from 20 Apr 2020', 'Estimated, read 20 Jan 2020', 'Estimated, read 20 Jan 2020', 'Estimated, read 20 Jan 2020',
    'Not in any source',
  ]);
  assert.deepEqual(rows.map(pp), [
    '≈ about 5,300 pp', '≈ about 5,200 pp', '≈ about 4,000 pp', '≈ about 3,900 pp', '3,800 pp', '≈ about 3,700 pp',
    '3,000–3,600 pp', 'under 2,900 pp', 'over 2,000 pp', 'under 1,900 pp',
  ]);
  assert.ok(rows.every(row => row.includes('rh-est')));
  assert.deepEqual(rows.map(row => /^<tr class="[^"]*rh-range/.test(row)), rows.map((_, i) => i > 5), 'a range takes both lines of its row on phones');
  assert.match(rows[9], /Unknown player/);

  const read = rowsOn(en, '2020-01-12');
  assert.deepEqual(read.slice(0, 3).map(how), ['', '', '']);
  assert.ok(!read.some(row => row.includes('rh-est')));
  assert.deepEqual(rowsOn(pt, '2020-04-01').map(how).slice(6), ['Estimada, lida a 20 jan. 2020', 'Estimada, lida a 20 jan. 2020', 'Estimada, lida a 20 jan. 2020', 'Em nenhuma fonte']);
  // On phones the same is under the name (the column folds away), after who that is now.
  assert.match(read[1], /<div class="cell-sub">now Ana do Site<\/div>/);
  assert.match(rows[0], /<div class="cell-sub">(?:now [^<]* · )?Estimated from world rank<\/div>/);
});

test('An approximate pp has its ≈ wherever it shows, on a confirmed position too', () => {
  // Ana's place is from their own profile, Bo's from a list without pp. Then Ana's is kept, with the pp of the plays since.
  const read = { tl: timeline({ ...history, last: '2020-01-12', frames: [
    ['2020-01-01', '2020-01-01', ten([1, 5000, 'c', 0, 14], [2, 4000, 'c', 0, 8], [3, 3000, 'c', 0, 1])],
    ['2020-01-05', '2020-01-12', ten([1, 5100, 'h', '2020-01-01', 11], [2, 3900, 'e', 0, 14], [3, 3000, 'c', 0, 1])],
  ] }), core: null };
  const rows = date => rowsOn(en, date, read).map(said);
  const first = rows('2020-01-01'), then = rows('2020-01-08');
  assert.match(first[0], /≈ about 5,000 pp$/);
  assert.match(first[1], /≈ about 4,000 pp$/);
  assert.match(first[2], / 3,000 pp$/);
  assert.doesNotMatch(first[2], /≈/, 'a pp that was read has none');
  assert.match(then[0], /≈ about 5,100 pp$/);
  assert.match(then[1], /≈ about 3,900 pp Estimated from their own profile$/);

  assert.deepEqual(leaders(read.tl), [{ day: day('2020-01-01'), id: 1, pp: 5000, about: true, estimated: false }]);
  assert.deepEqual(leaders(tl).map(l => l.about), [false, false, false]);
  const page = said(render(en, read, readState(read, {})));
  assert.match(page, /Highest pp ≈ about 5,000 on 1 Jan 2020/);
  assert.match(page, /Since Player pp then 1 Jan 2020 Ana ≈ about 5,000 Days/);
  assert.match(page, /At #1 Highest pp Ana 12 9 confirmed 12 9 confirmed ≈ about 5,000 Bo 12 1 confirmed 0 ≈ about 4,000 .*Zé.* 12 9 confirmed 0 3,000/);
});

test('Only the site’s own players link to their profile, and names are escaped', () => {
  const rows = rowsOn(en, '2020-01-12');
  assert.match(rows[0], /<a class="player" href="\/player\/2">/);
  assert.match(rows[2], /<span class="player"><img [^>]*src="https:\/\/a\.ppy\.sh\/3"/);
  assert.ok(rows[2].includes('&lt;b&gt;Zé&lt;/b&gt;') && !rows[2].includes('<b>Zé'));
  assert.ok(!rowsOn(en, '2020-01-12', { tl, core: null }).some(row => row.includes('/player/')), 'without the packs, nobody has a link');
  const page = String(render(en, data, readState(data, {})));
  assert.ok(!page.includes('/player/3"') && !page.includes('<b>Zé'));
});

test('The picked player is marked in the ranking, and so are you', () => {
  const rows = rankingRows(contextIn('en', 2), data, { day: day('2020-01-12'), player: 1, chart: 'pp' }).map(String);
  assert.match(rows[0], /^<tr class="me">/);
  assert.match(rows[1], /^<tr class="target">/);
});

test('Previous and next change go to the first day of another order, past the days it only had other pp', () => {
  assert.equal(dateOf(changeFrom(tl, day('2020-01-02'), 1)), '2020-01-11');
  assert.equal(dateOf(changeFrom(tl, day('2020-03-01'), 1)), '2020-04-01');
  assert.equal(dateOf(changeFrom(tl, day('2020-01-15'), -1)), '2020-01-01');
  assert.equal(dateOf(changeFrom(tl, day('2020-04-01'), -1)), '2020-01-11');
  assert.equal(dateOf(changeFrom(tl, day('2020-04-20'), 1)), '2020-04-30', 'after the last, the last day');
  assert.equal(dateOf(changeFrom(tl, day('2020-01-08'), -1)), '2020-01-01', 'before the first, the first day');
});

test('Who was #1 and the time in the top 10 count estimates too; the best position and highest pp are only as read', () => {
  assert.deepEqual(leaders(tl).map(l => [dateOf(l.day), l.id, l.pp]), [['2020-01-01', 1, 5000], ['2020-01-11', 2, 5200], ['2020-04-11', 1, 6000]]);
  const ana = stays(tl).get(1), bo = stays(tl).get(2);
  // From 11 January the ranking shows until the day before 1 April's, 81 days; 10 of them were read.
  assert.deepEqual([ana.days, ana.daysFirst], [5 + 5 + 81 + 1 + 20, 5 + 5 + 20], 'the days without a reading and the estimated one count');
  assert.deepEqual([ana.confirmed, ana.confirmedFirst], [5 + 5 + 10 + 20, 5 + 5 + 20], 'but aren’t confirmed');
  const first = [...stays(tl).values()].reduce((n, stay) => n + stay.daysFirst, 0);
  assert.equal(first, tl.last - tl.first + 1, 'somebody was #1 on every day');
  assert.deepEqual([ana.best, dateOf(ana.bestOn), ana.top, dateOf(ana.topOn)], [1, '2020-01-01', 6000, '2020-04-11']);
  assert.deepEqual([bo.top, dateOf(bo.topOn)], [5200, '2020-01-11'], 'not the 5,300 that was worked out');
  assert.deepEqual(stays(tl).get(36), { days: 1, daysFirst: 0, confirmed: 0, confirmedFirst: 0, best: 0, bestOn: 0, top: 0, topOn: 0, topAbout: false }, 'never read in it');
  assert.equal(stays(tl).get(0), undefined, 'nobody knows who it was');

  const page = said(render(en, data, readState(data, {})));
  assert.match(page, /Since Player pp then 11 Apr 2020 Ana do Site 6,000 11 Jan 2020 Bo 5,200 1 Jan 2020 Ana do Site 5,000/);
  assert.match(page, /Player Days At #1 Highest pp Bo 121 49 confirmed 91 19 confirmed 5,200/);
  assert.match(page, /Player 36 1 0 confirmed 0 —/);
});

test('A turn at #1 that starts with an estimate is marked on its date and its pp', () => {
  const guessed = { tl: timeline({ ...history, last: '2020-02-10', frames: [
    ['2020-01-01', '2020-01-01', ten([1, 5000, 'c', 0, 1], [2, 4000, 'c', 0, 1])],
    ['2020-01-10', '2020-01-10', ten([2, 5100, 'e', 0, 11], [1, 5000, 'e', 0, 11])],
    ['2020-01-20', '2020-01-20', ten([2, 5150, 'c', 0, 1], [1, 5000, 'c', 0, 1])],
    ['2020-02-01', '2020-02-01', ten([1, [5100, 5300], 'e', 0, 12], [2, 5150, 'e', 0, 11])],
    ['2020-02-05', '2020-02-05', ten([0, [5300, null], 'u', null, -1], [1, 5200, 'e', 0, 11])],
    // An estimate whose pp is another day's, from a source that isn't one of the approximate ones.
    ['2020-02-10', '2020-02-10', ten([2, 5400, 'e', '2020-01-20', 7], [1, 5200, 'e', 0, 11])],
  ] }), core: null };
  assert.deepEqual(leaders(guessed.tl).map(l => [dateOf(l.day), l.id, l.pp, l.about, l.estimated]), [
    ['2020-01-01', 1, 5000, false, false], ['2020-01-10', 2, 5100, true, true], ['2020-02-01', 1, [5100, 5300], false, true], ['2020-02-10', 2, 5400, true, true],
  ]);
  const page = ctx => String(render(ctx, guessed, readState(guessed, {})));
  assert.match(said(page(en)), /pp then ≈ Estimated 10 Feb 2020 Bo ≈ about 5,400 ≈ Estimated 1 Feb 2020 Ana 5,100–5,300 ≈ Estimated 10 Jan 2020 Bo ≈ about 5,100 1 Jan 2020 Ana 5,000 Days/);
  assert.match(page(en), /<span aria-hidden="true">≈ <\/span><span class="sr-only">Estimated <\/span><a href="\/history\?date=2020-01-10" data-day=/);
  assert.match(said(page(pt)), /≈ Estimada 10 jan\. 2020 Bo/);
  assert.match(said(page(pt)), /Bo 36 2 confirmados 23 1 confirmado 5150/);
});

test('The picked player’s tile: their place on the day, or that they’re not in it', () => {
  const tile = (date, player = 1, ctx = en) => said(dayTile(ctx, data, { day: day(date), player, chart: 'pp' }));
  assert.equal(tile('2020-01-12'), 'On this day #2 5,100 pp');
  assert.equal(tile('2020-04-01'), 'On this day #2 ≈ about 5,200 pp , estimated');
  assert.equal(tile('2020-04-05'), 'On this day — not in the top 10');
  assert.equal(tile('2020-04-05', 1, pt), 'Neste dia — fora do top 10');
  assert.match(said(playerStats(en, data, { day: day('2020-01-12'), player: 36, chart: 'pp' })), /Best position — Highest pp — Days in the top 10 1$/);
  assert.match(said(playerStats(en, data, { day: day('2020-01-12'), player: 2, chart: 'pp' })), /Days in the top 10 121 91 at #1$/, 'as in the table');
});

test('Playing moves by days, hurries over a long time without readings, and ends on the last day', () => {
  assert.equal(playFrom(tl, day('2020-01-02'), 0.1) - day('2020-01-02'), 7.5);
  assert.equal(playFrom(tl, day('2020-01-12'), 0.05) - day('2020-01-12'), 45, 'twelve times faster while the next ranking is weeks away');
  assert.equal(dateOf(playFrom(tl, day('2020-01-21'), 5)), '2020-04-01', 'but never past it');
  assert.equal(playFrom(tl, day('2020-04-29'), 5), day('2020-04-30'));
});

const shape = line => line.stretches.map(s => [s.estimated ? 'dashed' : 'solid', ...s.points.map(([d, v]) => `${dateOf(d).slice(5)} ${v}`)]);

test('A line is solid where it was read and dashed where it’s estimated, and breaks over gaps and absences', () => {
  const ana = linesOf(tl, 'pp').get(1);
  assert.deepEqual(shape(ana), [
    ['solid', '01-01 5000', '01-05 5000', '01-06 5100', '01-10 5100', '01-11 5100', '01-20 5100'],
    ['solid', '04-11 6000', '04-30 6000'],
  ]);
  // The one estimated day stands alone, too short for a line: a hollow dot. So does April's end, under 20 days.
  assert.deepEqual(ana.dots.map(d => [dateOf(d.day), d.value, d.estimated]), [['2020-01-20', 5100, false], ['2020-04-01', 5200, true], ['2020-04-30', 6000, false]]);

  const bo = linesOf(tl, 'position').get(2);
  assert.deepEqual(shape(bo)[0], ['solid', '01-01 2', '01-05 2', '01-06 2', '01-10 2', '01-11 2', '01-11 1', '01-20 1'], 'a place holds until the day it changes');
  // A range, or another day's pp, isn't a point of the pp line, but it is a place.
  assert.equal(linesOf(tl, 'pp').get(34), undefined);
  assert.equal(linesOf(tl, 'pp').get(32), undefined);
  assert.deepEqual(linesOf(tl, 'position').get(34).dots, [{ day: day('2020-04-01'), value: 7, estimated: true }]);
});

test('Where only a range is known, the line runs through its middle, with a band around the picked player’s', () => {
  const ranged = timeline({ ...history, last: '2020-03-01', frames: [
    ['2020-01-01', '2020-01-01', ten([1, 4000, 'c', 0, 1], [2, 3000, 'c', 0, 1])],
    ['2020-01-15', '2020-01-15', ten([1, [4000, 5000], 'e', 0, 12], [2, [2000, null], 'e', 0, 12])],
    ['2020-02-01', '2020-02-01', ten([1, [4200, 5400], 'e', 0, 11], [2, 3100, 'e', 0, 11])],
    ['2020-02-15', '2020-03-01', ten([1, 5000, 'c', 0, 1], [2, 3200, 'c', 0, 1])],
  ] });
  const ana = linesOf(ranged, 'pp').get(1), bo = linesOf(ranged, 'pp').get(2);
  assert.deepEqual(shape(ana), [['dashed', '01-01 4000', '01-15 4500', '02-01 4800', '02-15 5000'], ['solid', '02-15 5000', '03-01 5000']]);
  assert.deepEqual(ana.bands.map(b => b.map(([d, low, high]) => `${dateOf(d).slice(5)} ${low}-${high}`)), [['01-01 4000-4000', '01-15 4000-5000', '02-01 4200-5400', '02-15 5000-5000']]);
  assert.deepEqual([bo.bands, shape(bo)[0]], [[], ['dashed', '01-01 3000', '02-01 3100', '02-15 3200']], 'an open range has no middle');
  assert.deepEqual(linesOf(ranged, 'position').get(1).bands, []);

  const band = player => String(rankingChart(en, ranged, linesOf(ranged, 'pp'), plotOf(ranged, 'pp', 800), player, '')).match(/class="rh-band" d="([^"]*)"/)[1];
  assert.match(band(1), /^M[\d. L]+Z$/);
  assert.equal(band(2), '');
  const [first, , third] = rankingRows(en, { tl: ranged, core: null }, { day: day('2020-01-20'), player: 1, chart: 'pp' }).map(said);
  assert.match(first, /4,000–5,000 pp Rough estimate$/);
  assert.match(third, / 1,000 pp$/, 'confirmed: nothing after the pp');
  assert.match(said(rankingRows(en, { tl: ranged, core: null }, { day: day('2020-02-01'), player: 1, chart: 'pp' })[1]), /≈ about 3,100 pp Estimated from dated plays$/);
});

test('The chart: everyone’s lines at the width it’s shown in, the picked player’s on top, and steps that are steps', () => {
  for (const width of [343, 1148]) {
    const plot = plotOf(tl, 'position', width);
    const svg = String(rankingChart(en, tl, linesOf(tl, 'position'), plot, 2, chartLabel(en, data, { day: 0, player: 2, chart: 'position' })));
    assert.match(svg, new RegExp(`viewBox="0 0 ${width} `));
    assert.match(svg, /role="img" tabindex="0" aria-label="Bo’s position while in the top 10/);
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
    const picked = svg.slice(svg.indexOf('class="rh-picked"')).match(/<path class="line" d="([^"]*)"/)[1];
    let [x, y] = [0, 0];
    for (const [, command, a, b] of picked.matchAll(/([ML])([\d.]+) ([\d.]+)/g)) {
      if (command === 'L') assert.ok(Math.abs(a - x) < 0.6 || Math.abs(b - y) < 0.6, `a slope in ${picked}`);
      [x, y] = [Number(a), Number(b)];
    }
    assert.equal(plot.dayAt(plot.x(day('2020-02-10'))), day('2020-02-10'));
    assert.deepEqual([plot.dayAt(-50), plot.dayAt(5000)], [tl.first, tl.last]);
    assert.ok(plot.y(1) < plot.y(10), '#1 is on top');
  }
  const plot = plotOf(tl, 'pp', 800);
  assert.ok(plot.y(6000) < plot.y(5000) && plot.y(0) > plot.y(5000));
  assert.match(dayMark(plot, day('2020-01-12'), 5100, 'x'), /<line class="x" .*<circle class="rh-here"/);
  assert.ok(!dayMark(plot, day('2020-01-12'), null, 'x').includes('circle'));
  // The days osu! recalculated pp are only on the pp chart, and in its key.
  const recalc = kind => [String(rankingChart(en, tl, linesOf(tl, kind), plotOf(tl, kind, 800), 1, '')).includes('rh-recalc'), said(legend(en, data, { day: 0, player: 1, chart: kind })).includes('recalculated')];
  assert.deepEqual([recalc('pp'), recalc('position')], [[true, true], [false, false]]);
});

test('The chart’s bubble has the day’s ten, and the live region the picked player’s', () => {
  const tip = said(chartTip(en, data, day('2020-04-01'), 1));
  assert.match(tip, /^1 Apr 2020 1\. Bo ≈ 5,300 2\. Ana Velha ≈ 5,200 3\. /);
  assert.match(tip, /7\. Player 34 3,000–3,600 .*10\. Unknown player under 1,900 0 of 10 positions confirmed\.$/);
  assert.match(said(chartTip(en, data, day('2020-03-01'), 1)), /Ranking of 20 Jan 2020, 41 days earlier/);
  assert.equal(chartSentence(en, data, day('2020-04-01'), 1), '1 Apr 2020: Ana Velha #2, about 5,200 pp.');
  assert.equal(chartSentence(en, data, day('2020-04-05'), 1), '5 Apr 2020: Ana isn’t in the top 10.');
  assert.equal(chartSentence(pt, data, day('2020-01-12'), 1), '12 jan. 2020: Ana Velha #2, 5100 pp.');
});

test('A month with under 100 plays is inactive, wherever the player shows that day; without counts, nobody is', () => {
  // Ana hardly plays in April, nor at all in February and March; Bo plays enough; player 3 has no counts.
  const plays = { 1: { '2020-01': 150, '2020-04': 1 }, 2: { '2020-01': 300, '2020-04': 120 } };
  const counted = { tl: timeline({ ...history, plays, playsTo: '2020-04-30' }), core: site };
  assert.deepEqual(problemsIn(counted.tl.history), []);
  const on = (id, date) => activityOn(counted.tl, id, day(date));
  assert.deepEqual(on(1, '2020-01-05'), { month: '2020-01', plays: 150, inactive: false, sofar: false });
  assert.deepEqual([on(1, '2020-02-10').inactive, on(1, '2020-04-20').inactive, on(2, '2020-04-20').inactive], [true, true, false]);
  assert.deepEqual([on(3, '2020-04-20'), on(1, '2020-05-01'), activityOn(tl, 1, day('2020-04-20'))], [null, null, null], 'no counts: not known');

  // The chart shades only Ana's inactive days in the top 10, not the weeks without readings, nor while she's out of it.
  const spans = id => inactiveSpans(counted.tl, id).map(([from, to]) => `${dateOf(from)}/${dateOf(to)}`);
  assert.deepEqual([spans(1), spans(2), spans(3)], [['2020-04-01/2020-04-01', '2020-04-11/2020-04-30'], [], []]);
  const idle = player => String(rankingChart(en, counted.tl, linesOf(counted.tl, 'pp'), plotOf(counted.tl, 'pp', 800), player, '')).match(/<g class="rh-idle">(.*?)<\/g>/)[1];
  assert.equal((idle(1).match(/<rect /g) ?? []).length, 2);
  assert.ok(Number(idle(1).match(/width="([\d.]+)"/)[1]) >= 1, 'a single day is still seen');
  assert.deepEqual([idle(2), idle(3)], ['', '']);

  const state = { day: day('2020-04-20'), player: 1, chart: 'pp' };
  const [ana, bo] = rankingRows(en, counted, state).map(String);
  // In the list, greyed out like inactive players elsewhere, with the reason as its title and for screen readers; no tag.
  assert.match(ana, /^<tr class="inactive target" title="1 play in Apr 2020\. Under 100 plays a month is inactive \(osu! counts all modes together\)\.">/);
  assert.match(said(ana), /^1 Ana , inactive: 1 play in Apr 2020\. Under 100 plays/);
  assert.ok(!ana.includes('legend-tag'));
  assert.ok(!bo.includes('inactive'));
  assert.match(said(render(en, counted, state)), /approximate pp\. Greyed out: under 100 plays on osu! that month\./);
  assert.ok(!said(render(en, data, state)).includes('Greyed out'), 'only with counts');
  assert.equal(said(dayTile(en, counted, state)), 'On this day #1 inactive 6,000 pp');
  assert.match(said(chartTip(en, counted, state.day, 1)), /1\. Ana 6,000 inactive 2\. Bo 5,000 3\./);
  assert.equal(chartSentence(en, counted, state.day, 1), '20 Apr 2020: Ana #1, 6,000 pp, inactive (1 play in Apr 2020).');
  assert.match(chartSentence(pt, counted, state.day, 1), /, inativo \(1 jogada em abr\.? 2020\)\.$/);
  assert.match(said(legend(en, counted, state)), /Ana do Site inactive: under 100 plays that month$/);
  assert.ok(!said(legend(en, counted, { ...state, player: 3 })).includes('inactive'));
  assert.match(String(render(pt, counted, state)), />inativo<\/button>/);

  // The month the counts end in needs its share so far: half of April, half of 100.
  const sofar = timeline({ ...history, plays: { 1: { '2020-04': 49 }, 2: { '2020-04': 50 } }, playsTo: '2020-04-15' });
  assert.deepEqual([activityOn(sofar, 1, day('2020-04-12')), activityOn(sofar, 2, day('2020-04-12')).inactive], [{ month: '2020-04', plays: 49, inactive: true, sofar: true }, false]);
  assert.equal(inactiveWhy(en, sofar, 1, day('2020-04-12')), '49 plays in Apr 2020 so far. Under 100 plays a month is inactive (osu! counts all modes together).');

  // A file without counts marks nobody.
  for (const markup of [...rankingRows(en, data, state), dayTile(en, data, state), chartTip(en, data, state.day, 1), legend(en, data, state)]) assert.ok(!String(markup).includes('inactive'));
});

test('The page is a tab of Community, in both languages', () => {
  for (const [ctx, place, tab, heading] of [[en, 'Community', 'Ranking history', 'Ranking on 1 Mar 2020'], [pt, 'Comunidade', 'Histórico', 'Classificação a 1 mar. 2020']]) {
    const page = String(render(ctx, data, readState(data, { date: '2020-03-01' })));
    assert.deepEqual([...page.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map(m => said(m[1])), [place]);
    assert.deepEqual([...page.matchAll(/<a [^>]*aria-current="page"[^>]*>(.*?)<\/a>/g)].map(m => said(m[1])), [tab]);
    assert.ok(page.includes(`<h2 id="rh-title">${heading}</h2>`));
    assert.match(page, /id="rh-slider" min="18262" max="18382" step="1" value="18322"/);
    assert.match(page, /id="rh-date" min="2020-01-01" max="2020-04-30" value="2020-03-01"/);
    assert.equal((page.slice(page.indexOf('rh-table'), page.indexOf('rh-note')).match(/<tr class=/g) ?? []).length, 10);
    assert.match(page, /<a href="\/history\?date=2020-04-11" data-day="18363">/);
  }
});

test('The sources: dated plays and the rough years are only explained with a file that has them', () => {
  const page = approx => said(render(en, { tl: timeline({ ...history, approx }), core: null }, readState(data, {})));
  const both = page([8, 9, 10, 11, 12]), neither = page([8, 9, 10]);
  assert.ok(both.includes('dated plays show how') && both.includes('Before March 2014'));
  assert.ok(!neither.includes('dated plays') && !neither.includes('Before March 2014') && neither.includes('Sources and accuracy'));
});

// ---- The days the export adds ----

/** The site's own days, as ranking-days.json has them: places 1 to 10 by the ids given, 7000 pp and down. */
const siteDay = (date, status, ids) => [date, status, ids.map((id, i) => [id, 7000 - i * 100])];
const SAME = [1, 2, 3, 21, 22, 23, 24, 25, 26, 27];

test('The site’s days follow the file’s last one, and the file wins where both have a day', () => {
  const site = { days: [siteDay('2020-04-29', 'c', SAME), siteDay('2020-04-30', 'c', SAME), siteDay('2020-05-01', 'c', [2, 1, 3, 21, 22, 23, 24, 25, 26, 77]), siteDay('2020-05-02', 'e', SAME)],
    names: { 1: [['2020-04-29', 'Ana'], ['2020-05-01', 'Ana Nova']], 77: [['2020-05-01', 'Rui']] } };
  const joined = joinDays(history, site);
  assert.deepEqual(problemsIn(joined), []);
  assert.deepEqual([joined.last, joined.siteFrom, joined.frames.length], ['2020-05-02', '2020-05-01', history.frames.length + 2]);
  assert.deepEqual(joined.frames.slice(0, history.frames.length), history.frames);
  const both = { tl: timeline(joined), core: null };
  assert.equal(nameOn(both.tl, 1, day('2020-04-30')), 'Ana');
  assert.equal(nameOn(both.tl, 1, day('2020-05-01')), 'Ana Nova');
  assert.equal(both.tl.history.players[77].name, 'Rui');
  const how = date => rankingRows(en, both, { day: day(date), player: 1, chart: 'pp' }).map(row => String(row).match(/rh-how">(.*?)<\/td>/)[1]);
  assert.deepEqual(how('2020-05-01'), Array(10).fill(''));
  assert.deepEqual(how('2020-05-02'), Array(10).fill('Estimated, pp from 2 May 2020'));
  // They count where the file's do: the new #1s, and the days in the top 10, the estimated one too.
  assert.deepEqual(leaders(both.tl).slice(-2), [{ day: day('2020-05-01'), id: 2, pp: 7000, about: false, estimated: false }, { day: day('2020-05-02'), id: 1, pp: 7000, about: true, estimated: true }]);
  assert.equal(stays(both.tl).get(1).days, stays(tl).get(1).days + 2);
  assert.deepEqual([stays(both.tl).get(77).days, stays(both.tl).get(1).confirmed], [1, stays(tl).get(1).confirmed + 1]);

  // A newer file takes over its days; one past all of the site's leaves none.
  const newer = { ...history, last: '2020-05-01', frames: [...history.frames, ['2020-05-01', '2020-05-01', ten([1, 6000, 'c', 0, 1])]] };
  assert.deepEqual(joinDays(newer, site).frames.slice(-2).map(f => f[0]), ['2020-05-01', '2020-05-02']);
  assert.deepEqual(joinDays(newer, site).frames.at(-2), newer.frames.at(-1));
  assert.equal(joinDays({ ...newer, last: '2020-05-02' }, site).siteFrom, undefined);
  for (const none of [null, { days: [], names: {} }]) assert.equal(joinDays(history, none), history);
});

test('Days nobody read hold what was confirmed for two weeks, then show no ranking of their own', () => {
  const joined = timeline(joinDays(history, { days: [siteDay('2020-05-03', 'c', SAME), siteDay('2020-05-30', 'c', SAME)], names: {} }));
  assert.deepEqual(problemsIn(joined.history), []);
  const statusOn = date => { const { rows, ago } = rankingOn(joined, day(date)); return [rows[0][2], rows[0][3], ago]; };
  assert.deepEqual(statusOn('2020-05-01'), ['h', '2020-04-30', 0]);
  assert.deepEqual(statusOn('2020-05-04'), ['h', '2020-05-03', 0]);
  assert.deepEqual(statusOn('2020-05-17'), ['h', '2020-05-03', 0]);
  assert.deepEqual(statusOn('2020-05-18'), ['h', '2020-05-03', 1]);
  assert.match(dayText(en, { tl: joined, core: null }, day('2020-05-20')).status, /^No reading on this day: the ranking is from 17 May 2020, 3 days earlier\./);
});

test('A year just begun has its name inside the chart', () => {
  const joined = timeline(joinDays(history, { days: [siteDay('2021-01-01', 'c', SAME)], names: {} }));
  for (const width of [343, 1148]) {
    const chart = String(rankingChart(en, joined, linesOf(joined, 'pp'), plotOf(joined, 'pp', width), 1, ''));
    assert.ok(Number(chart.match(/<text x="([\d.]+)"[^>]*>2021<\/text>/)[1]) <= width - 16);
  }
});

test('Someone the site doesn’t show keeps their place, without a name', () => {
  const joined = joinDays(history, { days: [siteDay('2020-05-01', 'c', [1, 0, ...SAME.slice(2)])], names: {} });
  assert.deepEqual(problemsIn(joined), []);
  assert.match(String(rankingRows(en, { tl: timeline(joined), core: null }, { day: day('2020-05-01'), player: 1, chart: 'pp' })[1]), /Unknown player/);
});

test('Today’s ranking says it can still change, and the sources say whose days these are', () => {
  const joined = { tl: timeline(joinDays(history, { days: [siteDay('2020-05-01', 'c', SAME)], names: {} })), core: null };
  assert.equal(dayText(en, joined, day('2020-05-01')).status, '10 of 10 positions confirmed. It’s today’s ranking so far, and can change until midnight UTC.');
  assert.equal(dayText(pt, joined, day('2020-05-01')).status, '10 de 10 posições confirmadas. É a classificação de hoje até agora, e pode mudar até à meia-noite UTC.');
  const tomorrow = { ...en, now: () => NOW + 86400 };
  for (const [ctx, from, date] of [[tomorrow, joined, '2020-05-01'], [en, joined, '2020-04-30'], [en, data, '2020-04-30']]) assert.equal(dayText(ctx, from, day(date)).status, '10 of 10 positions confirmed.');

  const page = (ctx, from) => said(render(ctx, from, readState(from, {})));
  assert.match(page(en, joined), /Since 1 May 2020 this site adds each day itself/);
  assert.match(page(pt, joined), /Desde 1 mai\. 2020, é este site que acrescenta cada dia/);
  assert.match(String(render(en, joined, readState(joined, {}))), /id="rh-date" min="2020-01-01" max="2020-05-01" value="2020-05-01"/);
  assert.ok(!page(en, joined).includes('The last day is osu!’s own ranking') && page(en, data).includes('The last day is osu!’s own ranking'));
  assert.deepEqual(firstData('/history').json, ['ranking-days.json']);
});

test('The site’s own file: every ranking draws, in both languages', () => {
  const real = { tl: timeline(JSON.parse(fs.readFileSync(new URL('../../assets/ranking-history/timeline.json', import.meta.url), 'utf8'))), core: null };
  for (const ctx of [en, pt]) {
    for (const from of real.tl.from) {
      const state = { day: from, player: real.tl.history.follow, chart: 'pp' };
      const rows = rankingRows(ctx, real, state).map(String);
      const markup = `${rows.join('')}${dayTile(ctx, real, state)}${chartTip(ctx, real, from, state.player)}`;
      assert.equal(rows.length, 10);
      assert.ok(!/NaN|undefined|null|Invalid/.test(markup), `${dateOf(from)}: ${said(markup)}`);
    }
    const page = String(render(ctx, real, readState(real, {})));
    assert.ok(!/NaN|undefined|Invalid/.test(page));
    for (const kind of ['pp', 'position']) assert.ok(!/NaN|undefined|Infinity/.test(String(rankingChart(ctx, real.tl, linesOf(real.tl, kind), plotOf(real.tl, kind, 343), real.tl.history.follow, ''))));
  }
});
