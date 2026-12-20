import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dayOf } from '../../tournaments/rules.js';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { checksOf, fields, formOf, mapProgress, moveDates, roundsFor, shortNotice } from '../src/views/tournament-new.ts';
import { sampleCore, tournamentData } from './tournament-data.mjs';

const { players, info } = sampleCore();
const now = info.generatedAt[0];
const { creator, draft, opening } = tournamentData(players.id, now);
const text = makeText('en');
const ctx = { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, me: creator };
const data = { players, now, bananas: true, draft, wallet: { b: 5000 }, other: null };

test('moving the deadline shifts a grouped schedule and keeps custom formats until dates are edited', () => {
  const form = formOf({ ...data, draft: null });
  const previous = form.closeDay;
  const [first, second, last] = form.rounds;
  const grouped = { ...first, covers: [...first.covers, ...second.covers], name: 'Opener', last: second.last, bestOf: 9, bans: 2 };
  form.rounds = [{ ...grouped }, { ...last, n: 2 }];
  form.closeDay = addDays(previous, 4);
  moveDates(form, previous);
  assert.deepEqual(form.rounds[0], { ...grouped, first: addDays(first.first, 4), last: addDays(second.last, 4) });
  assert.equal(form.rounds.length, 2);
  form.datesFollow = false;
  form.rounds[1].first = '2027-01-09';
  moveDates(form, previous);
  assert.equal(form.rounds[1].first, '2027-01-09');
});

test('review points to the first missing pool and distinguishes a format change from losing the pool', () => {
  const form = formOf(data);
  assert.equal(mapProgress(ctx, data, form), 'Maps 2/3');
  assert.match(String(fields(ctx, data, form)), /data-jump="tn-maps-2"/);
  form.rounds[0].bestOf = 11;
  assert.equal(mapProgress(ctx, data, form), 'Maps 1/3');
  assert.doesNotMatch(String(fields(ctx, data, form)), /id="tn-drop-maps"/);
  const expanded = { ...form, bracket: 'de', rounds: roundsFor('de', 8, form.closeDay, form.rounds) };
  const changed = String(fields(ctx, data, expanded));
  assert.match(changed, /id="tn-drop-maps" required/);
  assert.match(changed, /saved maps for Quarterfinals, Final/);
});

test('review catches restrictions and amounts that would be silently changed by saving', () => {
  const ready = { ...data, draft: { ...opening, status: 'draft' } };
  const form = formOf(ready);
  const problems = () => checksOf(ctx, ready, form).filter(([ok]) => !ok).map(check => check[3]);
  assert.deepEqual(problems(), []);
  const paid = String(fields(ctx, ready, form));
  assert.match(paid, /Publish tournament/);
  assert.match(paid, /after the bot collects payment/);
  assert.doesNotMatch(paid, /admin|approval/i);
  const free = String(fields(ctx, { ...ready, bananas: false }, form));
  assert.match(free, /Sign-ups open immediately/);
  assert.doesNotMatch(free, /posting fee|collects payment|admin|approval/i);
  Object.assign(form, { limited: true, rankLimit: '', fee: '6000', prize: '20.5' });
  assert.deepEqual(problems(), ['tn-rank', 'tn-fee', 'tn-prize']);
  Object.assign(form, { rankLimit: '20', fee: '80', prize: '200' });
  assert.deepEqual(problems(), []);
});

test('sign-ups may close on short notice, 30 minutes ahead at least, with a warning under the deadline', () => {
  const form = formOf({ ...data, draft: null });
  const at = t => { form.closeDay = dayOf(t); form.closeTime = new Date(t * 1000).toLocaleTimeString('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); };
  const closeOk = () => checksOf(ctx, data, form)[1][0];
  const shown = () => !/id="tn-close-warn" hidden/.test(String(fields(ctx, data, form)));
  at(now + 3 * 3600);
  assert.equal(closeOk(), true);
  assert.equal(shown(), true);
  assert.match(shortNotice(ctx, data, form), /less than 2 days/);
  at(now + 40 * 60);
  assert.equal(closeOk(), true);
  at(now + 20 * 60);
  assert.equal(closeOk(), false);
  at(now + 3 * 86400);
  assert.equal(closeOk(), true);
  assert.equal(shown(), false);
});
