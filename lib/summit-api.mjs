import { admin } from './summit-admin.mjs';
import { HttpError, client, consumeLimit, cookie, cookieValue, json, readJson, readProof, statement } from './summit-http.mjs';
import { digest, equal, makeCode, sendEmail, sendSmsCode, signature, smsReady, verifySmsCode } from './summit-providers.mjs';

const registrationCookie = 'summit_registration';
const cookieAge = 30 * 24 * 60 * 60;
const hour = 3_600_000;
const channels = { email: 'email_verified', phone: 'phone_verified' };
const interests = new Set(['AI & Data Science', 'Software Development', 'Cybersecurity', 'Design & Product', 'Entrepreneurship', 'Robotics & Engineering', 'Other']);

export function isDemo(env) {
  return env.DEMO_MODE === '1' && typeof env.DEMO_OUTBOX === 'function';
}

function settings(env) {
  if (isDemo(env)) return { demo: true, fee: '₹499', payee: 'Genius Summit demo', qr: '/demo-qr.png' };
  const amount = String(env.PAYMENT_AMOUNT || '').trim();
  const rawQr = String(env.PAYMENT_QR_URL || '').trim();
  const fee = /^\d{1,7}(\.\d{1,2})?$/.test(amount) && Number(amount) > 0 ? `₹${amount}` : '';
  const payee = String(env.PAYMENT_PAYEE || '').trim().slice(0, 120);
  const qr = fee && payee && (/^https:\/\/[^\s]+$/i.test(rawQr) || /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(rawQr)) ? rawQr : '';
  return { demo: false, fee, payee: qr ? payee : '', qr };
}

function visibleSettings(env, row) {
  const payment = settings(env);
  return row?.email_verified && row?.phone_verified ? payment : { fee: payment.fee, demo: payment.demo };
}

function token() {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '');
}

function currentToken(request) {
  const value = cookieValue(request, registrationCookie);
  return /^[a-f0-9]{64}$/.test(value) ? value : '';
}

async function findRegistration(env, sessionToken) {
  if (!sessionToken) return null;
  return statement(env, 'SELECT * FROM registrations WHERE session_hash=?', await digest(sessionToken)).first();
}

async function publicRecord(env, row) {
  if (!row) return null;
  const active = await statement(env, 'SELECT channel, destination FROM verification_codes WHERE registration_id=? AND expires_at>? AND attempts<5 AND proof<>?', row.id, Date.now(), '').all();
  return {
    id: row.id, name: row.name, college: row.college, degree: row.degree, interest: row.interest, address: row.address,
    email: row.email, phone: row.phone, emailVerified: Boolean(row.email_verified), phoneVerified: Boolean(row.phone_verified),
    emailCodeSent: active.results.some(item => item.channel === 'email' && item.destination === row.email),
    phoneCodeSent: active.results.some(item => item.channel === 'phone' && item.destination === row.phone),
    status: row.status, deferred: Boolean(row.deferred), reviewNote: row.review_note,
  };
}

const needRegistration = row => {
  if (!row) throw new HttpError(409, 'Save your student details to continue.');
};

