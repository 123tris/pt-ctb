// node --test web/test/community-challenges.test.mjs
// Community challenges on the client, without packs: the routes and what they wait for, the Challenges tab's list (a
// copy without the endpoints, nothing running, running and finished), a challenge's own page in each state (running
// with the visitor's standing, waiting for the bot, won, taken down, missing) with who may cancel it, a house challenge
// with its prize for everyone else, the Discord post it copies, and the creator's rules (the target it suggests, the
// prizes it sends, the fee and the bananas it holds, each check and its reason) with the form signed out, as someone
// not on the site, where the bot doesn't take challenges, and signed in. In English and Portuguese.

import test from 'node:test';
import assert from 'node:assert/strict';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { firstData } from '../src/routes.ts';
import { discordText, metaOf, pointsText } from '../src/ui/challenge.ts';
import { M } from '../src/kernel/model.ts';
import * as list from '../src/views/community.ts';
import * as detail from '../src/views/challenge.ts';
import * as creator from '../src/views/challenge-new.ts';
import { DEFAULT_POINTS, LIMITS } from '../../challenges/score.js';
import { PT } from '../../assets/js/core/pt.js';

const NOW = Date.parse('2026-12-10T12:00:00Z') / 1000;
const DAY = 86400;
const TRIS = 3821475, ANA = 111, BEA = 222, OUTSIDER = 999;
const ctxFor = (lang = 'en', me = null) => {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => NOW, timeZone: 'UTC' }), now: () => NOW, data: 'https://data.example/', me };
};
/** The core pack's players, as far as these views read them. */
const players = {
  rows: 3, id: [TRIS, ANA, BEA], name: ['Tris', 'Ana', 'Bea'], avatar64: [null, null, null], avatar128: [null, null, null],
  colour: [0, 0, 0], colourUntil: [0, 0, 0],
};
const SUPPORTER = [{ kind: 'text', text: '1 year of osu! supporter' }, { kind: 'text', text: '1 month of osu! supporter' }];
const brief = (more = {}) => ({
  id: 1, creator: TRIS, title: 'Grade race to 5 points', maps: 3, target: 5, fresh: false, days: 30, prizes: SUPPORTER, stake: 0, fee: 2000, rest: 0, house: false,
  status: 'open', reason: null, created: NOW - DAY, opened: NOW - DAY, ends: NOW + 29 * DAY, closed: null, winners: [], stamp: NOW - 120,
  players: 2, lead: ANA, lead_points: 4, ...more,
});
const full = (more = {}) => ({
  ...brief(), maps: [[1001, 501], [1002, 502], [1003, null]],
  mapInfo: { 1001: ['Artist A', 'Song A', 'Hard', 501, 6.5, 'Mapper A'], 1002: ['Artist B', 'Song B', 'Rain', 502, 7.25, 'Mapper B'] },
  note: 'Hard ones only', points: { ...DEFAULT_POINTS },
  standings: [
    { id: ANA, points: 4, played: 2, at: null, last: NOW - 3600, grades: ['S', 'C', null] },
    { id: TRIS, points: 3, played: 1, at: null, last: NOW - 7200, grades: ['A', null, null] },
  ],
  stamp: NOW - 120, complete: true, ...more,
});
const count = (page, pattern) => (page.match(pattern) ?? []).length;
/** An amount of bananas as the pages write it in `ctx`'s language. */
const bn = (ctx, n) => `${ctx.fmt.num(n)} 🍌`;
const langs = ['en', 'pt'];

test('the routes: a challenge and the creator are drawn by the new client from the core pack alone', () => {
  assert.deepEqual(firstData('/challenge/new'), { packs: ['packs/core.ptcb'], json: [] });
  assert.deepEqual(firstData('/challenge/12'), { packs: ['packs/core.ptcb'], json: [] });
  assert.equal(firstData('/challenge/abc'), null);
  assert.equal(firstData('/challenge/12/edit'), null);
  // The tab reads its list from the endpoints, so it waits for nothing more than the other tabs do.
  assert.deepEqual(firstData('/challenges/community'), { packs: ['packs/core.ptcb'], json: ['challenges.json', 'bounties.json'] });
});

