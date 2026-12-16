import { admin } from './summit-admin.mjs';
import { bookingClock, bookingOpen, eventInfo, registrationDates, workshopCapacity, workshopDateLabel } from './summit-event.mjs';
import { HttpError, client, consumeLimit, cookie, cookieValue, insertOnce, json, readJson, readProof, statement } from './summit-http.mjs';
import { fingerprint, indexExistingProofs, removeStoredFiles } from './summit-payment.mjs';
import { digest, emailReady, equal, makeCode, sendEmail, signature } from './summit-providers.mjs';

const registrationCookie = 'summit_registration';
const cookieAge = 30 * 24 * 60 * 60;
const hour = 3_600_000;
const interests = new Set(['AI & Data Science', 'Software Development', 'Cybersecurity', 'Design & Product', 'Entrepreneurship', 'Robotics & Engineering', 'Other']);

export function settings(env) {
  const amount = eventInfo(env).amount;
  const customQr = String(env.PAYMENT_QR_URL || '').trim();
  const rawQr = customQr || env.BUNDLED_PAYMENT_QR || '';
  const fee = /^\d{1,7}(\.\d{1,2})?$/.test(amount) && Number(amount) > 0 ? `₹${amount}` : '';
  const payee = customQr ? String(env.PAYMENT_PAYEE || '').trim().slice(0, 120) : 'KGISL IIM';
  const qr = fee && payee && (/^https:\/\/[^\s]+$/i.test(rawQr) || /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(rawQr)) ? rawQr : '';
  const rawUpi = customQr ? String(env.PAYMENT_UPI_ID || '').trim() : '';
  const upiId = qr && /^[\w.-]{2,256}@[a-z][a-z0-9.-]{1,63}$/i.test(rawUpi) ? rawUpi : '';
  const upiLink = upiId ? `upi://pay?pa=${upiId}&pn=${encodeURIComponent(payee)}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Exploring Agentic AI pass')}` : '';
  return { fee, payee: qr ? payee : '', qr, upiId, upiLink };
}

function eventDetails(env) {
  const { name, date, dates, time, venue, contact } = eventInfo(env);
  const now = bookingClock(env);
  return { name, date, dates: dates?.map(item => ({ ...item, closed: !bookingOpen(item.value, now) })), time, venue, contact, fee: settings(env).fee };
}

// A verified student holds a slot once they submit payment, or until their unpaid hold expires,
// so abandoned drafts and students who never pay do not fill a date.
const holdsSlot = "email_verified=1 AND (status<>'unpaid' OR coalesce(hold_expires_at, 0)>?)";
const holdLength = env => Math.round((Number(env.SLOT_HOLD_HOURS) || 48) * hour);
const holdActive = (env, row) => row.status !== 'unpaid' || (row.hold_expires_at || 0) > bookingClock(env);

async function workshopSlots(env) {
  const now = bookingClock(env);
  const { results } = await statement(env, `SELECT workshop_date, count(*) AS booked FROM registrations WHERE workshop_date IS NOT NULL AND ${holdsSlot} GROUP BY workshop_date`, now).all();
  const booked = new Map(results.map(row => [row.workshop_date, Number(row.booked)]));
  return registrationDates(eventInfo(env)).map(date => ({
    ...date, remaining: Math.max(0, workshopCapacity - (booked.get(date.value) || 0)), closed: !bookingOpen(date.value, now),
  }));
}

async function dateUnavailable(env, error) {
  return json({ error, field: 'workshopDate', workshopSlots: await workshopSlots(env) }, 409);
}

const slotsBooked = env => dateUnavailable(env, 'Slots booked for this date. Choose another workshop date.');
const bookingClosed = env => dateUnavailable(env, 'Booking for this date has closed. Choose another workshop date.');

// The aggregate derived table also allows MySQL to read registrations in the UPDATE below.
// Parameters: workshop date, current time, registration id, capacity.
const slotAvailable = `(SELECT booked FROM (SELECT count(*) AS booked FROM registrations WHERE workshop_date=? AND ${holdsSlot} AND id<>?) AS date_bookings) < ?`;

