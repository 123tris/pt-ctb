#!/usr/bin/env node
// Minimal static server for trying the site locally: node tools/serve.mjs [port] [--local-data [folder]] [--usage]
// The site reads its data from https://data.ptcatch.com; --local-data points it at this repo's data/ instead (after
// npm run export or publish.ps1 -NoUpload), or at another export's folder (ptcatch-engine export --out <folder>
// --packs), by serving config.js with that one setting changed, and answers the hashed names the site asks for
// (data/players/1.<hash>.json) with the plain files (core/data-name.js).
// The new web client (web/src: the app, which index.html loads, and its pages) is bundled in memory as assets/web/ is
// asked for (tools/web-build.mjs), so an edit shows on the next reload; its pages get their slice of packs.json and
// meta.json, as functions/[[path]].js sends them (web/edge/inline.ts).
// --usage turns the usage counts on for this address and runs their Functions (POST /api/hit, GET /stats with the
// password "local") over a SQLite file in the system's temp folder (tools/lib/d1-sqlite.mjs), to try them end to end.
// --economy does the same for Bananas (the daily game, wallet and admin requests, the bot's inbox: economy/api.js) and
// turns "Sign in with osu!" on, with a local stand-in for osu! that asks which player to be (the admins first). With
// --local-data and no admin.json of its own, the data gets tools/admin-sample.json as admin.json, so #/admin has
// settings and a log to show. It runs the Top 10's endpoints too (/api/top10/*, top10/api.js), with uploaded replays
// kept in a temp folder (served at /local-replays/) and no osu! API (a score is checked against the data). The season
// is the built-in one unless TOP10_SEASON is set in the shell (top10/season.js), e.g. one that's open now:
//   TOP10_SEASON='{"year":2026,"opens":"2026-11-01T00:00:00Z","closes":"2026-11-30T23:59:59Z","reveal":"2026-12-02T12:00:00Z","thanksUntil":"2026-12-31T23:59:59Z"}'
// And the community challenges' (/api/challenges/*, challenges/api.js), switched on (CHALLENGE_BANANAS=0 in the shell
// turns them off, as on a site whose bot doesn't take them yet), so the house challenges (challenges/house.js) are
// there. There's no bot here: a new challenge waits until its fee and stake are acked by hand, as the bot would (the
// key is "local"):
//   curl -H "Authorization: Bearer local" localhost:8080/api/economy/inbox
//   curl -H "Authorization: Bearer local" -d '{"cursor":"<cursor>","results":[{"requestId":"<id>","status":"accepted"}]}' localhost:8080/api/economy/ack
// And players' regions (/api/regions, regions/api.js): sign in as a player and pick one on Settings.
// --economy also answers the admin panel's status tab (/admin?tab=status: GET /api/admin/status, status/api.js), with the
// usage database too when --usage is on. Cloudflare's own figures need CF_ACCOUNT_ID and CF_API_TOKEN in the shell (a
// real token: a way to try one before it goes on the Pages project), or --cf-sample for made-up ones
// (tools/lib/cloudflare-sample.mjs).
//
// Review aids, for requests to localhost only (tools/local-review.js, never deployed): a "Design: after / before"
// button sits in the corner. "Before" sets a cookie, and then the site is served as it was where this branch last took
// in dev, straight from git: every site file the branch has changed since (committed or not), and the web client
// bundled from that commit's sources, so the old CSS, markup and JS come back together. Drop this once the design
// pass is merged.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { plainName } from '../assets/js/core/data-name.js';
import { asksForPage, describe, lostPage, pageFor } from '../embed/embed.js';
import { CONFIG } from '../assets/js/config.js';
import { inlineData, manifestsFor } from '../web/edge/inline.ts';
import { mapLink, chooseLinks } from '../maplinks/maplinks.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv.slice(2).find(a => /^\d+$/.test(a))) || 8080;
const localData = process.argv.includes('--local-data');
/** The export --local-data serves at /data/: the folder named after it, or this repo's data/. */
const dataArg = process.argv[process.argv.indexOf('--local-data') + 1];
const dataDir = localData && dataArg && !dataArg.startsWith('--') && !/^\d+$/.test(dataArg) ? path.resolve(dataArg) : path.join(root, 'data');
/** Where --economy keeps the Top 10's uploaded replays: a temp folder standing in for the REPLAYS R2 bucket. */
const replaysDir = path.join(os.tmpdir(), 'ptctb-replays-local');
const usage = process.argv.includes('--usage') ? await usageFunctions() : null;
const economy = process.argv.includes('--economy') ? await economyFunctions() : null;

