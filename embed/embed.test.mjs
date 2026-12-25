import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, withData, withHead, pageFor, dataFor, isPreviewBot } from './embed.js';
import { PAGES, matchPage } from '../assets/js/core/routes.js';
import { onRequestGet } from '../functions/[[path]].js';

const INDEX = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const PLAYERS = [
  { id: 19423459, name: '_wb', pp: 9116.17, acc: 99.43, plays: 31926, global: 976, country: 4 },
  { id: 16589307, name: 'Rosa', pp: 4401.2, acc: 99.36, plays: 12254, global: 3284, country: 25 },
];
const MAP = { m: ['Hinoi Team', 'Aishiteru', 'Crusin', 46, 1.13, 4, 5, 4, 4, 135, 71, 134, 1, 0, 'MCXD'], c: 'c', s: [[16589307, 128], [19423459, 100]] };

test('every page has its own title and description', () => {
  const seen = new Set();
  for (const pattern of PAGES) {
    const address = `/${pattern.split('/').filter(k => !k.endsWith('?')).map(k => (k.startsWith(':') ? '1' : k)).join('/')}`;
    const embed = describe(address);
    assert.ok(embed, address);
    assert.ok(embed.title && embed.description.length > 30, address);
    assert.ok(!seen.has(embed.description), `${address} repeats another page's description`);
    seen.add(embed.description);
  }
});

test('sub-pages, moved addresses and unknown ones', () => {
  assert.match(describe('/rankings/plays').title, /^Top plays/);
  assert.match(describe('/challenges/hill').description, /crown/);
  assert.match(describe('/games/higher-lower').title, /^Higher or lower/);
  assert.equal(describe('/dan').title, describe('/challenges/dan').title);
  assert.equal(describe('/rankings/').title, describe('/rankings').title);
  assert.equal(describe('/nope'), null);
  assert.equal(describe('/auth/login'), null);
  assert.equal(describe('/player/1/2/3'), null);
  assert.equal(describe('/map/%E0%A4%A'), null);
});

test('the Top 10 of the year has its own previews (the bot’s announcement links /top10)', () => {
  const hub = describe('/top10');
  assert.equal(hub.title, 'Top 10 of the year · PT Catch');
  assert.match(hub.description, /reveal on 2 January/);
  assert.notEqual(hub.description, describe('/').description);
  assert.match(describe('/top10/vote').title, /^Your ballot/);
  assert.match(describe('/top10/ballots/').title, /^Ballots/);
  assert.match(describe('/top10/plays').title, /^Plays of the year/);
  assert.match(describe('/top10/dossier/19423459/2026').title, /^Dossier/);
  assert.equal(describe('/top10/2025').title, 'Top 10 of 2025 · PT Catch');
  assert.equal(describe('/top10/2024').title, 'Top 10 of 2023–24 · PT Catch');
  assert.equal(describe('/top10/nope'), null);
  assert.equal(describe('/top10/vote/1/2/3'), null);
  assert.equal(describe('/top10s'), null);
  const descriptions = ['/top10', '/top10/vote', '/top10/ballots', '/top10/plays', '/top10/dossier/1', '/top10/2025'].map(a => describe(a).description);
  assert.equal(new Set(descriptions).size, descriptions.length);
});

test('the all-time ballot’s pages have their own previews (§13.11)', () => {
  assert.equal(describe('/top10/vote/alltime').title, 'Your all-time ballot · Top 10 of all time · PT Catch');
  assert.match(describe('/top10/vote/alltime').description, /of all time, legends included/);
  assert.equal(describe('/top10/2026/alltime').title, 'Top 10 of all time, 2026 · PT Catch');
  assert.equal(describe('/top10/2020/alltime/').title, 'Top 10 of all time, 2020 · PT Catch');
  assert.match(describe('/top10/plays/alltime').title, /^Legendary plays/);
  assert.match(describe('/top10/ballots/alltime').title, /^All-time ballots/);
  assert.equal(describe('/top10/dossier/alltime'), null);
  assert.equal(describe('/top10/2026/nope'), null);
  const descriptions = ['/top10/vote/alltime', '/top10/2026/alltime', '/top10/plays/alltime', '/top10/ballots/alltime', '/top10/vote', '/top10/2026'].map(a => describe(a).description);
  assert.equal(new Set(descriptions).size, descriptions.length);
});

