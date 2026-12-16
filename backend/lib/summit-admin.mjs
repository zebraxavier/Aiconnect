import { eventInfo, registrationDates, workshopDateLabel } from './summit-event.mjs';
import { HttpError, client, consumeLimit, cookie, cookieValue, insertOnce, json, readJson, statement } from './summit-http.mjs';
import { digest, equal, sendEmail, signature } from './summit-providers.mjs';
import { makeWorkbook } from './summit-excel.mjs';
import { indexExistingProofs, removeStoredFiles } from './summit-payment.mjs';

const adminCookie = 'summit_admin';
const duration = 8 * 60 * 60;
export const organizerPasswordMinLength = 10;
const interests = new Set(['AI & Data Science', 'Software Development', 'Cybersecurity', 'Robotics & Engineering', 'Design & Product', 'Entrepreneurship', 'Other']);
const statuses = new Set(['unpaid', 'review', 'needs_update', 'confirmed']);
const columns = 'id, name, college, department, degree, interest, address, email, phone, workshop_date, hold_expires_at, email_verified, status, deferred, proof_type, payment_reference, payment_fee, review_note, submitted_at, approved_at, mail_state, mail_sent_at, created_at, updated_at';
const organizerRecord = row => ({ ...row, workshop_date_label: workshopDateLabel(row.workshop_date) });

export function organizerEnabled(env) {
  return env.ADMIN_PASSWORD?.length >= organizerPasswordMinLength && env.ADMIN_PASSWORD.length <= 256 && env.APP_SECRET?.length >= 32;
}

export async function organizerAccess(request, env) {
  if (!organizerEnabled(env)) return false;
  const [expires, nonce, supplied] = cookieValue(request, adminCookie).split('.');
  if (!/^\d{10,14}$/.test(expires) || Number(expires) <= Date.now() || !/^[a-f0-9-]{36}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(supplied)) return false;
  return equal(supplied, await signature(env.APP_SECRET, `admin:${expires}.${nonce}:${await digest(env.ADMIN_PASSWORD)}`));
}

async function signIn(request, env) {
  if (!organizerEnabled(env)) throw new HttpError(404, 'Page not found.');
  await consumeLimit(env, `admin:${client(request)}`, 12, 15 * 60_000);
  const data = await readJson(request);
  const password = typeof data.password === 'string' ? data.password : '';
  if (password.length > 256 || !equal(await digest(password), await digest(env.ADMIN_PASSWORD))) throw new HttpError(401, 'Incorrect organizer password.');
  const session = `${Date.now() + duration * 1000}.${crypto.randomUUID()}`;
  const signed = await signature(env.APP_SECRET, `admin:${session}:${await digest(env.ADMIN_PASSWORD)}`);
  return json({ authenticated: true }, 200, { 'Set-Cookie': cookie(request, adminCookie, `${session}.${signed}`, duration) });
}

async function deleteRegistration(env, id) {
  // Finish an in-flight email before deleting its registration.
  const eligible = "id=? AND (mail_state<>'sending' OR coalesce(mail_started_at, 0)<?)";
  const cutoff = Date.now() - 45_000;
  const statements = [];
  if (env.DB.dialect === 'mysql') {
    // Keep an email claim from changing eligibility between queuing the file and deleting the row.
    statements.push(statement(env, 'SELECT id FROM registrations WHERE id=? FOR UPDATE', id));
  }
  statements.push(insertOnce(env, 'pending_registration_file_deletions', 'file_key', `(file_key, registration_id) SELECT proof_key, id FROM registrations WHERE ${eligible} AND proof_key IS NOT NULL`, id, cutoff));
  statements.push(statement(env, `DELETE FROM registrations WHERE ${eligible}`, id, cutoff));
  const results = await env.DB.batch(statements, { paymentReview: true });
  if (!results.at(-1).meta.changes && await statement(env, 'SELECT id FROM registrations WHERE id=?', id).first()) {
    throw new HttpError(409, 'An email is being sent. Wait a moment and try again.');
  }
  return json({ deleted: true, cleanupPending: await removeStoredFiles(env, id) });
}

