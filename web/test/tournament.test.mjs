// node --test web/test/tournament.test.mjs
// The tournaments' pages, drawn in Node over the core pack (or sample players when it isn't here) with made-up
// tournaments in the endpoints' shapes (tournament-data.mjs, whose brackets are the real ones): the list, a
// tournament's overview, bracket, pools and teams at each point of its life and for each kind of visitor, a match
// before, during and after, the organiser's form and its checks, the pool builder and a deal, and Portuguese.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCore } from '../src/gen/packs.ts';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { whenParts } from '../src/ui/tournaments.ts';
import { firstData } from '../src/routes.ts';
import { match as matchPage, pageOf } from '../src/pages.ts';
import * as list from '../src/views/tournaments.ts';
import * as view from '../src/views/tournament.ts';
import * as matchView from '../src/views/tournament-match.ts';
import * as creator from '../src/views/tournament-new.ts';
import * as builder from '../src/views/tournament-pool.ts';
import { PT } from '../../assets/js/core/pt.js';
import { deal } from '../../tournaments/pools.js';
import { sampleCore, tournamentData, NAME, TEAM_NAMES } from './tournament-data.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.resolve(process.env.PTCATCH_DATA ?? path.join(repo, 'data'));
let core = fs.existsSync(path.join(dir, 'packs', 'core.ptcb')) ? null : sampleCore();
const coreOf = () => {
  if (core) return core;
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  return (core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
};
const ctxFor = (lang = 'en', { me = null } = {}) => {
  const now = coreOf().info.generatedAt[0];
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me };
};
let made = null;
const data = () => (made ??= tournamentData(Array.from({ length: 16 }, (_, i) => coreOf().players.id[i]), coreOf().info.generatedAt[0]));
const players = () => coreOf().players;
const ESCAPED = 'Taça de &lt;Inverno&gt; 2v2';

/** A tournament's page for a visitor. */
const page = (tn, { me = null, tab = 'overview', visitor = null, round = null, open = null, lang = 'en', matches } = {}) => String(view.render(ctxFor(lang, { me }), {
  players: players(), id: tn.id, body: data().one(tn, visitor), trouble: null, tab, round, signInHere: true, wallet: me === null ? null : { b: 500 }, open, matches,
}));
const matchOf = (tn, n, { me = null, visitor = null, open = null, duel = null, lang = 'en' } = {}) => String(matchView.render(ctxFor(lang, { me }), {
  players: players(), id: tn.id, n, body: data().one(tn, visitor), trouble: null, duel, maps: {}, open,
}));

test('the routes: the list, a tournament and its tabs, a match, the form and the pool builder', () => {
  assert.equal(matchPage('tournaments')?.pattern, 'tournaments');
  assert.deepEqual(matchPage('tournament/7/match/3')?.params, { id: '7', tab: 'match', sub: '3' });
  assert.equal(matchPage('tournament/7/match/3/x'), null);
  // A tab is a view of the same page; a match is another page.
  assert.equal(pageOf('/tournament/7'), pageOf('/tournament/7/bracket'));
  assert.notEqual(pageOf('/tournament/7'), pageOf('/tournament/7/match/3'));
  assert.notEqual(pageOf('/tournament/7'), pageOf('/tournament/8'));
  for (const address of ['tournaments', 'tournament/new', 'tournament/7', 'tournament/7/bracket', 'tournament/7/match/3', 'tournament/7/pool/2']) {
    assert.ok(firstData(address, new URLSearchParams()), address);
  }
});

