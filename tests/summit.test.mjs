// End-to-end checks against the real standalone server in demo mode, using a temporary data folder.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { settings } from '../backend/lib/summit-api.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
let data;
let server;
let base;

before(async () => {
  data = await mkdtemp(join(tmpdir(), 'summit-test-'));
  server = spawn(process.execPath, ['backend/server.mjs', '--demo'], {
    cwd: root, env: { ...process.env, SUMMIT_PORT: '0', SUMMIT_DEMO_DATA_DIR: data, EVENT_DATE: '12 March 2027', EVENT_VENUE: 'Test Hall' },
  });
  base = await new Promise((resolve, reject) => {
    server.stdout.on('data', chunk => {
      const match = String(chunk).match(/listening on ([\d.]+:\d+)/);
      if (match) resolve(`http://${match[1]}`);
    });
    server.stderr.on('data', chunk => { if (!/ExperimentalWarning|trace-warnings/.test(chunk)) reject(new Error(String(chunk))); });
  });
});

after(async () => {
  const closed = new Promise(resolve => server.once('exit', resolve));
  server.kill();
  await closed;
  await rm(data, { recursive: true, force: true });
});

function browser() {
  let jar = '';
  return async (path, { body, method = body === undefined ? 'GET' : 'POST', headers = {} } = {}) => {
    const json = body !== undefined && !(body instanceof FormData);
    const response = await fetch(base + path, {
      method, redirect: 'manual',
      headers: { ...(jar && { Cookie: jar }), ...(json && { 'Content-Type': 'application/json' }), ...headers },
      body: json ? JSON.stringify(body) : body,
    });
    for (const line of response.headers.getSetCookie()) jar = line.split(';')[0];
    return response;
  };
}

const student = { name: 'Test Student', college: 'Test College', degree: 'B.E.', interest: 'Cybersecurity', address: '1 Test Street', email: 'student@example.com', phone: '98765 43210' };
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function proofForm(bytes = png, type = 'image/png', reference = '123456789010') {
  const form = new FormData();
  form.set('proof', new File([bytes], 'proof.png', { type }));
  if (reference !== null) form.set('reference', reference);
  return form;
}

async function verifyEmail(visit) {
  const { demoCode } = await (await visit('/api/summit/otp/email/send', { body: {} })).json();
  return (await visit('/api/summit/otp/email/verify', { body: { code: demoCode } })).json();
}

async function payReady(details = student) {
  const visit = browser();
  await visit('/api/summit/registration');
  await visit('/api/summit/registration', { body: details });
  await verifyEmail(visit);
  return visit;
}

async function organizer() {
  const visit = browser();
  assert.equal((await visit('/api/summit/admin/session', { body: { password: 'summit-demo-2026' } })).status, 200);
  return visit;
}

test('every page loads and every local file it references exists', async () => {
  const visit = await organizer();
  for (const path of ['/', '/register', '/organizer/sign-in', '/admin']) {
    const response = await visit(path);
    assert.equal(response.status, 200, path);
    const policy = response.headers.get('Content-Security-Policy');
    assert.match(policy, /font-src 'self';/);
    const html = await response.text();
    for (const [, asset] of html.matchAll(/(?:src|href)="(\/[^"]+\.(?:css|js|svg|png))"/g)) {
      const file = await visit(asset);
      assert.equal(file.status, 200, asset);
      const source = await file.text();
      for (const [, font] of source.matchAll(/url\('(\/fonts\/[^']+)'\)/g)) assert.equal((await visit(font)).status, 200, font);
      for (const [, imported] of source.matchAll(/from '\.(\/[\w-]+\.js)'/g)) assert.equal((await visit(imported)).status, 200, imported);
    }
  }
});

test('unknown pages return a 404 page and guests cannot reach the dashboard', async () => {
  const visit = browser();
  const missing = await visit('/nothing-here');
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /Page not found/);
  assert.equal((await visit('/admin')).status, 404);
  for (const path of ['session', 'list', 'export']) assert.equal((await visit(`/api/summit/admin/${path}`)).status, 401, path);
});