test('the tab: a copy without the endpoints says so, and an empty list invites the first challenge', () => {
  for (const lang of langs) {
    const ctx = ctxFor(lang);
    const off = String(list.render(ctx, { players, list: null, trouble: 'off' }));
    assert.ok(off.includes(ctx.t('Community challenges aren’t set up on this copy of the site.')));
    assert.ok(!off.includes('/challenge/new'));
    const down = String(list.render(ctx, { players, list: null, trouble: 'down' }));
    assert.ok(down.includes(ctx.t('The challenges couldn’t be loaded just now. Try again in a minute.')));
    const none = String(list.render(ctx, { players, list: { bananas: false, challenges: [] }, trouble: null }));
    assert.equal(count(none, /<a class="btn btn-primary" href="\/challenge\/new">/g), 1);
    assert.ok(none.includes(ctx.t('No challenge is running. Make the first one!')));
    assert.ok(!none.includes(ctx.t('Finished')));
  }
  assert.equal(list.openCount(null), undefined);
  assert.equal(list.openCount({ players, list: null, trouble: 'down' }), undefined);
});

test('the tab: running challenges with their leader and prizes, then the finished with their winners', () => {
  const challenges = [
    brief(),
    brief({ id: 2, creator: ANA, title: 'Banana sprint', prizes: [{ kind: 'bananas', amount: 500 }], stake: 500, status: 'pending', opened: null, ends: null, lead: null, lead_points: null, players: 0 }),
    brief({ id: 3, title: 'Old <b>one</b>', status: 'done', closed: NOW - DAY, winners: [{ place: 1, id: BEA, at: NOW - 2 * DAY, points: 5 }, { place: 2, id: OUTSIDER, at: NOW - DAY, points: 6 }] }),
  ];
  const data = { players, list: { bananas: true, challenges }, trouble: null };
  assert.equal(list.openCount(data), 1);
  for (const lang of langs) {
    const ctx = ctxFor(lang, TRIS);
    const page = String(list.render(ctx, data));
    const [now, past] = page.split(`<h2>${ctx.t('Finished')}</h2>`);
    assert.ok(past, 'a Finished section');
    assert.deepEqual([...now.matchAll(/class="challenge-name" href="\/challenge\/(\d+)"/g)].map(m => m[1]), ['1', '2']);
    assert.deepEqual([...past.matchAll(/class="challenge-name" href="\/challenge\/(\d+)"/g)].map(m => m[1]), ['3']);
    // The visitor's own row is marked; a title is text, never markup.
    assert.equal(count(page, /<div class="row challenge-row me">/g), 2);
    assert.ok(past.includes('Old &lt;b&gt;one&lt;/b&gt;'));
    assert.ok(now.includes('1 year of osu! supporter') && now.includes(`500 🍌`));
    assert.match(now, /<span class="challenge-lead">.*href="\/player\/111".*<b>4<\/b>/s);
    assert.ok(now.includes(ctx.tn(5, 'first to {n} point', 'first to {n} points')));
    // Winners by place: a player of the site by name, anyone else by id.
    assert.equal(count(past, /<span class="challenge-winner">/g), 2);
    assert.ok(past.includes('href="/player/222"') && past.includes('#999'));
  }
});

const HOUSE_PRIZES = [{ kind: 'bananas', amount: 5000 }, { kind: 'bananas', amount: 2500 }, { kind: 'bananas', amount: 1000 }];
const house = (more = {}) => ({ prizes: HOUSE_PRIZES, rest: 500, house: true, fee: 0, stake: 0, ...more });
const finisher = (place, id) => ({ place, id, at: NOW - 3600 + place, points: 5 });

