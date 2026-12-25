// Reading the export's files of colours (ui/tone.ts). An export from before them, or one that can't be had, is no colour:
// the page keeps the site's own and never waits or fails for it.

import { store } from './boot.ts';
import type { ToneFile } from '../ui/tone.ts';

export const loadTones = (name: string): Promise<ToneFile | null> =>
  store.hasJson(name).then(has => (has ? store.json<ToneFile>(name) : null)).catch(() => null);