async function list(request, env) {
  await removeStoredFiles(env);
  const params = new URL(request.url).searchParams;
  const search = (params.get('q') || '').trim().slice(0, 100);
  const status = statuses.has(params.get('status')) ? params.get('status') : '';
  const interest = interests.has(params.get('interest')) ? params.get('interest') : '';
  const workshopDate = (params.get('workshopDate') || '').slice(0, 120);
  const dateWhere = workshopDate ? ' WHERE workshop_date = ?' : '';
  const dateValues = workshopDate ? [workshopDate] : [];
  const page = Math.min(100_000, Math.max(1, Math.floor(Number(params.get('page')) || 1)));
  const filter = [];
  const values = [];
  if (status) {
    filter.push('status = ?');
    values.push(status);
  }
  if (interest) {
    filter.push('interest = ?');
    values.push(interest);
  }
  if (search) {
    filter.push("instr(lower(concat_ws('\x1f', name, college, department, email, phone, id, payment_reference)), lower(?)) > 0");
    values.push(search);
  }
  const where = dateWhere + (filter.length ? `${dateWhere ? ' AND ' : ' WHERE '}${filter.join(' AND ')}` : '');
  // The review queue is first come, first served.
  const order = status === 'review' ? 'submitted_at ASC, id ASC' : 'created_at DESC, id DESC';
  const [rows, total, statusCounts, interestCounts, dateCounts] = await env.DB.batch([
    statement(env, `SELECT ${columns} FROM registrations${where} ORDER BY ${order} LIMIT 25 OFFSET ${(page - 1) * 25}`, ...dateValues, ...values),
    statement(env, `SELECT count(*) AS count FROM registrations${where}`, ...dateValues, ...values),
    statement(env, `SELECT status, count(*) AS count FROM registrations${dateWhere} GROUP BY status`, ...dateValues),
    statement(env, `SELECT interest, count(*) AS count FROM registrations${dateWhere} GROUP BY interest`, ...dateValues),
    statement(env, 'SELECT workshop_date, count(*) AS count FROM registrations WHERE workshop_date IS NOT NULL GROUP BY workshop_date ORDER BY workshop_date'),
  ]);
  const workshopDates = new Map(registrationDates(eventInfo(env)).map(date => [date.value, { ...date, count: 0 }]));
  for (const { workshop_date: value, count } of dateCounts.results) {
    workshopDates.set(value, { value, label: workshopDates.get(value)?.label || workshopDateLabel(value), count });
  }
  if (workshopDate && !workshopDates.has(workshopDate)) {
    workshopDates.set(workshopDate, { value: workshopDate, label: workshopDateLabel(workshopDate), count: 0 });
  }
  return json({
    registrations: rows.results.map(organizerRecord), total: total.results[0].count,
    counts: Object.fromEntries(statusCounts.results.map(row => [row.status, row.count])),
    interests: Object.fromEntries(interestCounts.results.map(row => [row.interest, row.count])),
    workshopDates: [...workshopDates.values()], page,
  });
}

function reviewEmail(env, row, requestUrl) {
  const event = eventInfo(env);
  if (row.status === 'needs_update') {
    const url = new URL('/register', requestUrl);
    const returnLink = url.protocol === 'https:' ? `\nRegistration page: ${url.href}` : '';
    return {
      to: row.email,
      subject: 'Please upload a new payment screenshot for Exploring Agentic AI',
      text: `Hi ${row.name},\n\nAn organizer requested a new payment screenshot for your Exploring Agentic AI registration.\n\nReason: ${row.review_note}\nRegistration reference: ${row.id}\n\nOpen the registration page in the same browser you used to register. Select "Upload new screenshot" and submit a screenshot of your payment receipt with its UTR.${returnLink}\n\nQuestions: ${event.contact}\nDepartment of Computer Science (MCA), KGiSL-IIM`,
      idempotencyKey: `summit-proof-update-${row.id}-${row.submitted_at}`,
    };
  }
  const details = [
    `Registration reference: ${row.id}`,
    row.payment_fee && `Payment amount: ${row.payment_fee}`,
    row.payment_reference && `UPI transaction reference (UTR): ${row.payment_reference}`,
    row.workshop_date || !event.dates
      ? `Date: ${workshopDateLabel(row.workshop_date) || event.date}`
      : `Workshop dates (Saturdays): ${event.dates.map(({ label }) => label).join(', ')}`,
    `Time: ${event.time}`,
    `Venue: ${event.venue}`,
    `Questions: ${event.contact}`,
  ].filter(Boolean).join('\n');
  return {
    to: row.email,
    subject: 'Payment confirmed for Exploring Agentic AI',
    text: `Hi ${row.name},\n\nYour payment has been verified and your pass for the Exploring Agentic AI workshop is confirmed.\n\n${details}\n\nSee you at the workshop!\nDepartment of Computer Science (MCA), KGiSL-IIM`,
    idempotencyKey: `summit-confirmation-${row.id}`,
  };
}