test('a player, a map, a recap and a comparison name their subject', () => {
  const player = withData(describe('/player/19423459/best'), { players: PLAYERS });
  assert.equal(player.title, '_wb · PT Catch');
  assert.match(player.description, /#4 in Portugal and #976 in the world · 9,116 pp · 99\.43% accuracy · 31,926 plays/);
  assert.equal(player.image, 'https://a.ppy.sh/19423459');

  const map = withData(describe('/map/128'), { players: PLAYERS, map: MAP });
  assert.equal(map.title, 'Hinoi Team - Aishiteru [Crusin] · PT Catch');
  assert.match(map.description, /^1\.13★ osu!catch map by MCXD\. 2 Portuguese players have scores on it; Rosa holds the #1\.$/);
  assert.equal(map.image, 'https://assets.ppy.sh/beatmaps/46/covers/cover.jpg');

  assert.equal(withData(describe('/recap/16589307/2025'), { players: PLAYERS }).title, 'Rosa in 2025 · PT Catch');
  assert.match(withData(describe('/recap/16589307'), { players: PLAYERS }).description, /^Rosa’s year in osu!catch/);
  assert.equal(withData(describe('/compare/19423459/16589307'), { players: PLAYERS }).title, '_wb vs Rosa · PT Catch');

  const duel = {
    id: 7, ranked: true, bestOf: 5, status: 'finished', stars: [5.9, 6.9], winner: 16589307,
    players: [{ u: 19423459, name: 'old name', pts: 1 }, { u: 16589307, name: 'Rosa', pts: 3 }],
  };
  const duelEmbed = withData(describe('/duel/7'), { players: PLAYERS, duel });
  assert.equal(duelEmbed.title, '_wb vs Rosa · PT Catch');
  assert.match(duelEmbed.description, /^Rosa beat _wb 3–1 in a ranked best of 5 osu!catch duel at 5\.9–6\.9★\./);
  assert.equal(duelEmbed.image, 'https://a.ppy.sh/16589307');
  assert.match(withData(describe('/duel/7'), { players: PLAYERS, duel: { ...duel, status: 'abandoned', winner: null } }).description, /was abandoned at 1–3/);
  assert.equal(describe('/duel/0').kind, undefined);
  // A team duel: each side by its players' names, the teams' points, no one face; a tournament's by its teams' names.
  const team = {
    id: 8, ranked: false, bestOf: 5, status: 'finished', stars: null, winner: null, size: 2, won: 1, teams: [{ name: null, pts: 1 }, { name: null, pts: 3 }],
    players: [{ u: 19423459, name: 'old name', pts: 0, team: 0 }, { u: 5, name: 'Off', pts: 0, team: 0 }, { u: 16589307, name: 'Rosa', pts: 0, team: 1 }, { u: 6, name: 'Away', pts: 0, team: 1 }],
  };
  const teamEmbed = withData(describe('/duel/8'), { players: PLAYERS, duel: team });
  assert.equal(teamEmbed.title, '_wb & Off vs Rosa & Away · PT Catch');
  assert.match(teamEmbed.description, /^Rosa & Away beat _wb & Off 3–1 in a unranked 2v2 best of 5 osu!catch duel\. /);
  assert.equal(teamEmbed.image, describe('/duel/8').image);
  const match = withData(describe('/duel/8'), { players: PLAYERS, duel: { ...team, status: 'forfeit', won: 0, teams: [{ name: 'Prato Cheio', pts: 2 }, { name: 'Fruta', pts: 0 }], tn: { id: 7, match: 12, round: 'w2', name: 'Taça' } } });
  assert.equal(match.title, 'Prato Cheio vs Fruta · PT Catch');
  assert.match(match.description, /^Prato Cheio beat Fruta 2–0 by forfeit in a tournament 2v2 best of 5 osu!catch duel\. /);
  assert.match(withData(describe('/duel/8'), { players: PLAYERS, duel: { ...team, status: 'abandoned', won: null } }).description, /^_wb & Off and Rosa & Away’s unranked 2v2 best of 5 osu!catch duel was abandoned at 1–3\./);
  // A tournament's 1v1 is won by its team; a duel whose players don't make two sides keeps the address-only text.
  const solo = withData(describe('/duel/7'), { players: PLAYERS, duel: { ...duel, ranked: false, winner: 16589307, won: 1, size: 1, teams: [{ name: 'x', pts: 1 }, { name: 'y', pts: 3 }], tn: { id: 7, match: 3, round: null, name: null } } });
  assert.equal(solo.title, '_wb vs Rosa · PT Catch');
  assert.match(solo.description, /^Rosa beat _wb 3–1 in a tournament best of 5 osu!catch duel at 5\.9–6\.9★\./);
  assert.equal(solo.image, 'https://a.ppy.sh/16589307');
  assert.deepEqual(withData(describe('/duel/8'), { players: PLAYERS, duel: { ...team, players: team.players.slice(0, 3) } }), describe('/duel/8'));
  assert.deepEqual(withData(describe('/duel/8'), { players: PLAYERS, duel: { ...team, players: team.players.map(({ team: _, ...p }) => p) } }), describe('/duel/8'));

  // Unknown ids, or no data, keep the address-only text.
  assert.deepEqual(withData(describe('/player/5'), { players: PLAYERS }), describe('/player/5'));
  assert.deepEqual(withData(describe('/map/5'), {}), describe('/map/5'));
});

test('the head gets the preview, once, escaped, with <base>', () => {
  const page = withHead(INDEX, { title: 'A "b" <c> · PT Catch', description: 'x & y', image: 'https://a.ppy.sh/1' }, 'https://ptcatch.com/player/1');
  assert.match(page, /<title>A &quot;b&quot; &lt;c&gt; · PT Catch<\/title>/);
  assert.match(page, /<meta name="description" content="x &amp; y">/);
  assert.match(page, /<meta property="og:title" content="A &quot;b&quot; &lt;c&gt;">/);
  assert.match(page, /<meta property="og:url" content="https:\/\/ptcatch.com\/player\/1">/);
  assert.equal(page.match(/property="og:description"/g).length, 1);
  assert.equal(page.match(/<base href="\/">/g).length, 1);
  assert.ok(page.indexOf('<base') < page.indexOf('assets/css/site.css'));
  assert.doesNotMatch(page, /The front page's link preview/);
});

test('only crawlers wait for data', async () => {
  let fetched = 0;
  const files = { 'meta.json': { files: { 'players.json': 'AAAAAAAAAA', 'maps/0.json': 'BBBBBBBBBB' } }, 'players.AAAAAAAAAA.json': PLAYERS, 'maps/0.BBBBBBBBBB.json': { 128: MAP } };
  const fetchJson = async url => { fetched++; const f = files[url.replace('https://data.test/', '')]; if (!f) throw new Error('404'); return f; };
  const opts = ua => ({ ua, base: 'https://data.test/', fetchJson });

  const human = await pageFor(INDEX, 'https://ptcatch.com/player/16589307', opts('Mozilla/5.0 Firefox/140.0'));
  assert.match(human, /<title>Player · PT Catch<\/title>/);
  assert.equal(fetched, 0);

  const bot = await pageFor(INDEX, 'https://ptcatch.com/map/128', opts('Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)'));
  assert.match(bot, /<title>Hinoi Team - Aishiteru \[Crusin\] · PT Catch<\/title>/);
  assert.match(bot, /summary_large_image/);

  assert.equal(await pageFor(INDEX, 'https://ptcatch.com/nope', opts('Discordbot')), null);
  assert.deepEqual(await dataFor({ kind: 'player', id: 1 }, 'https://data.test/', () => Promise.reject(new Error('down'))), {});
  assert.ok(isPreviewBot('Mozilla/5.0 (compatible; Discordbot/2.0)'));
  assert.ok(!isPreviewBot('Mozilla/5.0 (Windows NT 10.0) Chrome/140'));
});

test('an address that is no page: its file, else index.html with status 404 to a browser opening it', async () => {
  const env = { ASSETS: { fetch: async () => new Response(INDEX, { headers: { 'X-Frame-Options': 'DENY', ETag: '"1"', 'Content-Length': '9' } }) } };
  const ask = (path, accept, file = new Response('404.html', { status: 404 })) =>
    onRequestGet({ request: new Request(`https://ptcatch.com${path}`, { headers: { Accept: accept } }), env, next: async () => file });
  const browser = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

  for (const path of ['/nope', '/team', '/player/1/2/3', '/old.php']) {
    const res = await ask(path, browser), text = await res.text();
    assert.equal(res.status, 404, path);
    assert.match(text, /<title>Page not found · PT Catch<\/title>/);
    assert.match(text, /<base href="\/">/);
    assert.doesNotMatch(text, /og:url/);
    assert.deepEqual(['X-Frame-Options', 'Content-Type', 'ETag', 'Content-Length', 'Vary'].map(h => res.headers.get(h)), ['DENY', 'text/html; charset=utf-8', null, null, 'Accept']);
  }
  // Pictures and scripts that aren't there, and files that are, are the static files' to answer.
  assert.equal(await (await ask('/nope.png', 'image/avif,image/webp,*/*')).text(), '404.html');
  const file = await ask('/robots.txt', browser, new Response('User-agent: *'));
  assert.deepEqual([file.status, await file.text()], [200, 'User-agent: *']);
});

test('routes match the router', () => {
  assert.deepEqual(matchPage('player/5/best'), { pattern: 'player/:id/:tab?', params: { id: '5', tab: 'best' } });
  assert.equal(matchPage('player'), null);
});
