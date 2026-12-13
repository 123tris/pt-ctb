// node --test web/test/duel.test.mjs
// A duel's own page (/duel/:id), drawn in Node over the core pack (skipped without, as the other view tests are) with
// made-up duels in the exporter's shapes (duel-data.mjs), and the export's own duels when it has some: the scoreboard,
// the facts line, the notices, every round with its reasons, players the site doesn't list, Portuguese; and a duel's
// result in the Activity feed.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCore } from '../src/gen/packs.ts';
import { makeText } from '../src/kernel/i18n.ts';
import { makeFmt } from '../src/kernel/fmt.ts';
import { duelFile } from '../src/kernel/model.ts';
import { firstData } from '../src/routes.ts';
import { render, title, board, bansSection, roundsSection } from '../src/views/duel.ts';
import { eventItem } from '../src/ui/events.ts';
import { voidText, sidesOf, slotBadge, joinNames, formatText } from '../src/ui/duels.ts';
import { PT } from '../../assets/js/core/pt.js';
import { duelData, OFF, MAP, TEAM_DUELS, TEAMS, TOURNAMENT } from './duel-data.mjs';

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
const ctxFor = (lang = 'en', { me = null } = {}) => {
  const now = coreOf().info.generatedAt[0];
  const text = makeText(lang, lang === 'pt' ? PT : {});
  return { ...text, fmt: makeFmt(text, { now: () => now }), now: () => now, data: 'https://data.example/', me };
};
let made = null;
const data = () => (made ??= duelData(Array.from({ length: 60 }, (_, i) => coreOf().players.id[i]), coreOf().info.generatedAt[0]));
const nameOf = id => coreOf().players.name.at([...coreOf().players.id].indexOf(id));
/** The same bot, after it has played team duels and a tournament's matches too. */
let madeTeams = null;
const teamData = () => (madeTeams ??= duelData(Array.from({ length: 60 }, (_, i) => coreOf().players.id[i]), coreOf().info.generatedAt[0], { teams: true }));
/** A duel's page from its file, as entries/duel.ts loads it. */
const pageOf = (id, from = data()) => from.block.pages[duelFile(id)];
const draw = (id, { lang = 'en', me = null, from = data() } = {}) => {
  const file = pageOf(id, from);
  const view = { core: coreOf(), duel: file.duels[id], maps: file.maps };
  const ctx = ctxFor(lang, { me });
  return { page: String(render(ctx, view)), title: title(ctx, view), ctx };
};
const drawTeam = (id, options = {}) => draw(id, { ...options, from: teamData() });
/** A page's rounds, a row each, and a row's two score cells. */
const rowsOf = page => between(page, '<tbody>', '</tbody>').split('<tr class=').slice(1);
const cellsOf = row => row.split('<td class="num duel-score').slice(1);
const linesOf = cell => cell.split('<span class="duel-player-score">').slice(1);
/** The two sides of a page's scoreboard. */
const sidesIn = page => between(page, '<section class="duel-board', '</section>').split('<div class="duel-board-side').slice(1);
const linked = text => [...text.matchAll(/href="\/player\/(\d+)"/g)].map(m => Number(m[1]));
const between = (page, from, to) => {
  const at = page.indexOf(from);
  return at < 0 ? '' : page.slice(at, to ? page.indexOf(to, at + from.length) : undefined);
};
const esc = s => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

test('a duel is drawn by the new client, with the players and its file first', () => {
  assert.deepEqual(firstData('/duel/1234'), { packs: ['packs/core.ptcb'], json: ['duels/12.json'] });
  assert.deepEqual(firstData('/duel/7/'), { packs: ['packs/core.ptcb'], json: ['duels/0.json'] });
  assert.equal(firstData('/duel/abc'), null);
  assert.equal(firstData('/duel'), null);
  assert.equal(firstData('/duel/1/2'), null);
});

