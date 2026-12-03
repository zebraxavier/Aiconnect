import { organizerAccess, organizerEnabled } from './summit-admin.mjs';

const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive' };

export function page(request, html, { privateResponse = false } = {}) {
  return new Response(request.method === 'HEAD' ? null : html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https: data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      ...(privateResponse ? privateHeaders : {}),
    },
  });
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
