// node web/test/tournament-preview.mjs [folder]
// Draws the tournaments' pages from the test fixture (tournament-data.mjs) into static files, one per page and state,
// with the site's own stylesheet: a way to look at every state (sign-ups, a drawn bracket, a live match, the form, the
// pool builder…) without the endpoints or a tournament to play. Open the folder's index.html through the local server
// (npm run serve), which serves the repo: the default folder is mockups/tn-preview/.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCore } from '../src/gen/packs.ts';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import * as list from '../src/views/tournaments.ts';
import * as view from '../src/views/tournament.ts';
import * as matchView from '../src/views/tournament-match.ts';
import * as creator from '../src/views/tournament-new.ts';
import * as builder from '../src/views/tournament-pool.ts';
import { PT } from '../../assets/js/core/pt.js';
import { deal } from '../../tournaments/pools.js';
import { tournamentData } from './tournament-data.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = path.resolve(process.env.PTCATCH_DATA ?? path.join(repo, 'data'));
const out = path.resolve(process.argv[2] ?? path.join(repo, 'mockups', 'tn-preview'));
const bytes = fs.readFileSync(path.join(dir, 'packs', 'core.ptcb'));
const core = readCore(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const now = core.info.generatedAt[0];
const ctxFor = (me = null, lang = 'en') => {
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.ptcatch.com/', me };
};
const players = core.players;
const d = tournamentData(Array.from({ length: 16 }, (_, i) => players.id[i]), now);

const page = (tn, { me = null, tab = 'overview', visitor = null, round = null, open = null, lang = 'en' } = {}) => view.render(ctxFor(me, lang), {
  players, id: tn.id, body: d.one(tn, visitor), trouble: null, tab, round, signInHere: true, wallet: me === null ? null : { b: 500 }, open,
});
const matchOf = (tn, n, { me = null, visitor = null, open = null, lang = 'en' } = {}) => matchView.render(ctxFor(me, lang), {
  players, id: tn.id, n, body: d.one(tn, visitor), trouble: null, duel: null, maps: {}, open,
});
const organiser = d.you(d.creator, { organiser: true });
const admin = d.you(d.ids[12], { admin: true });
const fresh = { players, signInHere: true, trouble: null, bananas: true, draft: null, other: null, wallet: { b: 5000 }, now };

// The pool builder with a dealt pool, from made-up tournament maps.
const maps = Array.from({ length: 120 }, (_, i) => [50000 + i, 60000 + i, 'Artist', `Dealt map ${i}`, 'Rain', 'Mapper', 5 + (i % 12) / 10, 5.4 + (i % 8) / 10, 5.6 + (i % 6) / 10, 180, 150 + i, 3, 10 + i,
  [i % 4 === 0 ? 100 : 0, i % 4 === 1 ? 100 : 0, i % 4 === 2 ? 100 : 0, i % 4 === 3 ? 100 : 0], 0, i % 5]);
const pools = { stamp: now, maps, tournaments: [[1, 'Catch Cup 2025', maps.slice(0, 20).map((m, i) => [m[0], ['NM', 'HD', 'HR', 'DT'][i % 4]])]], banned: [] };
const at = { id: d.draft.id, n: 2, body: d.one(d.draft, organiser), trouble: null, pools };
const dealt = builder.stateOf(at);
dealt.rules.stars = [5, 6.5];
dealt.pool = deal(pools, { counts: dealt.rules.counts, rules: dealt.rules, pool: dealt.pool });
dealt.pool[1] = { ...dealt.pool[1], kept: true };
dealt.replace = dealt.pool[2].slot;
const builderPage = (ctx, state) => String(builder.render(ctx, at)).replace(/<div id="pb-box">[\s\S]*$/, `<div id="pb-box">${builder.builder(ctx, at, state)}</div>`);
const rolled = { ...builder.stateOf(at), kind: 'rolled' };

const m = d.playing.matches.find(x => x.n === d.proposedMatch);
const [a, b] = m.teams.map(id => d.playing.teams.find(t => t.id === id));
const sideA = d.you(a.captain, { team: a.id, state: 'in' });

const PAGES = {
  'list': () => list.render(ctxFor(), { players, list: d.list(null), trouble: null }),
  'list-admin': () => list.render(ctxFor(d.ids[12]), { players, list: d.list(d.ids[12], { admin: true }), trouble: null }),
  'list-invited': () => list.render(ctxFor(d.ids[7]), { players, list: d.list(d.ids[7]), trouble: null }),
  'list-empty': () => list.render(ctxFor(), { players, list: { now, bananas: true, tournaments: [], you: null }, trouble: null }),
  'signups-out': () => page(d.signups),
  'signups-free': () => page(d.signups, { me: d.ids[10], visitor: d.you(d.ids[10]) }),
  'signups-start': () => page(d.signups, { me: d.ids[10], visitor: d.you(d.ids[10]), open: 'start' }),
  'signups-captain': () => page(d.signups, { me: d.ids[6], visitor: d.you(d.ids[6], { team: 4, state: 'in' }) }),
  'signups-captain-invite': () => page(d.signups, { me: d.ids[6], visitor: d.you(d.ids[6], { team: 4, state: 'in' }), open: 'invite' }),
  'signups-invited': () => page(d.signups, { me: d.ids[7], visitor: d.you(d.ids[7], { state: 'invited', invites: [4] }) }),
  'signups-in': () => page(d.signups, { me: d.ids[0], visitor: d.you(d.ids[0], { team: 1, state: 'in' }) }),
  'signups-organiser': () => page(d.signups, { me: d.creator, visitor: organiser, open: 'cancel' }),
  'signups-teams': () => page(d.signups, { tab: 'teams', me: d.ids[6], visitor: d.you(d.ids[6], { team: 4, state: 'in' }) }),
  'signups-bracket': () => page(d.signups, { tab: 'bracket' }),
  'signups-pools': () => page(d.signups, { tab: 'pools' }),
  'solo-free': () => page(d.solo, { me: d.ids[9], visitor: d.you(d.ids[9]) }),
  'solo-in': () => page(d.solo, { me: d.ids[0], visitor: d.you(d.ids[0], { state: 'solo' }) }),
  'waiting-admin': () => page(d.waiting, { me: d.ids[12], visitor: admin }),
  'waiting-admin-return': () => page(d.waiting, { me: d.ids[12], visitor: admin, open: 'return' }),
  'waiting-organiser': () => page(d.waiting, { me: d.creator, visitor: organiser }),
  'playing': () => page(d.playing),
  'playing-mine': () => page(d.playing, { me: a.captain, visitor: sideA }),
  'playing-bracket': () => page(d.playing, { tab: 'bracket', me: a.captain, visitor: sideA }),
  'playing-pools': () => page(d.playing, { tab: 'pools' }),
  'playing-pools-later': () => page(d.playing, { tab: 'pools', round: 2 }),
  'playing-pools-organiser': () => page(d.playing, { tab: 'pools', round: 2, me: d.creator, visitor: organiser }),
  'playing-teams': () => page(d.playing, { tab: 'teams' }),
  'finished': () => page(d.finished),
  'finished-bracket': () => page(d.finished, { tab: 'bracket' }),
  'match-ready': () => matchOf(d.playing, m.n),
  'match-asked': () => matchOf(d.playing, m.n, { me: a.captain, visitor: sideA }),
  'match-propose': () => matchOf(d.playing, m.n, { me: a.captain, visitor: sideA, open: 'propose' }),
  'match-asker': () => matchOf(d.playing, m.n, { me: b.captain, visitor: d.you(b.captain, { team: b.id, state: 'in' }) }),
  'match-organiser': () => matchOf(d.playing, m.n, { me: d.creator, visitor: organiser, open: 'result' }),
  'match-live': () => matchOf(d.playing, d.liveMatch),
  'match-forfeit': () => matchOf(d.playing, d.forfeitMatch),
  'match-done': () => matchOf(d.playing, d.duelMatch),
  'form-new': () => creator.render(ctxFor(d.creator), fresh),
  'form-draft': () => creator.render(ctxFor(d.creator), { ...fresh, draft: { ...d.draft, reason: 'Give round 1 more days.' } }),
  'pool-empty': () => builder.render(ctxFor(d.creator), at),
  'pool-dealt': () => builderPage(ctxFor(d.creator), dealt),
  'pool-rolled': () => builderPage(ctxFor(d.creator), rolled),
  'pt-playing': () => page(d.playing, { lang: 'pt' }),
  'pt-bracket': () => page(d.playing, { tab: 'bracket', lang: 'pt' }),
  'pt-match': () => matchOf(d.playing, m.n, { me: a.captain, visitor: sideA, lang: 'pt' }),
  'pt-form': () => creator.render(ctxFor(d.creator, 'pt'), fresh),
  'pt-pool': () => builderPage(ctxFor(d.creator, 'pt'), dealt),
};

fs.mkdirSync(out, { recursive: true });
const shell = (name, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}</title><link rel="stylesheet" href="/assets/css/site.css"><body><main id="content" class="page">${body}</main>`;
for (const [name, draw] of Object.entries(PAGES)) fs.writeFileSync(path.join(out, `${name}.html`), shell(name, String(draw())));
fs.writeFileSync(path.join(out, 'index.html'), shell('Tournament pages', `<h1>Tournament pages, from the test fixture</h1><ul>${Object.keys(PAGES).map(n => `<li><a href="${n}.html">${n}</a></li>`).join('')}</ul>`));
console.log(`${Object.keys(PAGES).length} pages in ${out}`);
