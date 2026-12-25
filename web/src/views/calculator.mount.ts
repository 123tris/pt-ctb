// The calculator's browser half: recalculating as the fields change; what the play would do for the picked player, which
// reads their pack (their plays' pp) and works out the totals with WeightedTotals instead of sorting the list again for
// every value it tries; and the map field, which finds maps the way the top bar's search does (client/search.ts).

import { html } from '../kernel/html.ts';
import type { Ctx } from '../kernel/ctx.ts';
import { MOD } from '../kernel/model.ts';
import { readPlayer } from '../gen/packs.ts';
import { store } from '../client/boot.ts';
import { playerPack } from '../routes.ts';
import { pickedRow } from '../ui/pickers.ts';
import { countedPp, WeightedTotals } from '../ui/playerpack.ts';
import { EXCLUSIVE, boardOrder, factsLine, results, type Data } from './calculator.ts';
import { searchMaps, type SearchMaps } from '../ui/header-search.ts';
import { setCover, starsBadge } from '../ui/maps.ts';
import { loadSearchMaps } from '../client/search.ts';
import { go } from '../client/ui.ts';
import { rankMaps } from '../../../assets/js/core/maps-search.js';

/** A map was just picked with the keyboard: the page is drawn again at its address, and the focus goes on to the play. */
let picked = false;

