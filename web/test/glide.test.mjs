// node --test web/test/glide.test.mjs
// The picture that moves to its page (client/glide.ts): which addresses have one. The moving itself needs a browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import { subjectOf } from '../src/client/glide.ts';

test('a map’s page and a player’s, with any tab or query, are about their picture; nothing else is', () => {
  for (const [address, subject] of [
    ['/map/123', 'map/123'], ['/map/123?from=rs', 'map/123'], ['/player/45', 'player/45'], ['/player/45/loved?page=2', 'player/45'],
    ['/maps', null], ['/players', null], ['/map/abc', null], ['/', null], ['https://osu.ppy.sh/map/1', null], ['', null],
  ]) assert.equal(subjectOf(address), subject, address);
});
