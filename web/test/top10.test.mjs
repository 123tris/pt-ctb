// node --test web/test/top10.test.mjs
// The Top 10's all-time ballot (TOP10-DESIGN.md §13.11) on the client, without packs: which ballot a value means, a
// voter's ballot and the turnout of each kind from GET /api/top10 (and from a server from before kinds), careers from
// history.json and the picker's order and filters, the hub's two ballots, and finalize's preview of both kinds. Both
// ballots: a list started signed out, and which of the lists kept in a browser the editor opens with.

import test from 'node:test';
import assert from 'node:assert/strict';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { DEFAULT_RATES_BY_KIND, bananasFor, fullWords, kindOf, myBallotOf, ratesOf, turnoutOf, wordMeter } from '../src/ui/top10.ts';
import { byPp, careerOf } from '../src/ui/top10-players.ts';
import { accessOf, editorOf, inputOf, openingOf, render as ballotPage, shownCandidates } from '../src/views/top10-ballot.ts';
import { render as hub } from '../src/views/top10-hub.ts';
import { render as feed } from '../src/views/top10-feed.ts';
import { finalizePreview, render as adminPage } from '../src/views/top10-admin.ts';
import { PT } from '../../assets/js/core/pt.js';

const NOW = Date.parse('2026-12-10T12:00:00Z') / 1000;
const ctxFor = (lang = 'en', me = 111) => {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => NOW, timeZone: 'UTC' }), now: () => NOW, data: 'https://data.example/', me };
};
const SEASON = { year: 2026, opens: '2026-12-01T00:00:00Z', closes: '2026-12-31T23:59:59Z', reveal: '2027-01-02T12:00:00Z', thanksUntil: '2027-01-31T23:59:59Z' };
const cand = (id, more = {}) => ({
  row: 0, id, name: `p${id}`, active: false, pp: 0, ppJan: null, rank: 0, rankJan: 0, dan: -1, firsts: 0, last: 0,
  peak: 0, best: 0, since: null, legend: false, inactive: false, ...more,
});

test('a kind: alltime, or the year for anything else', () => {
  assert.equal(kindOf('alltime'), 'alltime');
  for (const v of ['year', undefined, null, '', 'ALLTIME', 3]) assert.equal(kindOf(v), 'year');
});

test('GET /api/top10: each kind’s ballot and turnout, and the yearly ones from a server from before kinds', () => {
  const now = { turnout: 7, turnouts: { year: 7, alltime: 3 }, me: { eligible: true, ballot: { status: 'submitted' }, ballots: { year: { status: 'submitted' }, alltime: { status: 'draft' } } } };
  assert.equal(turnoutOf(now, 'year'), 7);
  assert.equal(turnoutOf(now, 'alltime'), 3);
  assert.equal(myBallotOf(now, 'alltime').status, 'draft');
  const before = { turnout: 4, me: { eligible: true, ballot: { status: 'draft' } } };
  assert.equal(turnoutOf(before, 'year'), 4);
  assert.equal(turnoutOf(before, 'alltime'), undefined);
  assert.equal(myBallotOf(before, 'year').status, 'draft');
  assert.equal(myBallotOf(before, 'alltime'), null);
  assert.equal(myBallotOf(null, 'year'), null);
});

test('careers from history.json: the peak pp, the best rank at any point, the first year with pp', () => {
  // Three players over three days: 1 leads, then 2 passes 1, then 3 appears below them.
  const history = {
    days: ['2024-01-01', '2025-01-01', '2026-01-01'],
    series: {
      1: [[0, 0, 0, 5000], [1, 0, 0, 5100], [2, 0, 0, 5100]],
      2: [[0, 0, 0, 4000], [1, 0, 0, 6000], [2, 0, 0, 5900]],
      3: [[2, 0, 0, 1000]],
    },
    reconstructed: { days: ['2019-06-01'], series: { 1: [[0, 0, 0, 3000]] } },
  };
  const c = careerOf(history);
  assert.deepEqual(c.get(1), { peak: 5100, best: 1, since: 2019 });
  assert.deepEqual(c.get(2), { peak: 6000, best: 1, since: 2024 });
  assert.deepEqual(c.get(3), { peak: 1000, best: 3, since: 2026 });
  assert.equal(careerOf(null).size, 0);
});

