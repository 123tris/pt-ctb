// A map's page (/map/:id), the same page as assets/js/pages/map.js drew: the banner (the map's chips, the set's
// difficulties, any open bounty's dare and the map's tags), its story, its details, and the Portuguese leaderboard, with
// the plays from before the map was ranked as a second view when there are any. The map and its board come from its
// bucket (maps/<id % 128>.json), the players from the core pack, the rest from the JSON the old page reads.
//
// A bot link (/b/<id>, maplinks/maplinks.js) says why it was posted: the page opens with a line saying where the visitor
// came from, that play's row marked, and, on a phone, the leaderboard before the map's details when it was for a play.
//
// render() is pure. The browser half (the leaderboard's two views, the difficulty list's scroll) is map.mount.ts.

import { html, type Safe } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import type { CorePack } from '../gen/packs.ts';
import { S, M, CAT, STATUS, DAN_MAPS, modString } from '../kernel/model.ts';
import { funChips } from '../ui/page.ts';
import { playerLinkId, playerName, ppText, rowOf, type Players } from '../ui/players.ts';
import { mapText, bannerArt, starsBadge, starColor, osuMap, osuGame, type MapMeta } from '../ui/maps.ts';
import { scoreStats, scoreWhen, posBadge, catChip, modsBadges, gradeBadge, type Cat, type Play } from '../ui/scores.ts';
import { danName } from '../ui/events.ts';
import { mapTags } from '../ui/badges.ts';
import { mapLore } from '../ui/lore.ts';
import { goalLine, prizeTags, potLine, type Goal, type Pledge, type Pot } from '../ui/bounty.ts';
import { runningNow, challengeChips, type Running } from '../ui/challenge-chips.ts';

/** A map's entry in its bucket (assets/js/core/data.js mapEntry). Its rows are [player, ...play], best first. */
export interface MapEntry {
  /** The map's details (M), or null for a map the bot only knows by id. */
  m: MapMeta;
  c: Cat;
  s: Play[];
  /** Plays from before the map was ranked, which count toward nothing. */
  pre?: Play[];
  /** The map's scores are kept but give no pp. */
  banned?: boolean;
}

/** A map bucket (maps/<id % 128>.json): entries by map id. */
export type Bucket = Record<string, MapEntry>;

/** One of the set's difficulties (sets/<set id % 128>.json): [map id, version, stars, Portuguese players]. */
export type Diff = readonly [number, string, number, number];

/**
 * An open bounty (bounties.json): [map, cat, goal, posted, players, closest miss, target, pledges, id, pot, funds,
 * poster, expires, mods, stake].
 */
export type OpenBounty = [number, Cat, Goal, number | null, number, number | null, number | null, Pledge[], number | null,
  number | null, Pot['funds'], number | null, number | null, ...unknown[]];

/** bounties.json: the open bounties, and the details of the maps they're on. */
export interface Bounties {
  open?: OpenBounty[];
  maps: Record<string, MapMeta>;
}

/** meta.json's brief week and King of the hill month (for the chips), the details of the hill's maps, and the completion goal. */
export interface SiteBrief {
  week?: { map: number; end: number } | null;
  hill?: { status?: string; end: number; pool: Running['hill']; maps: Record<string, MapMeta> } | null;
  /** How many of the ranked maps someone here has passed, and of how many. */
  completion?: { cleared: number; total: number } | null;
}

export interface Data {
  id: number;
  core: CorePack;
  /** The map's entry in its bucket, or null for a map nobody here has played. */
  entry: MapEntry | null;
  /** The map's details: its entry's, or a challenge file's for a map nobody here has played; null when none has them. */
  meta: MapMeta;
  /** The set's difficulties, easiest first, when the data has them and they include this one. */
  diffs: readonly Diff[] | null;
  bounties: Bounties | null;
  site: SiteBrief;
  /** Came from one of the bot's map links before choosing where those open: the page offers the choice. */
  offerLinks?: boolean;
  /**
   * Why the bot posted the link this visitor followed (maplinks/maplinks.js reasonOf()): the reason, and whose play it
   * was. Null for a visit that didn't come from one of the bot's links.
   */
  came?: { from: string; p: number | null } | null;
}