test('a ranked duel: the scoreboard, ratings before and after, the facts and the lobby', { skip }, () => {
  const { a } = data();
  const { page, title: name, ctx } = draw(128, { me: a });
  assert.equal(name, `${nameOf(a)} vs Ghost <Duelist>`);
  assert.match(page, /<span class="eyebrow"><a href="\/challenges\/duels">Duels<\/a> · Duel GH128<\/span>/);
  assert.ok(page.includes(`<h1>${esc(nameOf(a))} vs Ghost &lt;Duelist&gt;</h1>`));
  assert.ok(!page.includes('exp-tag') && !page.includes('exp-note') && !page.includes('Experimental'), 'duels aren’t an experiment any more');
  // The winner (the visitor) and the player the site doesn't list, with osu!'s avatar and the duel's name.
  const board = between(page, '<section class="duel-board', '</section>');
  assert.match(board, new RegExp(`<div class="duel-board-side duel-winner me">\\s*<a class="duel-board-player" href="/player/${a}">`));
  assert.ok(board.includes('<span class="badge badge-gold">Winner</span>'));
  assert.ok(board.includes(`<a class="duel-board-player" href="/player/${OFF}"><img class="avatar avatar-md" src="https://a.ppy.sh/${OFF}"`));
  assert.ok(board.includes('<span class="">Ghost &lt;Duelist&gt;</span>'));
  assert.ok(board.includes('<span class="duel-board-rating">1,521 → <b>1,534</b> <span class="duel-delta">+13</span></span>'));
  assert.ok(board.includes('<span class="duel-board-rating">1,550 → <b>1,538</b> <span class="duel-delta">−12</span></span>'));
  assert.match(board, /<div class="duel-board-score"><span>4<\/span><span class="duel-dash" aria-label="to">–<\/span><span>2<\/span><\/div>/);
  const facts = between(page, '<p class="duel-facts">', '</p>');
  assert.ok(facts.includes('Ranked · Best of 7'));
  assert.ok(facts.includes('6.12–7.35★'));
  assert.ok(facts.includes('100 🍌 each on it'));
  assert.ok(facts.includes(`<span title="${ctx.fmt.dateTime(pageOf(128).duels[128].end)}">${ctx.fmt.date(pageOf(128).duels[128].end)}</span>`));
  assert.ok(page.includes('<a class="btn" href="https://osu.ppy.sh/community/matches/118000128" target="_blank" rel="noopener">Match on osu!</a>'));
  assert.ok(!page.includes('class="notice">'), 'a finished duel has no notice');
});

test('the rounds: each map and both scores, the round’s winner, and why a round didn’t count', { skip }, () => {
  const { a } = data();
  const { page, ctx } = draw(128);
  const duel = pageOf(128).duels[128];
  const rows = between(page, '<tbody>', '</tbody>').split('<tr class=').slice(1);
  assert.equal(rows.length, duel.rounds.length);
  assert.deepEqual(rows.map(r => Number(r.match(/<td class="col-n faint">(\d+)<\/td>/)[1])), duel.rounds.map(r => r.n));
  assert.deepEqual(rows.map(r => Number(r.match(/href="\/map\/(\d+)"/)[1])), duel.rounds.map(r => r.map));
  assert.match(between(page, '<thead>', '</thead>'), new RegExp(`<th class="num col-p">${esc(nameOf(a)).replace(/[[\]]/g, '\\$&')}</th><th class="num col-p">Ghost &lt;Duelist&gt;</th>`));
  // The map with details: its cover, title and stars; the others say they have none.
  assert.ok(rows[0].includes('<span class="map-title" title="Artist - A &lt;Title&gt;">Artist - A &lt;Title&gt;</span>'));
  assert.ok(rows[0].includes('★ 6.12'));
  // The mod each map was played with, before its stars (which are with that mod); none on a round that has no mod.
  const mods = rows.map(r => r.match(/<span class="map-sub">(?:<span class="sr-only">Mod: <\/span><span class="mods"><span class="mod mod-([a-z]+)">([A-Z]+)<\/span><\/span> )?/).slice(1, 3).join(' '));
  assert.deepEqual(mods.slice(0, 7), ['increase HR', 'nm NM', 'increase DT', ' ', ' ', ' ', 'increase HD']);
  assert.ok(mods.slice(7).every(m => m === ' '));
  assert.ok(rows[0].includes('<span class="mod mod-increase">HR</span></span> <span class="stars"'));
  assert.ok(rows[1].includes(`Map #${duel.rounds[1].map}`));
  // The winner's score has the tick; accuracy, misses.
  assert.ok(rows[0].includes('<span class="duel-check" aria-hidden="true">✓</span><span class="sr-only">won: </span>900,000'));
  assert.ok(rows[0].includes(`${ctx.fmt.acc(97.46)} · <span class="miss-n">✕2</span>`));
  // Void rounds: the bot's codes in words, anything else as it wrote it.
  const notes = rows.map(r => r.match(/<span class="duel-note">([^<]*)<\/span>/)?.[1] ?? null);
  assert.deepEqual(notes.slice(3, 10), [
    'Didn’t count: Wrong map', 'Didn’t count: Not played in osu!catch', 'Didn’t count: Not scored with ScoreV2',
    'Didn’t count: Mods other than NF', 'Didn’t count: A player didn’t play it', 'Didn’t count: Lobby &lt;crashed&gt;',
    'A tie: nobody scored, and a new map was rolled',
  ]);
  assert.ok(rows.slice(3, 9).every(r => r.startsWith('"duel-void"')));
  // A void round with no scores has none to show; a fail says so; a missing score says so.
  assert.equal((rows[4].match(/no score/g) ?? []).length, 2);
  assert.ok(rows[9].includes(' · <span class="miss-n">failed</span>'));
  assert.ok(rows[12].includes('<span class="faint">no score</span>'));
  assert.equal(voidText(ctx, 'WRONG_map'), 'Wrong map');
});