test('a house challenge in the list: its prize for everyone else, whose prizes they are, and only its first winners by name', () => {
  for (const lang of langs) {
    const ctx = ctxFor(lang);
    const winners = [finisher(1, ANA), finisher(2, BEA), finisher(3, OUTSIDER), finisher(4, 1234), finisher(5, 1235)];
    const page = String(list.render(ctx, { players, list: { bananas: true, challenges: [brief(house({ winners }))] }, trouble: null }));
    assert.equal(count(page, /<span class="prize">/g), 4);
    assert.ok(page.includes(`<span class="prize-place">${ctx.t('everyone else')}</span> 500 🍌`));
    assert.ok(page.includes(ctx.t('prizes on the house')));
    assert.equal(count(page, /<span class="challenge-winner">/g), 3);
    assert.ok(page.includes(ctx.tn(2, 'and {n} more', 'and {n} more')));
    // One whose standings haven't been worked out yet (a house challenge just made) doesn't claim nobody has played.
    const played = more => String(list.render(ctx, { players, list: { bananas: true, challenges: [brief({ lead: null, lead_points: null, players: 0, ...more })] }, trouble: null }))
      .includes(ctx.t('nobody has played yet'));
    assert.deepEqual([played({}), played({ stamp: 0 })], [true, false]);
    // A player's challenge says neither.
    const plain = String(list.render(ctx, { players, list: { bananas: true, challenges: [brief()] }, trouble: null }));
    assert.ok(!plain.includes(ctx.t('prizes on the house')) && !plain.includes(ctx.t('everyone else')));
  }
});

test('a house challenge’s page: the prize for everyone else and who has it, the house’s line, and no stake to speak of', () => {
  for (const lang of langs) {
    const ctx = ctxFor(lang, ANA);
    const draw = more => String(detail.render(ctx, { players, id: 1, challenge: full(house(more)), trouble: null, left: 0, stale: false }));
    const fresh = draw();
    assert.equal(count(fresh, /<span class="prize">/g), 4);
    assert.ok(fresh.includes(ctx.t('Everyone else who reaches the target')) && fresh.includes('500 🍌'));
    assert.equal(count(fresh, new RegExp(ctx.t('up for grabs'), 'g')), 4);
    assert.ok(fresh.includes(ctx.t('These prizes are on the house: the bot pays each winner’s wallet.')));
    assert.ok(!fresh.includes(ctx.t('The bot holds the banana prizes from the start and pays each winner’s wallet.')));
    // Five have got there: three by place, two more with the prize for everyone else. It goes on.
    const winners = [finisher(1, BEA), finisher(2, OUTSIDER), finisher(3, 1234), finisher(4, 1235), finisher(5, ANA)];
    const going = draw({ winners, standings: winners.map(w => ({ id: w.id, points: 5, played: 2, at: w.at, last: w.at, grades: ['S', 'B', null] })) });
    assert.ok(going.includes(ctx.tn(2, '{n} player so far', '{n} players so far')));
    assert.equal(count(going, new RegExp(ctx.t('up for grabs'), 'g')), 0);
    assert.equal(count(going, /<span class="badge badge-gold">/g), 5);
    assert.ok(going.includes(ctx.t('{place} place', { place: ctx.fmt.ordinal(5) })));
    // Over: everyone who got there was paid, so there's no prize "left".
    const over = draw({ status: 'ended', closed: NOW - DAY, winners });
    assert.ok(over.includes(ctx.t('Time is up. Everyone who reached the target has their prize.')) && !over.includes(ctx.t('Time ran out with prizes left.')));
  }
  // Tris's name is on the house's challenge and Tris runs the site, so Tris may take it down; a creator who isn't an
  // admin may not, as it isn't theirs.
  assert.equal(detail.canCancel(ctxFor('en', TRIS), full(house())), true);
  assert.equal(detail.canCancel(ctxFor('en', ANA), full(house({ creator: ANA }))), false);
  const confirm = String(detail.cancelConfirm(ctxFor('en', TRIS), full(house())));
  assert.ok(!confirm.includes('doesn’t come back') && !confirm.includes('goes back'));
});

