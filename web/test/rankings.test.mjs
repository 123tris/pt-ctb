// node --test web/test/rankings.test.mjs
// The new client's first page, drawn in Node from an export's packs (as web/test/packs.test.mjs finds them; skipped
// without), and the edge's slice of packs.json that comes with it.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCore, readYears } from '../src/gen/packs.ts';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { isInactiveOnOsu } from '../src/ui/players.ts';
import { boardRows, head, readState, regionCut, render, sortedBoard, title, youLine } from '../src/views/rankings.ts';
import * as rankedYears from '../src/views/ranked-years.ts';
import { inlineData } from '../edge/inline.ts';
import { firstData } from '../src/routes.ts';
import { PT } from '../../assets/js/core/pt.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.resolve(process.env.PTCATCH_DATA ?? path.join(repo, 'data'));
const skip = !fs.existsSync(path.join(dir, 'packs', 'core.ptcb')) && `no packs in ${dir}`;

const ctxFor = (lang, now) => {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me: null };
};
const rowsOf = page => [...page.matchAll(/<tr( class="([^"]*)")? data-i="\d+" data-name="([^"]*)"/g)].map(m => ({ cls: m[2] ?? '', name: m[3] }));

test('which pages the new client draws, and their first data', () => {
  assert.deepEqual(firstData('/rankings'), { packs: ['packs/core.ptcb'], json: [] });
  assert.deepEqual(firstData('/rankings/ranked/'), { packs: ['packs/core.ptcb'], json: [] });
  assert.deepEqual(firstData('/rankings/mods'), { packs: ['packs/core.ptcb'], json: ['modrankings.json'] });
  assert.deepEqual(firstData('/rankings/ranked/2024'), { packs: ['packs/core.ptcb', 'packs/years.ptcb'], json: [] });
  assert.deepEqual(firstData('/rankings/converts/2024'), { packs: ['packs/core.ptcb'], json: [] });
  assert.deepEqual(firstData('/rankings/ranked/x'), { packs: ['packs/core.ptcb'], json: [] });
  assert.equal(firstData('/nowhere/123'), null);
});

test('every board’s top is the tabs, its name for screen readers, the filters and “How it works”, with no links to other pages', () => {
  for (const slug of ['converts', 'mods', 'kings']) {
    const page = String(head(ctxFor('en', 0), slug, { title: title(ctxFor('en', 0), slug), how: 'Because.', tools: 'Filters' }));
    assert.match(page, new RegExp(`^<h1 class="sr-only">${title(ctxFor('en', 0), slug)}</h1>`), slug);
    assert.match(page, new RegExp(`<a href="/rankings/${slug}" class="active" aria-current="page">`));
    assert.match(page, /<button class="how" type="button" aria-expanded="false" aria-controls="how"><span>How it works<\/span><\/button>/);
    assert.match(page, /<div class="place-tools">Filters<\/div>[\s\S]*<div class="how-text" id="how" hidden>Because\.<\/div>/);
    assert.doesNotMatch(String(head(ctxFor('en', 0), slug, { title: 'x' })), /class="how"|id="how"|place-tools/, 'neither where there’s nothing to say or filter');
    assert.doesNotMatch(page, /page-links|href="\/players"|href="\/compare"|at=crowns/, slug);
  }
});

test('the edge puts the page’s slice of the manifests and preloads in its <head>, and nothing elsewhere', () => {
  const packs = { generatedAt: 5, files: { 'packs/core.ptcb': 'AbCdEfGh_-', 'packs/player/1.ptcb': 'x</script>' } };
  const page = '<html><head><title>x</title></head><body></body></html>';
  const out = inlineData(page, '/rankings/loved', { packs, meta: null }, 'https://data.example/');
  assert.match(out, /<link rel="preload" href="https:\/\/data\.example\/packs\/core\.AbCdEfGh_-\.ptcb" as="fetch" crossorigin>\n<script type="application\/json" id="ptc-data">\{"packs":\{"generatedAt":5,"files":\{"packs\/core\.ptcb":"AbCdEfGh_-"\}\}\}<\/script>\n<\/head>/);
  assert.equal(inlineData(page, '/nowhere/1', { packs, meta: null }, 'https://data.example/'), page);
  assert.equal(inlineData(page, '/rankings', { packs: null, meta: null }, 'https://data.example/'), page);
  // Nothing in the data can close the script tag.
  const odd = inlineData(page, '/rankings', { packs: { generatedAt: 1, files: { 'packs/core.ptcb': '</script>' } }, meta: null }, '');
  assert.ok(!odd.slice(odd.indexOf('id="ptc-data"')).replace('</script>\n</head>', '').includes('</script>'));
});

test('the three boards: every player in the board’s order, as players.json ranks them', { skip }, () => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const players = JSON.parse(fs.readFileSync(path.join(dir, 'players.json'), 'utf8'));
  const ctx = ctxFor('en', core.info.generatedAt[0]);
  for (const [slug, cat] of [['converts', 'c'], ['loved', 'u']]) {
    const page = String(render(ctx, core, readState(slug, {})));
    const expected = players.filter(p => p.rank[cat]).sort((a, b) => a.rank[cat] - b.rank[cat]).map(p => p.name.toLowerCase());
    assert.deepEqual(rowsOf(page).map(r => r.name), expected, slug);
    // How many there are is in the search box; the line over the board counts only what a filter leaves.
    assert.match(page, new RegExp(`placeholder="Search ${expected.length} players"`));
    assert.match(page, /<p class="result-count" id="count"><\/p>/);
  }
  const ranked = String(render(ctx, core, readState('ranked', {})));
  const official = players.filter(p => p.rank.r || (p.inactive && p.pp > 0)).sort((a, b) => b.pp - a.pp || (a.rank.r ?? Infinity) - (b.rank.r ?? Infinity));
  assert.deepEqual(rowsOf(ranked).map(r => r.name), official.map(p => p.name.toLowerCase()));
});