test('forfeits, an abandoned duel, an unranked one and one with no rounds', { skip }, () => {
  const { a, b, c, d } = data();
  const forfeit = draw(25).page;
  assert.ok(forfeit.includes('Duel #25'), 'no code: the id');
  assert.ok(forfeit.includes(`<p class="notice">${esc(nameOf(a))} forfeited, which counts as a loss.</p>`));
  assert.ok(!forfeit.includes('Match on osu!'), 'no lobby, no button');
  assert.ok(between(forfeit, '<p class="duel-facts">', '</p>').startsWith('<p class="duel-facts">Ranked · Best of 3<span class="sep-dot" aria-hidden="true"> · </span>Forfeit'));
  assert.ok(forfeit.includes(`href="/player/${b}">`));

  const abandoned = draw(26).page;
  assert.match(abandoned, /<section class="duel-board duel-muted" aria-label="Final score">/);
  assert.ok(abandoned.includes('<p class="notice">Abandoned: no round counted for 30 minutes, so it doesn’t count for anyone’s rating and any wager went back.</p>'));
  assert.ok(!abandoned.includes('badge-gold'), 'nobody won');
  assert.ok(!abandoned.includes('duel-board-rating'), 'no rating moved');

  const friendly = draw(27).page;
  assert.ok(friendly.includes(`<p class="notice">${esc(nameOf(d))} forfeited.</p>`));
  assert.ok(between(friendly, '<p class="duel-facts">', '</p>').startsWith('<p class="duel-facts">Unranked<span class="sep-dot"'));
  assert.ok(friendly.includes('<div class="empty">No rounds were played.</div>'));
  assert.ok(friendly.includes(`href="/player/${c}">`));
});

test('Portuguese: the same duel in the visitor’s language', { skip }, () => {
  const { page, title: name, ctx } = draw(128, { lang: 'pt' });
  assert.equal(name, ctx.t('{a} vs {b}', { a: nameOf(data().a), b: 'Ghost <Duelist>' }));
  for (const text of ['Winner', 'Rounds', 'Match on osu!', 'All duels', 'Wrong map']) assert.ok(page.includes(esc(ctx.t(text))), text);
  assert.ok(page.includes(esc(ctx.t('Ranked|duel'))));
  assert.ok(!page.includes('Didn’t count'), 'no English left');
});

