// The ranking history's import (tools/import-history.mjs): a good file goes in with its content's hash in its address,
// a bad one is refused with the reasons and changes nothing, and it says what's different from the file before. Then the
// file the site has now.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addressOf, importHistory, withPlays } from './import-history.mjs';
import { problemsIn, report } from './lib/ranking-history.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = 'assets/ranking-history/timeline.json';
const MODULE = 'web/src/gen/ranking-history.ts';

/** Ten players, 1 to 10, with 1,000 pp for the tenth and 1,000 more for each place above. */
const ten = () => Array.from({ length: 10 }, (_, i) => [i + 1, 10000 - i * 1000, 'c', 0, 1]);

/** A small history that's fine as it is: three rankings, with a week without readings before the last. */
const good = () => ({
  generated: '2020-02-01', start: '2020-01-01', last: '2020-01-31', follow: 1, recalc: ['2020-01-15'], approx: [8, 9],
  players: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, { name: `Player ${i + 1}`, names: [['2019-12-31', `Player ${i + 1}`]], former: [] }])),
  frames: [['2020-01-01', '2020-01-01', ten()], ['2020-01-02', '2020-01-20', ten()], ['2020-01-28', '2020-01-31', ten()]],
  notes: ['<b>Where</b> it comes from'],
});

/** A folder to import into, gone once the test is over. */
function folder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'import-history-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');

test('a good file goes in as one line, under an address with its content’s hash', t => {
  const root = folder(t);
  const { problems, lines } = importHistory(JSON.stringify(good(), null, 2), root);
  assert.deepEqual(problems, []);
  assert.deepEqual(lines, ['2020-01-01 to 2020-01-31', '3 rankings, for 77.4% of the days', '77.4% of all positions confirmed', '10 players', 'no plays a month: nobody shows as inactive']);
  const text = read(root, DATA);
  assert.equal(text, JSON.stringify(good()));
  assert.ok(read(root, MODULE).includes(`RANKING_HISTORY = '${addressOf(text)}';`));
  assert.match(addressOf(text), /^\/assets\/ranking-history\/timeline\.json\?v=[0-9a-f]{10}$/);

  // The same data laid out another way is the same file, so nobody downloads it again.
  assert.equal(importHistory(JSON.stringify(good()), root).lines[0], 'The same data as before.');
  assert.equal(read(root, DATA), text);
  const changed = good();
  changed.frames[2][2][0][1] = 10500;
  importHistory(JSON.stringify(changed), root);
  assert.notEqual(addressOf(read(root, DATA)), addressOf(text));
  assert.ok(read(root, MODULE).includes(addressOf(read(root, DATA))));
});

