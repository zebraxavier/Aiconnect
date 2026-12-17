import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import { bookingOpen, workshopDates } from '../backend/lib/summit-event.mjs';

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
  SUMMIT_DB_DRIVER: 'sqlite', DB_HOST: '', DB_PORT: '', DB_NAME: '', DB_USER: '', DB_PASSWORD: '', DB_TLS: '', DB_TLS_CA_FILE: '',
  APP_SECRET: 'isolated-app-secret-for-production-tests',
  ADMIN_PASSWORD: password,
  SMTP_HOST: '', SMTP_USER: '', SMTP_PASSWORD: '', SMTP_BACKUP_USER: '', SMTP_BACKUP_PASSWORD: '', RESEND_MAIL_FROM: '',
  SUMMIT_DAILY_REPORT_RECIPIENTS: '',
  MAIL_FROM: 'Workshop <workshop@example.test>', RESEND_API_KEY: 'mock-mail-key',
  PAYMENT_QR_URL: '', PAYMENT_AMOUNT: '150', EVENT_DATE: '',
};

test('production catches invalid settings before starting', () => {
  for (const [overrides, error] of [
    [{ SUMMIT_PUBLIC_ORIGIN: 'http://workshop.example.test' }, /public HTTPS origin/],
    [{ ADMIN_PASSWORD: 'short' }, /ADMIN_PASSWORD/],
    [{ ADMIN_PASSWORD: 'summit-demo-2026' }, /ADMIN_PASSWORD/],
    [{ RESEND_API_KEY: '' }, /Configure SMTP or Resend/],
    [{ PAYMENT_AMOUNT: 'invalid' }, /valid payment amount and QR/],
    [{ SUMMIT_DB_DRIVER: 'mysql' }, /DB_NAME, DB_USER, DB_PASSWORD/],
    [{ DB_NAME: 'unselected_database' }, /Set SUMMIT_DB_DRIVER=mysql/],
    [{ SUMMIT_DATA_DIR: 'frontend/public/records' }, /outside the public frontend directory/],
  ]) {
    const child = spawnSync(process.execPath, ['backend/server.mjs', '--production'], {
      cwd: root, env: { ...config, ...overrides }, encoding: 'utf8', timeout: 5_000,
    });
    assert.equal(child.status, 1);
    assert.match(child.stderr, error);
  }
});

test('the obsolete demo startup flag exits before serving traffic', () => {
  const child = spawnSync(process.execPath, ['backend/server.mjs', '--demo'], {
    cwd: root, env: config, encoding: 'utf8', timeout: 5_000,
  });
  assert.equal(child.status, 1);
  assert.match(child.stderr, /Demo mode has been removed/);
  assert.doesNotMatch(child.stdout, /listening/);
});

test('cPanel config check reports multiple errors and never needs a database connection', () => {
  const check = overrides => spawnSync(process.execPath, ['app.cjs', '--check-config'], {
    cwd: root, env: { ...config, SUMMIT_DB_DRIVER: 'mysql', DB_PORT: '1', ...overrides }, encoding: 'utf8', timeout: 5_000,
  });
  const invalid = check({ SUMMIT_PUBLIC_ORIGIN: '', ADMIN_PASSWORD: 'short', SMTP_HOST: 'smtp.example.test' });
  assert.equal(invalid.status, 1);
  for (const key of ['SUMMIT_PUBLIC_ORIGIN', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'ADMIN_PASSWORD', 'SMTP_USER', 'SMTP_PASSWORD']) {
    assert.ok(invalid.stderr.includes(key));
  }
  const valid = check({ DB_NAME: 'summit_fixture', DB_USER: 'summit_fixture', DB_PASSWORD: 'database-test-secret' });
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /Production configuration is valid.*MySQL/);
  assert.doesNotMatch(valid.stdout + valid.stderr, /database-test-secret|mock-mail-key|prod-test!/);
});

