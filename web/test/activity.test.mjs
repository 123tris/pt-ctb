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
import { momentsOf } from '../src/ui/events.ts';
import { moreLabel, render, readState, shownEvents, stepEnd } from '../src/views/activity.ts';
import { PT } from '../../assets/js/core/pt.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.resolve(process.env.PTCATCH_DATA ?? path.join(repo, 'data'));
const skip = !fs.existsSync(path.join(dir, 'packs', 'core.ptcb')) && `no packs in ${dir}`;
const json = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

/** An event at an hour of a December day, where the test runs. */
const event = (k, u, day, hour) => ({ k, u, t: new Date(2026, 11, day, hour).getTime() / 1000 });

test('a player’s #1s of one day are one moment, where the newest was; anything else is its own', () => {
  const [a, b, c, d, e] = [event('snipe', 1, 10, 22), event('top', 1, 10, 20), event('snipe', 2, 10, 18), event('snipe', 1, 10, 1), event('snipe', 1, 9, 23)];
  assert.deepEqual(momentsOf([a, b, c, d, e]), [[a, d], [b], [c], [e]]);
  assert.deepEqual(momentsOf([]), []);
});

test('the feed comes in steps of about 60 events that never cut a moment in two', () => {
  const some = (n, k, u, day) => Array.from({ length: n }, () => event(k, u, day, 12));
  // 40 top plays, then one player's 30 #1s of a day, then 50 more top plays.
  const moments = momentsOf([...some(40, 'top', 1, 12), ...some(30, 'snipe', 2, 11), ...some(50, 'top', 3, 10)]);
  assert.equal(moments.length, 91);
  const events = (from, to) => moments.slice(from, to).flat().length;
  const first = stepEnd(moments, 0), second = stepEnd(moments, first);
  assert.deepEqual([first, events(0, first)], [41, 70], 'the 30 #1s stay together');
  assert.deepEqual([second, events(first, second)], [91, 50]);
  assert.equal(stepEnd(moments, second), 91);
  const text = makeText('en', {});
  assert.equal(moreLabel({ ...text, fmt: makeFmt(text, { now: () => 0 }) }, moments, first), 'Show 50 more events');
});

test('Activity: the feed a page at a time, each filter, recent plays and the week', { skip }, () => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const data = { core: readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), activity: json('activity.json'), challenges: json('challenges.json') };
  for (const lang of ['en', 'pt']) {
    const text = makeText(lang, lang === 'pt' ? PT : {});
    const now = data.core.info.generatedAt[0];
    const ctx = { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me: null };
    const rows = page => (String(page).match(/class="event ev-/g) ?? []).length;
    const firstStep = events => stepEnd(momentsOf(events), 0);
    const all = render(ctx, data, readState(ctx, data, {}));
    assert.equal(rows(all), firstStep(data.activity.events));
    for (const kind of ['plays', 'challenges', 'boards', 'tips', 'snipe']) {
      const state = readState(ctx, data, { kind });
      assert.equal(rows(render(ctx, data, state)), firstStep(shownEvents(ctx, data, state.kind)), kind);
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