test('event details are public and do not start a registration session', async () => {
  const response = await browser()('/api/summit/event');
  assert.deepEqual(await response.json(), { name: 'Exploring Agentic AI', date: '12 March 2027', time: '10:00 AM – 4:30 PM', venue: 'Test Hall', contact: 'Mrs. R. Gomathi, +91 87540 98868', fee: '₹150' });
  assert.equal(response.headers.getSetCookie().length, 0);
});

test('payment settings only expose a valid UPI ID alongside a working QR', () => {
  const env = { PAYMENT_PAYEE: 'KGiSL IIM', PAYMENT_QR_URL: 'https://example.com/qr.png' };
  assert.equal(settings({ ...env, PAYMENT_UPI_ID: 'summit@bank' }).upiLink, 'upi://pay?pa=summit@bank&pn=KGiSL%20IIM&am=150.00&cu=INR&tn=Exploring%20Agentic%20AI%20pass');
  assert.equal(settings({ ...env, PAYMENT_UPI_ID: 'summit@bank&am=1' }).upiLink, '');
  assert.equal(settings({ ...env, PAYMENT_QR_URL: '', PAYMENT_UPI_ID: 'summit@bank' }).upiId, '');
});

test('live payment settings default to the bundled college QR', async () => {
  const asset = await readFile(new URL('../backend/assets/payment-qr.png', import.meta.url));
  const qr = `data:image/png;base64,${asset.toString('base64')}`;
  const env = { BUNDLED_PAYMENT_QR: qr };
  assert.deepEqual(settings(env), { demo: false, fee: '₹150', payee: 'KGISL IIM', qr, upiId: '', upiLink: '' });
  const custom = settings({ ...env, PAYMENT_QR_URL: 'https://example.com/qr.png', PAYMENT_PAYEE: 'Other payee' });
  assert.equal(custom.qr, 'https://example.com/qr.png');
  assert.equal(custom.payee, 'Other payee');
});

test('email verification saves the mobile number and unlocks payment by itself', async () => {
  const visit = browser();
  await visit('/api/summit/registration');
  const record = { ...student, email: 'codes@example.com', phone: '9876500001' };
  const saved = await (await visit('/api/summit/registration', { body: record })).json();
  assert.equal(saved.registration.phone, '+919876500001');
  assert.equal(saved.settings.qr, undefined);
  assert.equal((await visit('/api/summit/otp/phone/send', { body: {} })).status, 404);
  assert.equal((await visit('/api/summit/otp/phone/verify', { body: { code: '123456' } })).status, 404);
  assert.equal((await visit('/api/summit/proof', { body: proofForm() })).status, 403);
  const sent = await (await visit('/api/summit/otp/email/send', { body: {} })).json();
  assert.ok(sent.registration.emailResendIn > 40_000 && sent.registration.emailResendIn <= 45_000);
  assert.equal((await visit('/api/summit/otp/email/send', { body: {} })).status, 429);
  const wrong = sent.demoCode === '000000' ? '111111' : '000000';
  assert.equal((await visit('/api/summit/otp/email/verify', { body: { code: wrong } })).status, 400);
  const first = await (await visit('/api/summit/otp/email/verify', { body: { code: sent.demoCode } })).json();
  assert.equal(first.registration.emailVerified, true);
  assert.equal(first.settings.qr, '/demo-qr.png');

  const changedPhone = await (await visit('/api/summit/registration', { body: { ...record, phone: '9876500009' } })).json();
  assert.equal(changedPhone.registration.phone, '+919876500009');
  assert.equal(changedPhone.registration.emailVerified, true);
  const changedEmail = await (await visit('/api/summit/registration', { body: { ...record, email: 'updated@example.com' } })).json();
  assert.equal(changedEmail.registration.emailVerified, false);
  assert.equal(changedEmail.settings.qr, undefined);
});

test('cross-site writes and fake images are rejected', async () => {
  const visit = await payReady({ ...student, email: 'guard@example.com', phone: '9876500002' });
  assert.equal((await visit('/api/summit/defer', { body: {}, headers: { Origin: 'https://attacker.example' } })).status, 403);
  assert.equal((await visit('/api/summit/proof', { body: proofForm(new TextEncoder().encode('not an image')) })).status, 400);
});