test('the list: sections by where each tournament stands, what waits for the visitor, and a copy without the endpoints', () => {
  const d = data();
  const out = String(list.render(ctxFor(), { players: players(), list: d.list(null), trouble: null }));
  assert.match(out, /Experimental/);
  for (const heading of ['Sign-ups open', 'Being played', 'Finished']) assert.match(out, new RegExp(`<h2[^>]*>${heading}`), heading);
  assert.ok(out.includes(ESCAPED) && !out.includes(NAME), 'names are escaped');
  assert.match(out, /href="\/tournament\/7"/);
  assert.match(out, /Autumn &lt;cup&gt;/);
  assert.doesNotMatch(out, /Draft cup|Opening cup|Waiting for you/);
  assert.match(out, /href="\/tournament\/new"/);

  const invited = String(list.render(ctxFor('en', { me: d.ids[7] }), { players: players(), list: d.list(d.ids[7]), trouble: null }));
  assert.match(invited, /Waiting for you/);
  assert.ok(invited.includes('Banana Split'), 'the invite names the team');

  const admin = String(list.render(ctxFor('en', { me: d.ids[12] }), { players: players(), list: d.list(d.ids[12], { admin: true }), trouble: null }));
  assert.match(admin, /Opening cup/);

  const organiser = String(list.render(ctxFor('en', { me: d.creator }), { players: players(), list: d.list(d.creator), trouble: null }));
  assert.match(organiser, /Draft cup/);

  assert.match(String(list.render(ctxFor(), { players: players(), list: null, trouble: 'off' })), /aren’t set up on this copy/);
  assert.match(String(list.render(ctxFor(), { players: players(), list: { now: d.now, bananas: false, tournaments: [], you: null }, trouble: null })), /Create a tournament/);
});

test('sign-ups: the visitor’s place follows who they are', () => {
  const d = data();
  const tn = d.signups;
  const out = page(tn);
  assert.ok(out.includes(ESCAPED) && !out.includes(NAME));
  assert.match(out, /Experimental/);
  assert.ok(out.includes('Bring a &lt;friend&gt;.'));
  assert.ok(out.includes('A &lt;mug&gt; for the winners'));
  for (const tab of ['bracket', 'pools', 'teams']) assert.match(out, new RegExp(`href="/tournament/7/${tab}"`), tab);
  assert.match(out, /Sign in/);

  // A PT player with no team: start one, or ask for one.
  const free = page(tn, { me: d.ids[10], visitor: d.you(d.ids[10]) });
  assert.match(free, /data-act="open"[^>]*data-value="start"/);
  assert.match(free, /data-act="looking"/);

  // Naming the team opens in place.
  assert.match(page(tn, { me: d.ids[10], visitor: d.you(d.ids[10]), open: 'start' }), /id="tn-team-name"/);

  // A captain whose team isn't complete: the roster, who hasn't answered, and inviting.
  const captain = page(tn, { me: d.ids[6], visitor: d.you(d.ids[6], { team: 4, state: 'in' }) });
  assert.match(captain, /Banana Split needs 1 more player/);
  assert.match(captain, /hasn’t answered yet/);
  assert.match(captain, /data-act="remove"/);

  // The invited player: accept or decline.
  const invited = page(tn, { me: d.ids[7], visitor: d.you(d.ids[7], { state: 'invited', invites: [4] }) });
  assert.match(invited, /data-act="answer-yes"[^>]*data-value="4"/);
  assert.match(invited, /data-act="answer-no"/);
  assert.match(invited, /Join for 100/);
  assert.match(invited, /<h2 id="tn-you-title"[^>]*>[^<]*invited you to Banana Split<\/h2>/);
  const invites = page(tn, { me: d.ids[7], visitor: d.you(d.ids[7], { state: 'invited', invites: [3, 4] }) });
  assert.match(invites, /You have 2 invites/);
  assert.equal(invites.match(/data-act="answer-yes"/g)?.length, 2);
  const full = page({ ...tn, places: 3 }, { me: d.ids[7], visitor: d.you(d.ids[7], { state: 'invited', invites: [4] }) });
  assert.match(full, /bracket is full/);
  assert.match(full, /data-act="answer-yes"[^>]*disabled/);
  const start = page(tn, { me: d.ids[7], visitor: d.you(d.ids[7], { state: 'invited', invites: [4] }), open: 'start' });
  assert.match(start, /id="tn-team-name"/);
  assert.doesNotMatch(start, /data-act="answer-yes"/);

  // Someone who can't enter is told why.
  assert.match(page(tn, { me: 999000111, visitor: d.you(999000111, { eligible: false, why: 'not_pt' }) }), /Portuguese players/);

  // The organiser's tools, closed until opened.
  const organiser = page(tn, { me: d.creator, visitor: d.you(d.creator, { organiser: true }) });
  assert.match(organiser, /Organiser’s tools/);
  assert.match(page(tn, { me: d.creator, visitor: d.you(d.creator, { organiser: true }), open: 'cancel' }), /id="tn-reason"/);

  // An entry fee says what it costs and what's left.
  assert.match(free, /🍌|bananas/i);
});

