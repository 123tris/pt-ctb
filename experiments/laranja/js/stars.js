// osu!'s star-rating spectrum. Players read these colours already, so a map's stars look the same everywhere here: the
// fruit in the field and the dot in a list.

const STOPS = [0.1, 1.25, 2, 2.5, 3.3, 4.2, 4.9, 5.8, 6.7, 7.7, 9];
const COLORS = ['#4290fb', '#4fc0ff', '#4fffd5', '#7cff4f', '#f6f05c', '#ff8068', '#ff4e6f', '#c645b8', '#6563de', '#18158e', '#000000']
  .map(c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)));

/** The colour of a star rating, as [r, g, b]. */
export function starRgb(stars) {
  if (!(stars > STOPS[0])) return COLORS[0];
  if (stars >= STOPS.at(-1)) return COLORS.at(-1);
  const i = STOPS.findIndex(stop => stop > stars) - 1;
  const t = (stars - STOPS[i]) / (STOPS[i + 1] - STOPS[i]);
  return COLORS[i].map((v, k) => Math.round(v + (COLORS[i + 1][k] - v) * t));
}

/**
 * The same spectrum for a light page. Its cyan, green and yellow are too pale to see there, so whatever is brighter than
 * the reds comes down to about their brightness; the hue stays what players know.
 */
export function starRgbDay(stars) {
  const c = starRgb(stars), light = (0.2126 * c[0] ** 2.2 + 0.7152 * c[1] ** 2.2 + 0.0722 * c[2] ** 2.2) / 255 ** 2.2;
  return light > 0.33 ? c.map(v => Math.round(v * (0.33 / light) ** (1 / 2.2))) : c;
}

export const starColor = (stars, day = false) => `rgb(${(day ? starRgbDay : starRgb)(stars).join(' ')})`;

/**
 * How much of a gold rim a star rating gets, 0 to 1. From about 6.5★ osu!'s spectrum runs through navy to black, which
 * a dark page would swallow; osu! writes those in gold, so here they get a gold rim.
 */
export const starRim = stars => Math.min(1, Math.max(0, (stars - 6.2) / 1.3));