test('pay later, proof, replacement request, approval, email and export', async () => {
  const visit = await payReady();
  assert.equal((await (await visit('/api/summit/defer', { body: {} })).json()).registration.deferred, true);
  assert.equal((await visit('/api/summit/proof', { body: proofForm(png, 'image/png', null) })).status, 400);
  const { registration } = await (await visit('/api/summit/proof', { body: proofForm() })).json();
  assert.equal(registration.status, 'review');
  assert.equal((await visit('/api/summit/registration', { body: student })).status, 409);

  const admin = await organizer();
  const review = async body => (await admin(`/api/summit/admin/${registration.id}/review`, { body })).json();
  assert.equal((await admin(`/api/summit/admin/${registration.id}/proof`)).headers.get('Content-Type'), 'image/png');
  const search = await (await admin('/api/summit/admin/list?q=123456789010')).json();
  assert.deepEqual(search.registrations.map(row => row.id), [registration.id]);
  const requestMailPath = join(data, 'outbox', `summit-proof-update-${registration.id}.json`);
  await mkdir(requestMailPath);
  const requested = (await review({ action: 'request_update', note: 'Blurred' })).registration;
  assert.equal(requested.status, 'needs_update');
  assert.equal(requested.mail_state, 'failed');
  assert.equal((await (await visit('/api/summit/registration')).json()).registration.reviewNote, 'Blurred');
  await rmdir(requestMailPath);
  const retried = (await review({ action: 'retry_email' })).registration;
  assert.equal(retried.mail_state, 'sent');
  const requestMail = JSON.parse(await readFile(requestMailPath, 'utf8'));
  assert.equal(requestMail.to, student.email);
  assert.match(requestMail.text, /Reason: Blurred/);
  assert.ok(requestMail.text.includes(registration.id));
  assert.equal((await review({ action: 'retry_email' })).registration.mail_sent_at, retried.mail_sent_at);
  await visit('/api/summit/proof', { body: proofForm() });
  const queued = await (await admin(`/api/summit/admin/list?q=${registration.id}`)).json();
  assert.equal(queued.registrations[0].mail_state, 'none');
  const approved = await review({ action: 'approve' });
  assert.equal(approved.registration.status, 'confirmed');
  assert.equal(approved.registration.mail_state, 'sent');

  const mail = JSON.parse(await readFile(join(data, 'outbox', `summit-confirmation-${registration.id}.json`), 'utf8'));
  assert.equal(mail.to, student.email);
  assert.match(mail.text, /Payment amount: ₹150\nUPI transaction reference \(UTR\): 123456789010\n/);
  assert.match(mail.text, /Date: 12 March 2027\nTime: 10:00 AM – 4:30 PM\nVenue: Test Hall\n/);
  const workbook = new Uint8Array(await (await admin('/api/summit/admin/export')).arrayBuffer());
  assert.deepEqual([...workbook.subarray(0, 2)], [0x50, 0x4b]);
});

test('another student can use the same browser, but each payment needs a distinct UTR and screenshot', async () => {
  const admin = await organizer();
  const firstImage = Uint8Array.from([...png, 30]);
  const secondImage = Uint8Array.from([...png, 31]);
  const visit = await payReady({ ...student, email: 'first-device@example.com' });
  const initial = await visit('/api/summit/proof', { body: proofForm(firstImage, 'image/png', '123456789011') });
  assert.equal(initial.status, 200);
  const first = (await initial.json()).registration;
  const database = new DatabaseSync(join(data, 'registrations.sqlite'));
  try {
    // A receipt saved before fingerprints were introduced must still count.
    database.prepare('DELETE FROM registration_proofs WHERE registration_id=?').run(first.id);
  } finally { database.close(); }

  assert.equal((await visit('/api/summit/registration/new', { body: {}, headers: { 'X-Summit-Registration': first.id } })).status, 200);
  assert.equal((await (await visit('/api/summit/registration')).json()).registration, null);
  assert.equal((await visit('/api/summit/registration', { body: student, headers: { 'X-Summit-Registration': first.id } })).status, 409);
  await visit('/api/summit/registration', { body: { ...student, email: 'next-device@example.com' } });
  assert.equal((await verifyEmail(visit)).registration.emailVerified, true);
  assert.equal((await visit('/api/summit/proof', { body: proofForm(secondImage, 'image/png', '123') })).status, 400);
  const sameUtr = await visit('/api/summit/proof', { body: proofForm(secondImage, 'image/png', '1234 5678 9011') });
  assert.equal(sameUtr.status, 409);
  assert.match((await sameUtr.json()).error, /reference was already submitted/);
  const sameImage = await visit('/api/summit/proof', { body: proofForm(firstImage, 'image/png', '123456789012') });
  assert.equal(sameImage.status, 409);
  assert.match((await sameImage.json()).error, /screenshot was already submitted/);
  const accepted = await visit('/api/summit/proof', { body: proofForm(secondImage, 'image/png', '123456789012') });
  assert.equal(accepted.status, 200);
  assert.notEqual((await accepted.json()).registration.id, first.id);
  assert.equal((await admin(`/api/summit/admin/${first.id}/proof`)).status, 200);
});

