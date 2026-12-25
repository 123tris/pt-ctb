// The picture you tap moves to the page it opens, and back (DESIGN.md §7): a map's art or a player's picture in a list
// becomes the one at the head of their page, by the browser's view transitions. The app says when an address changes
// (takeOff) and page.ts draws the new page through glide(); a browser without view transitions, or someone who asked for
// less motion, gets the page at once.

import { reducedMotion } from './ui.ts';

/** The picture at the head of a page: a map's (its page, the map of the week, song select) or a player's. */
const MAIN = '.map-head-art, .band-face img, .song-wide';

/** What a page's address is about, as the pictures of it are matched: "map/123", "player/45", or null. */
export const subjectOf = (address: string): string | null => address.match(/^\/((?:map|player)\/\d+)(?:[/?#]|$)/)?.[1] ?? null;

/** The picture that goes with a link to a map or a player: in the link itself, else a map's art in the link's row. */
function pictureOf(link: Element): HTMLElement | null {
  const own = link.querySelector<HTMLElement>('img');
  if (own || !link.getAttribute('href')!.startsWith('/map/')) return own;
  return link.closest('li, tr, article, .play-row, .hill-tile, .row, .map-head')?.querySelector<HTMLElement>('img:not(.avatar, .hill-face)')
    ?? link.closest('.songs')?.querySelector<HTMLElement>('.song-wide') ?? null;
}

const inView = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
};

/** The link clicked last, with its picture and the page it was on, until the next address. */
let tapped: { subject: string; picture: HTMLElement; from: string; y: number } | null = null;
/** Back or Forward is what changed the address. */
let back = false;
/** Where the picture was tapped, by the page it was on, for coming back to. */
const left = new Map<string, { subject: string; y: number }>();
/** The move the next page drawn makes. */
let flight: { subject: string; picture: HTMLElement; back: boolean } | null = null;

const address = () => location.pathname + location.search;

/** Listens for the pictures tapped, before the app's own links open them. */
export function startGlide(): void {
  document.addEventListener('click', e => {
    tapped = null;
    const link = (e.target as Element).closest?.('a[href^="/"]');
    const subject = link && subjectOf(link.getAttribute('href')!);
    const picture = subject && pictureOf(link);
    if (picture) tapped = { subject, picture, from: address(), y: scrollY };
  }, true);
  window.addEventListener('popstate', () => { back = true; });
}

/**
 * The address changed from `from` to another page: whether a picture will move with it. If so the page it leaves stays
 * where it's scrolled to until glide() has drawn the next, which scrolls itself.
 */
export function takeOff(from: string | null): boolean {
  const to = subjectOf(location.pathname);
  const main = document.querySelector<HTMLElement>(MAIN), was = subjectOf(from ?? '');
  flight = null;
  if (tapped && to === tapped.subject) {
    left.set(tapped.from, { subject: to, y: tapped.y });
    flight = { subject: to, picture: tapped.picture, back: false };
  } else if (back && was && main) flight = { subject: was, picture: main, back: true };
  tapped = null;
  back = false;
  if (flight && (!('startViewTransition' in document) || reducedMotion() || !inView(flight.picture))) flight = null;
  return Boolean(flight);
}

/** No picture moves after all (the page is slow, is an old one, or failed): it opens at its top, like any page. */
export function land(): void {
  if (!flight) return;
  flight = null;
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/** Where the picture goes: the head of the page about it, or its link on a page that lists it, brought into view. */
function arrival({ subject, back: returning }: NonNullable<typeof flight>): HTMLElement | null {
  if (subjectOf(location.pathname) === subject) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    return document.querySelector<HTMLElement>(MAIN);
  }
  const was = returning ? left.get(address()) : undefined;
  window.scrollTo({ top: was?.subject === subject ? was.y : 0, behavior: 'instant' });
  const pictures = [...document.querySelectorAll(`#content a[href="/${subject}"]`)].map(pictureOf).filter(p => p !== null);
  const seen = pictures.find(inView);
  if (seen || !was || !pictures.length) return seen ?? null;
  pictures[0].scrollIntoView({ block: 'center', behavior: 'instant' });
  return pictures[0];
}

/** Draws a page (`draw`), with the picture moving to it if one is on its way. Resolves once it's drawn. */
export async function glide(draw: () => void): Promise<void> {
  const move = flight;
  flight = null;
  if (!move || !move.picture.isConnected) {
    if (move) window.scrollTo({ top: 0, behavior: 'instant' });
    return draw();
  }
  const named: HTMLElement[] = [move.picture];
  move.picture.style.viewTransitionName = 'picture';
  const src = (move.picture as HTMLImageElement).currentSrc;
  const transition = document.startViewTransition(() => {
    move.picture.style.viewTransitionName = '';
    draw();
    const to = arrival(move);
    if (!to) return;
    named.push(to);
    to.style.viewTransitionName = 'picture';
    // What's written on a map's art stays over it while it arrives.
    const words = to.matches('.map-head-art') && to.parentElement!.querySelector<HTMLElement>('.map-head-in');
    if (words) {
      named.push(words);
      words.style.viewTransitionName = 'picture-words';
    }
    // The bigger picture may still be on its way: the one that moves stands in for it.
    if (src && to instanceof HTMLImageElement && !to.complete) {
      to.style.background = `center / cover no-repeat url("${src}")`;
      to.addEventListener('load', () => { to.style.background = ''; }, { once: true });
    }
  });
  transition.ready.catch(() => {});
  transition.finished.catch(() => {}).finally(() => { for (const el of named) el.style.viewTransitionName = ''; });
  await transition.updateCallbackDone;
}
