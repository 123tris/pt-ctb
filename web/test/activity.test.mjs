// node --test web/test/activity.test.mjs
// Community's feed: how events become moments, and how the feed cuts them into steps, on events made here; then the page
// drawn in Node from an export (skipped without one): the feed, its filters, recent plays and the weekly recap, against
// activity.json and challenges.json.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCore } from '../src/gen/packs.ts';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { S } from '../src/kernel/model.ts';
import { momentsOf } from '../src/ui/events.ts';
import { daysOf } from '../src/ui/feed.ts';
import { moreLabel, render, readState, shownEvents, stepEnd } from '../src/views/activity.ts';
import { PT } from '../../assets/js/core/pt.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.resolve(process.env.PTCATCH_DATA ?? path.join(repo, 'data'));
const skip = !fs.existsSync(path.join(dir, 'packs', 'core.ptcb')) && `no packs in ${dir}`;
const json = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

/** An event at an hour of a December day, where the test runs. */
const event = (k, u, day, hour) => ({ k, u, t: new Date(2026, 11, day, hour).getTime() / 1000 });

test('on Home, a player’s #1s of one day are one moment, where the newest was; anything else is its own', () => {
  const [a, b, c, d, e] = [event('snipe', 1, 10, 22), event('top', 1, 10, 20), event('snipe', 2, 10, 18), event('snipe', 1, 10, 1), event('snipe', 1, 9, 23)];
  assert.deepEqual(momentsOf([a, b, c, d, e]), [[a, d], [b], [c], [e]]);
  assert.deepEqual(momentsOf([]), []);
});

/** A play on a map at a time, as a score record has it. */
const play = (map, time) => Object.assign([], { [S.MAP]: map, [S.TIME]: time });

test('the feed says each play once, and a day’s climb on one leaderboard once', () => {
  const s = play(7, 100);
  const days = daysOf([
    { ...event('top', 1, 10, 22), s, i: 3, c: 'r' }, { ...event('snipe', 1, 10, 22), s, v: 9, c: 'c' }, { ...event('top', 1, 10, 22), s, i: 1, c: 'c' },
    { ...event('pass', 1, 10, 21), v: [4, 5], r: 10, c: 'c', pp: 900 }, { ...event('pass', 1, 10, 9), v: [5, 6], r: 12, c: 'c', pp: 800 }, { ...event('pass', 1, 10, 8), v: [4], r: 40, c: 'u', pp: 1 },
    { ...event('join', 2, 10, 7) }, { ...event('pass', 1, 9, 9), v: [8], r: 13, c: 'c', pp: 700 },
  ]);
  assert.deepEqual(days.map(day => [day.size, day.entries.map(x => x.kind)]), [[7, ['play', 'climb', 'climb', 'line']], [1, ['climb']]]);
  const [one, climb] = days[0].entries;
  assert.deepEqual([one.from, one.best, one.cat, one.size], [9, 1, 'c', 3], 'the #1 it took and the best place it has in a list');
  assert.deepEqual([climb.passed, climb.e.r, climb.size], [[4, 5, 6], 10, 2], 'everyone passed that day, each once, and the rank now');
});

test('the feed puts a player’s #1s of one day in one row, where the newest was', () => {
  const snipe = (u, day, hour, map) => ({ ...event('snipe', u, day, hour), s: play(map, hour), v: 9, c: 'c' });
  const [day, before] = daysOf([snipe(1, 10, 22, 1), snipe(2, 10, 18, 2), snipe(1, 10, 1, 3), snipe(1, 9, 23, 4)]);
  assert.deepEqual(day.entries.map(x => [x.kind, x.e.u, x.size]), [['run', 1, 2], ['play', 2, 1]]);
  assert.deepEqual(before.entries.map(x => x.kind), ['play']);
});

test('the feed comes in steps of about 60 events that never cut a day in two', () => {
  const some = (n, day) => Array.from({ length: n }, (_, i) => ({ ...event('top', i, day, 12), s: play(i, day), i: 1, c: 'c' }));
  const days = daysOf([...some(40, 12), ...some(30, 11), ...some(50, 10)]);
  const first = stepEnd(days, 0), second = stepEnd(days, first);
  assert.deepEqual([first, second, stepEnd(days, second)], [2, 3, 3], 'the 30 of the second day stay together');
  const text = makeText('en', {});
  assert.equal(moreLabel({ ...text, fmt: makeFmt(text, { now: () => 0 }) }, days, first), 'Show 50 more events');
});

test('Activity: the feed a page at a time, each filter, recent plays and the week', { skip }, () => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const data = { core: readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), activity: json('activity.json'), challenges: json('challenges.json') };
  for (const lang of ['en', 'pt']) {
    const text = makeText(lang, lang === 'pt' ? PT : {});
    const now = data.core.info.generatedAt[0];
    const ctx = { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me: null };
    // A row for every entry of the days shown, and the #1s inside a run each their own.
    const rows = page => (String(page).match(/<li class="feed-(row|run|line)"/g) ?? []).length;
    const expected = events => { const days = daysOf(events); return days.slice(0, stepEnd(days, 0)).flatMap(d => d.entries).reduce((n, x) => n + 1 + (x.kind === 'run' ? x.list.length : 0), 0); };
    const all = String(render(ctx, data, readState(ctx, data, {})));
    assert.equal(rows(all), expected(data.activity.events));
    assert.match(all, /<section class="events-day apart">/);
    for (const kind of ['plays', 'challenges', 'boards', 'tips', 'snipe']) {
      const state = readState(ctx, data, { kind });
      const page = String(render(ctx, data, state));
      assert.equal(rows(page), expected(shownEvents(ctx, data, state.kind)), kind);
      if (state.kind) assert.doesNotMatch(page, /events-day apart/, 'one kind is one list');
    }
    const plays = String(render(ctx, data, readState(ctx, data, { view: 'plays' })));
    assert.equal((plays.match(/<div class="play-row named">/g) ?? []).length, data.activity.recent.length);
    if (data.challenges.weekly) assert.match(String(render(ctx, data, readState(ctx, data, { view: 'week' }))), /<h2>/);
  }
});

test('Records: every section the data has, drawn in Node', { skip }, async () => {
  const { render: renderRecords } = await import('../src/views/records.ts');
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const records = json('records.json');
  const economy = fs.existsSync(path.join(dir, 'economy.json')) ? json('economy.json') : null;
  const text = makeText('en', {});
  const now = core.info.generatedAt[0];
  const ctx = { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me: null };
  const page = String(renderRecords(ctx, { core, records, economy }));
  for (const id of ['legendary', 'first10k', 'collectors', 'when', ...(economy ? ['economy'] : [])]) {
    assert.ok(page.includes(`id="${id}"`), id);
  }
  assert.equal((page.match(/<rect class="bar"/g) ?? []).length, 24, 'a bar per hour');
});
