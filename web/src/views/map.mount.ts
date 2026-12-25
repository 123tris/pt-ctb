// The map page's browser half (map.ts draws it): the switch between the leaderboard's two views, the set's list of
// difficulties scrolled to this one, the address without a bot link's ?via=, ?from= and ?p=, and the map-links answer
// kept on the signed-in visitor's account as well as in this browser.

import { setPressed } from '../client/dom.ts';
import { api, session } from '../client/bananas.ts';

export function mount(root: HTMLElement): void {
  // A bot link's ?via=bot (maplinks/maplinks.js) has done its job once the page is drawn: the address drops it, so the
  // map's address is what gets copied or bookmarked.
  // Its ?from= and ?p= (why the bot posted it) have too: the page has said so.
  const query = new URLSearchParams(location.search);
  if (['via', 'from', 'p'].some(name => query.has(name))) {
    for (const name of ['via', 'from', 'p']) query.delete(name);
    history.replaceState(history.state, '', `${location.pathname}${query.size ? `?${query}` : ''}${location.hash}`);
  }

  // Answering where the bot's map links open: the link keeps it in this browser; signed in, it goes on the account too
  // (economy/api.js settingsPost), so every browser you sign in on, and the bot, have it. A second at most, then on.
  root.querySelector('.links-offer')?.addEventListener('click', e => {
    const link = (e.target as Element).closest<HTMLAnchorElement>('a[data-links]');
    if (!link || !session()) return;
    e.preventDefault();
    const go = () => { location.href = link.href; };
    Promise.race([api('/api/settings', { method: 'POST', body: { key: 'mapLinks', value: link.dataset.links } }), new Promise(r => setTimeout(r, 1000))])
      .then(go, go);
  });

  // The two views of the leaderboard: the plays that count, and those from before the map was ranked. The listener is
  // on the board's section, which goes with the page.
  const section = root.querySelector<HTMLElement>('.map-board');
  section?.addEventListener('click', e => {
    const view = (e.target as Element).closest<HTMLElement>('[data-board]')?.dataset.board;
    if (!view) return;
    setPressed(section, 'board', view);
    section.querySelectorAll<HTMLElement>('[data-view]').forEach(el => { el.hidden = el.dataset.view !== view; });
  });

  // A long list scrolls (sideways on a phone): start it with this difficulty in view.
  const nav = root.querySelector<HTMLElement>('.diffs'), current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
  if (nav && current) {
    nav.scrollLeft = current.offsetLeft - nav.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
    nav.scrollTop = current.offsetTop - nav.offsetTop - (nav.clientHeight - current.offsetHeight) / 2;
  }
}