/** The bot's reasons that are about a play: their pages open with the leaderboard first on a phone. */
const PLAY_REASONS = new Set(['card', 'overtake', 'board', 'duel']);

/** The page's title: the map's artist and title. */
export const title = (ctx: Ctx, data: Data): string => mapText(ctx, data.id, data.meta).title;

// osu!'s own status names, which players use as they are.
const STATUS_LABEL: Record<number, string> = {
  [STATUS.GRAVEYARD]: 'Graveyard', [STATUS.WIP]: 'WIP', [STATUS.PENDING]: 'Pending', [STATUS.RANKED]: 'Ranked',
  [STATUS.APPROVED]: 'Approved', [STATUS.QUALIFIED]: 'Qualified', [STATUS.LOVED]: 'Loved',
};

// The date next to the status: when a ranked, approved, qualified or loved map got that status ("Ranked 14 Mar 2021"),
// or when a graveyard, pending or WIP map was last updated ("Last updated 2 Jun 2023"). Both are unix seconds at the
// end of the beatmap tuple and are often missing (older data has neither), so a null shows nothing.
const DATED = new Set([STATUS.RANKED, STATUS.APPROVED, STATUS.QUALIFIED, STATUS.LOVED]);

/** [label, unix seconds] for the date to show after the status, or null. */
function statusDate(ctx: Ctx, meta: NonNullable<MapMeta>): [string, number] | null {
  if (DATED.has(meta[M.STATUS])) {
    const at = meta[M.RANKED_AT] ?? null;
    return at ? [STATUS_LABEL[meta[M.STATUS]], at] : null;
  }
  const at = meta[M.UPDATED_AT] ?? null;
  return at ? [ctx.t('Last updated'), at] : null;
}

/** The set's difficulties as links, easiest first, this one marked. */
function diffSwitcher(ctx: Ctx, id: number, diffs: readonly Diff[]): Safe {
  const { t, fmt } = ctx;
  return html`<nav class="diffs" aria-label="${t('Difficulties')}">${diffs.map(([mapId, version, stars, players]) => {
    const label = t('{version}, {stars} stars, {players}', {
      version, stars: fmt.num(stars, 2), players: players ? fmt.plural(players, 'Portuguese player') : t('no Portuguese scores yet'),
    });
    return html`<a class="diff ${players ? '' : 'diff-new'}" href="/map/${mapId}" style="--s:${starColor(stars)}" title="${label}"
      aria-label="${label}" aria-current="${mapId === id ? 'page' : 'false'}"><span>${version}</span><small>${fmt.num(stars, 2)}</small></a>`;
  })}</nav>`;
}

/**
 * Leaderboard rows, the visitor's marked, a column for each figure and the one the board is sorted by first (`byPp`, else
 * the score); phones have that one, with the rest under the names. `pre`: plays from before the map was ranked, which
 * count toward nothing, so a plain position and a dash for pp (a "0pp" would read as a play worth nothing rather than one
 * that isn't counted).
 */
function boardRows(ctx: Ctx, entries: readonly Play[], players: Players, pre = false, marked: number | null = null, byPp = false): Safe[] {
  const { t, fmt } = ctx;
  return entries.map(([uid, ...s], i) => {
    const pp = pre ? html`<span class="faint" title="${t('Set before the map was ranked: counts toward nothing')}">—</span>` : ppText(ctx, s[S.PP]);
    const score = fmt.num(s[S.SCORE]);
    return html`<tr class="${[uid === ctx.me ? 'me' : '', uid === marked ? 'target' : ''].filter(Boolean).join(' ')}"${uid === marked ? html` id="came-row"` : ''}>
    <td class="rank">${pre ? i + 1 : posBadge(ctx, i + 1)}</td>
    <td class="cell-player">${playerLinkId(ctx, players, uid)}<span class="cell-sub"><span class="score-line">${scoreStats(ctx, s)}</span></span></td>
    <td class="num lead">${byPp ? pp : score}<span class="cell-sub">${byPp ? score : pp}</span></td>
    <td class="num col-opt">${byPp ? score : pp}</td>
    <td class="col-opt">${modString(s[S.MODS]) === 'NM' ? '' : modsBadges(s[S.MODS])}</td>
    <td class="col-opt">${gradeBadge(s[S.GRADE])}</td>
    <td class="num col-opt">${fmt.acc(s[S.ACC])}</td>
    <td class="num col-opt muted">${fmt.num(s[S.COMBO])}x</td>
    <td class="num col-opt"><span class="miss ${s[S.MISS] ? 'miss-n' : 'miss-fc'}">${s[S.MISS] ? html`${fmt.num(s[S.MISS])} ✕` : 'FC'}</span></td>
    <td class="num faint col-opt" title="${fmt.dateTime(s[S.TIME])}">${scoreWhen(ctx, s, fmt.date(s[S.TIME]))}</td>
  </tr>`;
  });
}