test('the directory combines reminders for one match, keeps other matches and links to a draft', () => {
  const d = data();
  const directory = d.list(d.creator);
  const common = { tournament: 8, match: 3, title: 'Cup', versus: 'Mango' };
  directory.you.waiting.push(
    { ...common, kind: 'match', time: d.now + 7200 },
    { ...common, kind: 'proposal', time: d.now + 3600 },
    { ...common, tournament: 7, kind: 'match', time: null },
  );
  const out = String(list.render(ctxFor('en', { me: d.creator }), { players: players(), list: directory }));
  assert.equal(out.match(/href="\/tournament\/8\/match\/3"/g)?.length, 1);
  assert.match(out, /Proposed for/);
  assert.match(out, /Scheduled for/);
  assert.match(out, /href="\/tournament\/7\/match\/3"/);
  assert.match(out, /href="\/tournament\/9">Continue draft/);
  assert.doesNotMatch(out, /href="\/tournament\/new"/);
});

test('the visitor sees the local calendar day across midnight, including Lisbon’s change to summer time', () => {
  const now = Date.parse('2026-03-28T23:45:00Z') / 1000;
  const ctx = { ...ctxFor(), now: () => now };
  const parts = whenParts(ctx, now + 23 * 3600, 'Asia/Tokyo');
  assert.match(parts.lisbon, /Tomorrow, 23:45/);
  assert.match(parts.local, /30 Mar.*07:45/);
  assert.equal(whenParts(ctx, now + 23 * 3600, 'Europe/Lisbon').local, null);
});

test('pending fees do not count as confirmed entries or unlock an early draw', () => {
  const d = data();
  const me = d.creator, visitor = d.you(me, { organiser: true });
  const solo = { ...d.solo, solo: d.ids.slice(0, 12).map((u, i) => ({ u, state: i === 11 ? 'paying' : 'in' })) };
  const out = page(solo, { me, visitor });
  assert.match(out, /11 of 24/);
  assert.doesNotMatch(out, /12 of 24/);
  assert.match(out, /data-value="draw" disabled/);
  assert.match(out, /at least 12 players/);
  const full = page({ ...solo, places: 4, solo: solo.solo.map(p => ({ ...p, state: 'in' })) }, { me, visitor });
  assert.doesNotMatch(full, /data-act="enter"/);
  assert.match(full, /Every place is taken/);
});