export function mount(root: HTMLElement, ctx: Ctx, { core }: Data, isCurrent: () => boolean): void {
  const { t, th, fmt } = ctx;
  const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const value = (id: string) => Number($(id).value) || 0;

  // ---- the play ----
  const mods = new Set<string>();
  /** The play's pp and, for one worth none, what's said of it. */
  let play = { pp: 0, quip: '' };
  const recalc = () => {
    const mask = [...mods].reduce((m, name) => m | MOD[name as keyof typeof MOD], 0);
    const inputs = {
      stars: value('stars'), ar: value('ar'), maxCombo: value('maxcombo'), combo: value('combo'), acc: value('acc'), misses: value('miss'), mods: mask,
    };
    const out = results(ctx, inputs);
    play = { pp: out.value, quip: out.quip };
    $('pp').textContent = out.pp;
    $('mods-note').textContent = out.mods;
    $('mods-note').hidden = !out.mods;
    root.querySelector('.calc-facts-now')!.textContent = factsLine(ctx, inputs);
    $('acc-steps').innerHTML = String(out.steps);
    root.querySelectorAll<HTMLElement>('[data-mod]').forEach(b => {
      b.classList.toggle('active', mods.has(b.dataset.mod!));
      b.setAttribute('aria-pressed', String(mods.has(b.dataset.mod!)));
    });
    void whatIf();
  };
  $('mods').addEventListener('click', e => {
    const name = (e.target as HTMLElement).dataset.mod;
    if (!name) return;
    if (mods.has(name)) mods.delete(name);
    else { mods.add(name); mods.delete(EXCLUSIVE[name]); }
    recalc();
  });
  ['stars', 'ar', 'maxcombo', 'combo', 'acc', 'miss'].forEach(id => $(id).addEventListener('input', recalc));

  // ---- what it would do for the picked player ----
  const out = $<HTMLElement>('whatif'), gain = $<HTMLElement>('gain');
  const players = core.players;
  let ticket = 0;
  const whatIf = async () => {
    const mine = ++ticket;
    const row = pickedRow(players, $('who').value);
    if (row < 0) {
      gain.textContent = play.quip;
      out.innerHTML = String(html`<p class="faint">${t('Pick a player to see their total with this play.')}</p>`);
      return;
    }
    const cat = $<HTMLSelectElement>('board').value as 'c' | 'u';
    const pack = await store.pack(playerPack(players.id[row]), readPlayer);
    if (mine !== ticket || !isCurrent()) return;
    const totals = new WeightedTotals(countedPp(pack, cat));
    const key = cat === 'c' ? 'cv' : 'ul';
    const now = totals.total;
    const after = totals.with(play.pp);
    const board = boardOrder(core, key);
    const rankNow = board.indexOf(row) + 1 || board.length + 1;
    const rankAfter = board.filter(r => r !== row && players[key][r] / 100 > after).length + 1;
    const above = rankNow >= 2 ? board[rankNow - 2] : undefined;
    const abovePp = above === undefined ? 0 : players[key][above] / 100;
    const needed = above === undefined ? null : totals.toReach(abovePp);
    const name = above === undefined ? '' : players.name.at(above);
    out.innerHTML = String(html`
      <p class="calc-total"><b>${fmt.pp(now)}</b> → <b>${fmt.pp(after)} pp</b> <span>${rankAfter < rankNow ? t('{from} to {to} in Portugal', { from: fmt.rank(rankNow), to: fmt.rank(rankAfter) }) : t('still {rank} in Portugal', { rank: fmt.rank(rankNow) })}</span></p>
      <p class="small muted">${above !== undefined
        ? needed !== null
          ? th('Passing {name} ({pp} pp) takes a play worth {needed}.', { name: html`<b>${name}</b>`, pp: fmt.pp(abovePp), needed: html`<b>${fmt.num(needed, 2)} pp</b>` })
          : th('No single play is enough to pass {name}.', { name: html`<b>${name}</b>` })
        : t('Already first. Now defend the spot.')} ${t('On a map they already have a score on, the gain is smaller.')}</p>`);
    gain.innerHTML = play.quip || String(html`<b>+${fmt.num(after - now, 2)} pp</b> ${t('for {name}', { name: players.name.at(row) })}`);
  };
  $('who').addEventListener('input', () => { if (pickedRow(players, $('who').value) >= 0) whatIf(); });
  $('who').addEventListener('change', whatIf);
  $('board').addEventListener('change', whatIf);

  // ---- the map ----
  const field = $('calc-map'), found = $<HTMLElement>('calc-found'), list = $<HTMLElement>('calc-maps'), status = $<HTMLElement>('calc-status');
  let maps: SearchMaps | null = null, loading = false, active = -1;
  const options = () => list.querySelectorAll<HTMLAnchorElement>('a');
  const setActive = (i: number) => {
    active = i;
    options().forEach((a, k) => a.setAttribute('aria-selected', String(k === i)));
    const a = options()[i];
    if (a) field.setAttribute('aria-activedescendant', a.id);
    else field.removeAttribute('aria-activedescendant');
  };
  const show = (open: boolean) => {
    found.hidden = !open;
    field.setAttribute('aria-expanded', String(open));
    if (!open) setActive(-1);
  };
  const look = () => {
    const text = field.value.trim();
    if (!text) { show(false); return; }
    if (!maps && !loading) {
      loading = true;
      loadSearchMaps().then(rows => { maps = searchMaps(rows); }, () => {}).finally(() => {
        loading = false;
        if (isCurrent() && field.value.trim()) draw(field.value.trim());
      });
    }
    draw(text);
  };
  const draw = (text: string) => {
    const rows = maps ? rankMaps(maps.rows, maps.hay, text).slice(0, 6).map(m => m.row) : [];
    list.innerHTML = String(html`${rows.map(([id, set, artist, title, version, stars], i) => html`<a role="option" id="calc-map-${i}" tabindex="-1" href="/calculator?map=${id}">${setCover(set, 'list', 'search-cover')}
      <span>${title ? html`<b>${title}</b> <span class="muted">[${version}]</span><small>${artist}</small>` : html`<b>${t('Map {id}', { id })}</b>`}</span>${stars ? starsBadge(ctx, stars) : ''}</a>`)}`);
    status.textContent = rows.length ? '' : loading ? t('Loading the maps…') : maps ? t('No map found. Paste its link, or put its values in below.') : t('The maps couldn’t be loaded. Paste a map’s link, or put its values in below.');
    show(true);
    setActive(rows.length ? 0 : -1);
  };
  field.addEventListener('input', look);
  field.addEventListener('focus', () => { if (field.value.trim()) look(); });
  field.addEventListener('keydown', e => {
    if (e.key === 'Escape') { show(false); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
    e.preventDefault();
    const all = options();
    if (e.key === 'Enter') {
      if (found.hidden || !all[active]) return;
      picked = true;
      go(all[active].getAttribute('href')!);
    } else if (found.hidden) look();
    else if (all.length) setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length);
  });
  // mousedown keeps the focus in the field, so the click lands before the list closes with it.
  list.addEventListener('mousedown', e => e.preventDefault());
  field.addEventListener('blur', () => show(false));
  if (picked) $('acc').focus();
  picked = false;

  recalc();
}
