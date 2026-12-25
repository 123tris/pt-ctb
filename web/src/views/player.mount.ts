// The profile's browser half (player.ts draws it): the score lists' search, sort, "Only #1s" and pages, kept in the
// address and loading the whole player file when they need it; switching lists in place; the pp chart, with
// history.json loaded once it's opened; the wallet's shield, requests and tip form; and the badges card.

import { html } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { botClock, upcoming } from '../client/clock.ts';
import { store } from '../client/boot.ts';
import { paginate, setPressed } from '../client/dom.ts';
import type { PageArgs } from '../client/page.ts';
import { announce, writeQuery } from '../client/ui.ts';
import { chartHover } from '../client/chart-hover.ts';
import { sendRequest, myRequests, closeOnEscape, wireShield } from '../client/bananas.ts';
import { loadRegions } from '../client/regions.ts';
import { requestList, pendingSpend, type WalletRequest } from '../ui/requests.ts';
import { rowOf } from '../ui/players.ts';
import { RULES, bananas } from '../ui/bananas.ts';
import type { Play } from '../ui/scores.ts';
import {
  countsOf, pickTab, listOf, listTabs, listBody, needsAll, shownPlays, playLabel, playsCount, playRows, noMatch, pageOf,
  historyPoints, historyRanges, historyLines, historyChart, historyRows, historyBody, isList, tipConfirm, title, profileLine,
  type Data, type State, type PlayerFile, type ListTab, type SortKey, type Query, type History, type HistoryRange,
} from './player.ts';

/** The profile on the page. Switching between its score lists only redraws them, so the page doesn't jump or flash. */
interface View {
  id: number;
  /** Who it was drawn for (ctx.me): the wallet's controls are theirs. */
  me: number | null;
  name: string;
  counts: Record<string, number>;
  /** The head file, until a list loads the whole one. */
  file: PlayerFile;
  /** history.json, once the chart's tab has loaded it. */
  history: History | null;
  section: HTMLElement;
  /** The open list's listeners on what stays when another list opens, to take them off then. */
  wired: AbortController | null;
}

let onScreen: View | null = null;

/** The last whole player file this page loaded, so switching tabs on that profile doesn't go back to the head file. */
let lastFull: PlayerFile | null = null;
export const lastFullFile = (id: number): PlayerFile | null => (lastFull?.id === id ? lastFull : null);

export function mount(root: HTMLElement, ctx: Ctx, data: Data, state: State, isCurrent: () => boolean): void {
  if (!data.file.head) lastFull = data.file;
  const view: View = { id: data.id, me: ctx.me, name: title(data), counts: countsOf(data.file), file: data.file, history: data.history, section: root.querySelector('#plays')!, wired: null };
  onScreen = view;
  // On a phone the tabs swipe: the open one starts in view.
  const strip = view.section.querySelector<HTMLElement>('.tabs'), open = strip?.querySelector<HTMLElement>('[aria-current]');
  if (strip && open) strip.scrollLeft = open.offsetLeft - strip.offsetLeft - (strip.clientWidth - open.offsetWidth) / 2;
  wirePlays(ctx, view, pickTab(state.tab, view.counts), state.query, isCurrent);
  wireBananas(root, ctx, data, state, isCurrent);
  wirePeek(root);
  // The player's region, once the site has said who's from where (client/regions.ts): the line under the name is drawn
  // again when that's news to what was drawn.
  loadRegions().then(regions => {
    const line = root.querySelector('.profile-line');
    if (!isCurrent() || !line || regions === (data.regions ?? null)) return;
    line.outerHTML = String(profileLine(ctx, { ...data, regions }, state));
  });
}

/**
 * Another score list of the profile on the page (app.js keeps the page in place for a new tab): marks its tab and draws
 * it, so the tab that was clicked keeps focus and the page stays where it was scrolled. False for any other address,
 * and when the visitor has signed in or out since it was drawn (client/you.ts draws the page again): the whole profile
 * is drawn for who's signed in now, its wallet's controls included.
 */