test('a challenge’s page while it runs: the facts, the prizes, the standings with the visitor’s row, and the maps', () => {
  for (const lang of langs) {
    const ctx = ctxFor(lang, TRIS);
    const c = full();
    const data = { players, id: 1, challenge: c, trouble: null, left: 0, stale: false };
    assert.equal(detail.title(ctx, data), 'Grade race to 5 points');
    const page = String(detail.render(ctx, data));
    assert.ok(page.includes('<h1>Grade race to 5 points</h1>'));
    assert.ok(page.includes('<p class="challenge-note">Hard ones only</p>'));
    assert.ok(page.includes(`<dd>${ctx.tn(5, '{n} point', '{n} points')}</dd>`));
    assert.ok(page.includes(ctx.t('Any, old ones too')));
    assert.ok(page.includes(ctx.fmt.date(c.ends)));
    // Two prizes, both still to win, and whose they are to hand over.
    assert.equal(count(page, /<span class="prize">/g), 2);
    assert.equal(count(page, new RegExp(ctx.t('up for grabs'), 'g')), 2);
    assert.ok(page.includes(ctx.t('Prizes that aren’t bananas are {creator}’s to hand over: the site only shows who won.', { creator: 'Tris' })));
    assert.ok(!page.includes(ctx.t('The bot holds the banana prizes from the start and pays each winner’s wallet.')));
    // Standings in the order sent, the visitor's row marked and the creator tagged.
    assert.deepEqual([...page.matchAll(/<td class="cell-player"><a class="player" href="\/player\/(\d+)"/g)].map(m => Number(m[1])), [ANA, TRIS]);
    assert.equal(count(page, /<tr class="me">/g), 1);
    assert.equal(count(page, /<span class="legend-tag"/g), 1);
    assert.ok(page.includes(ctx.t('You have {points} of {target} points, from {played} of {maps} maps: {need} to go.', { points: '3', target: '5', played: '1', maps: '3', need: '2' })));
    // The maps: two the site knows (its own page, an osu! link) and one it doesn't (osu! only); the visitor's grade on
    // the first, "not played" on the second, and nothing where nobody has a play.
    assert.equal(count(page, /<a class="map" href="\/map\/100[12]">/g), 2);
    assert.ok(page.includes('href="https://osu.ppy.sh/beatmaps/1003'));
    assert.ok(page.includes(ctx.t('Map #{id}', { id: 1003 })));
    assert.equal(count(page, /<span class="challenge-mine">/g), 1);
    assert.equal(count(page, new RegExp(`<span class="faint">${ctx.t('not played')}</span>`, 'g')), 1);
    assert.ok(page.includes(ctx.tn(2, '{n} player', '{n} players')) && page.includes(ctx.t('nobody yet')));
    // Its creator may cancel it while nobody has won.
    assert.ok(page.includes('id="challenge-copy"') && page.includes('id="challenge-cancel"'));
    assert.ok(String(detail.cancelButton(ctx, c)).includes(ctx.t('Cancel challenge…')));

    // Signed out: no line of your own, no grades, no cancel.
    const out = String(detail.render(ctxFor(lang), data));
    assert.ok(!out.includes('challenge-mine') && !out.includes('id="challenge-cancel"') && !out.includes('<tr class="me">'));
    // While map files are left to read the page says so, where the browser half looks for it.
    const reading = String(detail.render(ctx, { ...data, left: 2 }));
    assert.ok(reading.includes(`<span id="challenge-reading">${ctx.t('Reading the latest plays…')}</span>`));
  }
});

