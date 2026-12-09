// Tests for players' regions: the list (regions/regions.js), the endpoints (regions/api.js through
// functions/api/regions/*) against a real SQLite database behind the D1 stand-in, with the site's players faked (global
// fetch is swapped out), and the starting regions from osu!world (regions/osuworld.js), also faked. Run: npm test

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from '../tools/lib/d1-sqlite.mjs';
import { onRequestGet as listRoute } from '../functions/api/regions/index.js';
import { onRequestPut as mineRoute } from '../functions/api/regions/mine.js';
import { makeSession } from '../signin/session.js';
import { forgetData } from '../top10/data.js';
import { ISLANDS, REGIONS, REGION_CODES, isRegion, regionName } from './regions.js';
import * as store from './store.js';
import { OSUWORLD_REGIONS, osuWorldRegions, seedSql } from './osuworld.js';

const SECRET = 'shh-secret';
const BASE = 'https://ptcatch.com';
const DATA = 'https://data.example/';
const ANA = 111, BEA = 222, OUTSIDER = 999;

let dataUp;
beforeEach(() => {
  forgetData();
  dataUp = true;
  globalThis.fetch = async input => {
    const url = String(input);
    if (!dataUp || !url.startsWith(DATA)) return new Response(null, { status: 404 });
    const path = url.slice(DATA.length);
    if (path === 'meta.json') return Response.json({ generatedAt: 1, files: { 'players.json': 'PlayersAbc' } });
    if (/^players\.\w+\.json$/.test(path)) return Response.json([ANA, BEA].map(id => ({ id, name: `P${id}` })));
    return new Response(null, { status: 404 });
  };
});

