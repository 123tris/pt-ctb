import assert from 'node:assert/strict';
import test from 'node:test';
import { deal, slotFrom } from '../../tournaments/pools.js';
import { makeFmt } from '../src/kernel/fmt.ts';
import { makeText } from '../src/kernel/i18n.ts';
import { bandProblem, builder, mayChange, stateOf } from '../src/views/tournament-pool.ts';
import { sampleCore, tournamentData } from './tournament-data.mjs';

const core = sampleCore();
const now = () => core.info.generatedAt[0];
const d = tournamentData(core.players.id, now());
const text = makeText('en');
const ctx = { ...text, fmt: makeFmt(text, { now }), now, me: d.creator };
const at = (event, who = d.you(d.creator, { organiser: true })) => ({
  id: event.id, n: 1, body: d.one(event, who), trouble: null, pools: null,
});

test('dealing a single row reserves a scarce map for that slot and keeps other empty slots empty', () => {
  const map = [100, 200, 'Artist', 'Title', 'Rain', 'Mapper', 5, 6, 7, 180, 120];
  const data = { maps: [map] };
  const shape = { counts: { NM: 3 }, rules: { stars: [4, 6] } };
  const existing = slotFrom([101, 201, ...map.slice(2)], 'NM2');
  const result = deal(data, { ...shape, pool: [existing], only: ['NM3'] });
  assert.deepEqual(result, [{ slot: 'NM1', mod: 'NM', map: null }, existing, slotFrom(map, 'NM3')]);
  assert.deepEqual(deal(data, { ...shape, pool: result, only: [] }), result);
  assert.deepEqual(deal(data, shape).map(s => s.map), [100, null, null]);
});

test('a blocked save identifies the affected row and keeps the editor within that row', () => {
  const data = at(d.draft);
  const state = stateOf(data);
  assert.match(String(builder(ctx, data, state)), /All pool checks passed/);
  state.unknown = ['NM2'];
  state.replace = 'NM2';
  state.replacement = '"<new map>';
  const out = String(builder(ctx, data, state));
  assert.match(out, /data-save disabled/);
  assert.match(out, /data-jump="\[data-fix\]"/);
  const row = out.split('data-slot-row="NM2"')[1].split('</tr>')[0];
  assert.match(row, /data-fix/);
  assert.match(row, /id="pb-paste".*value="&quot;&lt;new map&gt;"/);
  assert.doesNotMatch(out, /All pool checks passed/);
});

test('the dealer and save action wait for a valid band, and fitting stars ignores the custom band', () => {
  const data = { ...at(d.draft), pools: { maps: [], tournaments: [], banned: [] } };
  const state = stateOf(data);
  state.rules.stars = [0, 7];
  assert.match(String(builder(ctx, data, state)), /data-deal data-key="deal" disabled/);
  assert.match(String(builder(ctx, data, state)), /data-save disabled/);
  state.kind = 'rolled';
  state.band = 'set';
  state.bandStars = [5, 5.2];
  assert.match(bandProblem(ctx, state), /0\.3/);
  assert.match(String(builder(ctx, data, state)), /data-save disabled/);
  state.band = 'fit';
  assert.equal(bandProblem(ctx, state), '');
  assert.doesNotMatch(String(builder(ctx, data, state)), /data-save disabled/);
});

test('while the bot takes the fee the organiser can still edit unreleased maps', () => {
  assert.equal(mayChange(at(d.opening)), true);
  assert.equal(mayChange(at(d.opening, d.you(d.ids[0]))), false);
  assert.equal(mayChange(at(d.opening, d.you(d.ids[0], { admin: true }))), true);
});