test('who may cancel: the creator until someone wins, an admin whenever it runs, nobody once it’s over', () => {
  const c = full({ creator: ANA });
  const won = full({ creator: ANA, winners: [{ place: 1, id: BEA, at: NOW, points: 5 }] });
  assert.equal(detail.canCancel(ctxFor('en', ANA), c), true);
  assert.equal(detail.canCancel(ctxFor('en', BEA), c), false);
  assert.equal(detail.canCancel(ctxFor('en'), c), false);
  assert.equal(detail.canCancel(ctxFor('en', ANA), full({ creator: ANA, status: 'pending' })), true);
  assert.equal(detail.canCancel(ctxFor('en', ANA), won), false);
  // Tris runs the site: an admin takes one down whoever made it, winners or not.
  assert.equal(detail.canCancel(ctxFor('en', TRIS), won), true);
  assert.ok(String(detail.cancelButton(ctxFor('en', TRIS), won)).includes('Take down…'));
  for (const status of ['done', 'ended', 'refused', 'cancelled']) {
    for (const me of [ANA, TRIS]) assert.equal(detail.canCancel(ctxFor('en', me), full({ creator: ANA, status })), false, status);
  }
  // The confirmation says the bananas come back only when some are held, and that the fee never does.
  for (const lang of langs) {
    const ctx = ctxFor(lang, TRIS);
    const back = ctx.t('What’s left of the bananas held for its prizes goes back to the creator’s wallet.');
    const fee = ctx.t('The {fee} it cost to post doesn’t come back.', { fee: bn(ctx, 2000) });
    assert.ok(!String(detail.cancelConfirm(ctx, c)).includes(back) && String(detail.cancelConfirm(ctx, c)).includes(fee));
    assert.ok(String(detail.cancelConfirm(ctx, full({ stake: 500 }))).includes(back));
  }
});

test('a challenge’s page in its other states: waiting for the bot, refused, won, taken down, missing', () => {
  for (const lang of langs) {
    const ctx = ctxFor(lang, ANA);
    const draw = (challenge, more = {}) => String(detail.render(ctx, { players, id: 1, challenge, trouble: null, left: 0, stale: false, ...more }));
    const bananas = [{ kind: 'bananas', amount: 500 }];

    const pending = draw(full({ status: 'pending', prizes: bananas, stake: 500, opened: null, ends: null, standings: [] }));
    assert.ok(pending.includes(ctx.t('Standings start once the challenge opens.')));
    // What the bot is about to take: the prizes and the fee together, or the fee alone.
    assert.ok(pending.includes(ctx.t('Waiting for the bot to take {total} from {creator}’s wallet: the prizes and the {fee} it costs to post. It answers within 15 minutes, and the challenge opens then.', { total: bn(ctx, 2500), fee: bn(ctx, 2000), creator: 'Tris' })));
    assert.ok(draw(full({ status: 'pending', opened: null, ends: null, standings: [] }))
      .includes(ctx.t('Waiting for the bot to take the {fee} it costs to post from {creator}’s wallet. It answers within 15 minutes, and the challenge opens then.', { fee: bn(ctx, 2000), creator: 'Tris' })));
    // Nobody can have played a challenge that isn't open: the maps say nothing of it.
    assert.ok(!pending.includes(ctx.t('nobody yet')));
    assert.ok(pending.includes(ctx.t('Runs for')) && pending.includes(ctx.t('{n} days', { n: 30 })));
    assert.ok(pending.includes(ctx.t('The bot holds the banana prizes from the start and pays each winner’s wallet.')));
    assert.ok(pending.includes('500 🍌'));

    const refused = draw(full({ status: 'refused', prizes: bananas, stake: 500, opened: null, ends: null, standings: [] }));
    assert.ok(refused.includes(ctx.t('The bot refused this challenge’s bananas, so it never opened.')));
    assert.match(refused, /<span class="badge badge-red">/);

    const won = draw(full({
      status: 'ended', closed: NOW - DAY, winners: [{ place: 1, id: BEA, at: NOW - 2 * DAY, points: 5 }],
      standings: [{ id: BEA, points: 5, played: 2, at: NOW - 2 * DAY, last: NOW - 2 * DAY, grades: ['S', 'B', null] }],
    }));
    assert.ok(won.includes(ctx.t('Time ran out with prizes left.')));
    assert.equal(count(won, /<span class="badge badge-gold">/g), 1);
    assert.equal(count(won, new RegExp(ctx.t('nobody won it'), 'g')), 1);
    assert.ok(won.includes(ctx.t('Ended')) && !won.includes('id="challenge-cancel"'));

    // One taken down keeps nothing of what it said, only whose it was.
    const gone = draw(full({ status: 'cancelled', title: null, note: null, maps: [], standings: [], prizes: [] }));
    assert.ok(gone.includes('href="/player/3821475"') && !gone.includes('id="challenge-copy"') && !gone.includes('Hard ones only'));
    assert.equal(detail.title(ctx, { challenge: null }), ctx.t('Challenge'));

    assert.ok(draw(null, { trouble: 'missing' }).includes(ctx.t('There’s no such challenge.')));
    assert.ok(draw(null, { trouble: 'off' }).includes(ctx.t('Community challenges aren’t set up on this copy of the site.')));
    assert.ok(draw(null, { trouble: 'down' }).includes(ctx.t('This challenge couldn’t be loaded just now. Try again in a minute.')));
  }
});