test('the pickers: by official pp now (ties by name); all time: everyone, the active or the legends', () => {
  const list = byPp([cand(1, { pp: 1000, best: 1, peak: 9000 }), cand(2, { pp: 4000 }), cand(3, { pp: 5000, legend: true, inactive: true }), cand(4, { pp: 4000, name: 'a4' })]);
  assert.deepEqual(list.map(c => c.id), [3, 4, 2, 1]);
  const d = { kind: 'alltime', candidates: list };
  const e = editorOf(null, {}, 'alltime');
  assert.equal(e.filter, 'all');
  assert.deepEqual(e.watch, []);
  assert.deepEqual(shownCandidates(d, e).map(c => c.id), [3, 4, 2, 1]);
  assert.deepEqual(shownCandidates(d, { ...e, filter: 'legends' }).map(c => c.id), [3]);
  assert.deepEqual(shownCandidates(d, { ...e, filter: 'active' }).map(c => c.id), [4, 2, 1]);
  // Someone on your list stays in view whatever the filter.
  assert.deepEqual(shownCandidates(d, { ...e, filter: 'legends', rows: [{ id: 2, tie: false }] }).map(c => c.id), [3, 2]);
  assert.deepEqual(shownCandidates(d, { ...e, q: 'A4' }).map(c => c.id), [4]);
  // An old ballot's ones to watch don't come into an all-time editor.
  assert.deepEqual(editorOf({ picks: [], watch: [5], status: 'draft' }, {}, 'alltime').watch, []);
  assert.deepEqual(editorOf({ picks: [], watch: [5], status: 'draft' }, {}, 'year').watch, [5]);
});

test('the hub: both ballots, each with its turnout, where yours is and its way in, in both languages', () => {
  const hubData = { season: SEASON, turnout: 7, turnouts: { year: 7, alltime: 3 }, me: { eligible: true, ballot: { status: 'submitted' }, ballots: { year: { status: 'submitted' }, alltime: null } } };
  for (const lang of ['en', 'pt']) {
    const out = String(hub(ctxFor(lang), { season: SEASON, phase: 'open', hub: hubData, trouble: null, rates: DEFAULT_RATES_BY_KIND, signInHere: false }));
    assert.match(out, /href="\/top10\/vote"/);
    assert.match(out, /href="\/top10\/vote\/alltime"/);
    assert.match(out, /t10-bc-year/);
    assert.match(out, /t10-bc-alltime/);
    assert.match(out, /<b>7<\/b>/);
    assert.match(out, /<b>3<\/b>/);
    assert.match(out, lang === 'pt' ? /Top 10 de sempre/ : /Top 10 of all time/);
  }
  // A past all-time edition among the chips (its results page is views/top10-results.ts's: top10-results.test.mjs).
  const past = { ...hubData, editions: [{ year: 2020, kind: 'alltime', label: '2020' }, { year: 2023, kind: 'year', label: '2023' }] };
  const page = String(hub(ctxFor(), { season: SEASON, phase: 'open', hub: past, trouble: null, rates: DEFAULT_RATES_BY_KIND, signInHere: false }));
  assert.match(page, /href="\/top10\/2020\/alltime"[^>]*>2020, all time</);
  assert.match(page, /href="\/top10\/2023"/);
});