const envWith = (extra = {}) => ({ ECONOMY: sqliteD1(), OSU_CLIENT_SECRET: SECRET, DATA_URL: DATA, ...extra });
async function call(route, path, { method = 'GET', as, body, raw } = {}, env) {
  const headers = as ? { Authorization: `Bearer ${await makeSession(SECRET, as)}` } : {};
  const request = new Request(BASE + path, { method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const res = await route({ request, env, params: {} });
  return { status: res.status, body: await res.json(), cache: res.headers.get('Cache-Control') };
}
const everyone = env => call(listRoute, '/api/regions', {}, env);
const pick = (env, as, region) => call(mineRoute, '/api/regions/mine', { method: 'PUT', as, body: { region } }, env);

test('the list: 18 districts and the 2 autonomous regions, each code fit for an address and used once', () => {
  assert.equal(REGIONS.length, 20);
  assert.equal(new Set(REGION_CODES).size, 20);
  for (const [code, name] of REGIONS) {
    assert.match(code, /^[a-z]+(-[a-z]+)*$/);
    assert.ok(name);
  }
  assert.deepEqual(REGION_CODES.filter(code => ISLANDS.includes(code)), ['acores', 'madeira']);
  assert.deepEqual(REGION_CODES.slice(-2), ISLANDS);
  // The districts in the order a Portuguese reader expects: by name.
  const districts = REGIONS.filter(([code]) => !ISLANDS.includes(code)).map(([, name]) => name);
  assert.deepEqual(districts, [...districts].sort(new Intl.Collator('pt').compare));
});

test('a region’s name: its own, and the English one where English has another', () => {
  assert.equal(regionName('porto', 'pt'), 'Porto');
  assert.equal(regionName('porto', 'en'), 'Porto');
  assert.equal(regionName('lisboa', 'pt'), 'Lisboa');
  assert.equal(regionName('lisboa', 'en'), 'Lisbon');
  assert.equal(regionName('acores', 'en'), 'Azores');
  assert.equal(regionName('evora', 'en'), 'Évora');
  assert.equal(regionName('narnia', 'en'), '');
  assert.equal(isRegion('porto'), true);
  for (const bad of ['Porto', 'narnia', '', null, undefined, 3, ['porto'], 'constructor', 'toString']) assert.equal(isRegion(bad), false, String(bad));
});

test('nobody has a region until they pick one; picking one shows it to everyone', async () => {
  const env = envWith();
  assert.deepEqual(await everyone(env), { status: 200, body: { regions: {}, imported: [] }, cache: 'no-store' });
  assert.deepEqual((await pick(env, ANA, 'porto')), { status: 200, body: { region: 'porto' }, cache: 'no-store' });
  assert.equal((await pick(env, BEA, 'acores')).status, 200);
  assert.deepEqual((await everyone(env)).body, { regions: { [ANA]: 'porto', [BEA]: 'acores' }, imported: [] });
});

test('a player changes their region, or clears it; picking what they have writes nothing', async () => {
  const env = envWith();
  await store.write(env.ECONOMY, ANA, 'porto', 1000);
  await store.write(env.ECONOMY, ANA, 'porto', 2000);
  assert.deepEqual({ ...env.ECONOMY.sqlite.prepare('SELECT region, updated FROM player_regions WHERE osu_id = ?').get(ANA) }, { region: 'porto', updated: 1000 });
  assert.equal((await pick(env, ANA, 'braga')).status, 200);
  assert.equal(await store.read(env.ECONOMY, ANA), 'braga');
  assert.deepEqual((await pick(env, ANA, null)).body, { region: null });
  assert.equal(await store.read(env.ECONOMY, ANA), null);
  assert.deepEqual((await everyone(env)).body, { regions: {}, imported: [] });
  // Clearing what was never set is fine too.
  assert.equal((await pick(env, BEA, null)).status, 200);
});

test('only a signed-in PT player picks, and only their own, from the list', async () => {
  const env = envWith();
  assert.deepEqual(await call(mineRoute, '/api/regions/mine', { method: 'PUT', body: { region: 'porto' } }, env).then(r => [r.status, r.body.code]), [401, 'sign_in']);
  assert.deepEqual(await pick(env, OUTSIDER, 'porto').then(r => [r.status, r.body.code]), [403, 'not_pt']);
  for (const bad of ['Porto', 'narnia', '', 3, undefined, ['porto'], { code: 'porto' }]) {
    assert.deepEqual(await pick(env, ANA, bad).then(r => [r.status, r.body.code]), [400, 'bad_region'], JSON.stringify(bad));
  }
  for (const raw of ['', 'porto', '[]', '"porto"', JSON.stringify({ region: 'porto', pad: 'x'.repeat(300) })]) {
    assert.deepEqual(await call(mineRoute, '/api/regions/mine', { method: 'PUT', as: ANA, raw }, env).then(r => [r.status, r.body.code]), [400, 'bad_region'], raw.slice(0, 20));
  }
  // Someone else's id in the body changes nothing: the session says whose region it is.
  await call(mineRoute, '/api/regions/mine', { method: 'PUT', as: ANA, body: { region: 'faro', osuId: BEA } }, env);
  assert.deepEqual((await everyone(env)).body.regions, { [ANA]: 'faro' });
});

test('when the site’s players can’t be read, nothing is kept', async () => {
  const env = envWith();
  dataUp = false;
  assert.deepEqual(await pick(env, ANA, 'porto').then(r => [r.status, r.body.code]), [503, 'data_unavailable']);
  assert.deepEqual((await everyone(env)).body.regions, {});
});

test('a copy of the site without the database or sessions answers 503', async () => {
  assert.deepEqual(await everyone({}).then(r => [r.status, r.body.code]), [503, 'not_here']);
  assert.deepEqual(await pick({ ECONOMY: sqliteD1() }, ANA, 'porto').then(r => [r.status, r.body.code]), [503, 'not_here']);
  assert.deepEqual(await pick({ OSU_CLIENT_SECRET: SECRET }, ANA, 'porto').then(r => [r.status, r.body.code]), [503, 'not_here']);
});

test('a region taken off the list is left out, though its row stays', async () => {
  const env = envWith();
  await pick(env, ANA, 'porto');
  env.ECONOMY.sqlite.prepare('INSERT INTO player_regions (osu_id, region, updated) VALUES (?, ?, ?)').run(BEA, 'olivenca', 1);
  assert.deepEqual((await everyone(env)).body.regions, { [ANA]: 'porto' });
  assert.equal(await store.read(env.ECONOMY, BEA), null);
});

// ---- Starting regions from osu!world -------------------------------------------------------------------------------

/** osu!world, faked: each region's players by mode, ten to a page as it serves them. */
function fakeOsuWorld(world) {
  const asked = [];
  const fetchJson = async url => {
    asked.push(url);
    const m = /^https:\/\/osuworld\.octo\.moe\/api\/PT\/(\w+)\/top\/(\w+)\?page=(\d+)$/.exec(url);
    assert.ok(m, url);
    const all = world[m[1]]?.[m[2]] ?? [];
    const page = Number(m[3]);
    return { top: all.slice((page - 1) * 10, page * 10).map(id => ({ id, username: `P${id}`, mode: m[2], rank: 1, pp: 1, status: null })), pages: Math.max(1, Math.ceil(all.length / 10)) };
  };
  return { asked, fetchJson };
}

test('osu!world: each of its seven regions gives a starting region, read in every mode and on every page', async () => {
  assert.deepEqual(Object.fromEntries(OSUWORLD_REGIONS), {
    PT11: 'porto', PT16: 'leiria', PT17: 'lisboa', PT18: 'santarem', PT15: 'faro', PT20: 'acores', PT30: 'madeira',
  });
  for (const [, ours] of OSUWORLD_REGIONS) assert.ok(isRegion(ours));
  const catchers = Array.from({ length: 23 }, (_, i) => 1000 + i);
  const { asked, fetchJson } = fakeOsuWorld({
    PT15: { fruits: catchers, osu: [1000, 5000] }, PT20: { mania: [ANA] }, PT30: { fruits: [BEA], taiko: [BEA] },
    PT11: { fruits: [7777] }, PT17: { osu: [8888] }, // several districts each: their players start in the likeliest
  });
  let pauses = 0;
  const regions = await osuWorldRegions(fetchJson, { pause: async () => { pauses++; } });
  assert.equal(Object.keys(regions).length, 28);
  assert.equal(regions[1022], 'faro');
  assert.equal(regions[5000], 'faro');
  assert.equal(regions[ANA], 'acores');
  assert.equal(regions[BEA], 'madeira');
  assert.equal(regions[7777], 'porto');
  assert.equal(regions[8888], 'lisboa');
  assert.ok(asked.includes('https://osuworld.octo.moe/api/PT/PT15/top/fruits?page=3'));
  assert.ok(!asked.includes('https://osuworld.octo.moe/api/PT/PT15/top/fruits?page=4'));
  // 7 regions x 4 modes, one page each but the Algarve's catch (3).
  assert.equal(asked.length, 30);
  assert.equal(pauses, asked.length);
  // An answer that isn't a list of players stops the import instead of importing half of it.
  await assert.rejects(osuWorldRegions(async () => ({ error: 'unknown_region' })), /a list of players/);
  await assert.rejects(osuWorldRegions(async () => { throw new Error('HTTP 500'); }), /HTTP 500/);
});

test('an import gives players a starting region, and never changes one a player picked', async () => {
  const env = envWith();
  const db = env.ECONOMY;
  await pick(env, ANA, 'porto');
  assert.equal(await store.importRegions(db, { [ANA]: 'faro', [BEA]: 'acores', [OUTSIDER]: 'madeira', 0: 'faro', 5: 'narnia' }, 'osuworld', 1000), 2);
  assert.deepEqual((await everyone(env)).body, { regions: { [ANA]: 'porto', [BEA]: 'acores', [OUTSIDER]: 'madeira' }, imported: [BEA, OUTSIDER] });
  // The same import again writes nothing; one where a player has moved follows them.
  assert.equal(await store.importRegions(db, { [BEA]: 'acores', [OUTSIDER]: 'madeira' }, 'osuworld', 2000), 0);
  assert.equal(await store.importRegions(db, { [BEA]: 'madeira' }, 'osuworld', 3000), 1);
  assert.equal(await store.read(db, BEA), 'madeira');
  // Once the player says so themself, it's theirs: picking the same region counts, and so does picking none.
  await pick(env, BEA, 'madeira');
  assert.deepEqual((await everyone(env)).body.imported, [OUTSIDER]);
  assert.equal(await store.importRegions(db, { [BEA]: 'faro' }, 'osuworld', 4000), 0);
  assert.equal(await store.read(db, BEA), 'madeira');
  await pick(env, BEA, null);
  assert.equal(await store.importRegions(db, { [BEA]: 'faro' }, 'osuworld', 5000), 0);
  assert.equal(await store.read(db, BEA), null);
  assert.deepEqual((await everyone(env)).body, { regions: { [ANA]: 'porto', [OUTSIDER]: 'madeira' }, imported: [OUTSIDER] });
});

test('the import as SQL does what the import does, on a database that has no table yet', async () => {
  const sql = seedSql({ [BEA]: 'acores', [ANA]: 'faro', 9: "x'; DROP TABLE player_regions; --" }, 1234.9, { tableSql: store.TABLE_SQL, importSql: store.IMPORT_SQL });
  assert.equal(sql.trim().split('\n').length, 3);
  assert.doesNotMatch(sql, /DROP/);
  const db = sqliteD1();
  db.sqlite.exec(sql);
  assert.deepEqual(db.sqlite.prepare('SELECT osu_id, region, source, updated FROM player_regions ORDER BY osu_id').all().map(r => ({ ...r })),
    [{ osu_id: ANA, region: 'faro', source: 'osuworld', updated: 1234 }, { osu_id: BEA, region: 'acores', source: 'osuworld', updated: 1234 }]);
  // Over a player's own pick, and run twice: nothing changes.
  await store.write(db, ANA, 'braga', 2000);
  db.sqlite.exec(sql);
  assert.equal(await store.read(db, ANA), 'braga');
  assert.deepEqual((await store.all(db)).imported, [BEA]);
});
