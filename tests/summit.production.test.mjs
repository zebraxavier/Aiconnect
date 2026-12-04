import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const domain = 'workshop.example.test';
const origin = `https://${domain}`;
const password = 'prod-test!';
const config = {
  ...process.env,
  SUMMIT_PUBLIC_ORIGIN: origin,
  SUMMIT_BIND_ADDRESS: '127.0.0.1',
  SUMMIT_PORT: '0',
  SUMMIT_OTP_IP_LIMIT: '60',
  APP_SECRET: 'isolated-app-secret-for-production-tests',
  ADMIN_PASSWORD: password,
  SMTP_HOST: '', SMTP_USER: '', SMTP_PASSWORD: '',
  SUMMIT_DAILY_REPORT_RECIPIENTS: '',
  MAIL_FROM: 'Workshop <workshop@example.test>', RESEND_API_KEY: 'mock-mail-key',
  DEMO_MODE: '', PAYMENT_QR_URL: '', PAYMENT_AMOUNT: '150',
};

test('production catches invalid settings before starting', () => {
  for (const [overrides, error] of [
    [{ SUMMIT_PUBLIC_ORIGIN: 'http://workshop.example.test' }, /public HTTPS origin/],
    [{ ADMIN_PASSWORD: 'short' }, /ADMIN_PASSWORD/],
    [{ ADMIN_PASSWORD: 'summit-demo-2026' }, /ADMIN_PASSWORD/],
    [{ RESEND_API_KEY: '' }, /Configure SMTP or Resend/],
    [{ PAYMENT_AMOUNT: 'invalid' }, /valid payment amount and QR/],
    [{ SUMMIT_DATA_DIR: 'frontend/public/records' }, /outside the public frontend directory/],
  ]) {
    const child = spawnSync(process.execPath, ['backend/server.mjs', '--production'], {
      cwd: root, env: { ...config, ...overrides }, encoding: 'utf8', timeout: 5_000,
    });
    assert.equal(child.status, 1);
    assert.match(child.stderr, error);
  }
});

