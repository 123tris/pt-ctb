// Changes to the _headers file (Cloudflare Pages' response headers) for a build.

/**
 * For a development build: keeps it out of search engines. The line goes in the block for every address that _headers
 * already has, because Pages heeds one block per address pattern: added as a second /* block, it replaced the first, and
 * dev.ptcatch.com went out without its Content-Security-Policy and the rest.
 */
export function unlisted(headers) {
  const blocks = headers.match(/^\/\*\r?$/gm)?.length ?? 0;
  if (blocks !== 1) throw new Error(`_headers should have one block for /*, not ${blocks}.`);
  return headers.replace(/^\/\*(\r?\n)/m, '/*$1  X-Robots-Tag: noindex$1');
}
