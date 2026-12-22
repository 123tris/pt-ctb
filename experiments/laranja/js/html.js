// Templates: html`…` escapes everything put into it, except what another html`…` made (or raw()).

class Safe {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}
const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const put = v => (v === null || v === undefined || v === false || v === true ? ''
  : v instanceof Safe ? v.text
    : Array.isArray(v) ? v.map(put).join('')
      : String(v).replace(/[&<>"']/g, c => ENTITY[c]));

export const raw = text => new Safe(text);
export const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + put(values[i - 1]) + s));
