// node --test web/test/regions.test.mjs
// Players' regions on the pages: the picker and the filter (ui/regions.ts), Settings' region, and, drawn in Node from
// an export's core pack (skipped without, as web/test/rankings.test.mjs is), the leaderboards cut down to a region, the
// players list, the regions' board on Records and a profile's line. The endpoints are regions/regions.test.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCore } from '../src/gen/packs.ts';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { regionCounts, regionFilter, regionHref, regionName, regionOptions, regionParam } from '../src/ui/regions.ts';
import * as rankings from '../src/views/rankings.ts';
import * as players from '../src/views/players.ts';
import * as records from '../src/views/records.ts';
import * as settings from '../src/views/settings.ts';
import * as player from '../src/views/player.ts';
import { REGION_CODES } from '../../regions/regions.js';
import { PT } from '../../assets/js/core/pt.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.resolve(process.env.PTCATCH_DATA ?? path.join(repo, 'data'));
const skip = !fs.existsSync(path.join(dir, 'packs', 'core.ptcb')) && `no packs in ${dir}`;

const json = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
let core = null;
const coreOf = () => {
  if (core) return core;
  const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
  return (core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
};
const ctxFor = (lang, { me = null, now = 1_800_000_000 } = {}) => {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me };
};
const en = ctxFor('en');
const pt = ctxFor('pt');