function visibleSettings(env, row) {
  const payment = settings(env);
  return row?.email_verified ? payment : { fee: payment.fee };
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
  const challenge = await statement(env, "SELECT sent_at, expires_at, attempts, proof FROM verification_codes WHERE registration_id=? AND channel='email' AND destination=?", row.id, row.email).first();
  const now = Date.now();
  return {
    id: row.id, name: row.name, college: row.college, degree: row.degree, department: row.department || '', interest: row.interest, address: row.address,
    email: row.email, phone: row.phone, emailVerified: Boolean(row.email_verified),
    workshopDate: row.workshop_date || '', workshopDateLabel: workshopDateLabel(row.workshop_date),
    emailCodeSent: Boolean(challenge?.proof && challenge.expires_at > now && challenge.attempts < 5),
    emailResendIn: challenge ? Math.max(0, challenge.sent_at + 45_000 - now) : 0,
    status: row.status, deferred: Boolean(row.deferred), reviewNote: row.review_note,
    slotHeldUntil: row.email_verified && row.status === 'unpaid' ? row.hold_expires_at || 0 : null,
    slotHoldExpired: Boolean(row.email_verified && !holdActive(env, row)),
  };
}

const needRegistration = row => {
  if (!row) throw new HttpError(409, 'Save your student details to continue.');
};

function field(data, name, max, label) {
  const value = typeof data[name] === 'string' ? data[name].trim() : '';
  // Reject control characters in student data while allowing normal whitespace.
  // eslint-disable-next-line no-control-regex
  if (!value || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) throw new HttpError(400, `Enter a valid ${label}.`);
  return value;
}