test('the filter and the inactive players: rows hidden in the first paint, the count, and the empty state', { skip }, () => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const ctx = ctxFor('en', core.info.generatedAt[0]);
  const all = rowsOf(String(render(ctx, core, readState('converts', {}))));
  const name = all[0].name;
  const filtered = rowsOf(String(render(ctx, core, readState('converts', { q: name.toUpperCase() }))));
  const shown = filtered.filter(r => !r.cls.split(' ').includes('hidden'));
  assert.ok(shown.length >= 1 && shown.every(r => r.name.includes(name)));
  assert.match(String(render(ctx, core, readState('converts', { q: name }))), new RegExp(`id="count">${shown.length} of ${all.length} players</p>`));
  const none = String(render(ctx, core, readState('converts', { q: 'zz no such player zz' })));
  assert.match(none, /class="table-wrap hidden"/);
  assert.match(none, /No player on this leaderboard matches “zz no such player zz”\./);
  const active = rowsOf(String(render(ctx, core, readState('converts', { legends: '0' }))));
  assert.ok(active.every(r => !r.cls.includes('inactive') || r.cls.includes('hidden')));
});

test('a board’s headings sort it: ties in the board’s order, and a player with nothing in the column last either way', { skip }, () => {
  const core = readPack('core.ptcb', readCore), { players } = core;
  const rows = boardRows(core, 'c'), official = boardRows(core, 'r');
  const inOrder = [...rows.keys()];
  assert.deepEqual(sortedBoard(core, 'c', 'pp', true), inOrder);
  assert.deepEqual(sortedBoard(core, 'c', 'pp', false), inOrder.toReversed());
  const byFirsts = sortedBoard(core, 'c', 'firsts', true);
  assert.deepEqual(byFirsts, inOrder.toSorted((a, b) => players.firstsC[rows[b]] - players.firstsC[rows[a]] || a - b));
  for (const descending of [false, true]) {
    const ranks = sortedBoard(core, 'r', 'country', descending).map(i => (isInactiveOnOsu(players, official[i]) ? 0 : players.country[official[i]]));
    const known = ranks.filter(Boolean);
    assert.ok(known.length > 10);
    assert.deepEqual(ranks.slice(0, known.length), known, 'no rank on osu! goes last');
    assert.deepEqual(known, known.toSorted((a, b) => (descending ? b - a : a - b)));
  }
  const page = String(render(ctxFor('en', core.info.generatedAt[0]), core, readState('converts', {})));
  assert.deepEqual([...page.matchAll(/<th class="[^"]*" scope="col" aria-sort="(\w+)"><button class="th-sort" type="button" data-sort="(\w+)">/g)].map(m => [m[2], m[1]]),
    [['pp', 'descending'], ['scores', 'none'], ['firsts', 'none'], ['last', 'none']]);
});

test('signed in, a board says your place, how far the next one is and the way to your row, in a region too', { skip }, () => {
  const core = readPack('core.ptcb', readCore), { players } = core;
  const id = i => players.id[boardRows(core, 'c')[i]], name = i => players.name.at(boardRows(core, 'c')[i]);
  const line = (me, cut = null, lang = 'en') => String(youLine({ ...ctxFor(lang, core.info.generatedAt[0]), me }, core, 'c', cut)).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const says = (got, start, end) => assert.ok(got.startsWith(start) && got.endsWith(end) && /^[\d,.\s\u00a0]+$/.test(got.slice(start.length, -end.length)), got);
  says(line(id(5)), 'You’re #6, ', ` pp behind ${name(4)}. Go to your row`);
  says(line(id(0)), 'You’re #1, ', ` pp ahead of ${name(1)}. Go to your row`);
  says(line(id(5), null, 'pt'), 'Estás em #6, ', ` pp atrás de ${name(4)}. Ir para a tua linha`);
  assert.deepEqual([line(null), line(1)], ['', ''], 'signed out, or not on the board');
  // Within a region: the place among its own, and nothing for someone who isn't from there.
  const faro = regionCut(core, 'c', 'faro', new Map([[id(3), 'faro'], [id(7), 'faro']]));
  says(line(id(7), faro), 'You’re #2, ', ` pp behind ${name(3)}. Go to your row`);
  assert.equal(line(id(5), faro), '');
  assert.equal(line(id(3), regionCut(core, 'c', 'porto', new Map([[id(3), 'porto']]))), 'You’re #1. Go to your row');
  assert.match(String(render({ ...ctxFor('en', core.info.generatedAt[0]), me: id(5) }, core, readState('converts', {}))), /<p class="you-line">You’re <b>#6<\/b>/);
});

test('Portuguese: the same board in the visitor’s language', { skip }, () => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const page = String(render(ctxFor('pt', core.info.generatedAt[0]), core, readState('converts', {})));
  assert.ok(page.includes(`<h1 class="sr-only">${PT['Converts leaderboard']}</h1>`));
  assert.ok(page.includes(`<span>${PT['How it works']}</span>`));
});

test('Mods, Top plays and Star kings: the boards the JSON gives, in its order', { skip }, async () => {
  const boards = await import('../src/views/boards.ts');
  const kings = await import('../src/views/kings.ts');
  const { topPlaysView, parseModFilter } = await import('../../assets/js/core/model.js');
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  const core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const json = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const ctx = ctxFor('en', core.info.generatedAt[0]);
  const ids = page => [...String(page).matchAll(/href="\/player\/(\d+)"/g)].map(m => Number(m[1]));

  const mods = json('modrankings.json');
  for (const [src, mod] of [['r', 'HD'], ['c', 'DT'], ['u', mods.filters.at(-1)]]) {
    const data = { slug: 'mods', core, mods };
    const page = boards.render(ctx, data, boards.readState(data, { src, mod }));
    assert.deepEqual(ids(page), (mods.sources[src][mod] ?? []).map(r => r[0]), `mods ${src} ${mod}`);
  }
  const plays = fs.existsSync(path.join(dir, 'topplays.json')) ? json('topplays.json') : null;
  if (plays) {
    for (const [src, mod] of [['r', 'Any'], ['c', 'HR'], ['u', 'NM']]) {
      const data = { slug: 'plays', core, plays };
      const page = boards.render(ctx, data, boards.readState(data, { src, mod }));
      const rows = topPlaysView(plays.plays, src, mod === 'Any' ? null : parseModFilter(mod), plays.cap);
      assert.deepEqual(ids(page), rows.map(r => r[0]), `plays ${src} ${mod}`);
    }
  }
  const records = json('records.json');
  const all = String(kings.render(ctx, { core, kings: records.kings }, kings.readState(records.kings, {})));
  assert.equal((all.match(/class="sr-only king-title"/g) ?? []).length, records.kings.catch.length + records.kings.converts.length);
  const range = records.kings.catch.find(r => r.board?.length);
  if (range) {
    const one = kings.render(ctx, { core, kings: records.kings }, kings.readState(records.kings, { stars: String(range.stars) }));
    assert.deepEqual(ids(one), range.board.map(([id]) => id));
  }
});

test('a file the data doesn’t have is in the slice as null, with no preload, so the client needn’t ask meta.json', async () => {
  const { Store } = await import('../src/kernel/store.ts');
  const page = '<html><head></head><body></body></html>';
  const out = inlineData(page, '/player/1', { packs: { generatedAt: 1, files: { 'packs/core.ptcb': 'CCCCCCCCCC' } }, meta: { generatedAt: 1, files: { 'players/1-head.json': 'HHHHHHHHHH', 'bounties.json': 'BBBBBBBBBB' } } }, 'd/');
  const slice = JSON.parse(out.match(/id="ptc-data">([^<]*)</)[1]);
  assert.equal(slice.meta.files['economy.json'], null);
  assert.ok(!/<link[^>]*economy/.test(out), 'no preload for it');
  let asked = 0;
  const store = new Store('d/', slice, async () => { asked++; return { generatedAt: 1, files: {} }; });
  assert.equal(await store.hasJson('economy.json'), false);
  assert.equal(await store.hasJson('bounties.json'), true);
  assert.equal(asked, 0, 'no manifest fetched');
});

const readPack = (name, read) => {
  const bytes = fs.readFileSync(path.join(dir, 'packs', name));
  return read(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};
const pressed = page => [...page.matchAll(/data-ranked-view="(\w+)" aria-pressed="true"/g)].map(m => m[1]);
const options = page => [...page.matchAll(/<option value="(\d+)" ?(selected)?>/g)].map(m => [Number(m[1]), Boolean(m[2])]);

test('the Ranked tab’s switch: the official board, or a year ranked', () => {
  assert.equal(rankedYears.yearParam('2024'), 2024);
  assert.equal(rankedYears.yearParam('24'), null);
  assert.equal(rankedYears.yearParam(undefined), null);
  const ctx = ctxFor('en', Date.UTC(2026, 0, 1) / 1000);
  const page = String(rankedYears.render(ctx, { core: null, years: null }, rankedYears.readState(2025, {})));
  assert.deepEqual(pressed(page), ['years']);
  assert.deepEqual(options(page), [[2025, true]], 'the year asked for, even with no data for it');
  assert.match(page, /The boards by year ranked arrive with the next data update\./);
  assert.match(page, /<a href="\/rankings\/ranked" class="active" aria-current="page">Ranked<\/a>/);
});

test('a year’s board: the pack’s rows in order, the years newest first, in both languages', { skip: skip || (!fs.existsSync(path.join(dir, 'packs', 'years.ptcb')) && 'no years pack') }, () => {
  const core = readPack('core.ptcb', readCore);
  const years = readPack('years.ptcb', readYears);
  const ctx = ctxFor('en', core.info.generatedAt[0]);
  const official = String(render(ctx, core, readState('ranked', {})));
  assert.deepEqual(pressed(official), ['official']);
  assert.deepEqual(options(official), []);
  const year = years.years.year[0];
  const { from, count } = rankedYears.boardOf(years, year);
  const page = String(rankedYears.render(ctx, { core, years }, rankedYears.readState(year, {})));
  assert.deepEqual(pressed(page), ['years']);
  assert.deepEqual(options(page), [...years.years.year].map(y => [y, y === year]));
  assert.deepEqual([...page.matchAll(/<td class="cell-player"><a class="player" href="\/player\/(\d+)"/g)].map(m => Number(m[1])), [...years.rows.id.slice(from, from + count)]);
  assert.match(page, new RegExp(`placeholder="Search ${count} players"`));
  // The first three have the plate, the rest a bare number.
  assert.deepEqual([...page.matchAll(/<td class="rank">(?:<span class="pos pos-(\d)">#\1|<span class="place-n">(\d+))<\/span><\/td>/g)].map(m => Number(m[1] ?? m[2])), Array.from({ length: count }, (_, i) => i + 1));
  assert.equal(rankedYears.title(ctx, year), `Ranked ${year} leaderboard`);
  // The filter: rows that don't match are hidden in the first paint.
  const first = core.players.name.at(core.players.id.indexOf(years.rows.id[from]));
  const filtered = rowsOf(String(rankedYears.render(ctx, { core, years }, rankedYears.readState(year, { q: first.toUpperCase() }))));
  assert.ok(filtered.filter(r => !r.cls.split(' ').includes('hidden')).every(r => r.name.includes(first.toLowerCase())));
  // A year with no board says so; Portuguese draws the same board in the visitor's language.
  assert.match(String(rankedYears.render(ctx, { core, years }, rankedYears.readState(1990, {}))), /Nobody has pp from maps ranked in 1990 yet\./);
  const pt = String(rankedYears.render(ctxFor('pt', core.info.generatedAt[0]), { core, years }, rankedYears.readState(year, {})));
  assert.ok(pt.includes(`>${PT['By year ranked']}</button>`));
  assert.ok(pt.includes(PT['Ranked {year} leaderboard'].replace('{year}', year)));
});
