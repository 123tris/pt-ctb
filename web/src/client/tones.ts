// Reading the export's files of colours (ui/tone.ts). An export from before them, or one that can't be had, is no colour:
// the page keeps the site's own and never waits or fails for it.

import { store } from './boot.ts';
import type { Tone, ToneFile } from '../ui/tone.ts';

export const loadTones = (name: string): Promise<ToneFile | null> =>
  store.hasJson(name).then(has => (has ? store.json<ToneFile>(name) : null)).catch(() => null);

/** Gives the whole window a tone's hue in its greys (site.css html[data-toned]), or the site's own back. */
export function wearTone(tone: Tone | null): void {
  const { style, dataset } = document.documentElement;
  if (!tone) {
    delete dataset.toned;
    return;
  }
  style.setProperty('--hue', String(tone.hue));
  style.setProperty('--strength', String(tone.strength));
  dataset.toned = '';
}
