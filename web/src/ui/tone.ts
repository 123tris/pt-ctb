// The colour a map's cover or a player's avatar is mostly made of, read from the export's files (tools/lib/tones.mjs:
// set-tones.json, player-tones.json): one of 24 hues at one of three strengths. The site has the picture's hue in its
// greys, at the same lightness (site.css html[data-toned]), and Star kings in a player's bar. A picture that's mostly
// grey has none, and neither has one the export hasn't read yet: those keep the site's own greys.

import { html, type Safe } from '../kernel/html.ts';

/** A file of tones: the ids as steps from the one before, and a character each. */
export interface ToneFile {
  ids: number[];
  tones: string;
}

export interface Tone {
  /** Degrees around OKLCH's wheel. */
  hue: number;
  /** 0 faint to 2 strong. */
  strength: 0 | 1 | 2;
}

/** The tone of a set or a player, or null for none. */
export type Tones = (id: number | null | undefined) => Tone | null;

export const PLAYER_TONES = 'player-tones.json';
export const SET_TONES = 'set-tones.json';

export function readTones(file: ToneFile | null | undefined): Tones {
  const at = new Map<number, number>();
  let id = 0;
  file?.ids.forEach((step, i) => { id += step; at.set(id, file.tones.charCodeAt(i) - 48); });
  return key => {
    const n = key ? at.get(key) ?? 0 : 0;
    return n > 0 && n <= 72 ? { hue: Math.floor((n - 1) / 3) * 15 + 7, strength: ((n - 1) % 3) as Tone['strength'] } : null;
  };
}

/** A tone as an element's own (site.css reads --hue and --strength), or nothing. */
export const toneStyle = (tone: Tone | null): Safe | '' => (tone ? html` style="--hue:${tone.hue};--strength:${tone.strength}"` : '');
