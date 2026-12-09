// The house challenges: community challenges the site runs itself (challenges/store.js seedHouse() makes each one the
// first time the endpoints are read with the bot's challenge requests on). Unlike a player's, a house challenge costs
// nobody anything: no posting fee, no stake. The house pays its prizes (the bot, on a challenge.payout with
// `house: true`), it ends on the date written here rather than after a number of days, and it can have a prize for
// everyone who reaches the target after the places are gone (`rest`).
//
// To add one, add an entry with a `key` of its own: the key is how the table knows it has it, so never reuse or change
// one (a house challenge that was cancelled stays cancelled). `creator` is whose challenge the page says it is; as with
// any challenge, they can play it but take no prize.

import { DEFAULT_POINTS } from './score.js';

const bananas = amount => ({ kind: 'bananas', amount });

export const HOUSE = [
  {
    // Tris's Discord challenge, as posted there: points for your grade on 23 maps, first to 50.
    key: 'grade-race-2027',
    creator: 3821475,
    title: 'Grade race to 50 points',
    note: 'The Discord challenge, now on the site: C is 1 point, B is 2, A and S are 3.',
    maps: [
      [2397952, 1148570], [3677233, 1794214], [3666577, 1789437], [3060693, 1493146], [2866964, 1388177], [3450339, 1688341],
      [3461274, 1693907], [1637120, 779608], [3521814, 1723219], [3638586, 1776740], [1966809, 941899], [3587544, 1753057],
      [2450533, 1174853], [3000775, 1460413], [3169318, 1550926], [2566257, 1234494], [2899706, 1406206], [3572726, 1746675],
      [3500160, 1712961], [1975026, 945848], [1133219, 534978], [2169000, 1037471], [3035752, 1479835],
    ],
    points: { ...DEFAULT_POINTS },
    target: 50,
    // Plays from before it opened count, as they did on Discord.
    fresh: false,
    // Until the end of June 2027: 30 June, 23:59:59 in Lisbon (summer time, an hour ahead of UTC).
    ends: Date.parse('2027-06-30T22:59:59Z') / 1000,
    prizes: [bananas(5000), bananas(2500), bananas(1000)],
    // Everyone else who reaches 50.
    rest: 500,
  },
];
