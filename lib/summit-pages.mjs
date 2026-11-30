import { localOrganizerEnabled, organizerAccess } from './summit-admin.mjs';

const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive' };

export function page(request, html, headers = {}) {
  return new Response(request.method === 'HEAD' ? null : html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com https://*.chatgpt.site",
      ...headers,
    },
  });
}

export function privateNotFound(request) {
  return new Response(request.method === 'HEAD' ? null : 'Page not found.', { status: 404, headers: privateHeaders });
}

export async function organizerPage(request, env, html) {
  if (!(await organizerAccess(request, env))) return privateNotFound(request);
  return page(request, html, privateHeaders);
}

export function organizerSignInPage(request, env, html) {
  return localOrganizerEnabled(env) ? page(request, html, privateHeaders) : privateNotFound(request);
}