test('match filters link to the relevant games, including live games and personal results', () => {
  const d = data(), tab = 'bracket';
  const live = page(d.playing, { tab, matches: 'live' });
  assert.equal(live.match(/tn-match-row/g)?.length, 1);
  assert.ok(live.includes(`href="/tournament/7/match/${d.liveMatch}"`));
  assert.match(live, /data-matches="live" aria-pressed="true"/);
  const mine = page(d.playing, { tab, matches: 'mine', me: d.ids[0], visitor: d.you(d.ids[0], { team: 1, state: 'in' }) });
  assert.equal(mine.match(/tn-match-row/g)?.length, 2);
  assert.ok(mine.includes(`href="/tournament/7/match/${d.proposedMatch}"`));
  assert.match(mine, /Forfeit/);
  assert.match(page(d.playing, { tab, matches: 'mine' }), /data-jump-round/);
  assert.equal(page(d.playing, { tab, matches: 'results' }).match(/tn-match-row/g)?.length, 3);
  assert.doesNotMatch(page(d.finished, { tab }), /data-matches="live"/);
  const cancelled = { ...d.playing, status: 'cancelled' };
  assert.doesNotMatch(page(cancelled, { tab }), /Being played now|tn-live|Only if needed/);
  assert.doesNotMatch(page(cancelled), /class="tn-now"/);
});