function visitor(port) {
  let cookie;
  return (path, { method = 'GET', host = domain, body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path, method, headers: {
      Host: host, ...(cookie && { Cookie: cookie }), ...(body && { Origin: origin, 'Content-Length': body.length }), ...headers,
    } }, async response => {
      try {
        if (response.headers['set-cookie']) cookie = response.headers['set-cookie'][0].split(';')[0];
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        const bytes = Buffer.concat(chunks);
        resolve({ status: response.statusCode, headers: response.headers, bytes, text: bytes.toString('utf8') });
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('production keeps data private and completes workshop registration and both review emails', async () => {
  const data = await mkdtemp(join(tmpdir(), 'workshop-production-'));
  const mailPath = join(data, 'mail.jsonl');
  const child = spawn(process.execPath, ['--input-type=module', '-', '--production'], {
    cwd: root, env: { ...config, SUMMIT_DATA_DIR: data, TEST_MAIL_PATH: mailPath }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const stopped = once(child, 'exit');
  child.stdin.end(`
    import assert from 'node:assert/strict';
    import { appendFile } from 'node:fs/promises';
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://api.resend.com/emails');
      assert.equal(options.headers.Authorization, 'Bearer mock-mail-key');
      await appendFile(process.env.TEST_MAIL_PATH, options.body + '\\n');
      return Response.json({ id: 'test-email' });
    };
    await import('./backend/server.mjs');
  `);
  try {
    const port = await new Promise((resolve, reject) => {
      let stderr = '';
      const timer = setTimeout(() => reject(new Error(`Server did not start. ${stderr}`)), 5_000);
      child.stderr.on('data', chunk => { stderr += chunk; });
      child.on('exit', () => { clearTimeout(timer); reject(new Error(`Server exited. ${stderr}`)); });
      child.stdout.on('data', chunk => {
        const address = String(chunk).match(/listening on [\d.]+:(\d+)/);
        if (address) { clearTimeout(timer); resolve(Number(address[1])); }
      });
    });
    const student = visitor(port);
    const admin = visitor(port);
    const post = (visit, path, data) => visit(path, {
      method: 'POST', body: Buffer.from(JSON.stringify(data)), headers: { 'Content-Type': 'application/json' },
    });
    const messages = async () => (await readFile(mailPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line));

    assert.equal((await student('/healthz', { host: '127.0.0.1' })).status, 200);
    assert.equal((await student('/', { host: 'wrong.example.test' })).status, 421);
    const home = await student('/');
    assert.match(home.text, /AI Workshop/);
    assert.equal(home.headers['strict-transport-security'], 'max-age=31536000');
    assert.equal(home.headers['cache-control'], 'public, max-age=60');
    assert.equal(home.headers.vary, 'Accept-Encoding');
    assert.equal(home.headers['set-cookie'], undefined);
    const compressedHome = await student('/', { headers: { 'Accept-Encoding': 'br, gzip' } });
    assert.equal(compressedHome.headers['content-encoding'], 'br');
    assert.deepEqual(brotliDecompressSync(compressedHome.bytes), home.bytes);
    const unchanged = await student('/', { headers: { 'If-None-Match': home.headers.etag, 'Accept-Encoding': 'br' } });
    assert.equal(unchanged.status, 304);
    assert.equal(unchanged.bytes.length, 0);
    const compressedRegistration = await student('/register', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(compressedRegistration.headers['content-encoding'], 'gzip');
    assert.match(gunzipSync(compressedRegistration.bytes).toString(), /Your details/);
    assert.equal((await student('/register', { method: 'HEAD' })).bytes.length, 0);
    assert.equal((await student('/admin')).status, 404);
    assert.match((await student('/organizer/sign-in')).headers['cache-control'], /private, no-store/);
    assert.equal((await student('/.env')).status, 404);
    assert.equal((await student('/payment-qr.png')).status, 404);
    assert.equal((await student('/demo-qr.png')).status, 404);
    const empty = await student('/api/summit/registration');
    assert.equal(empty.headers['cache-control'], 'no-store');
    assert.match(empty.headers['set-cookie'][0], /; HttpOnly; SameSite=Lax; Secure/);
    assert.equal(JSON.parse(empty.text).settings.qr, undefined);

    const details = { name: 'Workshop Student', college: 'Example College', degree: 'MCA', address: 'Example Street', phone: '9876500123', email: 'student@example.test', interest: 'AI & Data Science' };
    const saved = await post(student, '/api/summit/registration', details);
    assert.equal(saved.status, 200);
    const id = JSON.parse(saved.text).registration.id;
    const otp = await post(student, '/api/summit/otp/email/send', {});
    assert.equal(otp.status, 200);
    assert.equal(JSON.parse(otp.text).demoCode, undefined);
    const [verification] = await messages();
    assert.deepEqual(verification.to, [details.email]);
    const code = verification.text.match(/code is (\d{6})\./)[1];
    const verified = await post(student, '/api/summit/otp/email/verify', { code });
    assert.match(JSON.parse(verified.text).settings.qr, /^data:image\/png;base64,/);

    const receipt = await readFile(join(root, 'backend/assets/demo-qr.png'));
    const upload = async () => {
      const form = new FormData();
      form.set('proof', new File([receipt], 'receipt.png', { type: 'image/png' }));
      form.set('reference', '123456789012');
      const encoded = new Response(form);
      return student('/api/summit/proof', { method: 'POST', body: Buffer.from(await encoded.arrayBuffer()), headers: { 'Content-Type': encoded.headers.get('Content-Type') } });
    };
    assert.equal((await upload()).status, 200);
    const record = `/api/summit/admin/${id}`;
    assert.equal((await student(`${record}/proof`)).status, 401);
    assert.equal((await post(admin, '/api/summit/admin/session', { password })).status, 200);
    assert.equal((await admin('/admin')).status, 200);
    const stored = await admin(`${record}/proof`);
    assert.equal(stored.status, 200);
    assert.deepEqual(stored.bytes, receipt);

    const replacement = await post(admin, `${record}/review`, { action: 'request_update', note: 'Please show the UTR in the screenshot.' });
    assert.equal(JSON.parse(replacement.text).registration.mail_state, 'sent');
    const [, requestEmail] = await messages();
    assert.ok(requestEmail.text.includes(`${origin}/register`));
    assert.match(requestEmail.text, /Reason: Please show the UTR/);
    assert.equal((await upload()).status, 200);
    const approval = await post(admin, `${record}/review`, { action: 'approve' });
    assert.equal(JSON.parse(approval.text).registration.mail_state, 'sent');
    const [, , confirmation] = await messages();
    assert.match(confirmation.text, /Exploring Agentic AI workshop/);
    assert.match(confirmation.text, /123456789012/);
    assert.equal((await admin('/api/summit/admin/export')).status, 200);
  } finally {
    if (child.exitCode === null) { child.kill(); await stopped; }
    await rm(data, { recursive: true, force: true });
  }
});
