const footprint = 5 * 1024 * 1024;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
}

export function cookieValue(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const entry = part.trim();
    if (entry.startsWith(`${name}=`)) return entry.slice(name.length + 1);
  }
  return '';
}

export function cookie(request, name, value, maxAge) {
  const secure = new URL(request.url).protocol === 'https:';
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

async function boundedBody(request, limit) {
  if (Number(request.headers.get('Content-Length')) > limit) throw new HttpError(413, 'The submission is too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'The request is empty.');
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new HttpError(413, 'The submission is too large.');
    }
    chunks.push(value);
  }
  return new Blob(chunks, { type: request.headers.get('Content-Type') || '' });
}

export async function readJson(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new HttpError(415, 'Expected a JSON request.');
  const body = await boundedBody(request, 8 * 1024);
  const data = await body.text().then(JSON.parse).catch(() => null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'The request contains invalid data.');
  return data;
}

export async function readProof(request) {
  const type = request.headers.get('Content-Type') || '';
  if (!type.startsWith('multipart/form-data;')) throw new HttpError(415, 'Choose a payment screenshot.');
  const body = await boundedBody(request, footprint + 128 * 1024);
  const form = await new Response(body, { headers: { 'Content-Type': type } }).formData().catch(() => null);
  const file = form?.get('proof');
  if (!(file instanceof File) || !file.size || file.size > footprint) throw new HttpError(400, 'Choose a screenshot up to 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const leading = Array.from(bytes.subarray(0, 12));
  const prefix = leading.map(byte => byte.toString(16).padStart(2, '0')).join('');
  const isWebp = prefix.startsWith('52494646') && prefix.slice(16, 24) === '57454250';
  const mime = prefix.startsWith('89504e470d0a1a0a') ? 'image/png' : prefix.startsWith('ffd8ff') ? 'image/jpeg' : isWebp ? 'image/webp' : null;
  if (!mime || mime !== file.type) throw new HttpError(400, 'Use a valid PNG, JPG or WebP screenshot.');
  const reference = String(form.get('reference') || '').replace(/\s/g, '');
  if (!/^\d{12}$/.test(reference)) throw new HttpError(400, 'Enter the 12-digit UPI reference (UTR/RRN) from your payment receipt.');
  return { bytes, mime, reference };
}

export const statement = (env, query, ...parameters) => env.DB.prepare(query).bind(...parameters);

export function insertOnce(env, table, key, values, ...parameters) {
  const mysql = env.DB.dialect === 'mysql';
  const insert = mysql ? 'INSERT' : 'INSERT OR IGNORE';
  const conflict = mysql ? ` ON DUPLICATE KEY UPDATE ${key}=${table}.${key}` : '';
  return statement(env, `${insert} INTO ${table} ${values}${conflict}`, ...parameters);
}

export async function consumeLimit(env, key, maximum, window) {
  const now = Date.now();
  const slot = Math.floor(now / window);
  const conflict = env.DB.dialect === 'mysql'
    ? 'ON DUPLICATE KEY UPDATE hits=IF(hits < ?, hits+1, hits)'
    : 'ON CONFLICT (bucket) DO UPDATE SET hits=hits+1 WHERE hits < ?';
  const insert = statement(env, `INSERT INTO request_limits (bucket, hits, expires_at) VALUES (?, 1, ?) ${conflict}`, `${key}:${slot}`, (slot + 1) * window, maximum);
  const cleanup = statement(env, 'DELETE FROM request_limits WHERE expires_at < ?', now - 86_400_000);
  const [result] = await env.DB.batch([insert, cleanup]);
  if (!result.meta.changes) throw new HttpError(429, 'Too many attempts. Please try again later.');
  // Lets a caller give the hit back when the attempt failed on our side.
  return async () => {
    try {
      await statement(env, 'UPDATE request_limits SET hits=hits-1 WHERE bucket=? AND hits>0', `${key}:${slot}`).run();
    } catch { /* a missed refund only costs one attempt */ }
  };
}

export function client(request) {
  return request.headers.get('X-Summit-Client-IP') || 'local';
}