const boardTable = (ctx: Ctx, rows: Safe[], byPp = false): Safe => html`<div class="table-wrap map-table"><table>
  <thead><tr><th>#</th><th>${ctx.t('Player')}</th><th class="num">${byPp ? 'pp' : ctx.t('Score')}</th><th class="num col-opt">${byPp ? ctx.t('Score') : 'pp'}</th><th class="col-opt">${ctx.t('Mods')}</th><th class="col-opt">${ctx.t('Grade')}</th><th class="num col-opt">${ctx.t('Accuracy')}</th><th class="num col-opt">${ctx.t('Combo')}</th><th class="num col-opt">${ctx.t('Misses')}</th><th class="num col-opt">${ctx.t('Date')}</th></tr></thead>
  <tbody>${rows}</tbody>
</table></div>`;

/** Each open bounty on the map: its dare and prizes, and its pot with where to add to it. */
function bountyLines(ctx: Ctx, wanted: readonly OpenBounty[], players: Players): Safe[] {
  return wanted.map(([, , goal, , , , target, pledges, , pot, funds, poster, expires]) => html`<p class="bounty-line m-0 mt-2">${goalLine(ctx, goal, target, players)}${prizeTags(ctx, pledges)}</p>
    ${pot ? html`${potLine(ctx, { pot, funds, poster, expires }, players)}<p class="m-0 small"><a href="/challenges/bounties">${ctx.t('Fund it on the Bounties tab')}</a></p>` : ''}`);
}

/**
 * Where the bot's map links should open (maplinks/maplinks.js), asked the first time one lands here: keep them on this
 * page, or send them straight to osu!. Either link keeps the choice in this browser, then opens this map by it.
 * Settings switches it after.
 */
function linksOffer(ctx: Ctx, id: number, came: Data['came']): Safe {
  const { t, th } = ctx;
  // Keeping them here comes back to this page, so the bot's reason goes along (maplinks/maplinks.js chooseLinks()).
  const reason = came ? `&from=${came.from}${came.p ? `&p=${came.p}` : ''}` : '';
  return html`<div class="links-offer">
    <p class="m-0">${t('The bot’s map links bring you to the map’s page here. Would you rather they opened on osu!?')}</p>
    <div class="btn-row">
      <a class="btn btn-small" href="/maplinks/osu?map=${id}" data-links="osu">${t('Open them on osu!')}</a>
      <a class="btn btn-small" href="/maplinks/ptcatch?map=${id}${reason}" data-links="ptcatch">${t('Keep them here')}</a>
    </div>
    <p class="m-0 small faint">${th('Saved in this browser. You can change it any time in {settings}.', { settings: html`<a href="/settings">${t('Settings')}</a>` })}</p>
  </div>`;
}

/**
 * Where a visitor following one of the bot's links came from, in a line under the banner, and, for a play, whose it is and
 * where it stands: "From an overtake in Discord. Rui is #2 here: their row is marked." A player the site doesn't list
 * (the bot's cards show anyone's plays) isn't named.
 */
function cameLine(ctx: Ctx, came: NonNullable<Data['came']>, board: readonly Play[], players: Players): Safe {
  const { t, th, fmt } = ctx;
  const lead: Record<string, string> = {
    card: t('From a score card in Discord.'), overtake: t('From an overtake in Discord.'), board: t('From a leaderboard post in Discord.'),
    bounty: t('From a bounty in Discord.'), hill: t('From King of the hill in Discord.'), week: t('From the week’s recap in Discord.'),
    duel: t('From a duel in Discord.'), preview: t('From a song preview in Discord.'),
  };
  const at = came.p ? board.findIndex(e => e[0] === came.p) : -1;
  const listed = came.p && players ? rowOf(players, came.p) >= 0 : false;
  const who = !came.p || !listed ? ''
    : at >= 0 ? th('{name} is #{rank} here: {marked}.', {
      name: playerName(players, came.p), rank: fmt.num(at + 1), marked: html`<a href="#came-row">${t('their row is marked')}</a>`,
    })
      : t('{name} isn’t on this board yet.', { name: playerName(players, came.p) });
  return html`<p class="came-from">${lead[came.from] ?? ''} ${who}</p>`;
}