async function deliverReviewEmail(env, row, requestUrl) {
  const now = Date.now();
  const claimed = await statement(env, `UPDATE registrations SET mail_state='sending', mail_started_at=? WHERE id=? AND status=? AND coalesce(submitted_at, -1)=coalesce(?, -1) AND (mail_state IN ('none','pending','failed') OR (mail_state='sending' AND mail_started_at < ?))`, now, row.id, row.status, row.submitted_at, now - 45_000).run();
  if (!claimed.meta.changes) return;
  try {
    await sendEmail(env, reviewEmail(env, row, requestUrl));
  } catch {
    await statement(env, "UPDATE registrations SET mail_state='failed' WHERE id=? AND status=? AND coalesce(submitted_at, -1)=coalesce(?, -1) AND mail_started_at=?", row.id, row.status, row.submitted_at, now).run();
    return;
  }
  await statement(env, "UPDATE registrations SET mail_state='sent', mail_sent_at=? WHERE id=? AND status=? AND coalesce(submitted_at, -1)=coalesce(?, -1) AND mail_started_at=?", Date.now(), row.id, row.status, row.submitted_at, now).run();
}

async function review(request, env, id) {
  const { action, note, submittedAt } = await readJson(request);
  const now = Date.now();
  const changingReview = action === 'approve' || action === 'request_update';
  const target = changingReview && await statement(env, "SELECT proof_key, submitted_at, payment_reference FROM registrations WHERE id=? AND status='review'", id).first();
  if (changingReview && (!target || (submittedAt !== undefined && submittedAt !== target.submitted_at))) {
    throw new HttpError(409, 'This submission changed. Refresh the list and open the current proof.');
  }
  if (action === 'request_update') {
    const message = typeof note === 'string' ? note.trim() : '';
    if (!message || message.length > 500) throw new HttpError(400, 'Enter a message of up to 500 characters.');
    const result = await statement(env, "UPDATE registrations SET status='needs_update', review_note=?, mail_state='pending', mail_started_at=NULL, mail_sent_at=NULL, updated_at=? WHERE id=? AND status='review' AND coalesce(proof_key, '')=coalesce(?, '') AND coalesce(submitted_at, -1)=coalesce(?, -1)", message, now, id, target.proof_key, target.submitted_at).run();
    if (!result.meta.changes) throw new HttpError(409, 'This payment is no longer awaiting review.');
  } else if (action === 'approve') {
    if (!/^\d{12}$/.test(target.payment_reference || '')) throw new HttpError(409, 'A valid UTR is required. Request a new screenshot and UTR before approving.');
    if (!target.proof_key || !await env.BUCKET.has(target.proof_key)) throw new HttpError(409, 'The screenshot is unavailable. Request a new screenshot before approving.');
    await indexExistingProofs(env);
    // DISTINCT keeps MySQL from merging a read of the target table into the update.
    const usedReference = `EXISTS (SELECT 1 FROM (SELECT DISTINCT payment_reference FROM registrations WHERE status='confirmed') AS confirmed WHERE confirmed.payment_reference=registrations.payment_reference)`;
    const usedProof = `EXISTS (SELECT 1 FROM registration_proofs AS proof JOIN registration_proofs AS other ON other.fingerprint=proof.fingerprint JOIN (SELECT DISTINCT id FROM registrations WHERE status='confirmed') AS confirmed ON confirmed.id=other.registration_id WHERE proof.proof_key=registrations.proof_key)`;
    const [result] = await env.DB.batch([
      statement(env, `UPDATE registrations SET status='confirmed', mail_state='pending', mail_started_at=NULL, mail_sent_at=NULL, review_note=NULL, approved_at=?, updated_at=? WHERE id=? AND status='review' AND email_verified=1 AND proof_key=? AND coalesce(submitted_at, -1)=coalesce(?, -1) AND proof_key IN (SELECT proof_key FROM registration_proofs) AND NOT ${usedReference} AND NOT ${usedProof}`, now, now, id, target.proof_key, target.submitted_at),
    ], { paymentReview: true });
    if (!result.meta.changes) {
      const checks = await statement(env, `SELECT ${usedReference} AS used_utr, ${usedProof} AS used_proof, proof_key IN (SELECT proof_key FROM registration_proofs) AS stored_proof FROM registrations WHERE id=? AND status='review' AND proof_key=? AND coalesce(submitted_at, -1)=coalesce(?, -1)`, id, target.proof_key, target.submitted_at).first();
      if (checks?.used_utr) throw new HttpError(409, 'This UTR is already confirmed for another registration. Check the payment and request updated proof.');
      if (checks?.used_proof) throw new HttpError(409, 'This screenshot is already confirmed for another registration. Check the payment and request updated proof.');
      if (checks && !checks.stored_proof) throw new HttpError(409, 'The screenshot is unavailable. Request a new screenshot before approving.');
      throw new HttpError(409, 'This payment is no longer awaiting review.');
    }
  } else if (action !== 'retry_email') {
    throw new HttpError(400, 'Choose an available review action.');
  }
  const row = await statement(env, `SELECT ${columns} FROM registrations WHERE id=?`, id).first();
  if (!row) throw new HttpError(404, 'This registration is no longer available.');
  const expectedStatus = action === 'approve' ? 'confirmed' : action === 'request_update' ? 'needs_update' : row.status;
  if (!['needs_update', 'confirmed'].includes(expectedStatus)) throw new HttpError(409, 'Review the payment before sending an email.');
  if (row.status === expectedStatus) await deliverReviewEmail(env, row, request.url);
  const updated = await statement(env, `SELECT ${columns} FROM registrations WHERE id=?`, id).first();
  if (!updated) throw new HttpError(404, 'This registration is no longer available.');
  return json({ registration: organizerRecord(updated) });
}

