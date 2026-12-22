// Three small files worked out from the site's 128 map boards, which are 10 MB to download and so not for a browser:
//
//   tops.json      who holds the #1 on every map two or more have played, and with what ("Take a #1")
//   catalog.json   every ranked catch map, with how many here have played it ("All ranked")
//   pile.json      how many cleared maps there are per tenth of a star (the pile under Home's field)
//
// build.mjs puts them in the build and serve.mjs makes them for a local preview. They're as old as the last build, so
// js/data.js brings them up to date from the site's live files. On the real site the export would write them.

import fs from 'node:fs/promises';
import path from 'node:path';

const SOURCE = 'https://data.ptcatch.com/';

async function get(address, options) {
  for (let turn = 1; ; turn++) {
    try {
      const res = await fetch(SOURCE + address, { ...options, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`${address}: ${res.status}`);
      return await res.text();
    } catch (err) {
      if (turn === 3) throw err;
      await new Promise(done => setTimeout(done, 500 * turn));
    }
  }
}

/** The three files as text, by name. `keep`: a folder for the boards, so a second run only fetches what changed. */
export async function make({ keep } = {}) {
  const meta = JSON.parse(await get('meta.json', { cache: 'no-cache' }));
  const read = async name => {
    const address = name.replace(/\.json$/, `.${meta.files[name]}.json`), file = keep && path.join(keep, address.replaceAll('/', '~'));
    const kept = file && await fs.readFile(file, 'utf8').catch(() => null);
    if (kept) return JSON.parse(kept);
    const text = await get(address);
    if (file) { await fs.mkdir(keep, { recursive: true }); await fs.writeFile(file, text); }
    return JSON.parse(text);
  };

  const left = new Set((await read('completion.json')).left.map(row => row[0]));
  const names = Object.keys(meta.files).filter(name => name.startsWith('maps/')), tops = [], sets = {}, rows = [], pile = [];
  if (!names.length) throw new Error('No map boards in the data.');
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (names.length) {
      const board = await read(names.pop());
      for (const id in board) {
        const { m: map, c: cat, s: plays } = board[id];
        if (!map) continue;
        // Loved boards are ordered by pp, the others by score.
        if (plays?.length > 1) tops.push([Number(id), plays[0][cat === 'u' ? 2 : 8], plays[0][0]]);
        if (cat !== 'r') continue;
        const [artist, title, ver, set, stars] = map, tenth = Math.floor(stars * 10 + 1e-6);
        sets[set] ??= [artist, title, map[14] ?? ''];
        rows.push([Number(id), set, ver, stars, map[15] ? Math.floor(map[15] / 86400) : null, map[10], map[9], plays.length]);
        if (!left.has(Number(id))) pile[tenth] = (pile[tenth] ?? 0) + 1;
      }
    }
  }));

  // By column and as steps, which is a third of the size.
  tops.sort((a, b) => a[0] - b[0]);
  rows.sort((a, b) => a[0] - b[0]);
  const who = [...new Set(tops.map(row => row[2]))].sort((a, b) => a - b), number = new Map(who.map((id, i) => [id, i]));
  return {
    'tops.json': JSON.stringify({ at: meta.generatedAt, who, id: tops.map((row, i) => row[0] - (tops[i - 1]?.[0] ?? 0)), best: tops.map(row => row[1]), by: tops.map(row => number.get(row[2])) }),
    'catalog.json': JSON.stringify({ at: meta.generatedAt, sets, rows }),
    'pile.json': JSON.stringify(Array.from(pile, n => n ?? 0)),
  };
}
