// node --test tools/lib/tones.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeMapsSearch } from '../../assets/js/core/maps-search.js';
import { toneOf, packTones, setsForTones, updateTones, MAX_COVERS } from './tones.mjs';

/** A picture of `width`×`height` that's `paint(x, y)` ([r, g, b]) at each pixel. */
function picture(width, height, paint) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...paint(x, y), 255], (y * width + x) * 4);
  return { data, width, height };
}
const tone = (...args) => { const p = picture(...args); return toneOf(p.data, p.width, p.height); };
const hue = n => Math.floor((n - 1) / 3) * 15 + 7;
const strength = n => (n - 1) % 3;

test('a picture’s tone is the hue most of its colour has, and how strong it is; a grey one has none', () => {
  // The same pixels and numbers as TonesTests in the engine.
  assert.deepEqual([tone(150, 104, () => [220, 40, 40]), tone(64, 64, () => [40, 90, 220]), tone(10, 10, () => [150, 130, 125])], [6, 54, 0]);
  assert.deepEqual([hue(6), strength(6)], [22, 2]);
  assert.equal(tone(150, 104, () => [128, 128, 128]), 0);
  assert.equal(tone(64, 64, () => [0, 0, 0]), 0);
  // Mostly grey with a third of it blue: blue. Black and white around it count for nothing.
  assert.equal(tone(90, 60, x => (x < 30 ? [40, 90, 220] : x < 60 ? [255, 255, 255] : [0, 0, 0])), 54);
});

test('a file of tones: the ids as steps, a character each', () => {
  assert.deepEqual(packTones({ 9: 72, 4: 0, 20: 1 }), { ids: [4, 5, 11], tones: '0x1' });
});

test('covers are asked for once each, the ones people see first, a few an export; a failure waits for the next', async () => {
  const asked = [];
  const pixels = async input => picture(4, 4, () => (String(input) === 'red' ? [220, 40, 40] : [90, 90, 90]));
  const fetchImpl = async url => {
    const id = Number(url.match(/beatmaps\/(\d+)/)[1]);
    asked.push(id);
    if (id === 3) return new Response('', { status: 404 });
    if (id === 4) return new Response('', { status: 500 });
    return new Response(id === 1 ? 'red' : 'grey');
  };
  const sets = [2, 1, 3, 4];
  const first = await updateTones({ avatars: [[7, 'a', 'red']], sets, pixels, fetchImpl });
  assert.deepEqual([first.players, first.sets], [{ 7: 6 }, { 1: 6, 2: 0, 3: 0 }]);
  assert.deepEqual(first.stats, { avatars: 1, covers: 3, failed: 1, left: 1 });

  asked.length = 0;
  const again = await updateTones({ avatars: [[7, 'a', 'grey']], sets, state: first.state, pixels, fetchImpl });
  assert.deepEqual(asked, [4], 'only the one that failed');
  assert.equal(again.players[7], 6, 'the same thumbnail isn’t read again');
  assert.equal((await updateTones({ avatars: [[7, 'b', 'grey']], sets: [], state: first.state, pixels, fetchImpl })).players[7], 0, 'a new one is');

  // Without a decoder nothing is fetched, and what's known stays.
  asked.length = 0;
  const offline = await updateTones({ avatars: [[7, 'b', 'grey']], sets: [1, 5], state: first.state, pixels: null, fetchImpl });
  assert.deepEqual([asked, offline.players, offline.sets, offline.state], [[], { 7: 6 }, { 1: 6 }, first.state]);

  asked.length = 0;
  const many = await updateTones({ avatars: [], sets: Array.from({ length: MAX_COVERS + 5 }, (_, i) => i + 10), pixels, fetchImpl });
  assert.deepEqual([asked.length, many.stats.left], [MAX_COVERS, 5]);
});

test('the sets to read: the challenges’ and the hill’s, then by players, each once', () => {
  const map = set => ['a', 't', 'v', set, 4];
  const rows = [[1, 30], [2, 40], [3, 30]];
  const search = encodeMapsSearch([[1, 30], [2, 40], [3, 30], [4, 50]].map(([id, set]) => [id, set, 'a', 't', 'v', 4, 'c', 1, 7]));
  assert.deepEqual(setsForTones({ 'challenges.json': { maps: { 5: map(9) } }, 'hill.json': { maps: { 6: map(40), 7: map(0) } }, 'maps-top.json': { rows }, 'maps-search.json': search }), [9, 40, 30, 50]);
});
