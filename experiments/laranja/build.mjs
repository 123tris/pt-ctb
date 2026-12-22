// What dev.ptcatch.com's build runs while it shows this experiment (tools/build-site.mjs calls it, experiments/README.md
// has the why). dist/ gets the page, its code and styles under names with their content's hash, and the files made.mjs
// works out from the map boards. Everything else the browser reads from the site's live data.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as bundle } from 'esbuild';
import { unlisted } from '../../tools/lib/headers.mjs';
import { make } from './made.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function build({ root, dist, signIn }) {
  fs.rmSync(dist, { recursive: true, force: true });
  for (const folder of ['fonts', 'img']) fs.cpSync(path.join(here, folder), path.join(dist, folder), { recursive: true });

  const { metafile: { outputs } } = await bundle({
    absWorkingDir: here, entryPoints: ['js/app.js', 'styles.css'], outdir: path.join(dist, 'app'), entryNames: '[name]-[hash]', chunkNames: '[name]-[hash]',
    bundle: true, splitting: true, format: 'esm', target: 'es2022', minify: true, sourcemap: true, metafile: true, external: ['/fonts/*'], logLevel: 'warning',
  });
  const output = source => Object.keys(outputs).find(name => outputs[name].entryPoint === source);
  const address = name => `/${path.relative(dist, path.resolve(here, name)).split(path.sep).join('/')}`;
  /** A file and everything it imports outright. */
  const needs = (name, all = new Set()) => {
    if (all.has(name)) return all;
    all.add(name);
    for (const { path: other, kind } of outputs[name].imports) if (kind === 'import-statement') needs(other, all);
    return all;
  };

  // The code every page needs is asked for with the page itself, and so is the open page's own.
  const app = output('js/app.js'), shared = needs(app), pages = {};
  for (const file of fs.readdirSync(path.join(here, 'js/pages'))) pages[path.parse(file).name] = [...needs(output(`js/pages/${file}`))].filter(name => !shared.has(name)).map(address);
  const early = `<script>for (const href of ${JSON.stringify(pages)}[location.pathname.split('/')[1] || 'home'] ?? []) document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href }));</script>`;

  // With plain line ends, as a browser reads it before it works out a script's hash (a Windows checkout has others).
  let page = fs.readFileSync(path.join(here, 'index.html'), 'utf8').replaceAll('\r\n', '\n');
  const swap = (from, to) => { if (page.split(from).length !== 2) throw new Error(`laranja/build: index.html should have ${from} once.`); page = page.replace(from, () => to); };
  swap('<html lang="en"', `<html lang="en"${signIn ? ' data-can-sign-in="1"' : ''}`);
  swap('href="/styles.css"', `href="${address(output('styles.css'))}"`);
  swap('<script type="module" src="/js/app.js"></script>', `${early}\n${[...shared].filter(name => name !== app).map(name => `<link rel="modulepreload" href="${address(name)}">\n`).join('')}<script type="module" src="${address(app)}"></script>`);
  fs.writeFileSync(path.join(dist, 'index.html'), page);

  // The site's own security headers, which allow inline scripts by their hash.
  const hashes = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => `'sha256-${crypto.createHash('sha256').update(code).digest('base64')}'`);
  fs.writeFileSync(path.join(dist, '_headers'), `${unlisted(fs.readFileSync(path.join(root, '_headers'), 'utf8')).replaceAll('{{inline-script-hashes}}', hashes.join(' '))}
# The Laranja experiment's files (experiments/laranja/build.mjs): their names change with their content.
/app/*
  Cache-Control: public, max-age=31536000, immutable
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
`);
  // Only the sign-in runs as a Function. There's no 404.html, so Pages answers every other address with index.html, and
  // the pages are routed in the browser.
  fs.writeFileSync(path.join(dist, '_routes.json'), `${JSON.stringify({ version: 1, include: ['/auth/*'], exclude: [] })}\n`);

  fs.mkdirSync(path.join(dist, 'made'));
  for (const [name, text] of Object.entries(await make())) fs.writeFileSync(path.join(dist, 'made', name), text);
}