test('one-shot production report runner initializes the next report without opening HTTP', async () => {
  const data = await mkdtemp(join(tmpdir(), 'workshop-one-shot-report-'));
  try {
    const child = spawnSync(process.execPath, ['backend/server.mjs', '--production', '--reports-once'], {
      cwd: root, env: { ...config, SUMMIT_DATA_DIR: data, SUMMIT_DAILY_REPORT_RECIPIENTS: 'first@example.test,second@example.test,third@example.test' },
      encoding: 'utf8', timeout: 5_000,
    });
    assert.equal(child.status, 0, child.stderr);
    assert.doesNotMatch(child.stdout, /listening/);
    const db = new DatabaseSync(join(data, 'registrations.sqlite'), { readOnly: true });
    try {
      const row = db.prepare('SELECT scheduled_at, prepared_at FROM daily_report_runs').get();
      assert.ok(row.scheduled_at > Date.now() - 5_000);
      assert.equal(row.prepared_at, null);
    } finally {
      db.close();
    }
  } finally {
    await rm(data, { recursive: true, force: true });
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
  const mysql = process.env.SUMMIT_TEST_MYSQL === '1';
  const database = mysql ? {
    SUMMIT_DB_DRIVER: 'mysql', DB_HOST: process.env.DB_HOST ?? '', DB_PORT: process.env.DB_PORT ?? '',
    DB_NAME: process.env.DB_NAME ?? '', DB_USER: process.env.DB_USER ?? '', DB_PASSWORD: process.env.DB_PASSWORD ?? '',
    DB_TLS: process.env.DB_TLS ?? '', DB_TLS_CA_FILE: process.env.DB_TLS_CA_FILE ?? '',
  } : {};
  const data = await mkdtemp(join(tmpdir(), 'workshop-production-'));
  const mailPath = join(data, 'mail.jsonl');
  const confirmationGate = join(data, 'confirmation-release');
  const entryPoint = mysql ? ['app.cjs'] : ['backend/server.mjs', '--production'];
  const child = spawn(process.execPath, ['--import', './tests/capture-resend.mjs', ...entryPoint], {
    cwd: root, env: { ...config, ...database, SUMMIT_DATA_DIR: data, TEST_MAIL_PATH: mailPath, TEST_MAIL_REJECT_FILE: '', TEST_CONFIRMATION_GATE: confirmationGate }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stopped = once(child, 'exit');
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
    const registrationScript = await student('/registration.js');
    assert.equal(registrationScript.status, 200);
    assert.match(registrationScript.text, /We emailed your verification code/);
    assert.doesNotMatch(registrationScript.text, /demoCode|Demo code|Demo QR/);
    const empty = await student('/api/summit/registration');
    assert.equal(empty.headers['cache-control'], 'no-store');
    assert.match(empty.headers['set-cookie'][0], /; HttpOnly; SameSite=Lax; Secure/);
    assert.equal(JSON.parse(empty.text).settings.qr, undefined);

    const details = { name: 'Workshop Student', college: 'Example College', degree: 'MCA', department: 'Computer Science', address: 'Example Street', phone: '9876500123', email: 'student@example.test', interest: 'AI & Data Science', workshopDate: workshopDates.find(date => bookingOpen(date.value, Date.now()))?.value };
    const saved = await post(student, '/api/summit/registration', details);
    assert.equal(saved.status, 200);
    const id = JSON.parse(saved.text).registration.id;
    const duplicate = await post(visitor(port), '/api/summit/registration', { ...details, email: details.email.toUpperCase() });
    // An unverified draft never locks the email; only a verified registration owns it.
    assert.equal(duplicate.status, 200);
    assert.notEqual(JSON.parse(duplicate.text).registration.id, id);
    const otp = await post(student, '/api/summit/otp/email/send', {});
    assert.equal(otp.status, 200);
    assert.equal(JSON.parse(otp.text).demoCode, undefined);
    const [verification] = await messages();
    assert.deepEqual(verification.to, [details.email]);
    const code = verification.text.match(/code is (\d{6})\./)[1];
    const verified = await post(student, '/api/summit/otp/email/verify', { code });
    assert.match(JSON.parse(verified.text).settings.qr, /^data:image\/png;base64,/);

    const receipt = await sharp({ create: { width: 300, height: 440, channels: 3, background: '#713aba' } }).png().toBuffer();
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
    const search = await admin('/api/summit/admin/list?q=WORKSHOP%20STUDENT');
    assert.equal(search.status, 200);
    assert.ok(JSON.parse(search.text).registrations.some(row => row.id === id && row.status === 'review'));
    const stored = await admin(`${record}/proof`);
    assert.equal(stored.status, 200);
    assert.deepEqual(stored.bytes, receipt);

    const replacement = await post(admin, `${record}/review`, { action: 'request_update', note: 'Please show the UTR in the screenshot.' });
    assert.equal(JSON.parse(replacement.text).registration.mail_state, 'sent');
    const [, requestEmail] = await messages();
    assert.ok(requestEmail.text.includes(`${origin}/register`));
    assert.match(requestEmail.text, /Reason: Please show the UTR/);
    assert.equal((await upload()).status, 200);
    const approvalRequest = post(admin, `${record}/review`, { action: 'approve' });
    try {
      const deadline = Date.now() + 4_000;
      while ((await messages()).length < 3 && Date.now() < deadline) await delay(20);
      assert.equal((await messages()).length, 3);
      assert.equal((await admin(record, { method: 'DELETE' })).status, 409);
      assert.equal((await admin(`/api/summit/admin/list`)).status, 200);
      assert.equal((await admin(`${record}/proof`)).status, 200);
    } finally {
      await writeFile(confirmationGate, 'ready');
    }
    const approval = await approvalRequest;
    assert.equal(JSON.parse(approval.text).registration.mail_state, 'sent');
    const [, , confirmation] = await messages();
    assert.match(confirmation.text, /Exploring Agentic AI workshop/);
    assert.match(confirmation.text, /123456789012/);
    assert.equal((await admin('/api/summit/admin/export')).status, 200);
    assert.equal((await admin(record, { method: 'DELETE' })).status, 200);
    assert.equal((await admin(`${record}/proof`)).status, 404);
  } finally {
    if (child.exitCode === null) { child.kill(); await stopped; }
    await rm(data, { recursive: true, force: true });
  }
});