export function render(ctx: Ctx, data: Data): Safe {
  const { t, tn, fmt } = ctx;
  const { id, entry, meta, diffs } = data;
  const players = data.core.players;
  const { title, sub } = mapText(ctx, id, meta);
  const danStage = DAN_MAPS.indexOf(id);
  const board = entry?.s ?? [];
  // Plays from before the map was ranked: a second view of the leaderboard, offered only when there are any.
  const pre = entry?.pre ?? [];
  const lore = mapLore(ctx, meta);
  const tags = [
    ...(lore?.tuga ? [{ name: 'tuga certified 🇵🇹', tip: t('A Portuguese song or meme map.') }] : []), // PT text (intentional): "tuga"
    ...mapTags(ctx, meta, board, entry?.c),
  ];
  const fcs = board.filter(e => e[S.MISS + 1] === 0).length;
  const unrankedForever = meta && [STATUS.GRAVEYARD, STATUS.WIP, STATUS.PENDING].includes(meta[M.STATUS]) && board.length >= 3;
  const dated = meta ? statusDate(ctx, meta) : null;
  // Open bounties on this map: a Wanted chip, and each one's dare and prizes under the title.
  const wanted = (data.bounties?.open ?? []).filter(r => r[0] === id);
  const chips = challengeChips(ctx, id, runningNow({ meta: data.site, bounties: data.bounties }, ctx.now()));
  const came = data.came ?? null;
  const marked = came?.p ?? null;
  // A loved map's board goes by pp, every other one by score: that number leads the row (DESIGN.md §9, Score rows).
  const byPp = entry?.c === CAT.LOVED && !entry.banned;
  // Ranked, and nobody here has passed it: one of the maps the community still has to clear.
  const uncleared = !board.length && meta?.[M.STATUS] === STATUS.RANKED;
  const goal = data.site.completion;
  const status = meta ? STATUS_LABEL[meta[M.STATUS]] ?? '—' : '';
  const when = dated ? html`<time datetime="${new Date(dated[1] * 1000).toISOString()}">${fmt.date(dated[1])}</time>` : '';
  const facts = meta ? html`<p class="map-factline">${[
    dated && dated[0] === status ? html`${status} ${when}` : status, dated && dated[0] !== status ? html`${dated[0]} ${when}` : '',
    fmt.duration(meta[M.LENGTH]), `${fmt.num(meta[M.BPM])} BPM`, meta[M.MAX_COMBO] ? t('{n}x combo', { n: fmt.num(meta[M.MAX_COMBO]) }) : '',
    `CS ${fmt.num(meta[M.CS], 1)}`, `AR ${fmt.num(meta[M.AR], 1)}`, `HP ${fmt.num(meta[M.HP], 1)}`,
    html`<a class="with-mouse" href="${osuMap(id)}" target="_blank" rel="noopener">${t('Map page on osu!')}</a>`,
  ].filter(Boolean).map((part, i) => html`${i ? html`<span class="sep-dot" aria-hidden="true"> · </span>` : ''}<span class="keep">${part}</span>`)}</p>` : '';

  return html`
    <section class="banner map-banner">
      ${bannerArt(ctx, meta?.[M.SET])}
      <div class="banner-body">
        <div class="links">
          ${entry ? catChip(ctx, entry.c) : ''}
          ${meta ? starsBadge(ctx, meta[M.STARS]) : ''}
          ${danStage >= 0 ? html`<span class="badge badge-gold">${t('Dan course: {stage}', { stage: danName(ctx, danStage) })}</span>` : ''}
          ${entry?.banned ? html`<span class="badge badge-red" title="${t('Scores on this map are kept but give no pp')}">${t('Banned — no pp')}</span>` : ''}
          ${chips}
        </div>
        <h1><a class="title-link" href="${osuMap(id)}" target="_blank" rel="noopener" title="${t('{name} on osu!', { name: title })}">${title}</a></h1>
        <div class="sub">${sub}</div>
        ${facts}
        ${funChips(ctx, tags, 'map-tags')}
        ${uncleared ? html`<p class="map-uncleared"><b>${t('Nobody in Portugal has passed this map.')}</b> ${goal
          ? html`${t('It’s one of the last {n} to clear.', { n: fmt.num(goal.total - goal.cleared) })} <a href="/challenges/completion">${t('See the rest')}</a>` : ''}</p>` : ''}
        <div class="btn-row map-actions">
          <a class="btn btn-primary with-mouse" href="${osuGame(id)}" title="${t('Opens this difficulty in the osu! game (on stable, downloading it through osu!direct needs supporter)')}">osu!direct</a>
          <a class="btn btn-primary with-touch" href="${osuMap(id)}" target="_blank" rel="noopener">${t('View on osu!')}</a>
          ${meta?.[M.MAX_COMBO] ? html`<a class="btn" href="/calculator?map=${id}">${t('Calculate pp')}</a>` : ''}
        </div>
        ${diffs ? diffSwitcher(ctx, id, diffs) : ''}
        ${bountyLines(ctx, wanted, players)}
        ${unrankedForever ? html`<p class="m-0 mt-2 small faint">${t('Still waiting to be ranked. Since 2018, probably.')}</p>` : ''}
      </div>
    </section>

    ${came ? cameLine(ctx, came, board, players) : ''}
    ${data.offerLinks ? linksOffer(ctx, id, came) : ''}

    <div class="map-flow${came && PLAY_REASONS.has(came.from) ? ' play-first' : ''}">
    <div class="map-facts">
    ${lore ? html`<div class="lore-card">
      <span class="eyebrow">${lore.title}</span>
      <p>${lore.text(board.length, board.reduce((max, e) => Math.max(max, e[S.PP + 1]), 0))}</p>
      ${board.length ? html`<p class="m-0 small muted">${tn(fcs, 'FC watch: {n} of {total} has a full combo on this diff.', 'FC watch: {n} of {total} have a full combo on this diff.', { total: fmt.plural(board.length, 'Portuguese player') })}</p>` : ''}
    </div>` : ''}

    ${came && !data.offerLinks ? html`<p class="m-0 mt-2 small faint">${t('Bot links open here.')} <a href="/settings#map-links">${t('Change')}</a></p>` : ''}
    </div>

    ${uncleared && !pre.length ? '' : html`<section class="section map-board">
      <div class="section-head">
        <h2>${t('Portuguese leaderboard')}</h2>
        <span class="muted small" data-view="now">${entry?.c === CAT.LOVED && !entry.banned ? t('Sorted by pp, as in the bot.') : t('Sorted by classic score, as on osu!.')}</span>
        ${pre.length ? html`<span class="muted small" data-view="pre" hidden>${t('Set before the map was ranked. Kept for the record; they count toward nothing.')}</span>` : ''}
      </div>
      ${pre.length ? html`<div class="chips board-views" role="group" aria-label="${t('Plays shown')}">
        <button class="chip active" type="button" data-board="now" aria-pressed="true">${STATUS_LABEL[meta?.[M.STATUS]] ?? t('Ranked')} <span class="faint">${fmt.num(board.length)}</span></button>
        <button class="chip" type="button" data-board="pre" aria-pressed="false">${t('Before ranking')} <span class="faint">${fmt.num(pre.length)}</span></button>
      </div>` : ''}
      <div data-view="now">
        ${board.length ? boardTable(ctx, boardRows(ctx, board, players, false, marked, byPp), byPp)
          : html`<div class="empty">${pre.length ? t('No Portuguese player has a score on the ranked version of this map yet. Why not be the first?') : t('No Portuguese player has a score on this map yet. Why not be the first?')}</div>`}
      </div>
      ${pre.length ? html`<div data-view="pre" hidden>${boardTable(ctx, boardRows(ctx, pre, players, true))}</div>` : ''}
    </section>`}
    </div>
  `;
}