test('the hub, signed out: when voting closes first, then a list to start on each ballot; one kept in this browser is a draft', () => {
  const data = { season: SEASON, phase: 'open', hub: { season: SEASON, turnout: 7 }, trouble: null, rates: DEFAULT_RATES_BY_KIND, signInHere: true };
  const out = String(hub(ctxFor('en', null), data));
  assert.ok(out.indexOf('Voting closes') > 0 && out.indexOf('Voting closes') < out.indexOf('t10-ballot-card'), 'the date comes before the ballots');
  assert.match(out, /<span>21 days left · Lisbon time<\/span>/);
  assert.equal(out.match(/Start your list/g).length, 2);
  assert.equal(out.match(/btn-primary/g).length, 1, 'one main button on the page');
  assert.doesNotMatch(out, /data-signin/);
  assert.match(out, /<li>Only PT players can vote\.<\/li>/);
  const kept = String(hub(ctxFor('en', null), { ...data, drafts: { alltime: true } }));
  assert.match(kept, /Draft<\/span>/);
  assert.match(kept, /href="\/top10\/vote\/alltime">Finish your ballot/);
  // The last day has none left; after it the countdown to the reveal is back.
  const last = String(hub({ ...ctxFor('en', null), now: () => Date.parse('2026-12-31T20:00:00Z') / 1000 }, data));
  assert.match(last, /Last day · Lisbon time/);
  assert.doesNotMatch(last, /t10-cd-box/);
  assert.match(String(hub(ctxFor('en', null), { ...data, phase: 'closed' })), /t10-cd-box/);
  const pt = String(hub(ctxFor('pt', null), data));
  assert.match(pt, /<b>A votação fecha [^<]+<\/b> <span>faltam 21 dias · hora de Lisboa<\/span>/);
  assert.match(pt, /Começar a tua lista/);
});

/** A ballot as the server has it, or as this browser kept it: players `ids` in order. */
const list = (ids, more = {}) => ({
  picks: ids.map((id, i) => ({ id, spot: i + 1 })), mentions: [], watch: [], intro: '', outro: '', writeups: {}, status: 'draft', ...more,
});

test('signed out: a list starts on the ballot page and stays in this browser; sending it takes the sign-in', () => {
  const core = { players: { rows: 0, id: [], name: { at: () => '' } } };
  const d = { kind: 'year', core, history: null, season: SEASON, phase: 'open', trouble: null, eligible: true, code: null, reason: null, log: [], ballot: null, candidates: [], rates: DEFAULT_RATES_BY_KIND.year, signInHere: true };
  const ctx = ctxFor('en', null);
  assert.equal(accessOf(ctx, d), 'local');
  assert.equal(accessOf(ctx, { ...d, phase: 'closed' }), 'signed-out');
  const out = String(ballotPage(ctx, d, editorOf(null, {})));
  assert.match(out, /Voting closes/);
  assert.match(out, /class="t10-list"/);
  assert.match(out, /Kept in this browser/);
  assert.match(out, /data-signin>Sign in to vote</);
  assert.doesNotMatch(out, /data-submit/);
  assert.match(String(ballotPage(ctx, { ...d, phase: 'closed' }, editorOf(null, {}))), /Sign in with osu! to see your ballot\./);
  assert.match(String(ballotPage(ctxFor('pt', null), d, editorOf(null, {}))), /Guardado neste navegador/);
});