function field(data, name, max, label) {
  const value = typeof data[name] === 'string' ? data[name].trim() : '';
  if (!value || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw new HttpError(400, `Enter a valid ${label}.`);
  return value;
}

async function saveDetails(request, env, previous, sessionToken) {
  const data = await readJson(request);
  const name = field(data, 'name', 100, 'full name');
  const college = field(data, 'college', 160, 'college name');
  const degree = field(data, 'degree', 100, 'degree');
  const interest = field(data, 'interest', 80, 'field of interest');
  const address = field(data, 'address', 500, 'address');
  const email = field(data, 'email', 254, 'email address').toLowerCase();
  let phone = field(data, 'phone', 23, 'mobile number').replace(/[\s()-]/g, '');
  if (/^[6-9]\d{9}$/.test(phone)) phone = `+91${phone}`;
  if (!/^\+?[1-9]\d{7,14}$/.test(phone) || !phone.startsWith('+')) throw new HttpError(400, 'Enter a valid mobile number with country code.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (!interests.has(interest)) throw new HttpError(400, 'Select a field of interest.');
  const now = Date.now();
  if (!previous) {
    await consumeLimit(env, `register:${client(request)}`, 50, hour);
    sessionToken ||= token();
    await statement(env, 'INSERT INTO registrations (id, session_hash, name, college, degree, interest, address, email, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(session_hash) DO NOTHING', `GS-${token().slice(0, 12).toUpperCase()}`, await digest(sessionToken), name, college, degree, interest, address, email, phone, now, now).run();
  } else {
    if (previous.status !== 'unpaid') throw new HttpError(409, 'Your submitted registration is locked.');
    const [result] = await env.DB.batch([
      statement(env, `UPDATE registrations SET name=?, college=?, degree=?, interest=?, address=?, email_verified=CASE WHEN email=? THEN email_verified ELSE 0 END, phone_verified=CASE WHEN phone=? THEN phone_verified ELSE 0 END, email=?, phone=?, updated_at=? WHERE id=? AND status='unpaid'`, name, college, degree, interest, address, email, phone, email, phone, now, previous.id),
      statement(env, `DELETE FROM verification_codes WHERE registration_id=? AND EXISTS (SELECT 1 FROM registrations WHERE id=? AND status='unpaid') AND ((channel='email' AND destination<>?) OR (channel='phone' AND destination<>?))`, previous.id, previous.id, email, phone),
    ]);
    if (!result.meta.changes) throw new HttpError(409, 'Your submitted registration is locked.');
  }
  return json({ registration: await publicRecord(env, await findRegistration(env, sessionToken)) }, 200, { 'Set-Cookie': cookie(request, registrationCookie, sessionToken, cookieAge) });
}

async function sendCode(request, env, row, channel, fieldName) {
  if (row[fieldName]) return json({ registration: await publicRecord(env, row) });
  const demo = isDemo(env);
  const providerSms = channel === 'phone' && !demo;
  if (providerSms && !smsReady(env)) throw new HttpError(503, 'SMS verification is pending setup. Your details are saved.');
  if (!providerSms && (!env.APP_SECRET || env.APP_SECRET.length < 32 || (!demo && (!env.RESEND_API_KEY || !env.MAIL_FROM)))) throw new HttpError(503, 'Email verification is pending setup. Your details are saved.');
  const destination = row[channel];
  const now = Date.now();
  const previous = await statement(env, 'SELECT sent_at FROM verification_codes WHERE registration_id=? AND channel=?', row.id, channel).first();
  if (previous && now - previous.sent_at < 45_000) throw new HttpError(429, 'Wait 45 seconds before requesting another code.');
  await consumeLimit(env, `otp-contact:${channel}:${await digest(destination)}`, 5, hour);
  await consumeLimit(env, `otp-ip:${client(request)}`, 24, hour);
  await consumeLimit(env, `otp-global:${channel}`, 500, hour);
  const reserved = await statement(env, `INSERT INTO verification_codes (registration_id, channel, destination, proof, sent_at, expires_at, attempts) VALUES (?, ?, ?, '', ?, ?, 0) ON CONFLICT (registration_id, channel) DO UPDATE SET destination=excluded.destination, proof='', sent_at=excluded.sent_at, expires_at=excluded.expires_at, attempts=0 WHERE sent_at<=?`, row.id, channel, destination, now, now + 600_000, now - 45_000).run();
  if (!reserved.meta.changes) throw new HttpError(429, 'Wait 45 seconds before requesting another code.');
  let code;
  try {
    let proof;
    if (providerSms) {
      proof = await sendSmsCode(env, destination);
    } else {
      code = makeCode();
      proof = await signature(env.APP_SECRET, `otp:${row.id}:${channel}:${destination}:${now}:${code}`);
      if (!demo) await sendEmail(env, { to: destination, subject: 'Your Genius Summit verification code', text: `Your Genius Summit verification code is ${code}. It expires in 10 minutes.`, idempotencyKey: `summit-otp-${row.id}-${now}` });
    }
    await statement(env, 'UPDATE verification_codes SET proof=? WHERE registration_id=? AND channel=? AND sent_at=?', proof, row.id, channel, now).run();
  } catch {
    await statement(env, 'DELETE FROM verification_codes WHERE registration_id=? AND channel=? AND sent_at=? AND proof=?', row.id, channel, now, '').run();
    throw new HttpError(502, 'The code could not be sent. Please try again.');
  }
  const updated = await statement(env, 'SELECT * FROM registrations WHERE id=?', row.id).first();
  if (updated[channel] !== destination) throw new HttpError(409, 'Your contact details changed. Request a new code.');
  return json({ registration: await publicRecord(env, updated), ...(demo ? { demoCode: code } : {}) });
}

async function checkCode(request, env, row, channel, fieldName) {
  if (row[fieldName]) return json({ registration: await publicRecord(env, row), settings: visibleSettings(env, row) });
  const { code } = await readJson(request);
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the six-digit verification code.');
  const challenge = await statement(env, 'UPDATE verification_codes SET attempts=attempts+1 WHERE registration_id=? AND channel=? AND destination=? AND expires_at>? AND attempts<5 AND proof<>? RETURNING *', row.id, channel, row[channel], Date.now(), '').first();
  if (!challenge) throw new HttpError(400, 'The code expired or reached its attempt limit. Request a new code.');
  let approved;
  try {
    approved = channel === 'phone' && !isDemo(env)
      ? await verifySmsCode(env, challenge.proof, code)
      : equal(challenge.proof, await signature(env.APP_SECRET, `otp:${row.id}:${channel}:${challenge.destination}:${challenge.sent_at}:${code}`));
  } catch {
    throw new HttpError(502, 'Verification is temporarily unavailable. Please try again.');
  }
  if (!approved) throw new HttpError(400, 'That code is incorrect or expired. Check it or request a new code.');
  const [result] = await env.DB.batch([
    statement(env, `UPDATE registrations SET ${fieldName}=1, updated_at=? WHERE id=? AND ${channel}=? AND EXISTS (SELECT 1 FROM verification_codes WHERE registration_id=? AND channel=? AND sent_at=?)`, Date.now(), row.id, challenge.destination, row.id, channel, challenge.sent_at),
    statement(env, 'DELETE FROM verification_codes WHERE registration_id=? AND channel=? AND sent_at=?', row.id, channel, challenge.sent_at),
  ]);
  const updated = await statement(env, 'SELECT * FROM registrations WHERE id=?', row.id).first();
  if (!result.meta.changes && !updated[fieldName]) throw new HttpError(409, 'Your contact details changed. Request a new code.');
  return json({ registration: await publicRecord(env, updated), settings: visibleSettings(env, updated) });
}

async function submitProof(request, env, row) {
  if (!row.email_verified || !row.phone_verified) throw new HttpError(403, 'Verify both your email and mobile number before payment.');
  if (row.status === 'review' || row.status === 'confirmed') return json({ registration: await publicRecord(env, row) });
  const payment = settings(env);
  if (!payment.qr) throw new HttpError(503, 'Payment setup is pending. Your details are saved.');
  const { bytes, mime, reference } = await readProof(request);
  const key = `payment-proofs/${row.id}/${crypto.randomUUID()}`;
  await env.BUCKET.put(key, bytes, { httpMetadata: { contentType: mime } });
  let result;
  try {
    const now = Date.now();
    result = await statement(env, `UPDATE registrations SET proof_key=?, proof_type=?, payment_reference=?, payment_fee=?, status='review', deferred=0, review_note=NULL, submitted_at=?, updated_at=? WHERE id=? AND status=? AND email_verified=1 AND phone_verified=1`, key, mime, reference || null, payment.fee, now, now, row.id, row.status).run();
  } catch (error) {
    const current = await statement(env, 'SELECT proof_key FROM registrations WHERE id=?', row.id).first().catch(() => null);
    if (current && current.proof_key !== key) await env.BUCKET.delete(key).catch(() => {});
    throw error;
  }
  if (!result.meta.changes) await env.BUCKET.delete(key);
  else if (row.proof_key) await env.BUCKET.delete(row.proof_key).catch(() => {});
  const latest = await statement(env, 'SELECT * FROM registrations WHERE id=?', row.id).first();
  if (!result.meta.changes && latest.status !== 'review' && latest.status !== 'confirmed') throw new HttpError(409, 'Your registration changed. Refresh and try again.');
  return json({ registration: await publicRecord(env, latest) });
}

export async function handleSummit(request, env) {
  try {
    const url = new URL(request.url);
    const path = url.pathname.slice('/api/summit'.length);
    if (!env.DB || !env.BUCKET) throw new HttpError(503, 'Registration storage is temporarily unavailable.');
    if (request.method !== 'GET' && (request.headers.get('Sec-Fetch-Site') === 'cross-site' || (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin))) throw new HttpError(403, 'This request must come from the registration site.');
    if (path.startsWith('/admin/')) return await admin(request, env, path);
    const session = currentToken(request);
    const row = await findRegistration(env, session);
    if (path === '/registration' && request.method === 'GET') {
      const headers = session ? {} : { 'Set-Cookie': cookie(request, registrationCookie, token(), cookieAge) };
      return json({ registration: await publicRecord(env, row), settings: visibleSettings(env, row) }, 200, headers);
    }
    if (path === '/registration' && request.method === 'POST') return await saveDetails(request, env, row, session);
    if (request.method !== 'POST') throw new HttpError(404, 'This page is unavailable.');
    needRegistration(row);
    const otp = path.match(/^\/otp\/(email|phone)\/(send|verify)$/);
    if (otp) {
      const [, channel, operation] = otp;
      if (operation === 'send') return await sendCode(request, env, row, channel, channels[channel]);
      return await checkCode(request, env, row, channel, channels[channel]);
    }
    if (path === '/defer') {
      await statement(env, "UPDATE registrations SET deferred=1, updated_at=? WHERE id=? AND status='unpaid'", Date.now(), row.id).run();
      return json({ registration: await publicRecord(env, await findRegistration(env, session)) });
    }
    if (path === '/proof') return await submitProof(request, env, row);
    throw new HttpError(404, 'This page is unavailable.');
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error('Summit request failed.', error?.code || error?.name || 'unknown');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
