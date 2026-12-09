// The regions of Portugal a player can say they're from: the 18 districts of the mainland, then the two autonomous
// regions. This list is the only place they're named, for the endpoints (regions/api.js) and the pages
// (web/src/ui/regions.ts) alike: to offer another region, add its line here.
//
// A region is kept and sent by its code (lowercase ASCII, as it appears in addresses: /rankings/converts?region=porto),
// which never changes once players have picked it; the names can. Taking a region off the list hides it everywhere,
// though the players who picked it keep their row (regions/store.js) until they pick again.

/** [code, name, name in English where it differs]. */
export const REGIONS = [
  ['aveiro', 'Aveiro'],
  ['beja', 'Beja'],
  ['braga', 'Braga'],
  ['braganca', 'Bragança'],
  ['castelo-branco', 'Castelo Branco'],
  ['coimbra', 'Coimbra'],
  ['evora', 'Évora'],
  ['faro', 'Faro'],
  ['guarda', 'Guarda'],
  ['leiria', 'Leiria'],
  ['lisboa', 'Lisboa', 'Lisbon'],
  ['portalegre', 'Portalegre'],
  ['porto', 'Porto'],
  ['santarem', 'Santarém'],
  ['setubal', 'Setúbal'],
  ['viana-do-castelo', 'Viana do Castelo'],
  ['vila-real', 'Vila Real'],
  ['viseu', 'Viseu'],
  ['acores', 'Açores', 'Azores'],
  ['madeira', 'Madeira'],
];

/** The autonomous regions' codes: the rest are districts (the picker lists the two groups apart). */
export const ISLANDS = ['acores', 'madeira'];

/** Every region's code, in the list's order. */
export const REGION_CODES = REGIONS.map(([code]) => code);

const BY_CODE = new Map(REGIONS.map(region => [region[0], region]));

/** Whether `code` is a region on the list. */
export const isRegion = code => typeof code === 'string' && BY_CODE.has(code);

/** A region's name in `lang` ('en' or 'pt'): its own, or the English one where English has another. '' off the list. */
export function regionName(code, lang = 'pt') {
  const region = BY_CODE.get(code);
  return region ? (lang === 'en' && region[2]) || region[1] : '';
}