/**
 * --economy: the Bananas Functions (economy/api.js) over a SQLite file, and a stand-in for "Sign in with osu!" that asks
 * which player to be instead of asking osu! (localhost only; it makes a real session token with the local secret).
 */
async function economyFunctions() {
  const [{ sqliteD1 }, api, { makeSession }, { makeProof }, { recordSignin }, top10, challenges, regions, tournaments, status, { cloudflareSample }] = await Promise.all([
    import('./lib/d1-sqlite.mjs'), import('../economy/api.js'), import('../signin/session.js'), import('../signin/proof.js'), import('../economy/store.js'),
    import('../top10/api.js'), import('../challenges/api.js'), import('../regions/api.js'), import('../tournaments/api.js'),
    import('../status/api.js'), import('./lib/cloudflare-sample.mjs'),
  ]);
  // The status tab's Cloudflare figures: made up (--cf-sample), the shell's real token, or none.
  const sample = process.argv.includes('--cf-sample');
  const cloudflare = sample ? { CF_ACCOUNT_ID: 'sample', CF_API_TOKEN: 'sample' }
    : process.env.CF_ACCOUNT_ID && process.env.CF_API_TOKEN ? { CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID, CF_API_TOKEN: process.env.CF_API_TOKEN } : {};
  const fetcher = sample ? cloudflareSample() : fetch;
  const file = path.join(os.tmpdir(), 'ptctb-economy-local.sqlite');
  console.log(`Bananas Functions over ${file}: DAILY_SEED, ECONOMY_INBOX_KEY and the session secret are all "local".`);
  const env = {
    ECONOMY: sqliteD1(file), OSU_CLIENT_SECRET: 'local', DAILY_SEED: 'local', ECONOMY_INBOX_KEY: 'local',
    REPLAYS: folderBucket(replaysDir), ...(process.env.TOP10_SEASON ? { TOP10_SEASON: process.env.TOP10_SEASON } : {}),
    ...(process.env.ADMIN_OSU_IDS ? { ADMIN_OSU_IDS: process.env.ADMIN_OSU_IDS } : {}),
    CHALLENGE_BANANAS: process.env.CHALLENGE_BANANAS ?? '1',
    TOURNAMENT_BANANAS: process.env.TOURNAMENT_BANANAS ?? '1',
  };
  const routes = {
    'GET /api/daily': api.daily, 'POST /api/daily/guess': api.dailyGuess, 'GET /api/daily/cover': api.dailyCover,
    'POST /api/wallet/request': api.walletRequest, 'GET /api/wallet/requests': api.walletRequests,
    'GET /api/economy/inbox': api.economyInbox, 'POST /api/economy/ack': api.economyAck,
    'GET /api/clock': api.botClock, 'GET /api/settings': api.settingsGet, 'POST /api/settings': api.settingsPost,
    'POST /api/admin/request': api.adminRequest, 'GET /api/admin/requests': api.adminRequests,
    'GET /api/top10': top10.hub, 'GET /api/top10/ballots': top10.ballots,
    'GET /api/top10/ballot': top10.myBallot, 'PUT /api/top10/ballot': top10.saveBallot,
    'POST /api/top10/ballot/submit': top10.submitBallot, 'POST /api/top10/ballot/withdraw': top10.withdrawBallot,
    'GET /api/top10/plays': top10.plays, 'POST /api/top10/plays': top10.addPlay, 'POST /api/top10/thanks': top10.thank,
    'GET /api/top10/results': top10.results, 'GET /api/top10/admin/queue': top10.adminQueue,
    'POST /api/top10/admin/action': top10.adminAction, 'POST /api/top10/admin/finalize': top10.adminFinalize,
    'GET /api/challenges': challenges.list, 'POST /api/challenges': challenges.create, 'POST /api/challenges/settle': challenges.settleSome,
    'GET /api/regions': regions.list, 'PUT /api/regions/mine': regions.setMine,
    'GET /api/tournaments': tournaments.list, 'POST /api/tournaments': tournaments.create, 'POST /api/tournaments/lookup': tournaments.lookup,
    'GET /api/tournaments/due': tournaments.due, 'POST /api/tournaments/result': tournaments.result, 'POST /api/tournaments/live': tournaments.live,
    'GET /api/admin/status': (request, e) => status.adminStatus(request, { ...e, ...(usage && { USAGE: usage.env.USAGE, STATS_PASSWORD: usage.env.STATS_PASSWORD }), ...cloudflare }, undefined, { fetcher }),
  };
  /** POST /api/tournaments/:id/<name> → the function in tournaments/api.js that answers it. */
  const TOURNAMENT_CALLS = {
    send: 'send', approve: 'approve', return: 'giveBack', cancel: 'cancel', close: 'close', seeds: 'seeds', dates: 'dates', enter: 'enter', withdraw: 'withdraw',
    looking: 'looking', replace: 'replace', team: 'team', 'team/rename': 'teamRename', 'team/invite': 'teamInvite', 'team/remove': 'teamRemove', 'team/answer': 'teamAnswer',
  };
  /** The routes with an :id in them (functions/api/top10/plays/[id]/…). */
  const routeFor = (method, pathname) => {
    if (routes[`${method} ${pathname}`]) return routes[`${method} ${pathname}`];
    const play = /^\/api\/top10\/plays\/(\d+)(\/endorse)?$/.exec(pathname);
    if (play && method === 'DELETE' && !play[2]) return (request, e) => top10.deletePlay(request, e, play[1]);
    if (play && method === 'PATCH' && !play[2]) return (request, e) => top10.editPlay(request, e, play[1]);
    if (play && method === 'POST' && play[2]) return (request, e) => top10.endorse(request, e, play[1]);
    // functions/api/challenges/[id]/…
    const challenge = /^\/api\/challenges\/(\d+)(\/cancel)?$/.exec(pathname);
    if (challenge && method === 'GET' && !challenge[2]) return (request, e) => challenges.one(request, e, challenge[1]);
    if (challenge && method === 'POST' && challenge[2]) return (request, e) => challenges.cancel(request, e, challenge[1]);
    // functions/api/tournaments/[id]/…
    const tournament = /^\/api\/tournaments\/(\d+)(?:\/(.+))?$/.exec(pathname);
    if (tournament) {
      const [, id, rest = ''] = tournament;
      const call = { 'GET ': tournaments.one, 'PUT ': tournaments.save, ...Object.fromEntries(Object.entries(TOURNAMENT_CALLS).map(([name, fn]) => [`POST ${name}`, tournaments[fn]])) }[`${method} ${rest}`];
      if (call) return (request, e) => call(request, e, id);
      const pool = /^pool\/(\d+)$/.exec(rest);
      if (pool && method === 'PUT') return (request, e) => tournaments.savePool(request, e, id, pool[1]);
      const match = /^match\/(\d+)\/(propose|answer|set)$/.exec(rest);
      const onMatch = { propose: tournaments.propose, answer: tournaments.answerProposal, set: tournaments.setMatch };
      if (match && method === 'POST') return (request, e) => onMatch[match[2]](request, e, id, match[1]);
    }
    return null;
  };
  /** /auth/login: a form picking the player; then back to the site the way /auth/callback sends it. */
  async function login(request) {
    const url = new URL(request.url);
    const state = url.searchParams.get('state') ?? '';
    const as = Number(url.searchParams.get('as'));
    const all = JSON.parse(fs.readFileSync(path.join(dataDir, 'players.json'), 'utf8'));
    const admins = api.adminIds(env);
    const names = [...all.filter(x => admins.includes(x.id)), ...all.filter(x => !admins.includes(x.id))];
    const p = names.find(x => x.id === as);
    if (!p) {
      const page = `<!doctype html><meta charset="utf-8"><title>Local sign-in</title><body style="font:16px system-ui;background:#1f191b;color:#f4ebee;padding:2rem">
        <h1>Local sign-in (npm run serve -- --economy)</h1><p>Stands in for osu!: pick who to be. Only on localhost. The first ${admins.length} are admins (#/admin).</p>
        <form><input type="hidden" name="state" value="${state.replace(/"/g, '')}"><select name="as">${names.map(x => `<option value="${x.id}">${x.name.replace(/</g, '')} (${x.id})</option>`).join('')}</select>
        <button>Sign in</button></form>`;
      return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    await recordSignin(env.ECONOMY, p.id);
    const answer = new URLSearchParams({ id: String(p.id), name: p.name, state, proof: await makeProof('local', p.id), token: await makeSession('local', p.id) });
    return new Response(null, { status: 302, headers: { Location: `/#signin?${answer}` } });
  }
  return { env, routeFor, login };
}

/** The REPLAYS binding's head, put and delete, over a folder. */
function folderBucket(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const at = key => path.join(dir, path.basename(key));
  return {
    head: async key => (fs.existsSync(at(key)) ? { key } : null),
    put: async (key, bytes) => { fs.writeFileSync(at(key), bytes); return { key }; },
    delete: async key => { fs.rmSync(at(key), { force: true }); },
  };
}

async function usageFunctions() {
  const [{ sqliteD1 }, { recordHit }, { stats }] = await Promise.all([import('./lib/d1-sqlite.mjs'), import('../usage/store.js'), import('../usage/dashboard.js')]);
  const file = path.join(os.tmpdir(), 'ptctb-usage-local.sqlite');
  console.log(`Usage counts in ${file}; the dashboard is /stats (any user name, password "local").`);
  return { env: { USAGE: sqliteD1(file), STATS_PASSWORD: 'local' }, recordHit, stats };
}

// The sample admin.json's stand-in hash (10 characters, like a real one: core/data-name.js).
const SAMPLE_HASH = 'adminLocal';

/** meta.json, listing the sample admin.json when the export made none (--economy --local-data). */
function serveMetaWithAdmin(res, file) {
  const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!meta.files?.['admin.json']) meta.files = { ...meta.files, 'admin.json': SAMPLE_HASH };
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(meta));
}