test('the editor opens with the server’s ballot, or with what this browser kept that is ahead of it', () => {
  const server = list([1, 2, 3], { updated: '2026-12-20T10:00:00Z', status: 'submitted', writeups: { 1: { body: 'Olá', cites: [], mod: 'ok' } } });
  const ids = b => b.picks.map(p => p.id);
  assert.deepEqual(openingOf(null, null, null), { ballot: null, base: null, unsent: false, claimed: false, other: null });
  assert.equal(openingOf(server, null, null).ballot, server);

  // A save that failed: made from the server's version, so it goes over it, under the server's status and mod notes.
  const ahead = openingOf(server, list([1, 2, 3, 4], { base: server.updated, writeups: { 1: { body: 'Olá!', cites: [] } } }), null);
  assert.deepEqual([ids(ahead.ballot), ahead.ballot.status, ahead.unsent, ahead.other], [[1, 2, 3, 4], 'submitted', true, null]);
  assert.deepEqual(ahead.ballot.writeups[1], { body: 'Olá!', cites: [], mod: 'ok' });
  // The same once more on the server since (the answer never came back): nothing to send or offer.
  const again = openingOf(server, { ...list([1, 2, 3], { base: '2026-12-19T10:00:00Z', writeups: { 1: { body: 'Olá\r\n', cites: [] }, 2: { body: '', cites: [] } } }) }, null);
  assert.deepEqual([again.ballot, again.unsent, again.other], [server, false, null]);
  // Made from an older version, or while the server couldn't be asked: the server's stays, and the page offers the other.
  for (const base of ['2026-12-19T10:00:00Z', null, undefined]) {
    const behind = openingOf(server, list([9], { base }), null);
    assert.deepEqual([behind.ballot, behind.unsent, ids(behind.other.list), behind.other.guest], [server, false, [9], false], String(base));
  }

  // A list started before signing in becomes theirs when they have nothing yet, else it's offered.
  const claimed = openingOf(null, null, list([5, 6]));
  assert.deepEqual([ids(claimed.ballot), claimed.unsent, claimed.claimed, claimed.other], [[5, 6], true, true, null]);
  const offered = openingOf(server, null, list([5, 6]));
  assert.deepEqual([offered.ballot, offered.unsent, offered.claimed, ids(offered.other.list), offered.other.guest], [server, false, false, [5, 6], true]);
  const both = openingOf(null, list([7], { base: null }), list([5, 6]));
  assert.deepEqual([ids(both.ballot), both.claimed, ids(both.other.list)], [[7], false, [5, 6]]);
  assert.equal(openingOf(null, null, list([])).claimed, false, 'an empty one is nothing');

  // The server can't be asked (or nobody is signed in): what's here, which nobody's ballot is replaced by.
  const alone = openingOf(undefined, list([7], { base: server.updated }), list([5, 6]));
  assert.deepEqual([ids(alone.ballot), alone.base, alone.unsent, alone.claimed, alone.other], [[7], server.updated, true, false, null]);
  assert.equal(openingOf(undefined, null, list([5, 6])).ballot, null);
  // A voided ballot is the server's to show, whatever is kept.
  const voided = { ...server, status: 'void' };
  assert.deepEqual([openingOf(voided, list([9], { base: server.updated }), list([5])).ballot, openingOf(voided, null, list([5])).other], [voided, null]);
});

test('a save sends the write-ups of the players on the ballot, cleared ones too', () => {
  const e = editorOf(list([1, 2], { mentions: [3], writeups: { 1: { body: 'One', cites: [] }, 2: { body: '', cites: [] }, 3: { body: 'Three', cites: ['osu:3'] }, 4: { body: 'Taken off', cites: [] } } }), {});
  assert.deepEqual(inputOf(e), { kind: 'year', picks: [{ id: 1, spot: 1 }, { id: 2, spot: 2 }], mentions: [3], watch: [], intro: '', outro: '', writeups: { 1: { body: 'One', cites: [] }, 2: { body: '', cites: [] }, 3: { body: 'Three', cites: ['osu:3'] } } });
  assert.equal(e.writeups[4].body, 'Taken off', 'it waits in the editor');
});

test('the ballots page: when they come out, for everyone but admins until the reveal; then everyone’s', () => {
  const ballot = { voter: 3, picks: [4, 5, 6, 7, 8].map((id, i) => ({ id, spot: i + 1 })), mentions: [], watch: [], writeups: { 4: { body: 'The best year anyone had.', thanks: 0 } } };
  const core = { players: { rows: 0, id: [], name: { at: () => '' } } };
  const base = { kind: 'year', core, season: SEASON, ballots: [], trouble: null, mineIn: false, hidden: false, early: true, thanksOpen: false, player: null, by: 'voter' };
  for (const lang of ['en', 'pt']) {
    const ctx = ctxFor(lang);
    const hidden = String(feed(ctx, { ...base, hidden: true }));
    assert.match(hidden, lang === 'pt' ? /Os boletins ficam escondidos/ : /Ballots stay hidden until the results come out/);
    assert.match(hidden, /href="\/top10\/vote"/);
    assert.doesNotMatch(hidden, /data-feed|t10-post/, 'no list, not even an empty one');
    const admin = String(feed(ctx, { ...base, ballots: [ballot] }));
    assert.match(admin, lang === 'pt' ? /Só os admins podem ler isto/ : /Only admins can read these/);
    assert.match(admin, /The best year anyone had\./);
    const out = String(feed(ctx, { ...base, ballots: [ballot], early: false }));
    assert.doesNotMatch(out, /Only admins|Só os admins/);
    assert.match(out, /The best year anyone had\./);
  }
});

