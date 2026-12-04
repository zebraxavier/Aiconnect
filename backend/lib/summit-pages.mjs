import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { organizerAccess, organizerEnabled } from './summit-admin.mjs';

const pageHeaders = {
  'Content-Type': 'text/html; charset=utf-8',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https: data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive' };

function page(request, html, { privateResponse = false } = {}) {
  return new Response(request.method === 'HEAD' ? null : html, {
    headers: privateResponse ? { ...pageHeaders, ...privateHeaders } : pageHeaders,
  });
}

export function publicPage(html) {
  const identity = Buffer.from(html);
  const bodies = { br: brotliCompressSync(identity), gzip: gzipSync(identity), identity };
  const headers = {
    ...pageHeaders,
    'Cache-Control': 'public, max-age=60',
    ETag: `W/"${createHash('sha256').update(identity).digest('base64url')}"`,
  };
  return (request, response) => {
    response.vary('Accept-Encoding');
    const encoding = request.acceptsEncodings('br', 'gzip', 'identity');
    if (!encoding) return response.status(406).end();
    response.set(headers);
    if (encoding !== 'identity') response.set('Content-Encoding', encoding);
    return response.send(bodies[encoding]);
  };
}

export function notFound(request, html) {
  const response = page(request, html);
  return new Response(response.body, { status: 404, headers: response.headers });
}

function privateNotFound(request) {
  return new Response(request.method === 'HEAD' ? null : 'Page not found.', { status: 404, headers: privateHeaders });
}

export async function organizerPage(request, env, html) {
  if (!await organizerAccess(request, env)) return privateNotFound(request);
  return page(request, html, { privateResponse: true });
}

export function organizerSignInPage(request, env, html) {
  return organizerEnabled(env) ? page(request, html, { privateResponse: true }) : privateNotFound(request);
}