export async function admin(request, env, path) {
  const method = request.method;
  if (path === '/admin/session' && method === 'POST') return signIn(request, env);
  if (!await organizerAccess(request, env)) throw new HttpError(401, 'Organizer authorization required.');
  if (path === '/admin/session' && method === 'GET') return json({ authenticated: true });
  if (path === '/admin/session' && method === 'DELETE') return json({ authenticated: false }, 200, { 'Set-Cookie': cookie(request, adminCookie, '', 0) });
  if (path === '/admin/list' && method === 'GET') return list(request, env);
  if (path === '/admin/export' && method === 'GET') {
    const exportColumns = 'id, name, address, college, department, degree, phone, email, interest, workshop_date, email_verified, status, proof_key, proof_type, payment_reference, submitted_at, mail_state';
    const { results } = await statement(env, `
      WITH ranked AS (
        SELECT ${exportColumns}, created_at,
          row_number() OVER (
            PARTITION BY email_key
            ORDER BY CASE status WHEN 'confirmed' THEN 3 WHEN 'review' THEN 2 WHEN 'needs_update' THEN 1 ELSE 0 END DESC,
              email_verified DESC, updated_at DESC, created_at DESC, id DESC
          ) AS email_rank
        FROM (
          SELECT *, coalesce(nullif(lower(trim(email)), ''), id) AS email_key FROM registrations
        ) AS normalized
      )
      SELECT ${exportColumns} FROM ranked WHERE email_rank = 1 ORDER BY created_at DESC, id DESC
    `).all();
    const workbook = await makeWorkbook(results, key => env.BUCKET.get(key));
    return new Response(workbook, { headers: { 'Content-Disposition': 'attachment; filename="agentic-ai-registrations.xlsx"', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
  const match = path.match(/^\/admin\/(GS-[A-F0-9]{12})(?:\/(proof|review))?$/);
  if (!match) throw new HttpError(404, 'That organizer page is unavailable.');
  const [, id, action] = match;
  if (!action && method === 'DELETE') return deleteRegistration(env, id);
  if (action === 'review' && method === 'POST') return review(request, env, id);
  if (action === 'proof' && method === 'GET') {
    const row = await statement(env, 'SELECT proof_key, proof_type FROM registrations WHERE id=?', id).first();
    const object = row?.proof_key && await env.BUCKET.get(row.proof_key);
    if (!object) throw new HttpError(404, 'There is no screenshot for this registration.');
    return new Response(object.body, { headers: { 'Content-Type': row.proof_type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  }
  throw new HttpError(405, 'This action is unavailable.');
}
