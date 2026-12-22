// Numbers, dates and mods as people here write them. English, with the visitor's own time zone.

const formats = new Map();
const nf = (digits, sign) => {
  const key = `${digits}${sign}`;
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: sign ? 'exceptZero' : 'auto' }));
  return formats.get(key);
};
export const num = (n, digits = 0) => nf(digits, false).format(n);
/** "+312", "−48": with a real minus. */
export const signed = (n, digits = 0) => nf(digits, true).format(n).replace('-', '−');
/** pp: whole numbers from 1,000, else one decimal is plenty to tell two plays apart. */
export const pp = n => num(n, 0);
export const acc = n => `${num(n, 2)}%`;
export const stars = n => num(n, 2);
export const length = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

export function ordinal(n) {
  const t = n % 100;
  return `${num(n)}${t > 10 && t < 14 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] ?? 'th'}`;
}

const dated = options => { const f = new Intl.DateTimeFormat('en-GB', options); return t => f.format(new Date(t * 1000)); };
export const date = dated({ day: 'numeric', month: 'short', year: 'numeric' });
export const dayMonth = dated({ day: 'numeric', month: 'short' });
export const monthYear = dated({ month: 'short', year: 'numeric' });
export const weekday = dated({ weekday: 'long' });
export const clock = dated({ hour: '2-digit', minute: '2-digit' });
export const fullDay = dated({ weekday: 'long', day: 'numeric', month: 'long' });
export const now = () => Date.now() / 1000;

/** "just now", "12 min ago", "5 h ago", "yesterday", "3 days ago", then the date. */
export function ago(t) {
  const s = now() - t;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 0.9) return `${Math.max(1, Math.round(s / 3600))} h ago`;
  const days = Math.max(1, Math.round(s / 86400));
  return days === 1 ? 'yesterday' : days < 14 ? `${days} days ago` : date(t);
}

/** "5 days", "14 hours", "20 minutes": how long until `t`. */
export function until(t) {
  const s = Math.max(0, t - now());
  if (s >= 86400 * 2) return plural(Math.floor(s / 86400), 'day');
  if (s >= 3600) return plural(Math.floor(s / 3600), 'hour');
  return plural(Math.max(1, Math.floor(s / 60)), 'minute');
}

/** A day heading: "Today", "Yesterday", "Friday, 18 December". */
export function dayName(t) {
  const start = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(new Date(t * 1000))) / 86400e3);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : fullDay(t);
}

/** When a map was ranked, from its day since 1970. */
export const rankedOn = day => (day ? monthYear(day * 86400) : 'New');

// ---- Mods ----------------------------------------------------------------------------------------------------------

export const MOD = { NF: 1, EZ: 2, HD: 8, HR: 16, SD: 32, DT: 64, HT: 256, NC: 512, FL: 1024, PF: 16384 };
const ORDER = ['EZ', 'HD', 'HR', 'DT', 'NC', 'HT', 'FL', 'NF', 'SD', 'PF'];
/** "+HDDT", or '' without mods. NC says DT and PF says SD, so those pairs show once. */
export function mods(mask) {
  const names = ORDER.filter(m => mask & MOD[m] && !(m === 'DT' && mask & MOD.NC) && !(m === 'SD' && mask & MOD.PF));
  return names.length ? `+${names.join('')}` : '';
}
/** A pass: anything that isn't an F, and wasn't kept alive by NoFail. */
export const isClear = (mask, grade) => !(mask & MOD.NF) && grade !== 'F';

// ---- osu!catch pp ----------------------------------------------------------------------------------------------------

/** osu!catch performance points without mods, as assets/js/core/model.js has them (ppy/osu, 2025-10-29). */
export function catchPp({ stars, ar, maxCombo, combo = maxCombo, misses = 0, acc }) {
  if (!(maxCombo > 0)) return 0;
  let value = Math.pow(5 * Math.max(1, stars / 0.0049) - 4, 2) / 100000;
  value *= 0.95 + 0.3 * Math.min(1, maxCombo / 2500) + (maxCombo > 2500 ? Math.log10(maxCombo / 2500) * 0.475 : 0);
  value *= Math.pow(0.97, misses) * Math.min(Math.pow(combo, 0.35) / Math.pow(maxCombo, 0.35), 1);
  let f = 1;
  if (ar > 9) f += 0.1 * (ar - 9);
  if (ar > 10) f += 0.1 * (ar - 10);
  else if (ar < 8) f += 0.025 * (8 - ar);
  return value * f * Math.pow(Math.min(1, acc / 100), 5.5);
}