test('a 2v2: the players as each side, each team’s total over its players’ scores, and never ranked', { skip }, () => {
  const { a, b, c, d } = teamData();
  const [A, B, C, D] = [a, b, c, d].map(nameOf);
  const { page, title: name } = drawTeam(TEAM_DUELS.two, { me: b });
  // The bot's order of players doesn't matter: team 0's come first.
  assert.equal(name, `${A} & ${B} vs ${C} & ${D}`);
  assert.ok(page.includes(`<h1>${esc(name)}</h1>`));
  assert.match(page, /<span class="eyebrow"><a href="\/challenges\/duels">Duels<\/a> · Duel TD400<\/span>/);
  assert.ok(!page.includes('Experimental'));
  // The scoreboard: the players themselves (no team name), the winners' badge once, the visitor's side marked, no rating.
  const sides = sidesIn(page);
  assert.equal(sides.length, 2);
  assert.ok(sides[0].startsWith(' duel-winner me">'), sides[0].slice(0, 40));
  assert.ok(!sides[1].startsWith(' duel-winner') && !sides[1].includes('me">'));
  assert.deepEqual(sides.map(linked), [[a, b], [c, d]]);
  assert.ok(sides.every(s => s.includes('<span class="duel-team-players"><a class="player" href="/player/') && s.includes('avatar-md')));
  assert.equal((page.match(/<span class="badge badge-gold">Winners<\/span>/g) ?? []).length, 1);
  assert.ok(!page.includes('class="duel-team"') && !page.includes('duel-board-rating') && !page.includes('duel-board-player'));
  assert.match(sides[0], /<div class="duel-board-score"><span>3<\/span><span class="duel-dash" aria-label="to">–<\/span><span>1<\/span><\/div>/);
  // Its record says ranked; a team duel never is.
  assert.ok(between(page, '<p class="duel-facts">', '</p>').startsWith('<p class="duel-facts">2v2 · Unranked · Best of 5<span class="sep-dot"'));
  assert.ok(page.includes('<a class="btn" href="/challenges/duels">All duels</a>') && !page.includes('The bracket'));
  assert.ok(!page.includes('duel-bans') && !page.includes('<h2>Bans</h2>') && !page.includes('duel-pick'));

  // The rounds: a team where a player was, in the head and in every row.
  assert.ok(page.includes('<table class="table-compact duel-rounds duel-teams">'));
  assert.ok(between(page, '<thead>', '</thead>').includes(`<th class="num col-p">${esc(`${A} & ${B}`)}</th><th class="num col-p">${esc(`${C} & ${D}`)}</th>`));
  const rows = rowsOf(page);
  assert.equal(rows.length, 6);
  const cells = rows.map(cellsOf);
  assert.ok(cells.every(pair => pair.length === 2));
  assert.ok(cells.every(pair => pair[0].includes(`<span class="duel-score-team" aria-hidden="true">${esc(`${A} & ${B}`)}</span>`) && pair[1].includes(`${esc(`${C} & ${D}`)}</span>`)));
  // Round 1: 900,000 + 500,000 beats 700,000 + 600,000; each player's own line under the total.
  assert.ok(cells[0][0].startsWith(' duel-won">') && !cells[0][1].startsWith(' duel-won'));
  assert.ok(cells[0][0].includes('<span class="duel-score-main"><span class="duel-check" aria-hidden="true">✓</span><span class="sr-only">won: </span>1,400,000</span>'));
  assert.ok(cells[0][1].includes('<span class="duel-score-main">1,300,000</span>'));
  assert.deepEqual(cells[0].map(c => linesOf(c).length), [2, 2]);
  const [lineA, lineB] = linesOf(cells[0][0]);
  assert.ok(lineA.includes(`>${esc(A)}</b><span>900,000</span><span class="duel-player-acc">`) && lineA.includes('<span class="miss-n">✕2</span>'));
  assert.ok(lineB.includes(`>${esc(B)}</b><span>500,000</span>`));
  assert.ok(lineA.includes('class="avatar avatar-sm"'));
  // Round 2: the other team's, with the mod the bot rolled; a player with no score counts 0 and says so, a fail says so.
  assert.ok(rows[1].includes('<span class="sr-only">Mod: </span><span class="mods"><span class="mod mod-increase">HR</span></span>'));
  assert.ok(cells[1][1].startsWith(' duel-won">') && cells[1][1].includes('</span>900,000</span>'));
  assert.ok(cells[1][0].includes('<span class="duel-score-main">800,000</span>'));
  assert.ok(linesOf(cells[1][0])[1].includes(`>${esc(B)}</b><span>no score</span>`));
  assert.ok(linesOf(cells[1][1])[0].includes('<span class="miss-n"></span>'), 'no misses, no ✕');
  assert.ok(linesOf(cells[1][1])[1].includes('<span class="miss-n">✕2 failed</span>'));
  // Round 3 is void, whatever winner its record has; round 4 is a tie.
  assert.ok(rows[2].startsWith('"duel-void"') && rows[2].includes('<span class="duel-note">Didn’t count: Wrong map</span>'));
  assert.ok(!rows[2].includes('duel-won') && !rows[2].includes('duel-check'));
  assert.ok(rows[3].startsWith('""') && rows[3].includes('<span class="duel-note">A tie: nobody scored, and a new map was rolled</span>'));
  assert.ok(!rows[3].includes('duel-won'));
  assert.deepEqual(cells[3].map(c => c.match(/<span class="duel-score-main">([\d,]+)<\/span>/)[1]), ['1,000,000', '1,000,000']);
  // What a team's score is, and that nobody's rating moves.
  assert.ok(page.includes('<p class="small muted mt-3">A team’s score on a map is its players’ ScoreV2 scores added up. Team duels are unranked: nobody’s rating moves.</p>'));
});