async function saveDetails(request, env, previous, sessionToken) {
  const data = await readJson(request);
  const name = field(data, 'name', 100, 'full name');
  const college = field(data, 'college', 160, 'college name');
  const degree = field(data, 'degree', 100, 'degree');
  const department = field(data, 'department', 100, 'department');
  const interest = field(data, 'interest', 80, 'field of interest');
  const address = field(data, 'address', 500, 'address');
  const email = field(data, 'email', 254, 'email address').toLowerCase();
  let phone = field(data, 'phone', 23, 'mobile number').replace(/[\s()-]/g, '');
  if (/^[6-9]\d{9}$/.test(phone)) phone = `+91${phone}`;
  if (!/^\+?[1-9]\d{7,14}$/.test(phone) || !phone.startsWith('+')) throw new HttpError(400, 'Enter a valid mobile number with its country code.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (!interests.has(interest)) throw new HttpError(400, 'Select a field of interest.');
  const now = Date.now();
  const switchingStudent = previous && previous.email !== email && (previous.email_verified || previous.status !== 'unpaid');
  const workshopDate = data.workshopDate;
  const keepingDate = !switchingStudent && workshopDate && workshopDate === previous?.workshop_date;
  if (!keepingDate && !registrationDates(eventInfo(env)).some(date => date.value === workshopDate)) {
    return json({ error: 'Choose a workshop date from the list.', field: 'workshopDate' }, 400);
  }
  if (!bookingOpen(workshopDate, bookingClock(env))) return bookingClosed(env);
  let changed = true;
  if (!previous || switchingStudent) {
    // Leave room for drafts while allowing the configured OTP volume on a shared network.
    await consumeLimit(env, `register:${client(request)}`, Math.max(50, env.OTP_IP_LIMIT * 2), hour);
    if (!sessionToken || switchingStudent) sessionToken = token();
    const id = `GS-${token().slice(0, 12).toUpperCase()}`;
    const sessionHash = await digest(sessionToken);
    const conflict = env.DB.dialect === 'mysql' ? '' : ' ON CONFLICT(session_hash) DO NOTHING';
    try {
      const [result] = await env.DB.batch([
        statement(env, `INSERT INTO registrations (id, session_hash, name, college, degree, department, interest, address, email, phone, workshop_date, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${slotAvailable}${conflict}`, id, sessionHash, name, college, degree, department, interest, address, email, phone, workshopDate, now, now, workshopDate, bookingClock(env), id, workshopCapacity),
      ], { workshopSlots: true });
      changed = Boolean(result.meta.changes);
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY' || !await findRegistration(env, sessionToken)) throw error;
    }
  } else {
    if (previous.status !== 'unpaid') throw new HttpError(409, 'Your submitted registration is locked.');
    const [result] = await env.DB.batch([
      statement(env, // The hold is assigned before workshop_date because MySQL applies SET assignments in order.
      `UPDATE registrations SET hold_expires_at=CASE WHEN email_verified=1 AND email=? AND coalesce(workshop_date, '')<>? THEN ? ELSE hold_expires_at END, name=?, college=?, degree=?, department=?, interest=?, address=?, email=?, phone=?, workshop_date=?, updated_at=CASE WHEN updated_at>=? THEN updated_at+1 ELSE ? END WHERE id=? AND email=? AND status='unpaid' AND (email=? OR email_verified=0) AND (workshop_date=? OR ${slotAvailable})`, email, workshopDate, bookingClock(env) + holdLength(env), name, college, degree, department, interest, address, email, phone, workshopDate, now, now, previous.id, previous.email, email, workshopDate, workshopDate, bookingClock(env), previous.id, workshopCapacity),
      statement(env, `DELETE FROM verification_codes WHERE registration_id=? AND channel='email' AND destination<>? AND EXISTS (SELECT 1 FROM registrations WHERE id=? AND email=? AND status='unpaid')`, previous.id, email, previous.id, email),
    ], { workshopSlots: true });
    changed = Boolean(result.meta.changes);
  }
  const saved = await findRegistration(env, sessionToken);
  if (!changed) {
    const editing = previous && !switchingStudent;
    if (!editing && !saved) return slotsBooked(env);
    if (editing && saved?.status === 'unpaid' && saved.email === previous.email && (saved.email === email || !saved.email_verified) && saved.workshop_date !== workshopDate) return slotsBooked(env);
    if (editing) throw new HttpError(409, 'Your submitted registration is locked.');
  }
  if (!saved || saved.email !== email || saved.workshop_date !== workshopDate) throw new HttpError(409, 'This browser switched registrations. Refresh this page before continuing.');
  return json({ registration: await publicRecord(env, saved), settings: visibleSettings(env, saved), workshopSlots: await workshopSlots(env) }, 200, { 'Set-Cookie': cookie(request, registrationCookie, sessionToken, cookieAge) });
}

// Only a verified registration owns its email. Unverified drafts never lock an address.
const verifiedOwner = (env, row) => statement(env, "SELECT * FROM registrations WHERE email_verified=1 AND lower(trim(email))=lower(trim(?)) AND id<>? ORDER BY CASE status WHEN 'confirmed' THEN 3 WHEN 'review' THEN 2 WHEN 'needs_update' THEN 1 ELSE 0 END DESC, created_at ASC LIMIT 1", row.email, row.id).first();

// The student proved they own the email, so this browser opens their existing registration instead of a duplicate.
async function openExisting(request, env, draft, owner) {
  const sessionToken = token();
  const [moved] = await env.DB.batch([
    statement(env, 'UPDATE registrations SET session_hash=? WHERE id=? AND email_verified=1 AND lower(trim(email))=lower(trim(?))', await digest(sessionToken), owner.id, draft.email),
    statement(env, "DELETE FROM registrations WHERE id=? AND email_verified=0 AND status='unpaid'", draft.id),
  ]);
  if (!moved.meta.changes) throw new HttpError(409, 'Your registration changed. Refresh this page and try again.');
  const opened = await statement(env, 'SELECT * FROM registrations WHERE id=?', owner.id).first();
  return json({ registration: await publicRecord(env, opened), settings: visibleSettings(env, opened), workshopSlots: await workshopSlots(env), recovered: true }, 200, { 'Set-Cookie': cookie(request, registrationCookie, sessionToken, cookieAge) });
}

async function sendCode(request, env, row) {
  if (row.email_verified) return json({ registration: await publicRecord(env, row), settings: visibleSettings(env, row) });
  if (!env.APP_SECRET || env.APP_SECRET.length < 32 || !emailReady(env)) throw new HttpError(503, 'Email verification is pending setup. Your details are saved.');
  // A student reopening their registration already holds a slot, so the draft's date does not matter.
  const returning = await verifiedOwner(env, row);
  if (!returning && row.workshop_date && !bookingOpen(row.workshop_date, bookingClock(env))) return bookingClosed(env);
  if (!returning && row.workshop_date) {
    const taken = await statement(env, `SELECT count(*) AS booked FROM registrations WHERE workshop_date=? AND ${holdsSlot} AND id<>?`, row.workshop_date, bookingClock(env), row.id).first();
    if (Number(taken.booked) >= workshopCapacity) return slotsBooked(env);
  }
  const destination = row.email;
  const now = Date.now();
  const previous = await statement(env, "SELECT sent_at FROM verification_codes WHERE registration_id=? AND channel='email'", row.id).first();
  if (previous && now - previous.sent_at < 45_000) throw new HttpError(429, 'Wait 45 seconds before requesting another code.');
  const refunds = [];
  const refund = () => Promise.all(refunds.map(give => give()));
  try {
    refunds.push(await consumeLimit(env, `otp-contact:email:${await digest(destination)}`, 10, hour));
    refunds.push(await consumeLimit(env, `otp-ip:${client(request)}`, env.OTP_IP_LIMIT, hour));
    refunds.push(await consumeLimit(env, 'otp-global:email', 3000, hour));
  } catch (error) {
    await refund();
    throw error;
  }
  const cutoff = now - 45_000;
  const reserve = `INSERT INTO verification_codes (registration_id, channel, destination, proof, sent_at, expires_at, attempts) VALUES (?, 'email', ?, '', ?, ?, 0)`;
  const challengeValues = [row.id, destination, now, now + 600_000];
  const reservation = env.DB.dialect === 'mysql'
    ? statement(env, `${reserve} ON DUPLICATE KEY UPDATE destination=IF(sent_at<=?, ?, destination), proof=IF(sent_at<=?, '', proof), expires_at=IF(sent_at<=?, ?, expires_at), attempts=IF(sent_at<=?, 0, attempts), sent_at=IF(sent_at<=?, ?, sent_at)`, ...challengeValues, cutoff, destination, cutoff, cutoff, challengeValues[3], cutoff, cutoff, now)
    : statement(env, `${reserve} ON CONFLICT (registration_id, channel) DO UPDATE SET destination=excluded.destination, proof='', sent_at=excluded.sent_at, expires_at=excluded.expires_at, attempts=0 WHERE sent_at<=?`, ...challengeValues, cutoff);
  const reserved = await reservation.run();
  if (!reserved.meta.changes) {
    await refund();
    throw new HttpError(429, 'Wait 45 seconds before requesting another code.');
  }
  const code = makeCode();
  try {
    const proof = await signature(env.APP_SECRET, `otp:${row.id}:email:${destination}:${now}:${code}`);
    await sendEmail(env, { to: destination, subject: 'Your Exploring Agentic AI verification code', text: `Your Exploring Agentic AI verification code is ${code}. It expires in 10 minutes.`, idempotencyKey: `summit-otp-${row.id}-${now}` });
    await statement(env, "UPDATE verification_codes SET proof=? WHERE registration_id=? AND channel='email' AND sent_at=?", proof, row.id, now).run();
  } catch (error) {
    console.error('Verification email failed.', error?.responseCode || error?.code || error?.name || 'unknown');
    // A failed send must not count against the student or hold the resend timer.
    await statement(env, "DELETE FROM verification_codes WHERE registration_id=? AND channel='email' AND sent_at=? AND proof=''", row.id, now).run();
    await refund();
    throw new HttpError(502, 'The code could not be sent. Your details are saved. Tap "Send OTP" again.');
  }
  const updated = await statement(env, 'SELECT * FROM registrations WHERE id=?', row.id).first();
  if (!updated) throw new HttpError(409, 'This registration is no longer available. Start a new registration.');
  if (updated.email !== destination) throw new HttpError(409, 'Your email address changed. Request a new code.');
  return json({ registration: await publicRecord(env, updated) });
}

async function checkCode(request, env, row) {
  if (row.email_verified) return json({ registration: await publicRecord(env, row), settings: visibleSettings(env, row) });
  const { code } = await readJson(request);
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the six-digit verification code.');
  const currentChallenge = "registration_id=? AND channel='email' AND destination=? AND expires_at>? AND proof<>''";
  const challengeArgs = [row.id, row.email, Date.now()];
  const [attempt, challenges] = await env.DB.batch([
    statement(env, `UPDATE verification_codes SET attempts=attempts+1 WHERE ${currentChallenge} AND attempts<5`, ...challengeArgs),
    statement(env, `SELECT * FROM verification_codes WHERE ${currentChallenge}`, ...challengeArgs),
  ]);
  const challenge = attempt.meta.changes && challenges.results[0];
  if (!challenge) throw new HttpError(400, 'The code expired or reached its attempt limit. Request a new code.');
  const approved = equal(challenge.proof, await signature(env.APP_SECRET, `otp:${row.id}:email:${challenge.destination}:${challenge.sent_at}:${code}`));
  if (!approved) throw new HttpError(400, 'That code is incorrect or expired. Check it or request a new code.');
  const owner = await verifiedOwner(env, row);
  if (owner) return openExisting(request, env, row, owner);
  const [result] = await env.DB.batch([
    statement(env, `UPDATE registrations SET email_verified=1, hold_expires_at=?, updated_at=? WHERE id=? AND email=? AND coalesce(workshop_date, '')=? AND ${slotAvailable} AND EXISTS (SELECT 1 FROM verification_codes WHERE registration_id=? AND channel='email' AND sent_at=?)`, bookingClock(env) + holdLength(env), Date.now(), row.id, challenge.destination, row.workshop_date || '', row.workshop_date, bookingClock(env), row.id, workshopCapacity, row.id, challenge.sent_at),
    // A student who lost the last slot keeps the code and can verify after choosing another date.
    statement(env, "DELETE FROM verification_codes WHERE registration_id=? AND channel='email' AND sent_at=? AND EXISTS (SELECT 1 FROM registrations WHERE id=? AND email_verified=1)", row.id, challenge.sent_at, row.id),
  ], { workshopSlots: true });
  const updated = await statement(env, 'SELECT * FROM registrations WHERE id=?', row.id).first();
  if (!updated) throw new HttpError(409, 'This registration is no longer available. Start a new registration.');
  if (!result.meta.changes && !updated.email_verified) {
    if (updated.email === challenge.destination && updated.workshop_date === row.workshop_date) return slotsBooked(env);
    throw new HttpError(409, 'Your registration changed. Refresh this page and try again.');
  }
  return json({ registration: await publicRecord(env, updated), settings: visibleSettings(env, updated) });
}

const usedUtr = `EXISTS (SELECT 1 FROM (SELECT DISTINCT id FROM registrations WHERE payment_reference=?) AS other WHERE other.id<>?)`;
const usedImage = 'EXISTS (SELECT 1 FROM registration_proofs WHERE registration_id<>? AND fingerprint=?)';

async function submitProof(request, env, row) {
  if (!row.email_verified) throw new HttpError(403, 'Verify your email before payment.');
  if (row.status === 'review' || row.status === 'confirmed') return json({ registration: await publicRecord(env, row) });
  if (row.status === 'unpaid' && !bookingOpen(row.workshop_date, bookingClock(env))) {
    throw new HttpError(409, row.workshop_date
      ? 'Booking for your workshop date has closed. Select "Edit details" and choose another date before paying.'
      : 'Choose a workshop date before paying. Select "Edit details" to pick one.');
  }
  const payment = settings(env);
  if (!payment.qr) throw new HttpError(503, 'Payment setup is pending. Your details are saved.');
  const holdExpiredAndFull = async () => {
    if (holdActive(env, row)) return false;
    const taken = await statement(env, `SELECT count(*) AS booked FROM registrations WHERE workshop_date=? AND ${holdsSlot} AND id<>?`, row.workshop_date, bookingClock(env), row.id).first();
    return Number(taken.booked) >= workshopCapacity;
  };
  const holdLost = 'Your slot hold expired and this workshop date is now full. Select "Edit details" and choose another date before paying.';
  if (await holdExpiredAndFull()) throw new HttpError(409, holdLost);
  const { bytes, mime, reference } = await readProof(request);
  await indexExistingProofs(env);
  const hash = await fingerprint(bytes);
  const key = `payment-proofs/${row.id}/${crypto.randomUUID()}`;
  await env.BUCKET.put(key, bytes);
  let result;
  try {
    const now = Math.max(Date.now(), (row.submitted_at || 0) + 1);
    [result] = await env.DB.batch([
      statement(env, `UPDATE registrations SET proof_key=?, proof_type=?, payment_reference=?, payment_fee=?, status='review', deferred=0, review_note=NULL, mail_state='none', mail_started_at=NULL, mail_sent_at=NULL, submitted_at=?, updated_at=? WHERE id=? AND status=? AND email=? AND email_verified=1 AND coalesce(workshop_date, '')=? AND coalesce(proof_key, '')=coalesce(?, '') AND (status<>'unpaid' OR coalesce(hold_expires_at, 0)>? OR ${slotAvailable}) AND NOT ${usedUtr} AND NOT ${usedImage}`, key, mime, reference, payment.fee, now, now, row.id, row.status, row.email, row.workshop_date || '', row.proof_key, bookingClock(env), row.workshop_date, bookingClock(env), row.id, workshopCapacity, reference, row.id, row.id, hash),
      statement(env, `INSERT INTO registration_proofs (proof_key, registration_id, fingerprint) SELECT ?, id, ? FROM registrations WHERE id=? AND proof_key=?`, key, hash, row.id, key),
      insertOnce(env, 'pending_registration_file_deletions', 'file_key', '(file_key, registration_id) SELECT ?, id FROM registrations WHERE id=? AND proof_key=? AND ? IS NOT NULL', row.proof_key, row.id, key, row.proof_key),
    ], { paymentReview: true, workshopSlots: true });
  } catch (error) {
    // A disconnected database may have committed the upload before reporting an error.
    const linked = await env.DB.batch([
      statement(env, 'SELECT proof_key FROM registration_proofs WHERE proof_key=?', key),
    ], { paymentReview: true }).then(([proofs]) => proofs.results.length > 0).catch(() => true);
    if (!linked) await env.BUCKET.delete(key).catch(() => {});
    throw error;
  }
  if (!result.meta.changes) await env.BUCKET.delete(key);
  else if (row.proof_key) await removeStoredFiles(env, row.id);
  const latest = await statement(env, 'SELECT * FROM registrations WHERE id=?', row.id).first();
  if (!result.meta.changes && latest && !['review', 'confirmed'].includes(latest.status)) {
    const duplicates = await statement(env, `SELECT ${usedUtr} AS utr, ${usedImage} AS image`, reference, row.id, row.id, hash).first();
    if (duplicates.utr) throw new HttpError(409, 'This UPI reference was already submitted for another registration. Check the reference on your own payment receipt.');
    if (duplicates.image) throw new HttpError(409, 'This screenshot was already submitted for another registration. Upload your own payment receipt.');
    if (await holdExpiredAndFull()) throw new HttpError(409, holdLost);
  }
  if (!latest || (!result.meta.changes && !['review', 'confirmed'].includes(latest.status))) throw new HttpError(409, 'Your registration changed. Refresh and try again.');
  return json({ registration: await publicRecord(env, latest) });
}

export async function handleSummit(request, env) {
  try {
    const url = new URL(request.url);
    const path = url.pathname.slice('/api/summit'.length);
    if (!env.DB || !env.BUCKET) throw new HttpError(503, 'Registration storage is temporarily unavailable.');
    if (request.method !== 'GET' && (request.headers.get('Sec-Fetch-Site') === 'cross-site' || (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin))) throw new HttpError(403, 'This request must come from the registration site.');
    if (path.startsWith('/admin/')) return await admin(request, env, path);
    if (path === '/event' && request.method === 'GET') return json(eventDetails(env), 200, { 'Cache-Control': 'public, max-age=60' });
    const session = currentToken(request);
    const row = await findRegistration(env, session);
    const expected = request.headers.get('X-Summit-Registration');
    if (request.method === 'POST' && expected && expected !== (row?.id || 'new')) throw new HttpError(409, 'This browser switched registrations. Refresh this page before continuing.');
    if (path === '/registration/new' && request.method === 'POST') {
      return json({ registration: null, settings: visibleSettings(env, null) }, 200, { 'Set-Cookie': cookie(request, registrationCookie, token(), cookieAge) });
    }
    if (path === '/registration' && request.method === 'GET') {
      const headers = session ? {} : { 'Set-Cookie': cookie(request, registrationCookie, token(), cookieAge) };
      return json({ registration: await publicRecord(env, row), settings: visibleSettings(env, row), event: eventDetails(env), workshopSlots: await workshopSlots(env) }, 200, headers);
    }
    if (path === '/registration' && request.method === 'POST') return await saveDetails(request, env, row, session);
    if (request.method !== 'POST') throw new HttpError(404, 'This page is unavailable.');
    needRegistration(row);
    if (path === '/otp/email/send') return await sendCode(request, env, row);
    if (path === '/otp/email/verify') return await checkCode(request, env, row);
    if (path === '/defer') {
      if (!row.email_verified) throw new HttpError(403, 'Verify your email before choosing a payment option.');
      await statement(env, "UPDATE registrations SET deferred=1, updated_at=? WHERE id=? AND email=? AND email_verified=1 AND status='unpaid'", Date.now(), row.id, row.email).run();
      const updated = await findRegistration(env, session);
      if (!updated || !updated.email_verified) throw new HttpError(409, 'Your registration changed. Refresh and try again.');
      return json({ registration: await publicRecord(env, updated) });
    }
    if (path === '/proof') return await submitProof(request, env, row);
    throw new HttpError(404, 'This page is unavailable.');
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    if ((error?.code === 'ERR_SQLITE_ERROR' && error.message === 'registration_email_exists') ||
        (error?.code === 'ER_DUP_ENTRY' && /\bregistrations_(verified_)?email_unique['`]?$/i.test(error.sqlMessage || ''))) {
      return json({ error: 'Already registered using this email address.', field: 'email' }, 409);
    }
    console.error('Registration request failed.', error?.code || error?.name || 'unknown');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
