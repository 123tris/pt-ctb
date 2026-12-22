#!/usr/bin/env node
// A local preview, straight from the source files: node experiments/laranja/serve.mjs [port], then
// http://127.0.0.1:8150/. The data is the live site's public data, read by the browser as on dev.ptcatch.com. There's no
// "Sign in with osu!" here (it needs the site's own address): pick a player in the You menu instead.

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { make } from './made.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv.slice(2).find(arg => /^\d+$/.test(arg))) || 8150;
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const PUBLIC = /^\/(?:js|fonts|img)\/|^\/styles\.css$/;

let made = null;
const files = () => (made ??= make({ keep: path.join(root, '.cache') }).catch(err => { made = null; throw err; }));

http.createServer(async (req, res) => {
  const send = (status, type, body) => { res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache' }); res.end(body); };
  try {
    const name = path.posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)), ext = path.extname(name);
    if (name.startsWith('/made/')) {
      const body = (await files())[name.slice(6)];
      return body ? send(200, TYPES['.json'], body) : send(404, TYPES['.txt'], 'Not found');
    }
    // A page address gets index.html; the pages are routed in the browser.
    if (!ext) return send(200, TYPES['.html'], await fs.readFile(path.join(root, 'index.html')));
    if (!PUBLIC.test(name)) return send(404, TYPES['.txt'], 'Not found');
    send(200, TYPES[ext] ?? 'application/octet-stream', await fs.readFile(path.join(root, name)));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(err);
    send(err.code === 'ENOENT' ? 404 : 502, TYPES['.txt'], err.message);
  }
}).on('error', err => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.error(`Port ${port} is taken, perhaps by this preview already: http://127.0.0.1:${port}/\nFor another: node experiments/laranja/serve.mjs ${port + 1}`);
  process.exit(1);
}).listen(port, '127.0.0.1', () => {
  console.log(`The Laranja experiment: http://127.0.0.1:${port}/`);
  files().then(() => console.log('Map boards read.'), err => console.error(`The map boards couldn’t be fetched: ${err.message}`));
});