test('a 3v3 its losers gave up: three names a side, the forfeit in the plural, a round nobody has a score on', { skip }, () => {
  const { a, b, c, d, e, f } = teamData();
  const [A, B, C, D, E, F] = [a, b, c, d, e, f].map(nameOf);
  const { page, title: name, ctx } = drawTeam(TEAM_DUELS.three, { me: f });
  assert.equal(name, `${A}, ${B} & ${C} vs ${D}, ${E} & ${F}`);
  assert.equal(joinNames(ctx, [A]), A);
  assert.equal(joinNames(ctx, []), '');
  const sides = sidesIn(page);
  assert.deepEqual(sides.map(linked), [[a, b, c], [d, e, f]]);
  assert.ok(!sides[0].includes('badge-gold') && sides[1].startsWith(' duel-winner me">') && sides[1].includes('<span class="badge badge-gold">Winners</span>'));
  assert.ok(between(page, '<p class="duel-facts">', '</p>').startsWith('<p class="duel-facts">3v3 · Unranked · Best of 3<span class="sep-dot" aria-hidden="true"> · </span>Forfeit'));
  assert.ok(page.includes(`<p class="notice">${esc(`${A}, ${B} & ${C}`)} forfeited.</p>`));
  assert.ok(page.includes('Duel #401') && !page.includes('Match on osu!'));
  const cells = rowsOf(page).map(cellsOf);
  assert.deepEqual(cells[0].map(c => linesOf(c).length), [3, 3]);
  assert.ok(cells[0][0].includes('<span class="duel-score-main">900,000</span>') && cells[0][1].includes('</span>1,200,000</span>'));
  // A void round with no scores: one "no score" a team, and no lines of players.
  assert.deepEqual(cells[1].map(c => linesOf(c).length), [0, 0]);
  assert.ok(cells[1].every(c => c.includes('<span class="faint">no score</span>')));
  assert.ok(drawTeam(TEAM_DUELS.three, { lang: 'pt' }).page.includes(`<p class="notice">${esc(ctxFor('pt').t('{names} forfeited.', { names: ctxFor('pt').t('{a}, {b} & {c}', { a: A, b: B, c: C }) }))}</p>`));
});

