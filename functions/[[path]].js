// GET /<page>: every page address of the site (/rankings, /player/123, …) gets index.html, with that page's link
// preview written into its <head> (embed/embed.js), so a link posted on Discord shows what the page is. The app's router
// does the rest. An address that is no page is a static file, or nothing: a browser opening that gets index.html too,
// with status 404, and the app says there's no such page (anything else asking for it gets 404.html).
// tools/build-site.mjs writes dist/_routes.json so the site's files (/assets/*) and the front page never come here.
//
// A page the new web client draws (web/src/routes.ts) also gets the part of packs.json and meta.json it needs, and a
// preload of its first data (web/edge/inline.ts), fetched alongside index.html, so the browser starts on the data while
// it reads the page.

import { asksForPage, describe, lostPage, pageFor } from '../embed/embed.js';
import { CONFIG } from '../assets/js/config.js';
import { inlineData, manifestsFor } from '../web/edge/inline.ts';

// The data the previews read is public and changes every 15 minutes at most; meta.json and packs.json say which copy
// is current.
const MANIFEST = /\/(meta|packs)\.json$/;
const fetchJson = url => fetch(url, { cf: { cacheTtl: MANIFEST.test(url) ? 60 : 3600, cacheEverything: true } })
  .then(r => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${url}`))));

/** index.html's own headers (_headers' security headers and caching), for the same document with another <head>. */
function headersOf(index, vary) {
  const headers = new Headers(index.headers);
  headers.delete('Content-Length');
  headers.delete('ETag');
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Vary', vary);
  return headers;
}

/** An address that is no page: the static file, or for a browser opening one that isn't there, index.html as a 404. */
async function notAPage({ request, env, next }, url) {
  const answer = await next();
  if (answer.status !== 404 || !asksForPage(request.headers.get('Accept'))) return answer;
  const index = await env.ASSETS.fetch(new URL('/', url));
  return index.ok ? new Response(lostPage(await index.text()), { status: 404, headers: headersOf(index, 'Accept') }) : answer;
}

export async function onRequestGet(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  if (!describe(url.pathname)) return notAPage(context, url);
  // A manifest that can't be had (no packs.json in data from before the packs) just means no slice of it.
  const need = manifestsFor(url.pathname, url.search);
  const manifests = Promise.all([
    need.packs ? fetchJson(`${CONFIG.data}packs.json`).catch(() => null) : null,
    need.meta ? fetchJson(`${CONFIG.data}meta.json`).catch(() => null) : null,
  ]);
  const index = await env.ASSETS.fetch(new URL('/', url));
  if (!index.ok) return next();
  let page = await pageFor(await index.text(), url.href, { ua: request.headers.get('User-Agent'), base: CONFIG.data, fetchJson });
  if (page === null) return next();
  const [packs, meta] = await manifests;
  page = inlineData(page, url.pathname, { packs, meta }, CONFIG.data, url.search);
  return new Response(page, { status: 200, headers: headersOf(index, 'User-Agent') });
}

// Some link unfurlers ask with HEAD first: the same answer (the runtime leaves out the body).
export const onRequestHead = onRequestGet;