/** A select's options as "value:label", the chosen one ending ":on". */
const optionsOf = html => [...String(html).matchAll(/<option value="([^"]*)"( selected)?>([^<]*)<\/option>/g)].map(([, value, on, label]) => `${value}:${label}${on ? ':on' : ''}`);
/** A leaderboard's rows as drawn: its rank cell, name and whether it's hidden. */
const boardRowsOf = page => [...String(page).matchAll(/<tr( class="([^"]*)")? data-i="\d+" data-name="([^"]*)">\s*<td class="rank">(?:<span class="pos pos-\d">#|<span class="place-n">)(\d+)<\/span><\/td>/g)]
  .map(m => ({ hidden: (m[2] ?? '').split(' ').includes('hidden'), name: m[3], rank: Number(m[4]) }));
const idOf = (c, row) => c.players.id[row];

test('a region’s name follows the page’s language, and an address’s region is one on the list or none', () => {
  assert.equal(regionName(en, 'lisboa'), 'Lisbon');
  assert.equal(regionName(pt, 'lisboa'), 'Lisboa');
  assert.equal(regionName(en, 'acores'), 'Azores');
  assert.equal(regionName(pt, 'acores'), 'Açores');
  assert.equal(regionName(en, 'viana-do-castelo'), 'Viana do Castelo');
  assert.equal(regionParam('porto'), 'porto');
  for (const bad of [undefined, '', 'Porto', 'narnia', 'constructor']) assert.equal(regionParam(bad), '');
  assert.equal(regionHref('porto'), '/rankings/converts?region=porto');
  assert.equal(regionHref('porto', 'ranked'), '/rankings/ranked?region=porto');
});

test('the picker lists every region, districts and autonomous regions apart, under “Not set”', () => {
  const html = String(regionOptions(en, 'porto', 'Not set'));
  const options = optionsOf(html);
  assert.equal(options.length, 21);
  assert.equal(options[0], ':Not set');
  assert.deepEqual(options.slice(1).map(o => o.split(':')[0]), REGION_CODES);
  assert.deepEqual(options.filter(o => o.endsWith(':on')), ['porto:Porto:on']);
  assert.deepEqual([...html.matchAll(/<optgroup label="([^"]*)">/g)].map(m => m[1]), ['Districts', 'Autonomous regions']);
  assert.match(html, /<optgroup label="Autonomous regions"><option value="acores">Azores<\/option><option value="madeira">Madeira<\/option><\/optgroup>/);
  assert.deepEqual(optionsOf(regionOptions(pt, '', PT['Not set'])).filter(o => o.endsWith(':on')), [':Não indicada:on']);
  assert.deepEqual([...String(regionOptions(pt, '', 'x')).matchAll(/<optgroup label="([^"]*)">/g)].map(m => m[1]), ['Distritos', 'Regiões autónomas']);
});

test('a list’s filter offers the regions someone is from, with how many, and the one asked for', () => {
  const counts = new Map([['porto', 12], ['acores', 1234]]);
  assert.deepEqual(optionsOf(regionFilter(en, 'region', '', counts)), [':All regions:on', 'porto:Porto (12)', 'acores:Azores (1,234)']);
  assert.deepEqual(optionsOf(regionFilter(pt, 'region', 'beja', counts)), [':Todas as regiões', 'beja:Beja (0):on', 'porto:Porto (12)', 'acores:Açores (1234)']);
  assert.match(String(regionFilter(en, 'region', '', counts)), /^<select class="select" id="region" aria-label="Region">/);
  // Nobody from anywhere, and nothing asked for: no filter at all.
  assert.equal(regionFilter(en, 'region', '', new Map()), '');
});

test('Settings: a signed-in player picks their region; a starting one from osu!world says so', () => {
  const PLAYERS = { rows: 1, id: [3821475], name: { at: () => 'Tris' }, avatar64: { at: () => '' }, avatar128: { at: () => '' }, colour: [0], colourUntil: [0] };
  const DATA = { mapLinks: 'ptcatch', lang: null, browserLang: 'en', volume: 0.5, motion: null, deviceReduced: false, account: null, signInHere: true, block: '' };
  const page = (ctx, account) => String(settings.render(ctx, { ...DATA, account: account && { players: PLAYERS, row: 0, shield: null, ...account } }));
  const me = ctxFor('en', { me: 3821475 });
  // Signed out, or a copy of the site that keeps no regions: no picker.
  assert.doesNotMatch(page(en, null), /id="region"/);
  assert.doesNotMatch(page(me, { region: null }), /id="region"/);

  const unset = page(me, { region: '' });
  assert.match(unset, /<section class="setting" id="region">\s*<h3 id="region-h">Region<\/h3><span class="saved" aria-hidden="true">Saved\.<\/span>/);
  assert.match(unset, /<select class="select" id="region-pick" aria-labelledby="region-h" aria-describedby="region-note" data-was="">/);
  assert.deepEqual(optionsOf(unset).filter(o => o.endsWith(':on')), [':Not set:on']);
  assert.match(unset, /where anyone can see it/);
  assert.match(unset, /<p class="shop-error" id="region-error" role="alert" hidden><\/p>/);
  assert.doesNotMatch(unset, /osuworld/);
  // The account's own section: after who you are, before the shield.
  const withShield = page(me, { region: 'faro', shield: true });
  assert.ok(withShield.indexOf('data-signout') < withShield.indexOf('id="region"') && withShield.indexOf('id="region"') < withShield.indexOf('id="shield"'));
  assert.match(withShield, /data-was="faro"/);
  assert.deepEqual(optionsOf(withShield).filter(o => o.endsWith(':on')), ['faro:Faro:on']);

  const seeded = page(me, { region: 'faro', regionImported: true });
  assert.match(seeded, /<span id="region-from">This one comes from your <a href="https:\/\/osuworld\.octo\.moe\/" target="_blank" rel="noopener">osu!world<\/a> profile: change it here if it’s wrong\.<\/span>/);
  // Nothing to say about where "none" came from.
  assert.doesNotMatch(page(me, { region: '', regionImported: true }), /region-from/);
  const inPt = page(ctxFor('pt', { me: 3821475 }), { region: 'lisboa', regionImported: true });
  assert.match(inPt, /<h3 id="region-h">Região<\/h3>/);
  assert.deepEqual(optionsOf(inPt).filter(o => o.endsWith(':on')), ['lisboa:Lisboa:on']);
  assert.match(inPt, /Esta vem do teu perfil no <a [^>]*>osu!world<\/a>/);
});

test('a leaderboard without regions is the board as it was', { skip }, () => {
  const c = coreOf();
  for (const slug of ['converts', 'loved', 'ranked']) {
    const state = rankings.readState(slug, {});
    assert.equal(state.region, '');
    const page = String(rankings.render(en, c, state));
    assert.match(page, /<span class="slot" id="region-slot"><\/span>/);
    assert.doesNotMatch(page, /id="region"/);
    // A region in the address with no regions to go by: everyone, as if it weren't there.
    const asked = rankings.readState(slug, { region: 'porto' });
    assert.equal(asked.region, 'porto');
    assert.deepEqual(boardRowsOf(rankings.render(en, c, asked)), boardRowsOf(page));
    assert.doesNotMatch(String(rankings.render(en, c, asked)), /\?region=/);
  }
});

test('a leaderboard cut down to a region: only its players, placed among themselves, and the tabs keep it', { skip }, () => {
  const c = coreOf();
  for (const [slug, cat] of [['converts', 'c'], ['loved', 'u'], ['ranked', 'r']]) {
    const board = rankings.boardRows(c, cat);
    if (board.length < 6) continue;
    // Every other player of the board's first six is from Porto, the 2nd from the Azores.
    const porto = [board[0], board[2], board[4]];
    const regions = new Map([...porto.map(row => [idOf(c, row), 'porto']), [idOf(c, board[1]), 'acores']]);

    const whole = String(rankings.render(en, c, rankings.readState(slug, {}), Infinity, regions));
    assert.deepEqual(optionsOf(whole.match(/<select class="select" id="region"[\s\S]*?<\/select>/)[0]), [':All regions:on', 'porto:Porto (3)', 'acores:Azores (1)']);
    assert.equal(boardRowsOf(whole).length, board.length);
    assert.match(whole, /<a href="\/rankings\/loved"/);

    const state = rankings.readState(slug, { region: 'porto', legends: '1' });
    const cut = String(rankings.render(en, c, state, Infinity, regions));
    const shown = boardRowsOf(cut).filter(r => !r.hidden);
    assert.deepEqual(shown.map(r => r.rank), [1, 2, 3], slug);
    assert.deepEqual(shown.map(r => r.name), porto.map(row => c.players.name.at(row).toLowerCase()));
    assert.equal(boardRowsOf(cut).length, board.length);
    assert.match(cut, /<p class="result-count" id="count">3 players<\/p>/);
    assert.deepEqual(optionsOf(cut.match(/<select class="select" id="region"[\s\S]*?<\/select>/)[0]), [':All regions', 'porto:Porto (3):on', 'acores:Azores (1)']);
    // The three boards a region applies to keep it; the others have no regions.
    assert.deepEqual([...cut.matchAll(/<a href="(\/rankings\/[^"]*)" class="/g)].map(m => m[1]),
      ['/rankings/converts?region=porto', '/rankings/loved?region=porto', '/rankings/ranked?region=porto', '/rankings/mods', '/rankings/plays', '/rankings/kings']);
    assert.equal(rankings.title(en, slug, 'porto'), `${rankings.title(en, slug)}: Porto`);
    assert.equal(rankings.title(pt, slug, 'lisboa'), `${rankings.title(pt, slug)}: Lisboa`);

    // The search counts within the region.
    const name = c.players.name.at(porto[1]);
    const searched = String(rankings.render(en, c, rankings.readState(slug, { region: 'porto', q: name }), Infinity, regions));
    assert.ok(boardRowsOf(searched).filter(r => !r.hidden).every(r => r.name.includes(name.toLowerCase())));
    assert.match(searched, /id="count">\d of 3 players</);
    assert.equal(boardRowsOf(searched).find(r => r.name === name.toLowerCase()).rank, 2);

    // A region nobody on the board is from says so, with the way back.
    const empty = String(rankings.render(en, c, rankings.readState(slug, { region: 'beja' }), Infinity, regions));
    assert.equal(boardRowsOf(empty).filter(r => !r.hidden).length, 0);
    assert.match(empty, /<div id="board-empty"><div class="empty"><p>Nobody on this leaderboard is from Beja yet\.<\/p><button class="btn btn-small" type="button" data-clear>Clear filters<\/button><\/div><\/div>/);
    assert.deepEqual(optionsOf(empty.match(/<select class="select" id="region"[\s\S]*?<\/select>/)[0]), [':All regions', 'beja:Beja (0):on', 'porto:Porto (3)', 'acores:Azores (1)']);
    assert.match(String(rankings.render(pt, c, rankings.readState(slug, { region: 'beja' }), Infinity, regions)), /Ainda ninguém nesta classificação tem a região Beja\./);
  }
});

test('the rank cell: the place on the board, or in the region it’s cut down to', { skip }, () => {
  const c = coreOf();
  const board = rankings.boardRows(c, 'c');
  const regions = new Map([[idOf(c, board[3]), 'faro'], [idOf(c, board[7]), 'faro']]);
  assert.equal(rankings.regionCut(c, 'c', '', regions), null);
  assert.equal(rankings.regionCut(c, 'c', 'faro', null), null);
  const cut = rankings.regionCut(c, 'c', 'faro', regions);
  assert.equal(cut.size, 2);
  assert.deepEqual([cut.place[0], cut.place[3], cut.place[7]], [0, 1, 2]);
  assert.equal(rankings.rankText(c, 'c', 7, cut), 2);
  assert.equal(rankings.rankText(c, 'c', 7, null), c.players.rankC[board[7]]);
  assert.equal(rankings.rankText(c, 'r', 4, null), 5);
  assert.equal(rankings.tabHref('converts', 'faro'), '/rankings/converts?region=faro');
  assert.equal(rankings.tabHref('kings', 'faro'), '/rankings/kings');
  assert.equal(rankings.tabHref('ranked'), '/rankings/ranked');
});

test('the players list: each card names the player’s region, and the list can be cut down to one', { skip }, () => {
  const c = coreOf();
  const all = players.visibleRows(c, '', 'cv');
  const regions = new Map([[idOf(c, all[0]), 'braga'], [idOf(c, all[1]), 'madeira'], [idOf(c, all[60]), 'braga']]);
  assert.deepEqual(regionCounts(regions, c.players), new Map([['braga', 2], ['madeira', 1]]));

  // Without regions: the page as it was.
  const plain = String(players.render(en, c, players.readState({})));
  assert.doesNotMatch(plain, /card-region|id="region"/);
  assert.match(plain, /<span class="slot" id="region-slot"><\/span>/);
  assert.deepEqual(players.visibleRows(c, '', 'cv', 'braga', null), all);

  const page = String(players.render(en, c, players.readState({}), regions));
  assert.deepEqual(optionsOf(page.match(/<select class="select" id="region"[\s\S]*?<\/select>/)[0]), [':All regions:on', 'braga:Braga (2)', 'madeira:Madeira (1)']);
  assert.equal([...page.matchAll(/<span class="card-region">([^<]*)<\/span>/g)].map(m => m[1]).join(), 'Braga,Madeira');
  assert.match(page, /<span class="card-region">Braga<\/span><span class="sep-dot" aria-hidden="true"> · <\/span><span class="sr-only">, <\/span>/);

  const state = players.readState({ region: 'braga' });
  assert.equal(state.region, 'braga');
  assert.deepEqual(players.visibleRows(c, '', 'cv', 'braga', regions), [all[0], all[60]]);
  const cut = String(players.render(en, c, state, regions));
  assert.equal(cut.split('<a class="card card-link"').length - 1, 2);
  assert.match(cut, new RegExp(`<p class="result-count" id="count">2 of ${en.fmt.num(c.players.rows)} players</p>`));
  // A region nobody is from, and a search within one that finds nobody.
  assert.match(String(players.render(en, c, players.readState({ region: 'beja' }), regions)), /<p>No player is from Beja yet\.<\/p><button class="btn btn-small" type="button" data-clear>/);
  assert.match(String(players.render(en, c, players.readState({ region: 'braga', q: 'zzzzqq' }), regions)), /<p>No player from Braga has a name containing “zzzzqq”\.<\/p>/);
  assert.match(String(players.render(en, c, players.readState({ q: 'zzzzqq' }), regions)), /<p>No player’s name contains “zzzzqq”\.<\/p>/);
  assert.match(String(players.render(pt, c, players.readState({ region: 'beja' }), regions)), /Ainda não há jogadores com a região Beja\./);
});

test('Records: the regions’ board, by official pp, each with its players and its best', { skip }, () => {
  const c = coreOf();
  const data = { core: c, records: json('records.json'), economy: null };
  const byPp = rankings.boardRows(c, 'r');
  // The official #1 and #5 are from Lisbon, #2 from Porto; someone not on the site is from Faro.
  const regions = new Map([[idOf(c, byPp[0]), 'lisboa'], [idOf(c, byPp[4]), 'lisboa'], [idOf(c, byPp[1]), 'porto'], [1, 'faro']]);
  const rows = records.regionRows(c.players, regions);
  assert.deepEqual(rows.map(r => [r.code, r.players, r.best]), [['lisboa', 2, byPp[0]], ['porto', 1, byPp[1]]]);
  assert.equal(rows[0].pp, c.players.pp[byPp[0]] + c.players.pp[byPp[4]]);

  // A copy of the site that keeps no regions: no board, and no link to one.
  const without = String(records.render(en, data));
  assert.doesNotMatch(without, /id="regions"|at=regions/);

  const page = String(records.render(en, { ...data, regions }));
  assert.match(page, /<a href="\/records\?at=regions">Regions<\/a>/);
  const section = page.match(/<section class="section" id="regions">([\s\S]*?)<\/section>/)[1];
  assert.match(section, /Pick yours in <a href="\/settings#region">Settings<\/a>\./);
  assert.deepEqual([...section.matchAll(/<th[^>]*scope="col">([^<]*)<\/th>/g)].map(m => m[1]), ['#', 'Region', 'Players', 'Official pp', 'Best player']);
  assert.deepEqual([...section.matchAll(/<td class="rank"><span class="pos pos-\d">#(\d+)<\/span><\/td>\s*<td><a href="([^"]*)">([^<]*)<\/a><\/td>\s*<td class="num">(\d+)<\/td>/g)].map(m => m.slice(1)),
    [['1', '/rankings/ranked?region=lisboa', 'Lisbon', '2'], ['2', '/rankings/ranked?region=porto', 'Porto', '1']]);
  assert.ok(section.includes(`href="/player/${idOf(c, byPp[0])}"`) && section.includes(`href="/player/${idOf(c, byPp[1])}"`));
  assert.ok(!section.includes(`href="/player/${idOf(c, byPp[4])}"`));
  // The board sits after the collectors, as its link does.
  assert.ok(page.indexOf('id="collectors"') < page.indexOf('id="regions"') && page.indexOf('id="regions"') < page.indexOf('id="when"'));

  // Before anyone has a region: the way to pick one, and no table.
  const nobody = String(records.render(pt, { ...data, regions: new Map() })).match(/<section class="section" id="regions">([\s\S]*?)<\/section>/)[1];
  assert.match(nobody, /<div class="empty">Ainda ninguém escolheu uma região\.<\/div>/);
  assert.match(nobody, /Escolhe a tua nas <a href="\/settings#region">Definições<\/a>\./);
  assert.doesNotMatch(nobody, /<table/);
});

test('a profile’s line: the player’s region links to its leaderboard, and your own without one offers to add it', { skip }, () => {
  const c = coreOf();
  const id = 6205809;
  const row = [...c.players.id].indexOf(id);
  const data = regions => ({
    id, core: c, row, file: json(`players/${id}-head.json`), records: null, bounties: json('bounties.json'), economy: json('economy.json'), history: null, regions,
  });
  const state = player.readState({ id: String(id) }, {}, { chartOpen: false, signInHere: true });
  const line = (ctx, regions) => String(player.profileLine(ctx, data(regions), state));

  // No regions to go by: the line as it was.
  for (const none of [undefined, null]) assert.doesNotMatch(line(en, none), /region/);
  const from = line(en, new Map([[id, 'lisboa']]));
  assert.match(from, /<a class="region-link" href="\/rankings\/converts\?region=lisboa" title="Lisbon leaderboard">Lisbon<\/a>/);
  assert.match(line(pt, new Map([[id, 'lisboa']])), /title="Classificação: Lisboa">Lisboa<\/a>/);
  assert.match(from, /^<p class="profile-line">/);
  // The whole page carries the same line.
  assert.ok(String(player.render(en, data(new Map([[id, 'lisboa']])), state)).includes(from));

  // Someone else's profile without a region says nothing; your own offers the picker.
  const others = new Map([[1, 'porto']]);
  assert.doesNotMatch(line(en, others), /region/);
  assert.doesNotMatch(line(ctxFor('en', { me: 123 }), others), /region/);
  assert.match(line(ctxFor('en', { me: id }), others), /<a href="\/settings#region">Add your region<\/a>/);
  assert.doesNotMatch(line(ctxFor('en', { me: id }), new Map([[id, 'faro']])), /Add your region/);
  assert.doesNotMatch(line(ctxFor('en', { me: id }), null), /Add your region/);
});