test('a tournament’s 2v2: its teams by name, the way back to the tournament, the bans and the roll, each round’s slot and who picked it', { skip }, () => {
  const { a, b, c, d } = teamData();
  const [one, two] = TEAMS;
  const { page, title: name } = drawTeam(TEAM_DUELS.match, { me: a });
  assert.equal(name, `${one} vs ${two}`);
  assert.ok(page.includes(`<h1>${esc(name)}</h1>`));
  assert.ok(page.includes(`<span class="eyebrow"><a href="/tournament/${TOURNAMENT.id}">${esc(TOURNAMENT.name)}</a> · <a href="/tournament/${TOURNAMENT.id}/match/12">Match 12</a></span>`));
  // The scoreboard: each team's name over its players; the visitor's team won.
  const sides = sidesIn(page);
  assert.ok(sides[0].includes(`<div class="duel-team"><span class="duel-team-name">${esc(one)}</span><span class="duel-team-players"><a class="player" href="/player/${c}">`));
  assert.ok(sides[1].startsWith(' duel-winner me">') && sides[1].includes(`<span class="duel-team-name">${esc(two)}</span>`));
  assert.deepEqual(sides.map(linked), [[c, d], [a, b]]);
  assert.ok(sides.every(s => s.includes('avatar-sm') && !s.includes('avatar-md')));
  assert.equal((page.match(/<span class="badge badge-gold">Winners<\/span>/g) ?? []).length, 1);
  assert.match(sides[0], /<div class="duel-board-score"><span>2<\/span><span class="duel-dash" aria-label="to">–<\/span><span>3<\/span><\/div>/);
  // The facts: its size and length; a tournament's match isn't called unranked.
  const facts = between(page, '<p class="duel-facts">', '</p>');
  assert.ok(facts.startsWith('<p class="duel-facts">2v2 · Best of 5<span class="sep-dot"') && !facts.includes('Unranked') && !facts.includes('Ranked'));
  assert.ok(page.includes('<a class="btn" href="https://osu.ppy.sh/community/matches/118000402" target="_blank" rel="noopener">Match on osu!</a>'));
  assert.ok(page.includes(`<a class="btn" href="/tournament/${TOURNAMENT.id}/bracket">The bracket</a>`) && !page.includes('All duels'));

  // The bans (one the exporter couldn't read is gone) and the roll, before the rounds.
  const bans = between(page, '<ul class="duel-bans">', '</ul>').split('<li>').slice(1);
  assert.deepEqual(bans, [
    `<b>${esc(one)}</b> banned <span class="mods"><span class="mod tn-slot mod-increase">HD2</span></span> <a href="/map/${MAP}">Artist - A &lt;Title&gt;</a></li>`,
    `<b>${esc(two)}</b> banned <span class="mods"><span class="mod tn-slot mod-nm">NM3</span></span> <a href="/map/2903">Map #2903</a></li>`,
  ]);
  assert.ok(page.includes(`<p class="small muted">${esc(`${two} won the roll (87 to 41), so ${one} banned first and ${two} picked first.`)}</p>`));
  assert.ok(page.indexOf('<h2>Bans</h2>') > 0 && page.indexOf('<h2>Bans</h2>') < page.indexOf('<h2>Rounds</h2>'));

  // The rounds: the slot's badge where a duel has its mod, who picked the map (not on a void round or the tiebreaker).
  assert.ok(between(page, '<thead>', '</thead>').includes(`<th class="num col-p">${esc(one)}</th><th class="num col-p">${esc(two)}</th>`));
  const rows = rowsOf(page);
  assert.deepEqual(rows.map(r => r.match(/<span class="map-sub"><span class="sr-only">Slot: <\/span><span class="mods"><span class="mod tn-slot mod-([a-z]+)">([A-Z0-9]+)<\/span><\/span> /).slice(1, 3).join(' ')),
    ['nm NM1', 'increase HR1', 'other FM1', 'increase DT1', 'other FM1', 'increase HD1', 'tb TB']);
  assert.ok(!page.includes('Mod: '), 'the slot says the mod');
  assert.deepEqual(rows.map(r => r.match(/<span class="duel-pick">([^<]*)<\/span>/)?.[1] ?? null),
    [`Picked by ${two}`, `Picked by ${esc(one)}`, null, `Picked by ${esc(one)}`, `Picked by ${two}`, `Picked by ${esc(one)}`, null]);
  assert.deepEqual(rows.map(r => r.match(/<span class="duel-note">([^<]*)<\/span>/)?.[1] ?? null),
    [null, null, 'Didn’t count: A player didn’t play it', 'A tie: nobody scored', null, null, null]);
  assert.ok(rows[2].startsWith('"duel-void"'));
  const cells = rows.map(cellsOf);
  assert.deepEqual(cells.map(pair => pair.findIndex(c => c.startsWith(' duel-won">'))), [1, 0, -1, -1, 1, 0, 1]);
  assert.ok(cells.every(pair => pair[0].includes(`<span class="duel-score-team" aria-hidden="true">${esc(one)}</span>`) && pair[1].includes(`aria-hidden="true">${esc(two)}</span>`)));
  assert.deepEqual(linesOf(cells[0][0]).map(linked), [[], []], 'a player’s line is no link');
  assert.ok(page.includes('<p class="small muted mt-3">A team’s score on a map is its players’ ScoreV2 scores added up.</p>'));
  assert.ok(!page.includes('nobody’s rating moves'));

  // Portuguese.
  const pt = drawTeam(TEAM_DUELS.match, { lang: 'pt' });
  for (const text of ['Winners', 'Bans', 'The bracket', 'Rounds']) assert.ok(pt.page.includes(esc(pt.ctx.t(text))), text);
  assert.ok(pt.page.includes(esc(pt.ctx.t('Picked by {team}', { team: two }))) && pt.page.includes(esc(pt.ctx.t('Match {n}', { n: 12 }))));
  assert.ok(!/Picked by|banned|won the roll|Winners|A tie|added up/.test(pt.page), 'no English left');
});

