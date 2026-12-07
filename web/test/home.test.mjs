// node --test web/test/home.test.mjs
// The home page, drawn in Node from an export's core pack and home.json (skipped without one, as packs.test.mjs finds
// it), against the files the old home page reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCore } from '../src/gen/packs.ts';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { render } from '../src/views/home.ts';
import { firstData } from '../src/routes.ts';
import { PT } from '../../assets/js/core/pt.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.resolve(process.env.PTCATCH_DATA ?? path.join(repo, 'data'));
const skip = !fs.existsSync(path.join(dir, 'packs', 'home.json')) && `no home.json in ${dir}`;
const json = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

test('the front page’s first data: the core pack and home.json', () => {
  assert.deepEqual(firstData('/'), { packs: ['packs/core.ptcb', 'packs/home.json'], json: [] });
});

test('the home page: its figures, boards and feed from the core pack and home.json', { skip }, () => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const home = json('packs/home.json');
  for (const lang of ['en', 'pt']) {
    const text = makeText(lang, lang === 'pt' ? PT : {});
    const now = core.info.generatedAt[0];
    const ctx = { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me: null };
    const page = String(render(ctx, { core, home, invite: 'https://discord.gg/x', signIn: false }));
    assert.equal((page.match(/class="event ev-/g) ?? []).length, Math.min(5, json('activity.json').events.length));
    assert.equal((page.match(/class="line /g) ?? []).length, 15, 'three boards of five');
    assert.ok(page.includes(ctx.fmt.num(json('meta.json').totals.scores)), 'the scores figure');
    assert.equal((page.match(/<li class="rung/g) ?? []).length, 19, 'every Dan stage on the ladder');
    if (home.week) assert.ok(page.includes(`href="/map/${home.week.map}"`), 'the map of the week');
  }
});

test('the panel: the share cleared as the heading’s figure, the visitor’s part beside it, and the meter where the wall goes', { skip }, () => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const home = json('packs/home.json');
  const goal = home.completion;
  const now = core.info.generatedAt[0];
  const ctxFor = (lang, me = null) => {
    const text = makeText(lang, lang === 'pt' ? PT : {});
    return { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me };
  };
  const draw = (ctx, edit = {}) => String(render(ctx, { core, home, invite: 'https://discord.gg/x', signIn: false, ...edit }));
  const panelOf = page => page.match(/<section class="glazed home-hero" aria-labelledby="hero-h">\s*<div class="frieze" aria-hidden="true"><\/div>\s*<div class="glazed-in">([\s\S]*?)<\/div>\s*<\/section>/)?.[1] ?? null;
  const en = ctxFor('en');
  if (!goal?.total) {
    // Data from before the goal: the page's heading and the way in, as every other page opens.
    assert.equal(panelOf(draw(en)), null);
    assert.match(draw(en), /<header class="page-head home-head">\s*<h1>/);
    return;
  }
  const left = goal.total - goal.cleared;
  const page = draw(en);
  const panel = panelOf(page);
  // The page's one heading is the figure and its line; one decimal, and never 100 while a map is left.
  assert.equal((page.match(/<h1[ >]/g) ?? []).length, 1);
  const figure = panel.match(/<h1 class="hero-h" id="hero-h">\s*<span class="fig">([\d.,]+)<small>%<\/small><\/span>\s*<span class="hero-line">([^<]*)<\/span>/);
  assert.equal(figure[1], en.fmt.num(left ? Math.min(99.9, Math.round(goal.cleared / goal.total * 1000) / 10) : 100, 1));
  assert.equal(figure[2], `of ranked osu!catch is cleared in Portugal. ${left ? en.tn(left, '{n} map to go.', '{n} maps to go.') : 'Nothing left.'}`);
  // Where the wall goes (entries/home.ts draws it once completion.json is in): the meter until then, and its key.
  assert.match(panel, /<div class="wall" id="home-wall"><a class="goal-bar" href="\/challenges\/completion" aria-hidden="true" tabindex="-1" style="--done:[\d.]+%"><span><\/span><\/a><\/div>/);
  assert.ok(panel.includes(`<span class="wall-swatch is-on"></span>${en.fmt.num(goal.cleared)} passed by someone in Portugal</span>`));
  assert.equal(panel.includes('<span class="wall-swatch is-off"></span>'), left > 0);
  if (goal.latest) assert.match(panel, new RegExp(`<span>Latest: <a href="/map/${goal.latest[0]}">`));

  // Signed out: what the site is and the way in. Signed in and on the site: your part, and the page's one action.
  assert.match(panel, /<div class="hero-side">\s*<p class="panel-label">Portugal’s osu!catch community<\/p>/);
  assert.ok(panel.includes('href="https://discord.gg/x"'));
  const row = [...core.players.rankR].findIndex(r => r > 0);
  const me = core.players.id[row];
  const mine = panelOf(draw(ctxFor('en', me)));
  assert.match(mine, /<p class="panel-label"><img class="avatar avatar-sm"[^>]*> Your part, [^<]+<\/p>/);
  assert.ok(mine.includes(`<dt>#${en.fmt.num(core.players.rankR[row])}</dt><dd>on the ranked board</dd>`));
  assert.ok(mine.includes(`<dt>${en.fmt.num(core.players.countR[row])}</dt><dd>ranked maps on your board</dd>`));
  assert.match(mine, new RegExp(`<a class="btn btn-primary" href="/challenges/completion">Pick a map to clear</a>\\s*<a href="/player/${me}">Your profile</a>`));
  assert.ok(!mine.includes('discord.gg'));
  // Somebody signed in who isn't on the site sees what a visitor sees.
  assert.match(panelOf(draw(ctxFor('en', 1))), /Portugal’s osu!catch community/);

  // Under the panel: the easiest maps nobody has passed, each a card that opens the map.
  if (goal.next?.length) {
    const cards = [...page.matchAll(/<a class="mapcard" href="\/map\/(\d+)">/g)].map(m => Number(m[1]));
    assert.deepEqual(cards, goal.next.map(r => r[0]));
    assert.ok(page.indexOf('class="glazed home-hero"') < page.indexOf('class="mapcards"') && page.indexOf('class="mapcards"') < page.indexOf('class="section home-cols"'));
    assert.ok(page.includes(`<a href="/challenges/completion?sort=easy">See all ${en.fmt.num(left)}</a>`));
  }
  // In Portuguese.
  const pt = panelOf(draw(ctxFor('pt', me)));
  assert.ok(pt.includes(PT['of ranked osu!catch is cleared in Portugal.']));
  assert.ok(pt.includes(`<dd>${PT['on the ranked board']}</dd>`));
  assert.ok(!pt.includes('Pick a map to clear'));
});
