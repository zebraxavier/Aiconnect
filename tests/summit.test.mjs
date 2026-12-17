// End-to-end checks against the standalone server with isolated storage and simulated email delivery.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { handleSummit, settings } from '../backend/lib/summit-api.mjs';
import { sendEmail } from '../backend/lib/summit-providers.mjs';
import { chainSenders } from '../backend/lib/summit-smtp.mjs';
import { dailyReportSettings, runDailyReports } from '../backend/lib/summit-daily-reports.mjs';
import { makeDailyPaymentWorkbook } from '../backend/lib/summit-excel.mjs';
import { openStorage, productionDatabase } from '../backend/storage.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const organizerPassword = 'test-organizer!';
let data;
let mailPath;
let rejectMailFile;
let server;
let base;

before(async () => {
  data = await mkdtemp(join(tmpdir(), 'summit-test-'));
  mailPath = join(data, 'mail.jsonl');
  rejectMailFile = join(data, 'reject-mail');
  const legacyMigrations = join(data, 'legacy-migrations');
  await mkdir(legacyMigrations);
  const firstMigration = '0000_summit_registration.sql';
  await copyFile(join(root, 'backend/migrations', firstMigration), join(legacyMigrations, firstMigration));
  const { sqlite } = await openStorage(data, legacyMigrations);
  try {
    const insert = sqlite.prepare(`INSERT INTO registrations (id, session_hash, name, college, degree, interest, address, email, phone, status, email_verified, created_at, updated_at)
      VALUES (?, ?, ?, 'Example College', 'MCA', 'Cybersecurity', 'Example Street', ?, '+919876512345', ?, ?, ?, ?)`);
    insert.run('GS-111111111111', 'legacy-confirmed', 'Legacy Confirmed', 'legacy@example.com', 'confirmed', 1, 1000, 1000);
    insert.run('GS-222222222222', 'legacy-draft', 'Legacy Draft', ' LEGACY@EXAMPLE.COM ', 'unpaid', 0, 2000, 2000);
  } finally {
    sqlite.close();
  }
  server = spawn(process.execPath, ['--import', './tests/capture-resend.mjs', 'backend/server.mjs'], {
    cwd: root, env: {
      ...process.env, SUMMIT_PORT: '0', SUMMIT_DATA_DIR: data, SUMMIT_OTP_IP_LIMIT: '60',
      ADMIN_PASSWORD: organizerPassword, APP_SECRET: 'isolated-secret-for-standalone-tests',
      SMTP_HOST: '', SMTP_BACKUP_USER: '', SMTP_BACKUP_PASSWORD: '', RESEND_MAIL_FROM: '', RESEND_API_KEY: 'mock-mail-key', MAIL_FROM: 'Workshop <workshop@example.test>',
      PAYMENT_QR_URL: '', PAYMENT_AMOUNT: '150', EVENT_DATE: '', EVENT_VENUE: 'Test Hall',
      TEST_MAIL_PATH: mailPath, TEST_MAIL_REJECT_FILE: rejectMailFile, TEST_CONFIRMATION_GATE: '',
      // Pin the booking clock before the first workshop so every date is open.
      SUMMIT_TEST_NOW: '2026-12-14T12:00:00+05:30',
    },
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

const student = { name: 'Test Student', college: 'Test College', degree: 'B.E.', department: 'Electronics', interest: 'Cybersecurity', address: '1 Test Street', email: 'student@example.com', phone: '98765 43210', workshopDate: '2026-12-19' };
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function proofForm(bytes = png, type = 'image/png', reference = '123456789010') {
  const form = new FormData();
  form.set('proof', new File([bytes], 'proof.png', { type }));
  if (reference !== null) form.set('reference', reference);
  return form;
}

async function sentEmail(key) {
  const messages = (await readFile(mailPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  const message = messages.findLast(item => item.idempotencyKey.startsWith(key));
  assert.ok(message, `Expected an email for ${key}`);
  return message;
}

async function sendVerification(visit) {
  const response = await visit('/api/summit/otp/email/send', { body: {} });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(Object.keys(result), ['registration']);
  const { registration } = result;
  const message = await sentEmail(`summit-otp-${registration.id}-`);
  assert.deepEqual(message.to, [registration.email]);
  const code = message.text.match(/code is (\d{6})\./)?.[1];
  assert.ok(code);
  return { registration, code };
}

async function verifyEmail(visit) {
  const { code } = await sendVerification(visit);
  return (await visit('/api/summit/otp/email/verify', { body: { code } })).json();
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
  assert.equal((await visit('/api/summit/admin/session', { body: { password: organizerPassword } })).status, 200);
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

test('the event page renders all nine workshop dates in order without JavaScript', async () => {
  const response = await browser()('/');
  const html = await response.text();
  assert.match(html, /Workshop dates · Saturdays/);
  const dates = [...html.matchAll(/<time dateTime="([\d-]+)">([^<]+)<\/time>/gi)];
  assert.deepEqual(dates.map(([, value, label]) => [value, label]), [
    ['2026-12-19', '19 Dec 2026'],
    ['2027-01-09', '9 Jan 2027'],
    ['2027-01-23', '23 Jan 2027'],
    ['2027-01-30', '30 Jan 2027'],
    ['2027-02-06', '6 Feb 2027'],
    ['2027-02-13', '13 Feb 2027'],
    ['2027-02-20', '20 Feb 2027'],
    ['2027-02-27', '27 Feb 2027'],
    ['2027-03-06', '6 Mar 2027'],
  ]);
});

test('event details are public and do not start a registration session', async () => {
  const response = await browser()('/api/summit/event');
  const { dates, ...event } = await response.json();
  assert.equal(dates.length, 9);
  assert.deepEqual(event, { name: 'Exploring Agentic AI', date: '9 Saturdays, 19 Dec 2026 – 6 Mar 2027', time: '10:00 AM – 4:30 PM', venue: 'Test Hall', contact: 'Mrs. R. Gomathi, +91 87540 98868', fee: '₹150' });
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
  assert.deepEqual(settings(env), { fee: '₹150', payee: 'KGISL IIM', qr, upiId: '', upiLink: '' });
  const custom = settings({ ...env, PAYMENT_QR_URL: 'https://example.com/qr.png', PAYMENT_PAYEE: 'Other payee' });
  assert.equal(custom.qr, 'https://example.com/qr.png');
  assert.equal(custom.payee, 'Other payee');
});

test('email verification saves the mobile number and unlocks payment by itself', async () => {
  const visit = browser();
  await visit('/api/summit/registration');
  const record = { ...student, email: 'codes@example.com', phone: '9876500001' };
  const { department, ...withoutDepartment } = record;
  assert.ok(department);
  assert.equal((await visit('/api/summit/registration', { body: withoutDepartment })).status, 400);
  const saved = await (await visit('/api/summit/registration', { body: record })).json();
  assert.equal(saved.registration.phone, '+919876500001');
  assert.equal(saved.settings.qr, undefined);
  assert.equal((await visit('/api/summit/otp/phone/send', { body: {} })).status, 404);
  assert.equal((await visit('/api/summit/otp/phone/verify', { body: { code: '123456' } })).status, 404);
  assert.equal((await visit('/api/summit/proof', { body: proofForm() })).status, 403);
  assert.equal((await visit('/api/summit/defer', { body: {} })).status, 403);
  const sent = await sendVerification(visit);
  assert.ok(sent.registration.emailResendIn > 40_000 && sent.registration.emailResendIn <= 45_000);
  assert.equal((await visit('/api/summit/otp/email/send', { body: {} })).status, 429);
  const wrong = sent.code === '000000' ? '111111' : '000000';
  assert.equal((await visit('/api/summit/otp/email/verify', { body: { code: wrong } })).status, 400);
  const first = await (await visit('/api/summit/otp/email/verify', { body: { code: sent.code } })).json();
  assert.equal(first.registration.emailVerified, true);
  assert.match(first.settings.qr, /^data:image\/png;base64,/);

  const changedPhone = await (await visit('/api/summit/registration', { body: { ...record, phone: '9876500009' } })).json();
  assert.equal(changedPhone.registration.phone, '+919876500009');
  assert.equal(changedPhone.registration.emailVerified, true);
  const changedEmail = await (await visit('/api/summit/registration', { body: { ...record, email: 'updated@example.com' } })).json();
  assert.equal(changedEmail.registration.emailVerified, false);
  assert.equal(changedEmail.settings.qr, undefined);
  assert.notEqual(changedEmail.registration.id, saved.registration.id);
  const admin = await organizer();
  const original = await (await admin(`/api/summit/admin/list?q=${saved.registration.id}`)).json();
  assert.equal(original.registrations[0].email, record.email);
  assert.equal(original.registrations[0].email_verified, 1);
  assert.equal(original.registrations[0].phone, '+919876500009');
});

test('cross-site writes and fake images are rejected', async () => {
  const visit = await payReady({ ...student, email: 'guard@example.com', phone: '9876500002' });
  assert.equal((await visit('/api/summit/defer', { body: {}, headers: { Origin: 'https://attacker.example' } })).status, 403);
  assert.equal((await visit('/api/summit/proof', { body: proofForm(new TextEncoder().encode('not an image')) })).status, 400);
});

test('drafts never lock an email, and verifying a registered email opens that registration', async () => {
  const path = '/api/summit/registration';
  const first = browser();
  const second = browser();
  const details = { ...student, email: 'unique@example.com' };
  await Promise.all([first(path), second(path)]);
  // Two unverified drafts with the same email can both be saved, so a typo or an old draft never blocks a student.
  const attempts = await Promise.all([
    first(path, { body: details }),
    second(path, { body: { ...details, email: ' UNIQUE@EXAMPLE.COM ' } }),
  ]);
  assert.deepEqual(attempts.map(response => response.status), [200, 200]);
  const [firstDraft, secondDraft] = await Promise.all(attempts.map(async response => (await response.json()).registration));
  assert.notEqual(firstDraft.id, secondDraft.id);

  const edited = await first(path, { body: { ...details, name: 'Corrected Name' } });
  assert.equal((await edited.json()).registration.id, firstDraft.id);
  assert.equal((await verifyEmail(first)).registration.emailVerified, true);

  // The same student on another device proves the email and gets their existing registration, not a duplicate.
  const reopened = await verifyEmail(second);
  assert.equal(reopened.recovered, true);
  assert.equal(reopened.registration.id, firstDraft.id);
  assert.equal(reopened.registration.name, 'Corrected Name');
  assert.equal(reopened.registration.emailVerified, true);
  assert.equal((await (await second(path)).json()).registration.id, firstDraft.id);
  // Only the latest device holds the registration.
  assert.equal((await (await first(path)).json()).registration, null);
  const admin = await organizer();
  const unique = await (await admin('/api/summit/admin/list?q=unique@example.com')).json();
  assert.equal(unique.total, 1);

  // A confirmed registration from before this change can be reopened the same way.
  const returning = browser();
  await returning(path);
  assert.equal((await returning(path, { body: { ...details, email: 'legacy@example.com' } })).status, 200);
  const legacyReopened = await verifyEmail(returning);
  assert.equal(legacyReopened.registration.id, 'GS-111111111111');
  assert.equal(legacyReopened.registration.status, 'confirmed');
  const legacy = await (await admin('/api/summit/admin/list?q=legacy@example.com')).json();
  assert.equal(legacy.total, 2);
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
  await writeFile(rejectMailFile, '');
  const { registration: requested } = await review({ action: 'request_update', note: 'Blurred' })
    .finally(() => rm(rejectMailFile));
  assert.equal(requested.status, 'needs_update');
  assert.equal(requested.mail_state, 'failed');
  assert.equal((await (await visit('/api/summit/registration')).json()).registration.reviewNote, 'Blurred');
  const retried = (await review({ action: 'retry_email' })).registration;
  assert.equal(retried.mail_state, 'sent');
  const requestMail = await sentEmail(`summit-proof-update-${registration.id}-`);
  assert.deepEqual(requestMail.to, [student.email]);
  assert.match(requestMail.text, /Reason: Blurred/);
  assert.ok(requestMail.text.includes(registration.id));
  assert.equal((await review({ action: 'retry_email' })).registration.mail_sent_at, retried.mail_sent_at);
  await visit('/api/summit/proof', { body: proofForm() });
  const queued = await (await admin(`/api/summit/admin/list?q=${registration.id}`)).json();
  assert.equal(queued.registrations[0].mail_state, 'none');
  const stale = await admin(`/api/summit/admin/${registration.id}/review`, { body: { action: 'approve', submittedAt: requested.submitted_at } });
  assert.equal(stale.status, 409);
  const proofDirectory = join(data, 'payment-proofs', registration.id);
  const [file] = await readdir(proofDirectory);
  const proofPath = join(proofDirectory, file);
  await rename(proofPath, `${proofPath}.missing`);
  try {
    const missing = await admin(`/api/summit/admin/${registration.id}/review`, { body: { action: 'approve' } });
    assert.equal(missing.status, 409);
    assert.match((await missing.json()).error, /screenshot is unavailable/);
  } finally {
    await rename(`${proofPath}.missing`, proofPath);
  }
  const approved = await review({ action: 'approve', submittedAt: queued.registrations[0].submitted_at });
  assert.equal(approved.registration.status, 'confirmed');
  assert.equal(approved.registration.mail_state, 'sent');

  const mail = await sentEmail(`summit-confirmation-${registration.id}`);
  assert.deepEqual(mail.to, [student.email]);
  assert.match(mail.text, /Payment amount: ₹150\nUPI transaction reference \(UTR\): 123456789010\n/);
  assert.match(mail.text, /Date: 19 Dec 2026\nTime: 10:00 AM – 4:30 PM\nVenue: Test Hall\n/);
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

test('organizer filters by workshop date and track while keeping the oldest submission first', async () => {
  const laterDate = '2027-01-09';
  for (const [index, workshopDate] of [[1, student.workshopDate], [2, laterDate]]) {
    const visit = await payReady({ ...student, name: `Queue ${index}`, interest: 'Entrepreneurship', workshopDate, email: `queue${index}@example.com`, phone: `987650010${index}` });
    await visit('/api/summit/proof', { body: proofForm(Uint8Array.from([...png, index]), 'image/png', `12345678902${index}`) });
  }
  const admin = await organizer();
  const query = new URLSearchParams({ status: 'review', interest: 'Entrepreneurship' });
  const result = await (await admin(`/api/summit/admin/list?${query}`)).json();
  assert.deepEqual(result.registrations.map(row => row.name), ['Queue 1', 'Queue 2']);
  assert.equal(result.interests.Entrepreneurship, 2);
  assert.match(await (await admin('/admin')).text(), /<select id="workshop-date"><option value="">All dates/);

  query.set('workshopDate', laterDate);
  const filtered = await (await admin(`/api/summit/admin/list?${query}`)).json();
  assert.equal(filtered.total, 1);
  assert.deepEqual(filtered.registrations.map(row => row.name), ['Queue 2']);
  assert.equal(filtered.counts.review, 1);
  assert.equal(filtered.interests.Entrepreneurship, 1);
  assert.deepEqual(filtered.workshopDates.find(date => date.value === laterDate), { value: laterDate, label: '9 Jan 2027', count: 1 });

  query.set('workshopDate', '2027-01-23');
  const empty = await (await admin(`/api/summit/admin/list?${query}`)).json();
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.registrations, []);
  assert.equal(empty.workshopDates.find(date => date.value === '2027-01-23').count, 0);
});

function workbookPart(bytes, name) {
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18);
    const nameLength = bytes.readUInt16LE(offset + 26);
    const content = offset + 30 + nameLength + bytes.readUInt16LE(offset + 28);
    if (bytes.toString('utf8', offset + 30, offset + 30 + nameLength) === name) {
      return bytes.subarray(content, content + size);
    }
    offset = content + size;
  }
  assert.fail(`Workbook is missing ${name}`);
}

test('daily 9 AM IST reports separate payment windows, aggregate all registrations and retry only failed recipients', async t => {
  const reportData = await mkdtemp(join(tmpdir(), 'summit-daily-reports-'));
  const mysql = process.env.SUMMIT_TEST_MYSQL === '1' ? productionDatabase({ ...process.env, SUMMIT_DB_DRIVER: 'mysql' }) : null;
  let storage;
  t.after(async () => { await storage?.close(); await rm(reportData, { recursive: true, force: true }); });
  storage = await openStorage(reportData, join(root, 'backend/migrations'), mysql);
  const { db, bucket } = storage;
  const addresses = ['first@example.test', 'second@example.test', 'third@example.test'];
  const sent = [];
  let failSecond = true;
  const env = {
    DB: db, BUCKET: bucket, SUMMIT_DAILY_REPORT_RECIPIENTS: addresses.join(','),
    async SMTP_SEND(message) {
      sent.push(message);
      if (failSecond && message.to === addresses[1]) throw new Error('Test delivery failure');
    },
  };
  const config = dailyReportSettings(env);
  assert.throws(() => dailyReportSettings({ ...env, SUMMIT_DAILY_REPORT_RECIPIENTS: addresses[0] }), /three distinct/);
  const errors = t.mock.method(console, 'error', () => {});
  const cutoff = Date.parse('2026-12-05T09:00:00+05:30');
  const day = 86_400_000;
  const images = new Map([[2, 'png'], [3, 'webp']]);
  for (const [index, format] of images) {
    const image = await sharp({ create: { width: 300 + index, height: 440, channels: 3, background: '#713aba' } }).toFormat(format).toBuffer();
    await bucket.put(`screenshots/${index}`, image);
  }
  const insert = db.prepare(`INSERT INTO registrations (id, session_hash, name, college, degree, department, interest, address, email, phone, proof_key, payment_reference, submitted_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'MCA', ?, 'Cybersecurity', 'Test Street', ?, '+919876512345', ?, ?, ?, ?, ?)`);
  const add = ({ id, name, college, department, created, submitted, utr }) => insert.bind(
    id, id, name, college, department, `${id}@example.test`, utr ? `screenshots/${Number(utr)}` : null, utr ?? null, submitted ?? null, created, created,
  ).run();
  await add({ id: 'old', name: 'Old student', college: 'Example College', department: null, created: cutoff - 2 * day, submitted: cutoff - day - 1, utr: '000000000001' });
  await add({ id: 'start', name: 'Window start', college: 'Example College', department: 'Computer Science', created: cutoff - day, submitted: cutoff - day, utr: '000000000002' });
  await add({ id: 'end', name: 'At cutoff', college: 'Other College', department: 'Engineering', created: cutoff, submitted: cutoff, utr: '000000000003' });
  await add({ id: 'draft', name: 'Pending registration', college: ' example  college ', department: 'computer science', created: cutoff - 1 });

  await runDailyReports(env, config, cutoff - 1);
  assert.equal(sent.length, 0);
  await runDailyReports(env, config, cutoff);
  assert.deepEqual(sent.map(message => message.to), addresses);
  assert.equal(errors.mock.callCount(), 1);
  assert.match(sent[0].text, /Payment proofs: 1/);
  assert.match(sent[0].text, /Registrations: 3/);
  assert.equal(sent[0].attachments.length, 2);
  const sheet1 = 'xl/worksheets/sheet1.xml';
  const sheet2 = 'xl/worksheets/sheet2.xml';
  const sheet3 = 'xl/worksheets/sheet3.xml';
  const paymentAttachment = sent[0].attachments[0].content;
  const registrationAttachment = sent[0].attachments[1].content;
  const payments = workbookPart(paymentAttachment, sheet1).toString();
  assert.match(payments, /A1:D2/);
  assert.match(payments, /Window start/);
  assert.match(payments, /000000000002/);
  assert.doesNotMatch(payments, /Old student|At cutoff|Pending registration/);
  const drawing = workbookPart(paymentAttachment, 'xl/drawings/drawing1.xml').toString();
  assert.match(drawing, /<xdr:from><xdr:col>2<\/xdr:col><xdr:colOff>\d+<\/xdr:colOff><xdr:row>1<\/xdr:row>/);
  assert.match(drawing, /<a:blip r:embed="rId1"/);
  assert.match(workbookPart(paymentAttachment, 'xl/drawings/_rels/drawing1.xml.rels').toString(), /Id="rId1"[^>]+Target="..\/media\/screenshot-1.jpg"/);
  assert.equal((await sharp(workbookPart(paymentAttachment, 'xl/media/screenshot-1.jpg')).metadata()).width, 302);
  const details = workbookPart(registrationAttachment, sheet1).toString();
  assert.match(workbookPart(registrationAttachment, 'xl/workbook.xml').toString(), /Student details.*College counts.*Department counts/);
  assert.match(details, /<autoFilter ref="A1:L4"/);
  assert.match(workbookPart(registrationAttachment, 'xl/workbook.xml').toString(), /Department counts.*Workshop date counts/);
  const dateCounts = workbookPart(registrationAttachment, 'xl/worksheets/sheet4.xml').toString();
  assert.match(dateCounts, /19 Dec 2026<\/t><\/is><\/c><c t="n"><v>0<\/v>/);
  assert.match(dateCounts, /6 Mar 2027/);
  assert.match(dateCounts, /Date not chosen<\/t><\/is><\/c><c t="n"><v>3<\/v>/);
  assert.match(details, /<t xml:space="preserve">Department<\/t>/);
  assert.match(details, /Pending registration.*?Example College.*?Computer Science.*?draft@example.test.*?Test Street/s);
  assert.match(details, /Department not recorded/);
  assert.doesNotMatch(details, /At cutoff/);
  const colleges = workbookPart(registrationAttachment, sheet2).toString();
  assert.match(colleges, /Example College.*?<v>3<\/v>/s);
  const departments = workbookPart(registrationAttachment, sheet3).toString();
  assert.match(departments, /Computer Science.*?<v>2<\/v>/s);
  assert.match(departments, /Department not recorded.*?<v>1<\/v>/s);
  for (const summary of [colleges, departments]) assert.match(summary, /Total registrations.*?<v>3<\/v>/s);

  // Saved attachments remain stable even when a student's proof is resubmitted before a retry.
  await db.prepare('UPDATE registrations SET submitted_at=? WHERE id=?').bind(cutoff + 1, 'start').run();
  failSecond = false;
  await runDailyReports(env, config, cutoff + 60_000);
  assert.deepEqual(sent.map(message => message.to), [...addresses, addresses[1]]);
  assert.equal(sent[1].idempotencyKey, sent[3].idempotencyKey);
  assert.deepEqual(sent[1].attachments, sent[3].attachments);
  await storage.close();
  storage = null;
  storage = await openStorage(reportData, join(root, 'backend/migrations'), mysql);
  Object.assign(env, { DB: storage.db, BUCKET: storage.bucket });
  await runDailyReports(env, config, cutoff + day);
  assert.equal(sent.length, 7);
  assert.match(sent[4].text, /Payment proofs: 1/);
  assert.match(sent[4].text, /Registrations: 4/);
  const nextPayments = workbookPart(sent[4].attachments[0].content, sheet1).toString();
  assert.match(nextPayments, /000000000003/);
  assert.doesNotMatch(nextPayments, /000000000002/);
  assert.equal((await sharp(workbookPart(sent[4].attachments[0].content, 'xl/media/screenshot-1.jpg')).metadata()).width, 303);
  const nextColleges = workbookPart(sent[4].attachments[1].content, sheet2).toString();
  assert.match(nextColleges, /Example College.*?<v>3<\/v>/s);
  assert.match(nextColleges, /Other College.*?<v>1<\/v>/s);
  await runDailyReports(env, config, cutoff + day + 60_000);
  assert.equal(sent.length, 7);
});

test('Excel exports one row per email, with payment screenshots attached to the matching rows', async () => {
  const admin = await organizer();
  const formats = new Map([[1, 'png'], [3, 'jpeg'], [4, 'webp']]);
  let proofSubmittedAt;
  for (let index = 0; index < 26; index++) {
    const visit = browser();
    const saved = await visit('/api/summit/registration', { body: { ...student, name: `Export Student ${index}`, email: `export${index}@example.com`, ...(index === 0 && { department: 'Computer Science' }) } });
    assert.equal(saved.status, 200);
    if (index === 0) {
      await verifyEmail(visit);
      assert.equal((await visit('/api/summit/defer', { body: {} })).status, 200);
    }
    if (formats.has(index)) {
      await verifyEmail(visit);
      const format = formats.get(index);
      const receipt = await sharp({ create: { width: 300 + index, height: 440, channels: 3, background: '#713aba' } }).toFormat(format).toBuffer();
      const proof = await visit('/api/summit/proof', { body: proofForm(receipt, `image/${format}`, `01234567890${index}`) });
      assert.equal(proof.status, 200);
      if (index === 1) {
        const { registration } = await proof.json();
        const request = await admin(`/api/summit/admin/${registration.id}/review`, { body: { action: 'request_update', note: 'Check amount & date.' } });
        assert.equal(request.status, 200);
        proofSubmittedAt = (await request.json()).registration.submitted_at;
      }
    }
  }
  const page = await (await admin('/api/summit/admin/list?q=Export+Student')).json();
  assert.equal(page.total, 26);
  assert.equal(page.registrations.length, 25);
  const exportResponse = await admin('/api/summit/admin/export');
  assert.equal(exportResponse.status, 200);
  assert.equal(exportResponse.headers.get('Content-Type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(exportResponse.headers.get('Content-Disposition'), /\.xlsx/);
  const workbook = Buffer.from(await exportResponse.arrayBuffer());
  const sheet = workbookPart(workbook, 'xl/worksheets/sheet1.xml').toString('utf8');
  const [columns, ...rows] = Array.from(sheet.matchAll(/<row(?: [^>]*)?>(.*?)<\/row>/gs), ([, row]) => Array.from(row.matchAll(/<t xml:space="preserve">(.*?)<\/t>|<v>(.*?)<\/v>/gs), ([, text, number]) => text ?? Number(number)));
  const byEmail = email => Object.fromEntries(columns.map((column, index) => [column, rows.find(row => row.includes(email))[index]]));
  assert.deepEqual(columns, [
    'Registration reference', 'Full name', 'Address', 'College / University', 'Department', 'Degree', 'Mobile', 'Email',
    'Field of interest', 'Email verified', 'Payment status', 'Payment proof (screenshot)', 'UTR number',
    'Proof submitted (IST)', 'Approval status', 'Approval email sent', 'Workshop date',
  ]);
  assert.match(sheet, /<pane ySplit="1" topLeftCell="A2"/);
  assert.match(sheet, new RegExp(`<autoFilter ref="A1:Q${rows.length + 1}"`));
  assert.match(sheet, /<drawing r:id="rId1"\/>/);
  assert.equal(new Set(rows.map(row => row[columns.indexOf('Email')])).size, rows.length);
  assert.equal(rows.filter(row => row[columns.indexOf('Full name')].startsWith('Export Student ')).length, 26);
  const deferred = byEmail('export0@example.com');
  assert.equal(deferred['Full name'], 'Export Student 0');
  assert.equal(deferred['College / University'], student.college);
  assert.equal(deferred.Department, 'Computer Science');
  assert.equal(byEmail('export2@example.com').Department, student.department);
  assert.equal(byEmail('legacy@example.com').Department, 'Department not recorded');
  assert.equal(deferred.Degree, student.degree);
  assert.equal(deferred.Address, student.address);
  assert.equal(deferred.Mobile, '+919876543210');
  assert.equal(deferred['Field of interest'], student.interest);
  assert.equal(deferred['Email verified'], 'Yes');
  assert.equal(deferred['Payment status'], 'Unpaid');
  assert.equal(deferred['Approval status'], 'Not approved');
  assert.equal(deferred['Approval email sent'], 'Not sent');
  assert.equal(deferred['Workshop date'], '19 Dec 2026');
  assert.equal(deferred['Payment proof (screenshot)'], '');
  assert.equal(deferred['Proof submitted (IST)'], '');
  assert.equal(byEmail('export2@example.com')['Email verified'], 'No');
  const replacement = byEmail('export1@example.com');
  assert.equal(replacement['Payment status'], 'New proof requested');
  assert.equal(replacement['Approval status'], 'Not approved');
  assert.equal(replacement['UTR number'], '012345678901');
  assert.equal(replacement['Proof submitted (IST)'], 25569 + (proofSubmittedAt + 19_800_000) / 86_400_000);
  assert.equal(replacement['Approval email sent'], 'Not sent');
  assert.equal(byEmail('export3@example.com')['Approval status'], 'Pending');
  const confirmed = byEmail(student.email);
  assert.equal(confirmed['Payment status'], 'Confirmed');
  assert.equal(confirmed['Approval status'], 'Approved');
  assert.equal(confirmed['Approval email sent'], 'Sent');
  assert.equal(confirmed['Payment proof (screenshot)'], 'Screenshot unavailable');
  const legacy = byEmail('legacy@example.com');
  assert.equal(legacy['Full name'], 'Legacy Confirmed');
  assert.equal(legacy['Approval email sent'], 'Not sent');

  const drawing = workbookPart(workbook, 'xl/drawings/drawing1.xml').toString('utf8');
  const anchors = Array.from(drawing.matchAll(/<xdr:twoCellAnchor editAs="twoCell">\s*<xdr:from><xdr:col>11<\/xdr:col><xdr:colOff>\d+<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row>.*?<a:blip r:embed="rId(\d+)"/gs));
  assert.equal(anchors.length, formats.size);
  for (const index of formats.keys()) {
    const email = `export${index}@example.com`;
    const worksheetRow = rows.findIndex(row => row.includes(email)) + 1;
    const [, , mediaId] = anchors.find(([, row]) => Number(row) === worksheetRow);
    const image = await sharp(workbookPart(workbook, `xl/media/screenshot-${mediaId}.jpg`)).metadata();
    assert.equal(image.format, 'jpeg');
    assert.equal(image.width, 300 + index);
    assert.equal(image.height, 440);
  }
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
  assert.equal((await readdir(proofs)).length, 1);

  assert.equal((await visit(path, { method: 'DELETE' })).status, 401);
  assert.equal((await admin(path, { method: 'DELETE', headers: { Origin: 'https://example.test' } })).status, 403);
  assert.equal((await admin(`${path}/proof`)).status, 200);
  assert.deepEqual(await (await admin(path, { method: 'DELETE' })).json(), { deleted: true, cleanupPending: false });
  assert.equal((await admin(`${path}/proof`)).status, 404);
  assert.equal((await (await visit('/api/summit/registration')).json()).registration, null);
  assert.equal((await (await admin(`/api/summit/admin/list?q=${registration.id}`)).json()).total, 0);
  assert.deepEqual(await readdir(proofs), []);
  assert.deepEqual(await (await admin(path, { method: 'DELETE' })).json(), { deleted: true, cleanupPending: false });
});

test('sign-out ends the organizer session', async () => {
  const admin = await organizer();
  assert.equal((await admin('/api/summit/admin/session', { method: 'DELETE' })).status, 200);
  assert.equal((await admin('/admin')).status, 404);
});

test('only verified students hold workshop slots, and the last slot goes to one student', async () => {
  const path = '/api/summit/registration';
  const busyDate = '2027-03-06';
  const otherDate = '2027-02-27';
  const select = await (await browser()('/register')).text();
  assert.match(select, /<select[^>]*name="workshopDate"[^>]*required/);

  const db = new DatabaseSync(join(data, 'registrations.sqlite'));
  try {
    // Paid students hold their slots; drafts are unverified and unpaid.
    const insert = db.prepare(`INSERT INTO registrations (id, session_hash, name, college, degree, interest, address, email, phone, workshop_date, email_verified, status, created_at, updated_at)
      VALUES (?, ?, 'Slot holder', 'Example College', 'MCA', 'Cybersecurity', 'Example Street', ?, '+919876512345', ?, ?, ?, 1000, 1000)`);
    db.exec('BEGIN');
    for (let index = 0; index < 149; index++) insert.run(`slot-${index}`, `slot-session-${index}`, `slot-${index}@example.test`, busyDate, 1, 'confirmed');
    // Abandoned drafts must not use up slots.
    for (let index = 0; index < 5; index++) insert.run(`draft-${index}`, `draft-session-${index}`, `draft-${index}@example.test`, busyDate, 0, 'unpaid');
    db.exec('COMMIT');
  } finally {
    db.close();
  }

  const applicants = [browser(), browser()];
  const forms = applicants.map((_, index) => ({ ...student, email: `last-slot-${index}@example.test`, workshopDate: busyDate }));
  const { workshopSlots } = await (await applicants[0](path)).json();
  assert.equal(workshopSlots.find(date => date.value === busyDate).remaining, 1);
  assert.equal(workshopSlots.find(date => date.value === otherDate).remaining, 150);
  assert.equal(workshopSlots.find(date => date.value === busyDate).closed, false);
  for (const workshopDate of ['', '2027-01-16']) {
    const invalid = await applicants[0](path, { body: { ...forms[0], workshopDate } });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).field, 'workshopDate');
  }

  // Both drafts save; the slot is claimed when the email is verified.
  for (const [index, visit] of applicants.entries()) assert.equal((await visit(path, { body: forms[index] })).status, 200);
  const codes = [];
  for (const visit of applicants) codes.push((await sendVerification(visit)).code);
  const results = await Promise.all(applicants.map((visit, index) => visit('/api/summit/otp/email/verify', { body: { code: codes[index] } })));
  assert.deepEqual(results.map(response => response.status).sort(), [200, 409]);
  const winner = results.findIndex(response => response.status === 200);
  const loser = 1 - winner;
  const refusal = await results[loser].json();
  assert.match(refusal.error, /Slots booked/);
  assert.equal(refusal.field, 'workshopDate');
  assert.equal(refusal.workshopSlots.find(date => date.value === busyDate).remaining, 0);
  assert.equal((await results[winner].json()).registration.workshopDate, busyDate);

  // The winner can keep editing; a full date blocks new drafts and new OTP requests.
  assert.equal((await applicants[winner](path, { body: { ...forms[winner], name: 'Updated name' } })).status, 200);
  const late = browser();
  await late(path);
  const lateSave = await late(path, { body: { ...forms[0], email: 'late@example.test' } });
  assert.equal(lateSave.status, 409);
  assert.match((await lateSave.json()).error, /Slots booked/);
  assert.equal((await applicants[loser]('/api/summit/otp/email/send', { body: {} })).status, 409);

  // The loser keeps the same code, moves to another date and verifies.
  assert.equal((await applicants[loser](path, { body: { ...forms[loser], workshopDate: otherDate } })).status, 200);
  const verified = await applicants[loser]('/api/summit/otp/email/verify', { body: { code: codes[loser] } });
  assert.equal(verified.status, 200);
  assert.equal((await verified.json()).registration.emailVerified, true);
  assert.equal((await applicants[loser](path, { body: forms[loser] })).status, 409);
  assert.equal((await (await applicants[loser](path)).json()).registration.workshopDate, otherDate);
  assert.equal((await applicants[winner](path, { body: { ...forms[winner], workshopDate: otherDate } })).status, 200);
  assert.equal((await applicants[loser](path, { body: forms[loser] })).status, 200);
});

test('booking for a workshop date closes at midnight IST on the day, including for unpaid students', async t => {
  const storageDir = await mkdtemp(join(tmpdir(), 'summit-closing-'));
  const storage = await openStorage(storageDir, join(root, 'backend/migrations'));
  t.after(async () => { await storage.close(); await rm(storageDir, { recursive: true, force: true }); });
  let now = Date.parse('2026-12-18T23:59:59+05:30');
  const codes = [];
  const env = {
    DB: storage.db, BUCKET: storage.bucket, OTP_IP_LIMIT: 60, APP_SECRET: 'isolated-secret-for-closing-tests', PAYMENT_AMOUNT: '150', BUNDLED_PAYMENT_QR: 'data:image/png;base64,iVBORw0KGgo=',
    NOW: () => now, async SMTP_SEND(message) { codes.push(message.text.match(/code is (\d{6})\./)[1]); },
  };
  let jar = '';
  const visit = async (path, body) => {
    const isForm = body instanceof FormData;
    const response = await handleSummit(new Request(`http://local/api/summit${path}`, {
      method: body === undefined ? 'GET' : 'POST', body: isForm || body === undefined ? body : JSON.stringify(body),
      headers: { ...(jar && { Cookie: jar }), ...(!isForm && body !== undefined && { 'Content-Type': 'application/json' }) },
    }), env);
    for (const line of response.headers.getSetCookie()) jar = line.split(';')[0];
    return { status: response.status, ...(await response.json()) };
  };
  const firstDate = '2026-12-19';
  await visit('/registration');
  assert.equal((await visit('/registration', { ...student, email: 'closing@example.test', workshopDate: firstDate })).status, 200);
  assert.equal((await visit('/otp/email/send', {})).status, 200);
  assert.equal((await visit('/otp/email/verify', { code: codes.at(-1) })).registration.emailVerified, true);

  now = Date.parse('2026-12-19T00:00:00+05:30');
  const { workshopSlots } = await visit('/registration');
  assert.equal(workshopSlots.find(date => date.value === firstDate).closed, true);
  assert.equal(workshopSlots.find(date => date.value === '2027-01-09').closed, false);
  const editing = await visit('/registration', { ...student, email: 'closing@example.test', workshopDate: firstDate });
  assert.equal(editing.status, 409);
  assert.match(editing.error, /closed/);
  const proof = await visit('/proof', proofForm());
  assert.equal(proof.status, 409);
  assert.match(proof.error, /closed/);
  const moved = await visit('/registration', { ...student, email: 'closing@example.test', workshopDate: '2027-01-09' });
  assert.equal(moved.status, 200);
  assert.equal(moved.registration.emailVerified, true);
  assert.equal((await visit('/proof', proofForm())).registration.status, 'review');

  jar = '';
  await visit('/registration');
  assert.equal((await visit('/registration', { ...student, email: 'too-late@example.test', workshopDate: firstDate })).status, 409);
});

test('failed verification emails do not use up the student retry limit', async t => {
  const storageDir = await mkdtemp(join(tmpdir(), 'summit-mail-retry-'));
  const storage = await openStorage(storageDir, join(root, 'backend/migrations'));
  t.after(async () => { await storage.close(); await rm(storageDir, { recursive: true, force: true }); });
  let failing = true;
  const codes = [];
  const env = {
    DB: storage.db, BUCKET: storage.bucket, OTP_IP_LIMIT: 60, APP_SECRET: 'isolated-secret-for-mail-retry-tests', PAYMENT_AMOUNT: '150', BUNDLED_PAYMENT_QR: 'data:image/png;base64,iVBORw0KGgo=',
    NOW: () => Date.parse('2026-12-01T10:00:00+05:30'),
    async SMTP_SEND(message) {
      if (failing) throw Object.assign(new Error('421 Try again later'), { responseCode: 421 });
      codes.push(message.text.match(/code is (\d{6})\./)[1]);
    },
  };
  let jar = '';
  const visit = async (path, body) => {
    const response = await handleSummit(new Request(`http://local/api/summit${path}`, {
      method: body === undefined ? 'GET' : 'POST', body: body === undefined ? body : JSON.stringify(body),
      headers: { ...(jar && { Cookie: jar }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    }), env);
    for (const line of response.headers.getSetCookie()) jar = line.split(';')[0];
    return { status: response.status, ...(await response.json()) };
  };
  await visit('/registration');
  assert.equal((await visit('/registration', { ...student, email: 'retry@example.test', workshopDate: '2026-12-19' })).status, 200);
  for (let attempt = 0; attempt < 15; attempt++) {
    const failed = await visit('/otp/email/send', {});
    assert.equal(failed.status, 502);
    assert.match(failed.error, /details are saved/);
  }
  failing = false;
  assert.equal((await visit('/otp/email/send', {})).status, 200);
  const verified = await visit('/otp/email/verify', { code: codes[0] });
  assert.equal(verified.registration.emailVerified, true);
});

test('an unpaid student holds a slot only until the hold expires', async t => {
  const storageDir = await mkdtemp(join(tmpdir(), 'summit-hold-'));
  const storage = await openStorage(storageDir, join(root, 'backend/migrations'));
  t.after(async () => { await storage.close(); await rm(storageDir, { recursive: true, force: true }); });
  const hour = 3_600_000;
  let now = Date.parse('2026-12-01T10:00:00+05:30');
  let lastCode = '';
  const env = {
    DB: storage.db, BUCKET: storage.bucket, OTP_IP_LIMIT: 1000, SLOT_HOLD_HOURS: 48, APP_SECRET: 'isolated-secret-for-slot-hold-tests', PAYMENT_AMOUNT: '150', BUNDLED_PAYMENT_QR: 'data:image/png;base64,iVBORw0KGgo=',
    NOW: () => now, async SMTP_SEND(message) { lastCode = message.text.match(/code is (\d{6})\./)[1]; },
  };
  const applicant = () => {
    let jar = '';
    return async (path, body) => {
      const isForm = body instanceof FormData;
      const response = await handleSummit(new Request(`http://local/api/summit${path}`, {
        method: body === undefined ? 'GET' : 'POST', body: isForm || body === undefined ? body : JSON.stringify(body),
        headers: { ...(jar && { Cookie: jar }), ...(!isForm && body !== undefined && { 'Content-Type': 'application/json' }) },
      }), env);
      for (const line of response.headers.getSetCookie()) jar = line.split(';')[0];
      return { status: response.status, ...(await response.json()) };
    };
  };
  const date = '2026-12-19';
  const remaining = async visit => (await visit('/registration')).workshopSlots.find(slot => slot.value === date).remaining;
  const verify = async visit => {
    const sent = await visit('/otp/email/send', {});
    if (sent.status !== 200) return sent;
    return visit('/otp/email/verify', { code: lastCode });
  };

  const late = applicant();
  await late('/registration');
  await late('/registration', { ...student, email: 'late-payer@example.test', workshopDate: date });
  const held = await verify(late);
  assert.equal(held.registration.slotHeldUntil, now + 48 * hour);
  assert.equal(held.registration.slotHoldExpired, false);

  // Everyone else on that date has paid, so the date is full while the hold lasts.
  const insert = storage.sqlite.prepare(`INSERT INTO registrations (id, session_hash, name, college, degree, department, interest, address, email, phone, workshop_date, email_verified, status, created_at, updated_at)
    VALUES (?, ?, 'Paid Student', 'College', 'MCA', 'CS', 'Other', 'Street', ?, '+919876500000', ?, 1, 'confirmed', 1, 1)`);
  for (let index = 0; index < 149; index++) insert.run(`GS-${String(index).padStart(12, '0')}`, `paid-${index}`, `paid-${index}@example.test`, date);
  const waiting = applicant();
  assert.equal(await remaining(waiting), 0);
  const tooLate = { ...student, email: 'waiting@example.test', workshopDate: date };
  assert.equal((await waiting('/registration', tooLate)).status, 409);

  // After 48 hours without payment the slot returns to the pool and another student can take it.
  now += 49 * hour;
  assert.equal(await remaining(waiting), 1);
  assert.equal((await late('/registration')).registration.slotHoldExpired, true);
  assert.equal((await waiting('/registration', tooLate)).status, 200);
  const retaken = await verify(waiting);
  assert.equal(retaken.registration?.emailVerified, true, JSON.stringify(retaken));
  assert.equal(await remaining(waiting), 0);

  // The late student cannot pay for the full date, but can move to another date with a fresh hold and pay.
  const blocked = await late('/proof', proofForm(png, 'image/png', '111122223333'));
  assert.equal(blocked.status, 409);
  assert.match(blocked.error, /slot hold expired/);
  const moved = await late('/registration', { ...student, email: 'late-payer@example.test', workshopDate: '2027-01-09' });
  assert.equal(moved.status, 200);
  assert.equal(moved.registration.slotHeldUntil, now + 48 * hour);
  const paid = await late('/proof', proofForm(png, 'image/png', '111122223333'));
  assert.equal(paid.status, 200);
  assert.equal(paid.registration.status, 'review');
  // A submitted payment keeps the slot no matter how long the review takes.
  now += 30 * 24 * hour;
  assert.equal((await late('/registration')).registration.slotHoldExpired, false);
});

test('a failed Gmail send falls back to Resend with its own verified sender', async t => {
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  const sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push({ url, from: JSON.parse(options.body).from });
    return Response.json({ id: 'backup' });
  };
  const env = {
    MAIL_FROM: 'Exploring Agentic AI <agenticaiconnect@gmail.com>', RESEND_API_KEY: 'backup-key',
    RESEND_MAIL_FROM: 'Exploring Agentic AI <noreply@example.test>',
    async SMTP_SEND() { throw Object.assign(new Error('Daily user sending limit exceeded'), { responseCode: 550 }); },
  };
  await sendEmail(env, { to: 'student@example.test', subject: 'Code', text: 'Your code is 123456.', idempotencyKey: 'backup-test' });
  assert.deepEqual(sent, [{ url: 'https://api.resend.com/emails', from: 'Exploring Agentic AI <noreply@example.test>' }]);

  // Without a Resend key the Gmail error reaches the student as before.
  await assert.rejects(sendEmail({ ...env, RESEND_API_KEY: '' }, { to: 'student@example.test', subject: 'Code', text: 'x', idempotencyKey: 'no-backup' }), /sending limit/);
});

test('the backup mailbox sends only when the main mailbox fails', async () => {
  const used = [];
  const working = name => async () => { used.push(name); };
  const broken = name => async () => { used.push(name); throw Object.assign(new Error('Daily user sending limit exceeded'), { responseCode: 550 }); };
  await chainSenders(working('main'), working('backup'))({});
  assert.deepEqual(used, ['main']);
  used.length = 0;
  await chainSenders(broken('main'), working('backup'))({});
  assert.deepEqual(used, ['main', 'backup']);
  used.length = 0;
  await assert.rejects(chainSenders(broken('main'), broken('backup'))({}), /sending limit/);
  assert.deepEqual(used, ['main', 'backup']);
});

test('daily payment reports shrink screenshots so busy days still fit in one email', async () => {
  const screenshot = await sharp({ create: { width: 1080, height: 2400, channels: 3, background: '#5f259f' } }).png().toBuffer();
  const records = [{ name: 'Student', phone: '+919876500000', proof_key: 'proof', payment_reference: '123456789012' }];
  const read = async () => ({ body: screenshot });
  const size = async preset => (await (await makeDailyPaymentWorkbook(records, read, preset)).arrayBuffer()).byteLength;
  const [compact, small] = [await size('compact'), await size('small')];
  assert.ok(small < compact, `small ${small} should be under compact ${compact}`);
  const bare = Buffer.from(await (await makeDailyPaymentWorkbook(records, read, 'none')).arrayBuffer());
  assert.ok(!bare.includes('xl/media/'), 'the last fallback attaches no images');
  assert.ok(bare.includes('organizer dashboard'));
  assert.ok(bare.includes('123456789012'));
});