test('what a ballot pays: the bot’s settings from admin.json, each ballot its own, the defaults without them', () => {
  assert.deepEqual(ratesOf(null), DEFAULT_RATES_BY_KIND);
  const rates = ratesOf({ settings: [
    { key: 'Bananas.Top10BananasPerWord', value: 5 }, { key: 'Bananas.Top10AllTimeAllFull', value: 50 },
    { key: 'Bananas.Top10Ballot', value: 'lots' }, { key: 'Bananas.Top10AllTimeBananasPerWord', value: 0 }, { key: 'Bananas.Record', value: 99 },
  ] });
  assert.deepEqual(rates.year, { ...DEFAULT_RATES_BY_KIND.year, bananasPerWord: 5 });
  assert.deepEqual(rates.alltime, { ...DEFAULT_RATES_BY_KIND.alltime, allFull: 50 });
  // As the bot pays: 5 bananas a word, 40 at the most, from 8 words (3 a word would need 14: 13 pay 39).
  assert.equal(fullWords(rates.year), 8);
  assert.equal(fullWords({ ...rates.year, bananasPerWord: 3 }), 14);
  assert.deepEqual([0, 1, 7, 8, 1000].map(n => bananasFor(n, rates.year)), [0, 5, 35, 40, 40]);
  assert.deepEqual([9, 40, 400].map(n => bananasFor(n)), [9, 40, 40]);
  const ctx = ctxFor();
  assert.match(String(wordMeter(ctx, 4, [], { rates: rates.year })), /🍌 20 of 40/);
  assert.match(String(wordMeter(ctx, 8, [], { rates: rates.year })), /t10-meter-full/);
  assert.match(String(wordMeter(ctx, 8, [], { rates: rates.year })), /🍌 40 of 40</);
  assert.doesNotMatch(String(wordMeter(ctx, 7, [], { rates: rates.year })), /t10-meter-full/);
  // The hub says it, both ballots apart once they differ, in both languages.
  const hubData = { season: SEASON, turnout: 0, turnouts: { year: 0, alltime: 0 }, me: null };
  for (const lang of ['en', 'pt']) {
    const same = String(hub(ctxFor(lang), { season: SEASON, phase: 'open', hub: hubData, trouble: null, rates: DEFAULT_RATES_BY_KIND, signInHere: false }));
    assert.match(same, lang === 'pt' ? /1 🍌 por palavra de texto \(até 40\)/ : /1 🍌 per word of write-up \(up to 40\)/);
    assert.match(same, lang === 'pt' ? /pagam assim que submetes/ : /pay as soon as you submit/);
    const apart = String(hub(ctxFor(lang), { season: SEASON, phase: 'open', hub: hubData, trouble: null, rates, signInHere: false }));
    assert.match(apart, lang === 'pt' ? /5 🍌 por palavra de texto \(até 40, com 8 palavras\)/ : /5 🍌 per word of write-up \(up to 40, at 8 words\)/);
    assert.match(apart, lang === 'pt' ? /pagam assim que submetes/ : /pay as soon as you submit/);
    assert.match(apart, lang === 'pt' ? /\+50 quando todos tiverem 40 palavras/ : /\+50 when everyone on it has 40 words/);
  }
});