/** Runs a usage Function for a Node request and writes its Response back. */
const serveUsage = (req, res, url, handler) => serveFunction(req, res, url, request => handler(request, usage.env));

/** Runs a Function (request → Response) for a Node request and writes its Response back. */
async function serveFunction(req, res, url, handler) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const request = new Request(url, { method: req.method, headers: req.headers, body: ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && chunks.length ? Buffer.concat(chunks) : undefined });
  const response = await handler(Object.assign(request, { cf: { country: 'PT' } })).catch(e => new Response(String(e?.stack ?? e), { status: 500 }));
  res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
}
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

const DESIGN_BASE = 'dev';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
const isLocal = req => { try { return LOCAL_HOSTS.has(new URL(`http://${req.headers.host}`).hostname); } catch { return false; } };
const wantsOld = req => /(?:^|;\s*)ptcatch-design=old(?:;|$)/.test(req.headers.cookie ?? '');

/** Where this branch last took in dev, and the site files that differ from it (uncommitted edits too). */
let before = null;
function readBefore() {
  try {
    const base = git('merge-base', 'HEAD', DESIGN_BASE).trim();
    const files = git('diff', '--name-only', base, '--', 'index.html', '404.html', 'assets').split('\n').filter(Boolean);
    before = { base, files: new Set(files.map(f => `/${f}`)) };
  } catch {
    if (before !== false) console.warn(`Design switch off: no merge base with ${DESIGN_BASE} in git.`);
    before = false;
  }
}
const oldTexts = new Map();
/** A file's text as dev had it, or null if it didn't exist there. */
function oldText(page) {
  const key = `${before.base}:${page.slice(1)}`;
  if (!oldTexts.has(key)) { try { oldTexts.set(key, git('show', key)); } catch { oldTexts.set(key, null); } }
  return oldTexts.get(key);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  // The bot's map links, as functions/b/[id].js and functions/maplinks/[choice].js answer them (maplinks/maplinks.js):
  // /b/<id> by this browser's choice, and /maplinks/<choice>, which keeps it and comes back to /settings#map-links (or
  // the map); or, POSTed by Settings, keeps it and answers 204.
  const mapAddress = url.pathname.match(/^\/b\/([^/]+)\/?$/), choiceAddress = url.pathname.match(/^\/maplinks\/([^/]+)\/?$/);
  if (mapAddress) {
    const data = localData ? `${url.origin}/data/` : CONFIG.data;
    const fetchJson = u => fetch(u).then(r => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${u}`))));
    return serveFunction(req, res, url, async request => (await mapLink(request, mapAddress[1], { data, fetchJson })) ?? new Response('Not found', { status: 404 }));
  }
  if (choiceAddress) return serveFunction(req, res, url, async request => chooseLinks(request, choiceAddress[1]));
  if (usage && url.pathname === '/api/hit' && req.method === 'POST') return serveUsage(req, res, url, usage.recordHit);
  if (usage && url.pathname === '/stats') return serveUsage(req, res, url, usage.stats);
  if (economy && isLocal(req)) {
    const route = economy.routeFor(req.method, url.pathname);
    // The daily game's pool and the Top 10's players come from this server's data (with --local-data) or R2's.
    const env = { ...economy.env, DATA_URL: localData ? `${url.origin}/data/` : '', REPLAYS_URL: `${url.origin}/local-replays/` };
    if (route) return serveFunction(req, res, url, request => route(request, env));
    if (url.pathname.startsWith('/local-replays/')) {
      const replay = path.join(replaysDir, path.basename(url.pathname));
      if (!fs.existsSync(replay)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment' }).end(fs.readFileSync(replay));
      return;
    }
    if (url.pathname === '/auth/login') return serveFunction(req, res, url, economy.login);
    // With `home` set the site sends its usage counts; without --usage there's nowhere to keep them.
    if (!usage && url.pathname === '/api/hit') { res.writeHead(204).end(); return; }
  }
  if (url.pathname.startsWith('/assets/web/')) return serveWeb(res, path.basename(url.pathname), isLocal(req) && wantsOld(req) && before ? before.base : null);
  const dataPath = localData && url.pathname.startsWith('/data/');
  let file = dataPath ? path.join(dataDir, decodeURIComponent(url.pathname.slice('/data/'.length))) : path.join(root, decodeURIComponent(url.pathname));
  if (!file.startsWith(dataPath ? dataDir : root)) { res.writeHead(403).end(); return; }
  const local = isLocal(req);
  // A page address (/player/123) gets index.html with its link preview, as functions/[[path]].js sends it; a browser
  // opening an address that is nothing gets index.html too, with status 404.
  const isPage = url.pathname === '/' || (!path.extname(url.pathname) && describe(url.pathname) !== null);
  const lost = !isPage && !dataPath && !fs.existsSync(file) && asksForPage(req.headers.accept);
  const page = isPage || lost ? '/index.html' : decodeURIComponent(url.pathname);
  if (local && page === '/index.html') readBefore(); // on every page load, so new edits and commits count
  const old = local && wantsOld(req) && before && before.files.has(page) ? oldText(page) : null;
  if (old !== null || page === '/index.html') {
    let text = old ?? fs.readFileSync(path.join(root, page), 'utf8');
    if (page === '/index.html') {
      const base = localData ? `${url.origin}/data/` : CONFIG.data;
      const fetchJson = u => fetch(u).then(r => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${u}`))));
      text = lost ? lostPage(text) : await pageFor(text, url.href, { ua: req.headers['user-agent'], base, fetchJson });
      const need = manifestsFor(url.pathname, url.search);
      const manifest = name => (localData
        ? Promise.resolve().then(() => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8')))
        : fetchJson(`${base}${name}`)).catch(() => null);
      const [packs, meta] = await Promise.all([need.packs ? manifest('packs.json') : null, need.meta ? manifest('meta.json') : null]);
      text = inlineData(text, url.pathname, { packs, meta }, base, url.search);
      if (local) text = text.replace('</head>', '<script src="tools/local-review.js"></script>\n</head>');
    }
    res.writeHead(lost ? 404 : 200, { 'Content-Type': TYPES[path.extname(page)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(text);
    return;
  }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (economy && localData && url.pathname === '/data/meta.json') return serveMetaWithAdmin(res, file);
  if (economy && localData && url.pathname === `/data/admin.${SAMPLE_HASH}.json` && !fs.existsSync(path.join(dataDir, 'admin.json'))) file = path.join(root, 'tools', 'admin-sample.json');
  if (dataPath && !fs.existsSync(file)) file = plainName(file);
  if (!fs.existsSync(file)) { res.writeHead(404).end('Not found'); return; }
  if ((localData || usage || economy) && url.pathname === '/assets/js/config.js') {
    const local = { ...(localData && { data: 'data/' }), ...((usage || economy) && { home: url.origin }), ...(economy && { signIn: true }) };
    res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' });
    res.end(`${fs.readFileSync(file, 'utf8')}\nObject.assign(CONFIG, ${JSON.stringify(local)}); // npm run serve -- ${process.argv.slice(2).join(' ')}\n`);
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log(`PT-CTB at http://localhost:${port}/${localData ? ` (data from ${path.relative(root, dataDir) || '.'})` : ''}${usage ? ' (usage counts on)' : ''}`));

/**
 * The new web client's bundle, rebuilt in memory when asked for (esbuild only rebuilds what changed), and set up again
 * when an entry is added or removed.
 */
let web = null;
let webEntries = '';
/** The design switch's "before": the web client bundled from a commit's sources, one build per commit. */
const oldWebs = new Map();
function oldWeb(build, base) {
  if (!oldWebs.has(base)) {
    // That commit's web/ and assets/js, in a temp folder (git archive: nothing here or in the index is touched).
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptctb-before-'));
    const tar = path.join(dir, 'src.tar');
    git('archive', '--format=tar', '-o', tar, base, 'web', 'assets/js');
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    fs.rmSync(tar);
    oldWebs.set(base, build.buildWeb({ outdir: path.join(dir, 'assets', 'web'), minify: false, from: dir })
      .then(() => dir, e => { oldWebs.delete(base); throw e; }));
  }
  return oldWebs.get(base);
}
async function serveWeb(res, name, base = null) {
  try {
    const build = await import('./web-build.mjs');
    if (base) {
      const file = path.join(await oldWeb(build, base), 'assets', 'web', name);
      if (!fs.existsSync(file)) { res.writeHead(404).end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' });
      res.end(fs.readFileSync(file));
      return;
    }
    const now = JSON.stringify(build.entries());
    if (web && now !== webEntries) { (await web).dispose(); web = null; }
    webEntries = now;
    web ??= build.webContext({ outdir: path.join(root, 'assets', 'web') });
    const { outputFiles } = await (await web).rebuild();
    const out = outputFiles.find(f => path.basename(f.path) === name);
    if (!out) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' });
    res.end(out.contents);
  } catch (e) {
    // No esbuild (npm install first) or a build error: index.html loads the old app instead (assets/js/app.js).
    res.writeHead(500, { 'Content-Type': TYPES['.txt'] }).end(String(e?.message ?? e));
  }
}