export function switchList(root: HTMLElement, ctx: Ctx, { params, query, isCurrent }: PageArgs): boolean {
  const view = onScreen;
  if (!view || view.id !== Number(params.id) || view.me !== ctx.me || !root.contains(view.section)) return false;
  const tab = pickTab(params.tab, view.counts);
  const href = `/player/${view.id}/${tab.slug}`;
  const links = [...view.section.querySelectorAll('.tabs a')];
  if (links.some(a => a.getAttribute('href') === href)) {
    links.forEach(a => {
      const on = a.getAttribute('href') === href;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  } else {
    view.section.querySelector('#play-tabs')!.innerHTML = String(listTabs(ctx, view.id, view.counts, tab));
  }
  view.section.querySelector('#play-list')!.innerHTML = String(listBody(ctx, view.file, view.name, view.counts, tab, query, view.history));
  wirePlays(ctx, view, tab, query, isCurrent);
  return true;
}

/** Wires the open list, already drawn: its search, sort, filter and pages, and the whole file when they need it. */
function wirePlays(ctx: Ctx, view: View, tab: ListTab, query: Query, isCurrent: () => boolean): void {
  const { t } = ctx;
  view.wired?.abort();
  view.wired = null;
  const total = view.counts[tab.slug];
  if (tab.slug === 'pp') {
    void wireHistory(ctx, view, isCurrent);
    return;
  }
  if (!isList(tab) || !total) return;
  const body = view.section.querySelector<HTMLElement>('#play-list')!;
  const scores = body.querySelector<HTMLElement>('#scores')!;
  const q = body.querySelector<HTMLInputElement>('#q')!;
  const sort = body.querySelector<HTMLSelectElement>('#sort')!;
  const onlyFirsts = body.querySelector<HTMLInputElement>('#firsts');
  const count = body.querySelector<HTMLElement>('#count')!;

  let all = listOf(view.file, tab);
  // A head file holds this list's first page only (in the default order): until the whole file is in, the list is that
  // page padded with nulls to its real length.
  let partial = all.length < total;
  // The lowercase labels are built once per list, on the first search, not again on every keystroke.
  let labels: Map<Play, string> | null = null;
  const label = (s: Play) => (labels ??= new Map(all.map(x => [x, playLabel(ctx, view.file, x)]))).get(s) ?? '';
  const visible = () => shownPlays(all, total, partial, { q: q.value, sort: sort.value as SortKey, firsts: Boolean(onlyFirsts?.checked) }, label);

  // The whole file, loaded on the first search, sort, filter or page change of a list that came from the head.
  let fullPromise: Promise<boolean> | null = null;
  const loadAll = () => (fullPromise ??= store.json<PlayerFile>(`players/${view.id}.json`).then(full => {
    if (!isCurrent()) return false;
    lastFull = full;
    view.file = full;
    all = listOf(full, tab);
    labels = null;
    partial = false;
    return true;
  }, (e: Error) => {
    fullPromise = null;
    count.textContent = t('Couldn’t load all plays ({error}). Try again.', { error: e.message });
    return false;
  }));

  // Search, sort, "Only #1s" and page live in the address, so Back from a map comes back to the same list.
  let page = pageOf(query);
  const save = () => writeQuery({ q: q.value.trim(), sort: sort.value, firsts: Boolean(onlyFirsts?.checked), page: page + 1 }, { sort: 'pp', page: 1 });
  let items = visible();
  const showCount = (speak: boolean) => {
    count.textContent = playsCount(ctx, items.length, partial ? total : all.length);
    if (speak) announce(count.textContent);
  };
  // view.file at each draw: the head's maps, then the whole file's.
  const redraw = paginate(ctx, scores, items, slice => playRows(ctx, view.file, tab, slice), 50, {
    page,
    onPage: n => {
      page = n;
      save();
      upgrade();
    },
    empty: () => noMatch(ctx, q.value, Boolean(onlyFirsts?.checked)),
  });
  showCount(false);
  // Swaps the head's first page for the whole list, staying on the same page.
  function upgrade() {
    if (partial) loadAll().then(ok => { if (ok) { items = visible(); redraw(items, true); showCount(false); } });
  }
  // A switch on the page to a list's later page or sort (Back, say) while only the head file is in.
  if (needsAll(query)) upgrade();

  const signal = (view.wired = new AbortController()).signal;
  // The whole file can be 500 KB: start it when the pointer or focus reaches the search, sort or pages, so it's
  // usually in by the time they're used.
  const intent = (e: Event) => { if ((e.target as Element).closest?.('.toolbar, .pager')) upgrade(); };
  body.addEventListener('pointerover', intent, { signal });
  body.addEventListener('focusin', intent, { signal });
  const refilter = () => {
    if (partial) {
      count.textContent = t('Loading all plays…');
      loadAll().then(ok => { if (ok) refilter(); });
      return;
    }
    items = visible();
    redraw(items);
    showCount(true);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refilter, 120); });
  sort.addEventListener('change', refilter);
  onlyFirsts?.addEventListener('change', refilter);
  scores.addEventListener('click', e => {
    if (!(e.target as Element).closest('[data-clear]')) return;
    q.value = '';
    if (onlyFirsts) onlyFirsts.checked = false;
    refilter();
    q.focus();
  });
}