test('a map’s short details land where the site’s map helpers read them', () => {
  assert.equal(metaOf(null), null);
  const meta = metaOf(['Artist A', 'Song A', 'Hard', 501, 6.5, 'Mapper A']);
  assert.deepEqual([meta[M.ARTIST], meta[M.TITLE], meta[M.VERSION], meta[M.SET], meta[M.STARS], meta[M.CREATOR]], ['Artist A', 'Song A', 'Hard', 501, 6.5, 'Mapper A']);
});

test('the Discord post: the prizes, the points per grade, the link, then the maps as osu! links', () => {
  const en = discordText(ctxFor('en'), full(), 'https://ptcatch.com').split('\n');
  assert.equal(en[0], '**Grade race to 5 points**');
  assert.equal(en[1], 'The first to reach 5 points wins 1 year of osu! supporter.');
  assert.equal(en[2], '2nd to reach it wins 1 month of osu! supporter.');
  assert.ok(en.includes('* C: 1 point') && en.includes('* B: 2 points') && en.includes('* SS: 3 points') && !en.some(l => l.startsWith('* D')));
  assert.ok(en.includes('Plays you already have count too.'));
  assert.ok(en.includes('Standings: https://ptcatch.com/challenge/1'));
  assert.deepEqual(en.slice(-3), ['https://osu.ppy.sh/beatmapsets/501#fruits/1001', 'https://osu.ppy.sh/beatmapsets/502#fruits/1002', 'https://osu.ppy.sh/beatmaps/1003?mode=fruits']);
  const pt = discordText(ctxFor('pt'), full({ fresh: true, prizes: [{ kind: 'bananas', amount: 500 }] }), 'https://ptcatch.com');
  assert.ok(pt.includes(ctxFor('pt').t('Only plays set from now on count.')) && pt.includes('500 🍌') && pt.includes('https://ptcatch.com/challenge/1'));
  // A house challenge's post has the prize for everyone else after the places.
  const housePost = discordText(ctxFor('en'), full(house()), 'https://ptcatch.com').split('\n');
  assert.deepEqual(housePost.slice(1, 5), ['The first to reach 5 points wins 5,000 🍌.', '2nd to reach it wins 2,500 🍌.', '3rd to reach it wins 1,000 🍌.', 'Everyone else who reaches it wins 500 🍌.']);
  assert.ok(!en.some(l => l.startsWith('Everyone else')));
  assert.equal(typeof pointsText({ ...DEFAULT_POINTS }), 'string');
});

