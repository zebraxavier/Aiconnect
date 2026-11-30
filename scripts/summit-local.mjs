import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { handleSummit } from '../lib/summit-api.mjs';
import { organizerPage, organizerSignInPage, page } from '../lib/summit-pages.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const demo = process.argv.includes('--demo');
try {
  process.loadEnvFile(resolve(root, '.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const data = resolve(root, '.summit-data', demo ? 'demo' : 'local');
await mkdir(data, { recursive: true });
const sqlite = new DatabaseSync(resolve(data, 'registrations.sqlite'));
sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY);');
for (const name of (await readdir(resolve(root, 'drizzle'))).filter(file => file.endsWith('.sql')).sort()) {
  if (sqlite.prepare('SELECT name FROM migrations WHERE name=?').get(name)) continue;
  const sql = await readFile(resolve(root, 'drizzle', name), 'utf8');
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    sqlite.exec(sql);
    sqlite.prepare('INSERT INTO migrations (name) VALUES (?)').run(name);
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}

class Statement {
  constructor(query, args = []) { this.query = query; this.args = args; }
  bind(...args) { return new Statement(this.query, args); }
  run() { return { meta: { changes: Number(sqlite.prepare(this.query).run(...this.args).changes) } }; }
  first() { return sqlite.prepare(this.query).get(...this.args) || null; }
  all() { return { results: sqlite.prepare(this.query).all(...this.args) }; }
}

const db = {
  prepare: query => new Statement(query),
  async batch(statements) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const result = statements.map(query => /^SELECT\b/i.test(query.query) ? query.all() : query.run());
      sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  },
};

const bucket = {
  async put(key, bytes) {
    const location = resolve(data, key);
    await mkdir(dirname(location), { recursive: true });
    await writeFile(location, bytes, { flag: 'wx' });
  },
  async get(key) {
    try {
      return { body: await readFile(resolve(data, key)) };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  },
  async delete(key) {
    await unlink(resolve(data, key)).catch(error => { if (error.code !== 'ENOENT') throw error; });
  },
};

const env = { ...process.env, DB: db, BUCKET: bucket, LOCAL_ORGANIZER: true };
if (demo) {
  const outbox = resolve(data, 'outbox');
  await mkdir(outbox, { recursive: true });
  Object.assign(env, {
    DEMO_MODE: '1', ADMIN_PASSWORD: 'summit-demo-2026',
    APP_SECRET: `local-demo-only-${crypto.randomUUID()}`,
    async DEMO_OUTBOX(message) {
      await writeFile(resolve(outbox, `${message.idempotencyKey}.json`), JSON.stringify(message, null, 2), { flag: 'wx' })
        .catch(error => { if (error.code !== 'EEXIST') throw error; });
    },
  });
}

const assets = new Map([
  ['/landing.css', 'text/css; charset=utf-8'], ['/landing.js', 'text/javascript; charset=utf-8'],
  ['/summit-canvas.js', 'text/javascript; charset=utf-8'],
  ['/summit.css', 'text/css; charset=utf-8'], ['/registration.js', 'text/javascript; charset=utf-8'],
  ['/summit-motion.js', 'text/javascript; charset=utf-8'],
  ['/organizer.js', 'text/javascript; charset=utf-8'], ['/organizer-sign-in.js', 'text/javascript; charset=utf-8'],
  ['/demo-qr.png', 'image/png'],
]);
const landing = await readFile(resolve(root, 'views/landing.html'), 'utf8');
const registration = await readFile(resolve(root, 'views/registration.html'), 'utf8');
const organizer = await readFile(resolve(root, 'views/organizer.html'), 'utf8');
const organizerSignIn = await readFile(resolve(root, 'views/organizer-sign-in.html'), 'utf8');
const host = '127.0.0.1';
const port = Number(process.env.SUMMIT_PORT || 3000);

const server = createServer(async (incoming, outgoing) => {
  try {
    const request = new Request(`http://${host}:${server.address().port}${incoming.url}`, {
      method: incoming.method, headers: incoming.headers,
      ...(['GET', 'HEAD'].includes(incoming.method) ? {} : { body: Readable.toWeb(incoming), duplex: 'half' }),
    });
    const { pathname } = new URL(request.url);
    let response;
    if (pathname.startsWith('/api/summit/')) response = await handleSummit(request, env);
    else if (request.method === 'GET' || request.method === 'HEAD') {
      if (pathname === '/') response = page(request, landing);
      if (pathname === '/register' || pathname === '/register/') response = page(request, registration);
      if (pathname === '/admin' || pathname === '/admin/') response = await organizerPage(request, env, organizer);
      if (pathname === '/organizer/sign-in' || pathname === '/organizer/sign-in/') response = organizerSignInPage(request, env, organizerSignIn);
      if (assets.has(pathname)) {
        const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(resolve(root, 'public', pathname.slice(1))));
        response = new Response(body, { headers: { 'Content-Type': assets.get(pathname), 'X-Content-Type-Options': 'nosniff' } });
      }
    }
    response ||= new Response('Page not found.', { status: 404 });
    const headers = Object.fromEntries(response.headers);
    if (response.headers.has('Set-Cookie')) headers['set-cookie'] = response.headers.getSetCookie();
    outgoing.writeHead(response.status, headers);
    if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
    else outgoing.end();
  } catch (error) {
    console.error('Summit local server error:', error.message);
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
  }
});

server.listen(port, host, () => {
  console.log(`Genius Summit ${demo ? 'demo' : 'local'} running at http://${host}:${server.address().port}/`);
  if (demo) console.log(`Organizer sign-in: http://${host}:${server.address().port}/organizer/sign-in`);
});