/**
 * The pp chart's tab: loads history.json, which is every player's, the first time it's opened, then the ranges and the
 * readout under the pointer.
 */
async function wireHistory(ctx: Ctx, view: View, isCurrent: () => boolean): Promise<void> {
  const body = () => view.section.querySelector<HTMLElement>('#history');
  if (!view.history) {
    const history = await store.json<History>('history.json').catch(() => null);
    if (!isCurrent() || !body()) return;
    if (!history) {
      body()!.innerHTML = String(html`<p class="muted small">${ctx.t('That didn’t go through. Try again in a moment.')}</p>`);
      return;
    }
    view.history = history;
    body()!.outerHTML = String(historyBody(ctx, history, view.id));
  }
  const el = body()!, wrap = el.querySelector<HTMLElement>('#history-chart')!;
  const { recorded, rebuilt } = historyPoints(view.history, view.id);
  const ranges = historyRanges(ctx, recorded, rebuilt);
  // With too few points there are no ranges, and the chart says so.
  const linesOf = (range: HistoryRange | undefined) => historyLines(ctx, recorded, rebuilt, range?.[2] ?? -Infinity);
  chartHover(ctx, wrap, historyRows(ctx, linesOf(ranges[0])), { onKey: announce });
  el.addEventListener('click', e => {
    const chip = (e.target as Element).closest<HTMLElement>('.chips [data-range]');
    const range = chip && ranges.find(r => r[0] === chip.dataset.range);
    if (!range) return;
    setPressed(el, 'range', range[0]);
    const lines = linesOf(range);
    wrap.innerHTML = String(historyChart(ctx, lines));
    chartHover(ctx, wrap, historyRows(ctx, lines), { onKey: announce });
  });
}

/**
 * Wires the wallet: the shield toggle (client/bananas.ts wireShield(), as Settings has it), the player's requests
 * (fetched now and after each new one) and the tip form (amount, then a confirmation with the wallet before and after).
 */