test('a tournament’s 1v1: a duel between two players, with its slots and the way back', { skip }, () => {
  const { a } = teamData();
  const A = nameOf(a);
  const { page, title: name } = drawTeam(TEAM_DUELS.solo, { me: a });
  assert.equal(name, `${A} vs Ghost <Duelist>`);
  // A tournament with no name goes by its number.
  assert.ok(page.includes(`<span class="eyebrow"><a href="/tournament/${TOURNAMENT.id}">Tournament #${TOURNAMENT.id}</a> · <a href="/tournament/${TOURNAMENT.id}/match/3">Match 3</a></span>`));
  const sides = sidesIn(page);
  assert.match(sides[0], new RegExp(`^ duel-winner me">\\s*<a class="duel-board-player" href="/player/${a}">`));
  assert.ok(sides[0].includes('<span class="badge badge-gold">Winner</span>') && !page.includes('Winners'));
  assert.ok(sides[1].includes(`<a class="duel-board-player" href="/player/${OFF}">`) && sides[1].includes('Ghost &lt;Duelist&gt;'));
  assert.ok(!page.includes('duel-team') && !page.includes('duel-board-rating'));
  assert.ok(between(page, '<p class="duel-facts">', '</p>').startsWith('<p class="duel-facts">1v1 · Best of 3<span class="sep-dot"'));
  assert.ok(page.includes('The bracket') && !page.includes('<h2>Bans</h2>') && !page.includes('The roll'), 'no bans and no roll, no section');
  // The rounds are a 1v1's, each with its player's score; a picked map has its slot, one the bot rolled its mod.
  assert.ok(page.includes('<table class="table-compact duel-rounds">'));
  const rows = rowsOf(page);
  assert.ok(rows[0].includes('<span class="sr-only">Slot: </span><span class="mods"><span class="mod tn-slot mod-nm">NM2</span></span>'));
  assert.ok(rows[0].includes(`<span class="duel-pick">Picked by ${esc(A)}</span>`));
  assert.ok(rows[1].includes('<span class="sr-only">Mod: </span><span class="mods"><span class="mod mod-increase">HR</span></span>') && !rows[1].includes('duel-pick'));
  assert.ok(rows.every(r => cellsOf(r)[0].startsWith(' duel-won">') && cellsOf(r)[0].includes('</span>900,000</span>') && cellsOf(r)[1].includes('<span class="duel-score-main">800,000</span>')));
  assert.ok(!page.includes('duel-player-score') && !page.includes('added up'));
});