test('organizer filters by track and reviews the oldest submission first', async () => {
  for (const [index, interest] of [[1, 'Entrepreneurship'], [2, 'Entrepreneurship']]) {
    const visit = await payReady({ ...student, name: `Queue ${index}`, interest, email: `queue${index}@example.com`, phone: `987650010${index}` });
    await visit('/api/summit/proof', { body: proofForm(Uint8Array.from([...png, index]), 'image/png', `12345678902${index}`) });
  }
  const admin = await organizer();
  const query = new URLSearchParams({ status: 'review', interest: 'Entrepreneurship' });
  const result = await (await admin(`/api/summit/admin/list?${query}`)).json();
  assert.deepEqual(result.registrations.map(row => row.name), ['Queue 1', 'Queue 2']);
  assert.equal(result.interests.Entrepreneurship, 2);
});

test('only the organizer can delete a registration and its stored payment files', async () => {
  const visit = await payReady({ ...student, email: 'delete@example.com', phone: '9876500300' });
  const receipt = Uint8Array.from([...png, 9]);
  const { registration } = await (await visit('/api/summit/proof', { body: proofForm(receipt, 'image/png', '123456789029') })).json();
  const path = `/api/summit/admin/${registration.id}`;
  const admin = await organizer();
  const requested = await admin(`${path}/review`, { body: { action: 'request_update', note: 'Provide a sharper screenshot.' } });
  assert.equal((await requested.json()).registration.mail_state, 'sent');
  await visit('/api/summit/proof', { body: proofForm(receipt, 'image/png', '123456789029') });
  const approval = await admin(`${path}/review`, { body: { action: 'approve' } });
  assert.equal((await approval.json()).registration.mail_state, 'sent');
  const proofs = join(data, 'payment-proofs', registration.id);
  const mail = `summit-confirmation-${registration.id}.json`;
  const requestMail = `summit-proof-update-${registration.id}.json`;
  assert.equal((await readdir(proofs)).length, 1);
  assert.ok((await readdir(join(data, 'outbox'))).includes(mail));
  assert.ok((await readdir(join(data, 'outbox'))).includes(requestMail));

  assert.equal((await visit(path, { method: 'DELETE' })).status, 401);
  assert.equal((await admin(path, { method: 'DELETE', headers: { Origin: 'https://example.test' } })).status, 403);
  assert.equal((await admin(`${path}/proof`)).status, 200);
  assert.deepEqual(await (await admin(path, { method: 'DELETE' })).json(), { deleted: true, cleanupPending: false });
  assert.equal((await admin(`${path}/proof`)).status, 404);
  assert.equal((await (await visit('/api/summit/registration')).json()).registration, null);
  assert.equal((await (await admin(`/api/summit/admin/list?q=${registration.id}`)).json()).total, 0);
  assert.deepEqual(await readdir(proofs), []);
  assert.ok(!(await readdir(join(data, 'outbox'))).includes(mail));
  assert.ok(!(await readdir(join(data, 'outbox'))).includes(requestMail));
  assert.deepEqual(await (await admin(path, { method: 'DELETE' })).json(), { deleted: true, cleanupPending: false });
});

test('sign-out ends the organizer session', async () => {
  const admin = await organizer();
  assert.equal((await admin('/api/summit/admin/session', { method: 'DELETE' })).status, 200);
  assert.equal((await admin('/admin')).status, 404);
});
