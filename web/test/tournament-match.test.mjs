// Match scheduling uses the endpoint's clock. Exercise the round boundaries without needing a local core pack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { render } from '../src/views/tournament-match.ts';
import { lisbonTime } from '../../tournaments/rules.js';
import { sampleCore, tournamentData } from './tournament-data.mjs';

const { players, info } = sampleCore();
const d = tournamentData(players.id, info.generatedAt[0]);
const match = d.playing.matches.find(m => m.n === d.proposedMatch);
const round = d.playing.rounds.find(r => r.n === match.round);
const player = d.playing.teams.find(t => t.id === match.teams[0]).captain;
const draw = ({ now = d.now, organiser = false, open = null, free = [], tournament = {}, change = {} } = {}) => {
  const me = organiser ? d.creator : player;
  const text = makeText('en');
  const ctx = { ...text, now: () => now, me, fmt: makeFmt(text, { now: () => now }) };
  const tn = { ...d.playing, ...tournament, matches: [{ ...match, ...change }] };
  const body = { ...d.one(tn, d.you(me, { organiser })), now };
  return String(render(ctx, { players, id: tn.id, n: match.n, body, trouble: null, open, free, duel: null, maps: {} }));
};

test('the current and proposed start are distinct even if the match has no current time', () => {
  const screen = draw({ change: { time: null } });
  assert.match(screen, /Scheduled \(Lisbon\).*No time yet/);
  assert.match(screen, /Proposed by .*<time datetime=/);
  assert.match(screen, /data-act="answer-yes"/);
  assert.match(screen, /data-act="answer-no"[^>]*>Decline</);
  assert.doesNotMatch(screen, /duel-board-score/);
  const proposing = draw({ open: 'propose', free: [match.time - 300] });
  assert.match(proposing, /step="300"/);
  assert.match(proposing, /data-act="propose-at"/);
  assert.doesNotMatch(proposing, /data-act="answer-yes"/);
  assert.equal(proposing.match(/btn-primary/g).length, 1);
});

test('a proposal expires before the lobby opens, and the last five-minute slot needs an hour of notice', () => {
  const screen = draw({ now: lisbonTime(round.last, 22, 55), open: 'propose' });
  assert.match(screen, /This proposal has expired/);
  assert.doesNotMatch(screen, /data-act="answer-yes"/);
  assert.match(screen, /id="mk-time"[^>]*value="23:55"/);
  const late = draw({ now: lisbonTime(round.last, 22, 56) });
  assert.doesNotMatch(late, /data-value="propose"/);
  assert.match(late, /Only the organiser/);
});

test('staff can set a date past the round, but a cancelled match has no scheduling or result tools', () => {
  const after = draw({ organiser: true, open: 'set', now: lisbonTime(round.last, 12) + 86400 });
  assert.match(after, /id="mk-day" type="date" required min=/);
  assert.match(after, /data-act="set-send"/);
  const result = draw({ organiser: true, open: 'result' });
  assert.match(result, /id="mk-won" required><option value="">/);
  const cancelled = draw({ organiser: true, tournament: { status: 'cancelled' } });
  assert.doesNotMatch(cancelled, /data-act=/);
  assert.match(cancelled, /Called off/);
});

test('lobby examples use visible slots and omit bans when there are none', () => {
  const pool = round.pool.filter(s => s.slot !== 'DT2' && s.slot !== 'NM1');
  const custom = draw({ tournament: { rounds: [{ ...round, pool, shown: true }] } });
  assert.match(custom, /!pick NM2/);
  assert.match(custom, /!ban DT1/);
  const noBans = draw({ tournament: { rounds: [{ ...round, bans: 0 }] } });
  assert.match(noBans, /No bans/);
  assert.doesNotMatch(noBans, /!ban|bans first/);
});