test('the pieces a tournament’s match page draws too: the two sides of any duel, the scoreboard, the bans and the rounds', { skip }, () => {
  const ctx = ctxFor('en');
  const players = coreOf().players;
  const { a, b, c, d } = teamData();
  const file = pageOf(TEAM_DUELS.match, teamData());
  const match = file.duels[TEAM_DUELS.match];
  const plain = pageOf(128).duels[128];
  // sidesOf: a 1v1 by its winner, a team duel by its teams, a duel being played with nobody ahead.
  assert.deepEqual(sidesOf(ctx, players, plain).map(s => [s.team, s.name, s.named, s.players.map(p => p.u), s.pts, s.won]),
    [[0, nameOf(a), false, [a], 4, true], [1, 'Ghost <Duelist>', false, [OFF], 2, false]]);
  assert.deepEqual(sidesOf(ctx, players, match).map(s => [s.team, s.name, s.named, s.players.map(p => p.u), s.pts, s.won]),
    [[0, TEAMS[0], true, [c, d], 2, false], [1, TEAMS[1], true, [a, b], 3, true]]);
  const live = teamData().block.file.live;
  assert.deepEqual(sidesOf(ctx, players, live.find(l => l.id === 302)).map(s => [s.name, s.named, s.pts, s.won]),
    [[`${nameOf(a)} & ${nameOf(c)}`, false, 1, false], [`${nameOf(b)} & ${nameOf(d)}`, false, 0, false]]);
  assert.deepEqual(sidesOf(ctx, players, live.find(l => l.id === 300)).map(s => [s.name, s.pts, s.won]), [[nameOf(a), 2, false], [nameOf(b), 1, false]]);
  // In a list: what kind of duel it is.
  assert.equal(formatText(ctx, plain), 'Ranked · Best of 7');
  assert.equal(formatText(ctx, match), `${TOURNAMENT.name} · Best of 5`);
  assert.equal(formatText(ctx, pageOf(TEAM_DUELS.two, teamData()).duels[TEAM_DUELS.two]), '2v2 · Unranked · Best of 5');
  assert.equal(formatText(ctx, pageOf(TEAM_DUELS.solo, teamData()).duels[TEAM_DUELS.solo]), `Tournament #${TOURNAMENT.id} · Best of 3`);
  // A slot's badge: its mod's, the tiebreaker's own.
  assert.equal(String(slotBadge(ctx, 'NM1')), '<span class="mods"><span class="mod tn-slot mod-nm">NM1</span></span>');
  assert.equal(String(slotBadge(ctx, 'DT2')), '<span class="mods"><span class="mod tn-slot mod-increase">DT2</span></span>');
  assert.equal(String(slotBadge(ctx, 'FM1')), '<span class="mods"><span class="mod tn-slot mod-other">FM1</span></span>');
  assert.equal(String(slotBadge(ctx, 'TB')), '<span class="mods"><span class="mod tn-slot mod-tb">TB</span></span>');
  // The page is these three, one after the other, for any duel.
  const page = String(render(ctx, { core: coreOf(), duel: match, maps: file.maps }));
  for (const piece of [board(ctx, match, players), bansSection(ctx, match, file.maps, players), roundsSection(ctx, match, file.maps, players)]) assert.ok(page.includes(String(piece)));
  assert.ok(String(board(ctx, plain, players)).includes('<a class="duel-board-player"'));
  assert.ok(String(roundsSection(ctx, plain, pageOf(128).maps, players)).includes('<table class="table-compact duel-rounds">'));
  // No bans and no roll: nothing. A roll alone: its own line; one nobody won: both rolls.
  assert.equal(bansSection(ctx, plain, pageOf(128).maps, players), '');
  assert.equal(bansSection(ctx, { ...match, bans: [], roll: null }, file.maps, players), '');
  const rolled = String(bansSection(ctx, { ...match, bans: [] }, file.maps, players));
  assert.ok(rolled.includes('<h2>The roll</h2>') && !rolled.includes('duel-bans'));
  assert.ok(rolled.includes(`<p class="small muted">${esc(`${TEAMS[1]} won the roll (87 to 41) and picked first.`)}</p>`));
  const level = String(bansSection(ctx, { ...match, roll: { won: null, rolls: [50, 50] } }, file.maps, players));
  assert.ok(level.includes(`<p class="small muted">${esc(`${TEAMS[0]} rolled 50 and ${TEAMS[1]} rolled 50.`)}</p>`) && level.includes('<h2>Bans</h2>'));
});

test('the export’s own duels, when it has some: every one in a file draws', { skip }, () => {
  const meta = json('meta.json');
  const files = Object.keys(meta.files).filter(n => /^duels\/\d+\.json$/.test(n));
  if (!files.length) return;
  for (const name of files) {
    const file = json(name);
    for (const [id, duel] of Object.entries(file.duels)) {
      assert.equal(duelFile(Number(id)), name);
      const page = String(render(ctxFor('en'), { core: coreOf(), duel, maps: file.maps }));
      assert.equal((page.match(/<td class="col-n faint">/g) ?? []).length, duel.rounds.length, `duel ${id}`);
    }
  }
});

test('a ranked duel’s result in the Activity feed: the winner, the score, the rating change, a link to it', { skip }, () => {
  const { a, b } = data();
  const ctx = ctxFor('en', { me: b });
  const events = data().block.events;
  assert.ok(events.length > 1);
  const won = events.find(e => e.d === 128);
  const item = String(eventItem(ctx, won, coreOf().players, {}, { tips: true }));
  assert.ok(item.includes('<span class="event-kind">Duel</span>'));
  assert.ok(item.includes(`<a href="/player/${a}"><b class="`) && item.includes(`beat <a href="/player/${OFF}"><b class="">#${OFF}</b></a> 4–2 in a ranked duel`));
  assert.ok(item.includes('<a class="dim-link" href="/duel/128">See the duel</a> · <span class="duel-delta">+13</span> rating'));
  assert.ok(item.includes(`<a class="event-tip small" href="/player/${a}?tip=1"`), 'a duel won is worth a tip');
  const forfeit = String(eventItem(ctx, events.find(e => e.d === 25), coreOf().players, {}));
  assert.ok(forfeit.includes(`won a ranked duel against <a href="/player/${a}">`) && forfeit.includes('who forfeited'));
  const pt = String(eventItem(ctxFor('pt'), won, coreOf().players, {}));
  assert.ok(pt.includes(ctxFor('pt').t('See the duel')));
  assert.equal(MAP, 4242);
});