test('an organiser can change the order of complete teams, and edit unreleased pools before sign-ups open', () => {
  const d = data(), me = d.creator, visitor = d.you(me, { organiser: true });
  const teams = [...d.signups.teams].reverse();
  const table = page({ ...d.signups, teams, seeding: 'manual' }, { me, visitor, tab: 'teams' });
  assert.ok(table.indexOf('Os Apanhadores') < table.indexOf('Fruta da Época'));
  assert.match(table, /data-act="seed-down" data-value="1"[^>]*disabled/);
  assert.doesNotMatch(table, /data-act="seed-up" data-value="4"/);
  assert.match(page(d.opening, { me, visitor, tab: 'pools' }), /href="\/tournament\/10\/pool\//);
});

test('pending payment explains the next step without an admin review', () => {
  const d = data();
  const out = page(d.opening, { me: d.creator, visitor: d.you(d.creator, { organiser: true }) });
  assert.match(out, /Sign-ups open once the bot collects/);
  assert.doesNotMatch(out, /data-act="approve"|approval|Approved|Waiting for an admin/);
});

test('being played: the bracket, the pools, the teams', () => {
  const d = data();
  const tn = d.playing;
  const bracket = page(tn, { tab: 'bracket' });
  for (const name of ['Prato &lt;Cheio&gt;', 'Fruta da Época', 'Último Fruto']) assert.ok(bracket.includes(name), name);
  assert.match(bracket, /class="tn-bracket"/);
  assert.match(bracket, new RegExp(`href="/tournament/7/match/${d.liveMatch}"`));
  assert.match(bracket, /tn-live/);
  assert.match(bracket, /Winners’ round 1/);
  assert.match(bracket, /Grand final/);
  // The visitor's own matches stand out.
  assert.match(page(tn, { tab: 'bracket', me: d.ids[0], visitor: d.you(d.ids[0], { team: 1, state: 'in' }) }), /class="tn-match me/);

  const pools = page(tn, { tab: 'pools' });
  assert.match(pools, /data-round="1"/);
  assert.match(pools, /NM1/);
  assert.ok(pools.includes('Title &lt;NM1&gt;'));
  assert.match(pools, /data-copy-pool/);
  // A round whose pool players can't see yet says when they will; its organiser sees it.
  const later = page(tn, { tab: 'pools', round: 2 });
  assert.match(later, /Unreleased/);
  assert.doesNotMatch(later, /Title &lt;NM1&gt;/);
  assert.match(later, /Shown when/);
  assert.ok(page(tn, { tab: 'pools', round: 1, me: d.creator, visitor: d.you(d.creator, { organiser: true }) }).includes('Title &lt;NM1&gt;'));

  const teams = page(tn, { tab: 'teams' });
  assert.match(teams, /class="tn-teams"/);
  for (const name of TEAM_NAMES) assert.ok(teams.includes(name.replace('<', '&lt;').replace('>', '&gt;')), name);

  const overview = page(tn);
  assert.match(overview, /class="tn-row|tn-match-row/);
});

test('finished: the final standings', () => {
  const d = data();
  const out = page(d.finished);
  assert.match(out, /Final standings/);
  assert.match(out, /1st/);
  assert.match(out, /3rd/);
  assert.match(page(d.finished, { tab: 'bracket' }), /Third place|third place/);
  // A team's name, then who was in it; for a player on their own the name says it.
  const standings = html => html.slice(html.indexOf('Final standings')).split('</section>')[0];
  assert.equal(d.finished.size, 1);
  assert.doesNotMatch(standings(out), /row-meta/);
  assert.match(standings(page({ ...d.finished, size: 2 })), /<span class="row-meta"><span>/);
});

test('a match: before it, while it’s played and after', () => {
  const d = data();
  const tn = d.playing;
  const m = tn.matches.find(x => x.n === d.proposedMatch);
  assert.ok(m, 'a match with a proposed time');
  const [a, b] = m.teams.map(id => tn.teams.find(t => t.id === id));

  // Anyone: the two sides, when it is, how the lobby runs.
  const out = matchOf(tn, m.n);
  assert.ok(out.includes(a.name.replace('<', '&lt;').replace('>', '&gt;')) && out.includes(b.name));
  assert.match(out, /class="tn-when"/);
  assert.match(out, /In the lobby/);
  assert.match(out, /!roll/);
  assert.match(out, /!ban DT2/);
  assert.doesNotMatch(out, /data-act="answer-yes"/);

  // The side that was asked answers; the side that asked waits.
  const asked = matchOf(tn, m.n, { me: a.captain, visitor: d.you(a.captain, { team: a.id, state: 'in' }) });
  assert.match(asked, /data-act="answer-yes"/);
  assert.match(asked, /data-act="answer-no"/);
  const asker = matchOf(tn, m.n, { me: b.captain, visitor: d.you(b.captain, { team: b.id, state: 'in' }) });
  assert.doesNotMatch(asker, /data-act="answer-yes"/);
  assert.match(asker, /Waiting for the other side/);

  // Proposing opens the day and the time, on Lisbon's clock.
  const proposing = matchOf(tn, m.n, { me: a.captain, visitor: d.you(a.captain, { team: a.id, state: 'in' }), open: 'propose' });
  assert.match(proposing, /id="mk-day"/);
  assert.match(proposing, /id="mk-time"/);

  // The organiser sets a time or a result by hand.
  const organiser = matchOf(tn, m.n, { me: d.creator, visitor: d.you(d.creator, { organiser: true }) });
  assert.match(organiser, /data-value="set"/);
  assert.match(organiser, /data-value="result"/);
  assert.match(matchOf(tn, m.n, { me: d.creator, visitor: d.you(d.creator, { organiser: true }), open: 'result' }), /id="mk-won"/);

  // Being played: what the bot last reported.
  const live = matchOf(tn, d.liveMatch);
  assert.match(live, /Being played now/);
  assert.match(live, /banned/);
  assert.match(live, /picked/);
  assert.match(live, /osu\.ppy\.sh\/community\/matches\/111222335|Match on osu!/);

  // A forfeit: the reason, and where each side goes next.
  const forfeit = matchOf(tn, d.forfeitMatch);
  assert.match(forfeit, /Decided by forfeit/);
  assert.match(forfeit, /didn’t show up/);
  assert.match(forfeit, /go on to|drop to/);

  // Played, its duel not published yet: the points from the tournament's record.
  const played = matchOf(tn, d.duelMatch);
  assert.match(played, /Final score/);
  assert.match(played, /once the bot’s next update/);

  // No such match.
  assert.match(matchOf(tn, 999), /no such match/);
});

test('the organiser’s form: new, a draft, and its checks', () => {
  const d = data();
  const fresh = { players: players(), signInHere: true, trouble: null, bananas: true, draft: null, other: null, wallet: { b: 5000 }, now: d.now };
  assert.match(String(creator.render(ctxFor(), fresh)), /Sign in/);
  assert.match(String(creator.render(ctxFor('en', { me: 999000111 }), fresh)), /Only PT players/);
  assert.match(String(creator.render(ctxFor('en', { me: d.creator }), { ...fresh, other: 4 })), /href="\/tournament\/4"/);

  const ctx = ctxFor('en', { me: d.creator });
  const out = String(creator.render(ctx, fresh));
  for (const id of ['tn-name', 'tn-places', 'tn-seeding', 'tn-close-day', 'tn-close-time', 'tn-fee', 'tn-prize', 'tn-extra']) assert.match(out, new RegExp(`id="${id}"`), id);
  assert.match(out, /data-send disabled/);
  assert.match(out, /data-save/);
  assert.match(out, /Experimental/);
  // 1v1: nothing about how teams form.
  assert.doesNotMatch(out, /How teams form/);

  // A new form fails on its name and its maps, and nothing else.
  const form = creator.formOf(fresh);
  const failing = creator.checksOf(ctx, fresh, form).filter(c => !c[0]).map(c => c[1]);
  assert.equal(failing.length, 2, failing.join(' | '));
  assert.equal(creator.bodyOf(form).rounds.length, 3);
  assert.equal(creator.closeOf(form) > d.now, true);

  // A copy of the site without bananas has no fee and no prize money.
  const plain = String(creator.render(ctx, { ...fresh, bananas: false }));
  assert.doesNotMatch(plain, /id="tn-fee"/);
  assert.match(plain, /id="tn-extra"/);

  // A draft: its fields as saved, and the round without maps named by the check.
  const mine = { ...fresh, draft: d.draft };
  const edit = String(creator.render(ctx, mine));
  assert.match(edit, /value="Draft cup"/);
  assert.match(edit, /data-maps="2"/);
  assert.match(edit, /data-discard/);
  const checks = creator.checksOf(ctx, mine, creator.formOf(mine));
  const off = checks.filter(c => !c[0]);
  assert.equal(off.length, 1, off.map(c => c[1]).join(' | '));
  assert.match(off[0][1], /Semifinals/);

  // Sent back by an admin: the note is at the top.
  assert.match(String(creator.render(ctx, { ...mine, draft: { ...d.draft, reason: 'More <days> for round 1.' } })), /More &lt;days&gt; for round 1\./);

  // A 2v2 asks how teams form; double elimination has no match for third place.
  const teamForm = { ...form, size: 2, bracket: 'de', rounds: creator.roundsFor('de', 8, form.closeDay) };
  const teamsOut = String(creator.fields(ctx, fresh, teamForm));
  assert.match(teamsOut, /How teams form/);
  assert.doesNotMatch(teamsOut, /data-toggle="third"/);
});

test('the pool builder: a round’s start, a deal, the checks, and who may change a pool', () => {
  const d = data();
  const ctx = ctxFor('en', { me: d.creator });
  // Made-up tournament maps: enough of every kind for a standard pool, between 5 and 6.2 stars with each mod on.
  const maps = Array.from({ length: 80 }, (_, i) => [50000 + i, 60000 + i, 'Artist', `Dealt ${i}`, 'Rain', 'Mapper', 5 + (i % 12) / 10, 5.4 + (i % 8) / 10, 5.6 + (i % 6) / 10, 180, 150 + i, 3, 10 + i,
    [i % 4 === 0 ? 100 : 0, i % 4 === 1 ? 100 : 0, i % 4 === 2 ? 100 : 0, i % 4 === 3 ? 100 : 0], 0, i % 5]);
  const pools = { stamp: d.now, maps, tournaments: [[1, 'Catch <Cup>', maps.slice(0, 20).map((m, i) => [m[0], ['NM', 'HD', 'HR', 'DT'][i % 4]])]], banned: [] };
  const at = { id: d.draft.id, n: 2, body: d.one(d.draft, d.you(d.creator, { organiser: true })), trouble: null, pools };

  const out = String(builder.render(ctx, at));
  assert.match(out, /Maps for Semifinals/);
  assert.match(out, /data-set="kind"/);
  assert.match(out, /data-set="shape"/);
  assert.match(out, /data-deal/);
  assert.match(out, /No map yet/);
  assert.match(out, /data-save disabled/);
  assert.ok(out.includes('Catch &lt;Cup&gt;') === false, 'the tournaments’ list shows only for “one past tournament”');

  // The start fits the format: best of 7 with a ban each needs 8 maps besides the tiebreaker.
  const state = builder.stateOf(at);
  assert.equal(state.kind, 'pool');
  assert.equal(state.rules.counts.TB, 1);
  assert.ok(state.pool.length >= 9);
  assert.equal(state.pool.every(s => s.map === null), true);
  // It follows the round before: a step up in stars.
  assert.deepEqual(state.rules.stars, [5.3, 6.5]);

  // A deal fills every slot, and the checks pass with stars that the maps fit.
  state.rules.stars = [5, 6.5];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  state.pool = deal(pools, { counts: state.rules.counts, rules: state.rules, pool: state.pool, avoid: builder.earlierSets(d.draft, 2), rand });
  assert.equal(state.pool.every(s => s.map), true, 'every slot has a map');
  const checks = builder.checksOf(at, state);
  assert.deepEqual(checks.filter(c => !c.ok).map(c => c.code), []);
  assert.match(String(builder.builder(ctx, at, state)), /data-save\s*>/);

  // One past tournament: its name in the list.
  state.rules.source = 'one';
  assert.ok(String(builder.builder(ctx, at, state)).includes('Catch &lt;Cup&gt;'));

  // Rolled by the bot: no pool at all.
  state.kind = 'rolled';
  const rolled = String(builder.builder(ctx, at, state));
  assert.match(rolled, /What the bot rolls/);
  assert.doesNotMatch(rolled, /data-deal/);

  // Without the site's tournament maps, only pasting is left.
  assert.match(String(builder.render(ctx, { ...at, pools: null })), /Paste your own maps/);

  // Only the organiser (until players see the pool) and an admin change a pool.
  assert.equal(builder.mayChange(at), true);
  assert.equal(builder.mayChange({ ...at, body: d.one(d.draft, d.you(d.ids[3])) }), false);
  const shown = { id: 7, n: 1, body: d.one(d.playing, d.you(d.creator, { organiser: true })), trouble: null, pools };
  assert.equal(builder.mayChange(shown), false);
  assert.match(String(builder.render(ctx, shown)), /only an admin can change it/);
  assert.equal(builder.mayChange({ ...shown, body: d.one(d.playing, d.you(d.ids[12], { admin: true })) }), true);
  assert.match(String(builder.render(ctx, { ...at, n: 99 })), /no such round/);
});

test('a tournament whose teams are drawn, and Portuguese', () => {
  const d = data();
  const solo = page(d.solo, { me: d.ids[9], visitor: d.you(d.ids[9]) });
  assert.match(solo, /data-act="enter"/);
  assert.doesNotMatch(solo, /data-value="start"/);
  const inIt = page(d.solo, { me: d.ids[0], visitor: d.you(d.ids[0], { state: 'solo' }) });
  assert.match(inIt, /data-act="open"[^>]*data-value="leave"/);
  assert.match(page(d.solo, { me: d.ids[0], visitor: d.you(d.ids[0], { state: 'solo' }), open: 'leave' }), /data-act="withdraw"/);

  // Every page draws in Portuguese too (the words are pt.js's; a missing one falls back to English).
  for (const tab of ['overview', 'bracket', 'pools', 'teams']) assert.ok(page(d.playing, { tab, lang: 'pt' }).length > 500, tab);
  assert.ok(matchOf(d.playing, d.liveMatch, { lang: 'pt' }).length > 500);
  assert.ok(String(list.render(ctxFor('pt'), { players: players(), list: d.list(null), trouble: null })).length > 500);
});