test('the creator’s rules: the target it suggests, the prizes it sends, and what it costs (the fee and the bananas it holds)', () => {
  const draft = (more = {}) => ({
    title: 'Grade race', note: '', maps: [[1001, 501], [1002, 502], [1003, null]], points: creator.defaultPoints(), target: 5, fresh: false, days: 30,
    prizes: [{ kind: 'text', value: ' 1 year of osu! supporter ' }], ...more,
  });
  // The Discord original: 23 maps at 3 points is 69, and it asked for 50.
  assert.equal(creator.mostOf({ points: creator.defaultPoints(), maps: Array.from({ length: 23 }, (_, i) => [i + 1, null]) }), 69);
  assert.equal(creator.suggestedTarget(69), 48);
  assert.equal(creator.suggestedTarget(0), 1);
  assert.deepEqual(creator.prizesOf(draft()), [{ kind: 'text', text: '1 year of osu! supporter' }]);
  assert.deepEqual(creator.prizesOf(draft({ prizes: [{ kind: 'bananas', value: '500' }, { kind: 'text', value: 'a hug' }] })), [{ kind: 'bananas', amount: 500 }, { kind: 'text', text: 'a hug' }]);
  for (const value of ['', '49', '12.5', 'lots', '1000001']) assert.equal(creator.prizesOf(draft({ prizes: [{ kind: 'bananas', value }] })), null, value);
  assert.equal(creator.prizesOf(draft({ prizes: [{ kind: 'text', value: '  ' }] })), null);
  assert.equal(creator.prizesOf(draft({ prizes: [] })), null);
  assert.equal(creator.stakeOf(draft({ prizes: [{ kind: 'bananas', value: '500' }, { kind: 'text', value: 'a hug' }, { kind: 'bananas', value: '250' }] })), 750);
  assert.equal(creator.stakeOf(draft()), 0);
  // Posting costs 2,000 whatever the prizes are; banana prizes come on top.
  assert.equal(LIMITS.fee, 2000);
  assert.equal(creator.costOf(draft()), 2000);
  assert.equal(creator.costOf(draft({ prizes: [{ kind: 'bananas', value: '500' }, { kind: 'bananas', value: '250' }] })), 2750);

  for (const lang of langs) {
    const ctx = ctxFor(lang, TRIS);
    const checks = (d, more = {}) => creator.checksOf(ctx, d, { loaded: true, ahead: null, running: 0, free: 5000, players, ...more });
    const failed = list => list.filter(([ok]) => !ok).map(([, , why]) => why);
    assert.deepEqual(failed(checks(draft())), []);
    assert.equal(checks(draft()).length, 7, 'the wallet has to cover the fee, whatever the prizes');
    assert.deepEqual(failed(checks(draft({ title: 'ab' }))), [ctx.t('Give it a title first.')]);
    // No maps yet: the maps are what's missing, twice over, not the grades' points.
    assert.deepEqual(failed(checks(draft({ maps: [] }))), [ctx.t('Add the maps first.'), ctx.t('Add the maps first.')]);
    assert.deepEqual(failed(checks(draft({ points: { D: 0, C: 0, B: 0, A: 0, S: 0, SS: 0 } }))), [ctx.t('At least one grade has to give points.')]);
    assert.deepEqual(failed(checks(draft({ target: 10 }))), [ctx.t('The target has to be between 1 and {most}.', { most: '9' })]);
    assert.deepEqual(failed(checks(draft(), { loaded: false })), [ctx.t('Still reading the maps…')]);
    // Someone who already has the target would win the moment it opens: say who, and what to do.
    const ahead = { id: ANA, points: 7, played: 3, at: NOW, last: NOW, grades: ['S', 'S', 'C'] };
    assert.deepEqual(failed(checks(draft(), { ahead })), [ctx.t('{player} already has {points} points. Raise the target, or count only new plays.', { player: 'Ana', points: '7' })]);
    assert.deepEqual(failed(checks(draft(), { running: 2 })), [ctx.t('You have two challenges running already.')]);
    // The wallet's line: none yet, short of the fee, short of the fee and the prizes, or enough.
    const banana = draft({ prizes: [{ kind: 'bananas', value: '500' }] });
    assert.deepEqual(failed(checks(draft(), { free: null })), [ctx.t('The bot has no wallet for you yet. It makes one at its next update after your first sign-in.')]);
    assert.deepEqual(failed(checks(draft(), { free: 1999 })), [ctx.t('Your wallet is short by {n}.', { n: '1 🍌' })]);
    assert.deepEqual(failed(checks(draft(), { free: 2000 })), []);
    assert.deepEqual(failed(checks(banana, { free: 2420 })), [ctx.t('Your wallet is short by {n}.', { n: '80 🍌' })]);
    assert.deepEqual(failed(checks(banana, { free: 2500 })), []);
    // The summary: the fee always, what's held only with banana prizes, and the wallet after.
    const sum = (d, free) => String(creator.summary(ctx, d, free, checks(d, { free })));
    assert.ok(sum(draft(), 5000).includes(`<dt>${ctx.t('Posting fee')}</dt><dd>${bn(ctx, 2000)}</dd>`) && !sum(draft(), 5000).includes(ctx.t('Held for the prizes')));
    assert.ok(sum(draft(), 5000).includes(`<dt>${ctx.t('Left after')}</dt><dd>${bn(ctx, 3000)}</dd>`));
    assert.ok(sum(banana, 5000).includes(`<dt>${ctx.t('Held for the prizes')}</dt><dd>500 🍌</dd>`) && sum(banana, 5000).includes(`<dd>${bn(ctx, 2500)}</dd>`));
    assert.ok(sum(banana, 2420).includes(`<dt>${ctx.t('Short by')}</dt><dd>80 🍌</dd>`));
  }
});