function wireBananas(root: HTMLElement, ctx: Ctx, data: Data, state: State, isCurrent: () => boolean): void {
  const { t } = ctx;
  const me = ctx.me;
  const id = data.id;
  const name = title(data);
  const myWallet = me ? data.economy?.players?.[me] ?? null : null;
  let requests: WalletRequest[] = [];
  const free = () => (myWallet ? myWallet.b - pendingSpend(requests) : 0);
  const shield = wireShield(root, ctx);

  const tipBox = root.querySelector<HTMLElement>('#tip-box');
  const box = root.querySelector('#my-requests');
  // requestList() names a tip's player through an index by id.
  const players = data.core.players;
  const index = { get: (who: number) => { const row = rowOf(players, who); return row < 0 ? undefined : { name: players.name.at(row) }; } };
  const draw = async () => {
    if (!isCurrent()) { window.removeEventListener('ptctb:requests', draw); return; }
    const list: WalletRequest[] | null = me ? await myRequests() : null;
    if (!isCurrent() || !list) return;
    requests = list;
    shield?.update(list);
    const next = upcoming(await botClock());
    if (!isCurrent()) return;
    if (box) box.innerHTML = list.length ? String(html`<h3 class="small-h">${t('Your requests')}</h3>${requestList(ctx, list, index, { maps: data.bounties?.maps, next })}`) : '';
    if (tipBox?.querySelector('.tip-note')) tipNote();
  };
  if (me) { draw(); window.addEventListener('ptctb:requests', draw); }

  if (!tipBox) return;
  const input = (sel: string) => tipBox.querySelector<HTMLInputElement>(sel);
  const amountOf = () => Math.round(Number(input('#tip-amount')?.value) || 0);
  function tipNote() {
    const amount = amountOf();
    const ok = amount >= RULES.tipMin && amount <= RULES.tipMax && amount <= free();
    const submit = tipBox!.querySelector<HTMLButtonElement>('[type=submit]');
    const note = tipBox!.querySelector('.tip-note');
    if (!submit || !note) return;
    submit.disabled = !ok;
    note.textContent = !myWallet ? t('The bot has no wallet for you yet. It makes one at its next update after your first sign-in.')
      : amount < RULES.tipMin || amount > RULES.tipMax ? t('A tip is {min} to {max}.', { min: ctx.fmt.num(RULES.tipMin), max: ctx.fmt.num(RULES.tipMax) })
        : amount > free() ? t('Your wallet has {balance} free.', { balance: bananas(ctx, free()) })
          : t('Your wallet: {balance}, then {after}.', { balance: bananas(ctx, free()), after: bananas(ctx, free() - amount) });
  }
  const pickHtml = tipBox.innerHTML;
  const backToPick = (amount: string | number, reason: string | undefined) => {
    tipBox.innerHTML = pickHtml;
    input('#tip-amount')!.value = String(amount);
    input('#tip-reason')!.value = reason ?? '';
    tipNote();
    input('#tip-amount')!.focus();
  };
  tipNote();
  if (state.query.tip) input('#tip-amount')?.focus();
  tipBox.addEventListener('input', tipNote);
  tipBox.addEventListener('submit', e => {
    e.preventDefault();
    const amount = amountOf();
    if (tipBox.querySelector<HTMLButtonElement>('#tip [type=submit]')?.disabled) return;
    const reason = input('#tip-reason')!.value.trim() || null;
    tipBox.innerHTML = String(tipConfirm(ctx, name, amount, reason, free()));
    tipBox.dataset.amount = String(amount);
    tipBox.dataset.reason = reason ?? '';
    tipBox.querySelector<HTMLElement>('[data-confirm]')!.focus();
  });
  tipBox.addEventListener('click', async e => {
    const target = e.target as Element;
    if (target.closest('[data-cancel]')) { backToPick(tipBox.dataset.amount ?? 10, tipBox.dataset.reason); return; }
    const go = target.closest<HTMLButtonElement>('[data-confirm]');
    if (!go || go.disabled) return;
    go.disabled = true;
    const amount = Number(tipBox.dataset.amount);
    const sent = await sendRequest('tip', { to: id, amount, reason: tipBox.dataset.reason || null });
    if (sent.ok) {
      requests = [{ type: 'tip', status: 'pending', payload: { to: id, amount }, t: new Date().toISOString() }, ...requests];
      backToPick(10, '');
    } else {
      go.disabled = false;
      const error = tipBox.querySelector('.tip-error');
      if (error) error.textContent = sent.message;
    }
  });
  closeOnEscape(tipBox, () => { if (tipBox.querySelector('[data-cancel]')) backToPick(tipBox.dataset.amount ?? 10, tipBox.dataset.reason); });
}

/**
 * The badges card opens on hover (site.css, pointers only); a click or tap opens it until a second click, Escape or a
 * click anywhere else.
 */
function wirePeek(root: HTMLElement): void {
  const peek = root.querySelector<HTMLElement>('.peek');
  if (!peek) return;
  const peekButton = peek.querySelector<HTMLButtonElement>('.peek-btn')!;
  const setOpen = (open: boolean) => {
    peek.classList.toggle('open', open);
    peekButton.setAttribute('aria-expanded', String(open));
  };
  peekButton.addEventListener('click', () => setOpen(!peek.classList.contains('open')));
  const outside = (e: Event) => {
    if (!peek.isConnected) document.removeEventListener('click', outside);
    else if (!peek.contains(e.target as Node)) setOpen(false);
  };
  document.addEventListener('click', outside);
  peek.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    setOpen(false);
    peek.classList.add('shut');
    peekButton.focus();
  });
  peek.addEventListener('mouseleave', () => peek.classList.remove('shut'));
}