test('a file with anything wrong is refused, with the reason, and the one before stays', t => {
  const root = folder(t);
  importHistory(JSON.stringify(good()), root);
  const before = [read(root, DATA), read(root, MODULE)];
  const row = (place, values) => d => { Object.assign(d.frames[1][2][place - 1], values); };
  const bad = [
    [d => { d.last = '31 January 2020'; }, /^last isn’t a date/],
    [d => { d.recalc = ['2020-02-30']; }, /^recalc isn’t a list of dates/],
    [d => { delete d.approx; }, /^approx isn’t/],
    [d => { d.notes = 'text'; }, /^notes isn’t/],
    [d => { d.follow = 99; }, /^follow \(99\)/],
    [d => { delete d.players; }, /^players is missing/],
    [d => { d.players[3].name = ''; }, /^player 3: no name/],
    [d => { d.players[3].names = [['2020-01-02', 'B'], ['2020-01-01', 'A']]; }, /^player 3: past names out of order/],
    [d => { d.frames = []; }, /^there are no frames/],
    [d => { d.start = '2019-12-31'; }, /^frame 1 .*nothing for the days before it, from 2019-12-31/],
    [d => { d.frames[1][0] = '2020-01-01'; }, /^frame 2 .*before the frame above it ends/],
    [d => { d.frames[2][1] = '2020-02-01'; }, /^frame 3 .*outside 2020-01-01 to 2020-01-31/],
    [d => { d.frames[1][2].pop(); }, /^frame 2 .*9 rows, not 10/],
    [row(4, { 0: 3 }), /#4: player 3 is in this ranking twice/],
    [row(4, { 0: 44 }), /#4: player 44 isn’t in players/],
    [row(4, { 0: 0 }), /#4: status c without a player/],
    [row(4, { 1: '7000' }), /#4: its pp isn’t a number/],
    [row(4, { 1: 8500 }), /#4: 8500 pp, more than the place above/],
    [row(4, { 1: [7500, 7000], 2: 'e' }), /#4: a pp range upside down/],
    [row(4, { 1: [null, null], 2: 'e' }), /#4: a pp range isn’t \[low, high\]/],
    [row(4, { 1: [6500, 7500] }), /#4: confirmed, with only a pp range/],
    [row(4, { 2: 'x' }), /#4: unknown status "x"/],
    [row(4, { 2: 'h', 3: '2019-12-01' }), /#4: confirmed by a reading from 2019-12-01/],
    [row(4, { 2: 'e', 3: 'May 2019' }), /#4: the reading’s date isn’t one/],
  ];
  for (const [spoil, reason] of bad) {
    const data = good();
    spoil(data);
    const { problems, lines } = importHistory(JSON.stringify(data), root);
    assert.ok(problems.some(p => reason.test(p)), `${reason} in: ${problems.join(' | ') || 'no problems'}`);
    assert.deepEqual(lines, []);
  }
  assert.match(importHistory('{"frames": [', root).problems[0], /^It isn’t JSON/);
  assert.match(importHistory('[]', root).problems[0], /^It isn’t a JSON object/);
  assert.deepEqual([read(root, DATA), read(root, MODULE)], before);
});

test('what a row may be: unknown places, ranges with an open end, and readings up to two weeks old', () => {
  const data = good();
  data.frames[0][0] = '2019-12-30'; // the first ranking may have begun before the history does
  const rows = data.frames[1][2];
  rows[7] = [8, [null, 4000], 'e', '2020-01-01', 1];
  rows[8] = [0, [1500, null], 'u', null, -1];
  data.frames[2][2][5] = [6, 5000, 'h', '2020-01-17', 1];
  assert.deepEqual(problemsIn(data), []);
  data.frames[2][2][5] = [6, 5000, 'h', '2020-01-16', 1];
  assert.equal(problemsIn(data).length, 1, 'fifteen days before the ranking’s last');
});

test('it says which players are new or gone, and what on the page needs another look', () => {
  const before = good(), after = good();
  after.last = '2020-02-05';
  after.players[11] = { name: 'Newcomer', names: [] };
  after.frames.push(['2020-02-01', '2020-02-05', ten().map((row, i) => (i === 9 ? [11, 900, 'e', 0, 7] : row))]);
  delete before.players[10];
  before.players[12] = { name: 'Gone', names: [] };
  after.notes = ['Other words'];
  after.approx = [8, 9, 7];
  const lines = report(before, after, [8, 9, 10]);
  assert.equal(lines[0], '2020-01-01 to 2020-02-05 (was 2020-01-01 to 2020-01-31)');
  assert.match(lines[1], /^4 rankings \(was 3\)/);
  assert.ok(lines.includes('new: Player 10 (10), Newcomer (11)'), lines.join('\n'));
  assert.ok(lines.includes('gone: Gone (12)'));
  assert.ok(lines.some(l => l.startsWith('The notes changed.')));
  assert.ok(lines.some(l => /no words for the approximate source 7:/.test(l)));
  assert.equal(report(good(), good(), [8, 9]).length, 5, 'nothing to say about the same file');
});

test('from the command line: what’s wrong, and an exit code that says so', t => {
  const run = (...args) => spawnSync(process.execPath, [path.join(repo, 'tools/import-history.mjs'), ...args], { encoding: 'utf8' });
  assert.equal(run().status, 1);
  assert.match(run('nothing-here.json').stderr, /There’s no file nothing-here\.json/);
  const file = path.join(folder(t), 'timeline.json');
  const data = good();
  data.frames = data.frames.map(([a, b, rows]) => [a, b, rows.map(r => [r[0], -1, 'c', 0, 1])]);
  fs.writeFileSync(file, JSON.stringify(data));
  const before = read(repo, MODULE);
  const { status, stderr } = run(file);
  assert.equal(status, 1);
  assert.match(stderr, /so nothing was changed/);
  assert.match(stderr, /and 10 more/, 'twenty of the thirty are listed');
  assert.equal(read(repo, MODULE), before);
});

test('plays a month go in with the file, as of its last day: its own players and months only; bad ones are refused', t => {
  const root = folder(t);
  const plays = { 1: { '2019-12': 5, '2020-01': 40, '2020-02': 9 }, 2: { '2020-01': 300 }, 99: { '2020-01': 7 } };
  const { problems, lines } = importHistory(JSON.stringify(good()), root, JSON.stringify(plays));
  assert.deepEqual(problems, []);
  const saved = JSON.parse(read(root, DATA));
  assert.deepEqual([saved.plays, saved.playsTo], [{ 1: { '2020-01': 40 }, 2: { '2020-01': 300 } }, '2020-01-31']);
  assert.ok(lines.includes('plays a month for 2 of them, to 2020-01-31'));
  assert.ok(report(saved, good(), [8, 9]).includes('no plays a month (the file before had them): nobody shows as inactive'));

  assert.deepEqual(importHistory(JSON.stringify(good()), root, '{').problems.map(p => p.slice(0, 31)), ['The plays a month aren’t JSON: ']);
  for (const [bad, why] of [
    [{ ...withPlays(good(), plays), playsTo: undefined }, /playsTo isn’t a date/],
    [{ ...withPlays(good(), plays), plays: { 1: { '2020-13': 4 } } }, /"2020-13" isn’t a month up to playsTo/],
    [{ ...withPlays(good(), plays), plays: { 1: { '2020-02': 4 } } }, /"2020-02" isn’t a month up to playsTo/],
    [{ ...withPlays(good(), plays), plays: { 1: { '2020-01': 2.5 } } }, /2\.5 isn’t a number of plays/],
    [{ ...withPlays(good(), plays), plays: { 99: {} } }, /player 99 isn’t in players/],
    [{ ...withPlays(good(), plays), plays: [] }, /plays isn’t an object/],
  ]) assert.match(problemsIn(bad).join('\n'), why);
});

test('from the command line, the monthly_plays.json beside the file goes in with it', t => {
  const dir = folder(t), root = folder(t);
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(good()));
  const run = (...args) => spawnSync(process.execPath, [path.join(repo, 'tools/import-history.mjs'), ...args], { encoding: 'utf8' });
  assert.match(run(path.join(dir, 'timeline.json'), path.join(dir, 'nope.json')).stderr, /There’s no file .*nope\.json/);
  // The script writes into the repo it's in, so only what it reads is checked here, through importHistory's lines.
  fs.writeFileSync(path.join(dir, 'monthly_plays.json'), JSON.stringify({ 1: { '2020-01': 3 } }));
  const { lines } = importHistory(read(dir, 'timeline.json'), root, read(dir, 'monthly_plays.json'));
  assert.ok(lines.includes('plays a month for 1 of them, to 2020-01-31'));
});

test('the file the site has is fit for it, and its address is its content’s', () => {
  const text = read(repo, DATA);
  assert.deepEqual(problemsIn(JSON.parse(text)), []);
  assert.ok(read(repo, MODULE).includes(addressOf(text)), 'run tools/import-history.mjs: the file and its address don’t match');
});