test('finalize’s preview: both kinds, the one left unpublished said so, and a server from before kinds', () => {
  const ctx = ctxFor();
  const core = { players: { rows: 0, id: [], name: { at: () => '' } } };
  const results = { year: 2026, ballots: 6, ranking: [], stats: { writeups: 0, words: 0, subjects: 0 } };
  const both = String(finalizePreview(ctx, core, { dryRun: true, year: 2026, results: { year: results, alltime: null }, unpublished: [{ kind: 'alltime', ballots: 3 }], payouts: [], thanks: [] }));
  assert.match(both, /Top 10 of 2026/);
  assert.match(both, /Top 10 of all time/);
  assert.match(both, /Unpublished: 3 counted ballots/);
  assert.match(both, /6 counted ballots/);
  const old = String(finalizePreview(ctx, core, { dryRun: false, results, payouts: [], thanks: [] }));
  assert.doesNotMatch(old, /all time/);
  assert.match(old, /Finalized\./);
  // What each ballot pays as the bot works it out, at the settings' rates: 5 a word here, so 8 words are full. Five full
  // write-ups pay 20 + 200 + 30; with one of 3 words, 20 + 160 + 15 and no bonus.
  const rates = { ...DEFAULT_RATES_BY_KIND, year: { ...DEFAULT_RATES_BY_KIND.year, bananasPerWord: 5 } };
  const full = [1, 2, 3, 4, 5].map(subject => ({ subject, words: 100 }));
  const short = [...full.slice(0, 4), { subject: 5, words: 3 }];
  const payout = (osuId, writeups) => ({ osuId, type: 'top10.payout', payload: { writeups, allFull: true } });
  const paid = String(finalizePreview(ctx, core, { dryRun: true, results, payouts: [payout(9, full), payout(8, short)], thanks: [] }, rates));
  assert.match(paid, /All 8\+/);
  assert.match(paid, /<td>✓<\/td><td class="num">250<\/td>/);
  assert.match(paid, /<td><\/td><td class="num">195<\/td>/);
  assert.match(paid, /finalize only sends the bot what one is still owed/);
});

test('the admin page pays the submitted ballots until finalize, and says ballots are paid as they’re submitted', () => {
  const core = { players: { rows: 0, id: [], name: { at: () => '' } } };
  const queue = finalized => ({ year: 2026, phase: 'open', finalized, writeups: [], plays: [], ballots: [], log: [] });
  const page = finalized => String(adminPage(ctxFor(), { kind: 'year', core, signInHere: false, status: 200, trouble: null, queue: queue(finalized), rates: DEFAULT_RATES_BY_KIND }));
  assert.match(page(false), /<button class="btn btn-small" type="button" data-pay >Pay submitted ballots<\/button>/);
  assert.match(page(true), /data-pay disabled>Pay submitted ballots/);
  assert.match(page(false), /Ballots are paid as they’re submitted/);
  assert.match(String(adminPage(ctxFor('pt'), { kind: 'year', core, signInHere: false, status: 200, trouble: null, queue: queue(false), rates: DEFAULT_RATES_BY_KIND })), /Pagar boletins submetidos/);
});

test('the mods’ log on your ballot: all-time targets name the right player and say which ballot', async () => {
  const { logLine } = await import('../src/views/top10-ballot.ts');
  const core = { players: { rows: 2, id: [111, 222], name: { at: row => ['Alice', 'bob'][row] } } };
  const ctx = ctxFor();
  assert.equal(logLine(ctx, core, { admin: 1, action: 'strike', target: 'writeup:111:222', reason: 'filler' }), 'Struck your write-up about bob: filler');
  assert.equal(logLine(ctx, core, { admin: 1, action: 'strike', target: 'writeup:alltime:111:222', kind: 'alltime', reason: null }), 'Struck your all-time write-up about bob');
  assert.equal(logLine(ctx, core, { admin: 1, action: 'void', target: 'ballot:alltime:111', reason: 'alt' }), 'Voided your all-time ballot: alt');
  assert.equal(logLine(ctx, core, { admin: 1, action: 'void', target: 'ballot:111', reason: 'alt' }), 'Voided your ballot: alt');
  assert.equal(logLine(ctxFor('pt'), core, { admin: 1, action: 'void', target: 'ballot:alltime:111' }), 'Anulou o teu boletim de sempre');
});
