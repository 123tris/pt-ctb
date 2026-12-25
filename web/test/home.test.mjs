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
import { momentsOf } from '../src/ui/events.ts';
import { DEFAULT_SEASON } from '../src/ui/top10.ts';
import { render } from '../src/views/home.ts';
import { firstData } from '../src/routes.ts';
import { PT } from '../../assets/js/core/pt.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.resolve(process.env.PTCATCH_DATA ?? path.join(repo, 'data'));
const skip = !fs.existsSync(path.join(dir, 'packs', 'home.json')) && `no home.json in ${dir}`;
const json = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

const coreOf = () => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  return readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};

test('the front page’s first data: the core pack and home.json', () => {
  assert.deepEqual(firstData('/'), { packs: ['packs/core.ptcb', 'packs/home.json'], json: [] });
});

test('the home page: its figures, boards and feed from the core pack and home.json', { skip }, () => {
  const core = coreOf();
  const home = json('packs/home.json');
  for (const lang of ['en', 'pt']) {
    const text = makeText(lang, lang === 'pt' ? PT : {});
    const now = core.info.generatedAt[0];
    const ctx = { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me: null };
    const page = String(render(ctx, { core, home, invite: 'https://discord.gg/x', signIn: false }));
    assert.equal((page.match(/class="event ev-/g) ?? []).length, momentsOf(home.events).length);
    assert.equal((page.match(/class="line /g) ?? []).length, 15, 'three boards of five');
    assert.ok(page.includes(ctx.fmt.num(json('meta.json').totals.scores)), 'the scores figure');
    assert.equal((page.match(/<span class="stair[ "]/g) ?? []).length, 19, 'every Dan stage on the staircase');
    if (home.week) assert.ok(page.includes(`href="/map/${home.week.map}"`), 'the map of the week');
  }
});

/** Home's page three days before the Top 10 vote closes, with a month of three crowns and a map of the week. */
function onVoteDays() {
  const core = coreOf();
  const closes = Date.parse(DEFAULT_SEASON.closes) / 1000, then = closes - 3 * 86400;
  const id = i => core.players.id[core.boardC.row[i]];
  const home = {
    ...json('packs/home.json'), weekly: null, week: { map: 153857, end: then + 2 * 86400 + 3600, plays: 0, players: 5 },
    hill: { month: '2026-12', status: 'live', end: then + 5 * 86400, maps: {}, pool: [['NM', 'open', 1, null], ['HD', 'open', 2, id(0)], ['HR', 'open', 3, null]] },
  };
  const page = (me, { lang = 'en', at = then, ...more } = {}) => {
    const text = makeText(lang, lang === 'pt' ? PT : {});
    const ctx = { ...text, fmt: makeFmt(text, { now: () => at }), now: () => at, data: 'https://data.example/', me };
    return String(render(ctx, { core, home: { ...home, ...more }, invite: 'https://discord.gg/x', signIn: true }));
  };
  return { core, closes, id, page };
}

test('signed in, Home opens with your places instead of the introduction', { skip }, () => {
  const { id, page } = onVoteDays();
  const strip = html => html.slice(html.indexOf('you-strip'), html.indexOf('</header>'));
  // Behind someone: the next place up, with the way to a comparison; the leader: how far ahead of the second.
  const sixth = strip(page(id(5)));
  assert.ok(sixth.includes(`<a class="stat-link" href="/rankings/converts?at=${id(5)}">#6</a>`));
  assert.match(sixth, new RegExp(`[\\d,]+ pp behind <a href="/compare/${id(5)}/${id(4)}">`));
  assert.match(strip(page(id(0))), new RegExp(`#1</a>[\\s\\S]*?[\\d,]+ pp ahead of <a href="/compare/${id(0)}/${id(1)}">`));
  assert.match(strip(page(id(5), { lang: 'pt' })), /pp atrás de <a /);
  // The introduction, and the Discord as the main button, are for visitors and for someone the site has nothing on.
  assert.doesNotMatch(page(id(5)), /Join the Discord|from everything the PT-CTB/);
  for (const html of [page(null), page(1)]) {
    assert.doesNotMatch(html, /you-strip/);
    assert.match(html, /<a class="btn btn-primary" href="https:\/\/discord\.gg\/x"/);
  }
});

test('On now: the map of the week, the vote while it’s open, the free crowns; one main button; gone with nothing on', { skip }, () => {
  const { closes, id, page } = onVoteDays();
  const section = html => html.slice(html.indexOf('<section class="section now">'), html.indexOf('<div class="hero-ladder">'));
  const lines = html => [...section(html).matchAll(/<a class="now-title" href="([^"]+)">/g)].map(m => m[1]);
  const main = html => [...html.matchAll(/<(?:a|button) class="[^"]*btn-primary[^"]*"[^>]*>([^<]+)</g)].map(m => m[1]);
  const mine = page(id(5)), visitor = page(null);
  for (const html of [mine, visitor]) {
    assert.deepEqual(lines(html), ['/top10', '/challenges/hill']);
    assert.match(section(html), /Map of the week · 2d left/);
    assert.match(section(html), /Nobody has played it yet this week/);
    assert.match(section(html), /2 of 3 crowns are free, 5d left/);
  }
  assert.deepEqual([main(mine), main(visitor)], [['Vote'], ['Join the Discord']]);
  // The vote's line goes when it closes, and with nothing left on, so does the section.
  assert.deepEqual(lines(page(id(5), { at: closes + 60 })), ['/challenges/hill']);
  assert.doesNotMatch(page(id(5), { at: closes + 60, hill: null, week: null }), /class="section now"/);
});