test('the creator’s form: signed out, not a PT player, a copy without the endpoints or the bot, and the form itself', () => {
  for (const lang of langs) {
    const data = { players, signInHere: true, trouble: null, bananas: true, running: 0, wallet: null };
    const out = String(creator.render(ctxFor(lang), data));
    assert.ok(out.includes(ctxFor(lang).t('Sign in with osu! to make a challenge: it goes up under your name.')) && !out.includes('id="challenge-form"'));
    const outsider = String(creator.render(ctxFor(lang, OUTSIDER), data));
    assert.ok(outsider.includes(ctxFor(lang).t('Only PT players on the site can make a challenge: your osu! account isn’t in its list of Portuguese players.')));
    assert.ok(!outsider.includes('id="challenge-form"'));
    const off = String(creator.render(ctxFor(lang, TRIS), { ...data, trouble: 'off' }));
    assert.ok(off.includes(ctxFor(lang).t('Community challenges aren’t set up on this copy of the site.')) && !off.includes('id="challenge-form"'));

    const ctx = ctxFor(lang, TRIS);
    assert.equal(creator.title(ctx), ctx.t('Create a challenge'));
    const form = String(creator.render(ctx, data));
    for (const id of ['challenge-form', 'ch-title', 'ch-note', 'ch-maps', 'ch-maps-out', 'ch-target', 'ch-preview', 'ch-prizes', 'ch-sum', 'ch-why']) assert.ok(form.includes(`id="${id}"`), id);
    // A field per grade with the Discord rules filled in, one primary button, and a prize that can be bananas.
    assert.equal(count(form, /data-grade="/g), 6);
    for (const [grade, points] of Object.entries(DEFAULT_POINTS)) assert.match(form, new RegExp(`data-grade="${grade}"[^>]*value="${points}"|value="${points}"[^>]*data-grade="${grade}"`), grade);
    assert.equal(count(form, /class="btn btn-primary"/g), 1);
    assert.equal(count(form, /data-days="/g), 5);
    assert.equal(count(form, /data-prize-kind/g), 1);
    assert.ok(form.includes(bn(ctx, 2000)), 'the page says what posting costs');
    // Where the bot doesn't take challenges, the fee can't be paid: no form, and it says why.
    const closed = String(creator.render(ctx, { ...data, bananas: false }));
    assert.ok(!closed.includes('id="challenge-form"') && closed.includes(ctx.t('Challenges can’t be made here yet: the bot doesn’t take them on this copy of the site.')));
  }
});
