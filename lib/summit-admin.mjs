import { HttpError, client, consumeLimit, cookie, cookieValue, json, readJson, statement } from './summit-http.mjs';
import { digest, equal, sendEmail, signature } from './summit-providers.mjs';
import { makeWorkbook } from './summit-excel.mjs';

const adminCookie = 'summit_admin';
const duration = 8 * 60 * 60;
const statuses = new Set(['unpaid', 'review', 'needs_update', 'confirmed']);
const columns = 'id, name, college, degree, interest, address, email, phone, email_verified, phone_verified, status, proof_type, payment_reference, payment_fee, review_note, submitted_at, approved_at, mail_state, mail_sent_at, created_at';

export function localOrganizerEnabled(env) {
  return env.LOCAL_ORGANIZER === true && Boolean(env.ADMIN_PASSWORD?.length >= 12 && env.APP_SECRET?.length >= 32);
}

export async function organizerAccess(request, env) {
  if (env.LOCAL_ORGANIZER !== true) {
    const account = request.headers.get('oai-authenticated-user-id')?.trim();
    const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
    return account && email && email === env.ADMIN_EMAIL?.trim().toLowerCase() ? 'hosted' : null;
  }
  if (!localOrganizerEnabled(env)) return null;
  const [expires, nonce, supplied] = cookieValue(request, adminCookie).split('.');
  if (!/^\d{10,14}$/.test(expires) || Number(expires) <= Date.now() || !/^[a-f0-9-]{36}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(supplied)) return null;
  const valid = equal(supplied, await signature(env.APP_SECRET, `admin:${expires}.${nonce}:${await digest(env.ADMIN_PASSWORD)}`));
  return valid ? 'local' : null;
}

async function signIn(request, env) {
  if (!localOrganizerEnabled(env)) throw new HttpError(404, 'Page not found.');
  await consumeLimit(env, `admin:${client(request)}`, 12, 15 * 60_000);
  const data = await readJson(request);
  const password = typeof data.password === 'string' ? data.password : '';
  if (password.length > 256 || !equal(await digest(password), await digest(env.ADMIN_PASSWORD))) throw new HttpError(401, 'Incorrect organizer password.');
  const session = `${Date.now() + duration * 1000}.${crypto.randomUUID()}`;
  const signed = await signature(env.APP_SECRET, `admin:${session}:${await digest(env.ADMIN_PASSWORD)}`);
  return json({ authenticated: true }, 200, { 'Set-Cookie': cookie(request, adminCookie, `${session}.${signed}`, duration) });
}

async function list(request, env) {
  const params = new URL(request.url).searchParams;
  const search = (params.get('q') || '').trim().slice(0, 100);
  const status = statuses.has(params.get('status')) ? params.get('status') : '';
  const page = Math.min(100_000, Math.max(1, Math.floor(Number(params.get('page')) || 1)));
  const filter = [];
  const values = [];
  if (status) {
    filter.push('status = ?');
    values.push(status);
  }
  if (search) {
    filter.push('instr(lower(name || char(31) || college || char(31) || email || char(31) || phone || char(31) || id), lower(?)) > 0');
    values.push(search);
  }
  const where = filter.length ? ` WHERE ${filter.join(' AND ')}` : '';
  const results = await env.DB.batch([
    statement(env, `SELECT ${columns} FROM registrations${where} ORDER BY created_at DESC, id DESC LIMIT 25 OFFSET ?`, ...values, (page - 1) * 25),
    statement(env, `SELECT count(*) AS count FROM registrations${where}`, ...values),
    statement(env, 'SELECT status, count(*) AS count FROM registrations GROUP BY status'),
  ]);
  return json({ registrations: results[0].results, total: results[1].results[0].count, counts: Object.fromEntries(results[2].results.map(row => [row.status, row.count])), page });
}

async function deliverConfirmation(env, row) {
  const now = Date.now();
  const claimed = await statement(env, `UPDATE registrations SET mail_state='sending', mail_started_at=? WHERE id=? AND status='confirmed' AND (mail_state IN ('pending','failed') OR (mail_state='sending' AND mail_started_at < ?))`, now, row.id, now - 45_000).run();
  if (!claimed.meta.changes) return;
  try {
    await sendEmail(env, {
      to: row.email,
      subject: 'Your Genius Summit registration is confirmed',
      text: `Hi ${row.name},\n\nYour payment has been verified and your student pass for Genius Summit is confirmed.\n\nRegistration reference: ${row.id}\n\nSee you at the summit!\nGenius Summit team`,
      idempotencyKey: `summit-confirmation-${row.id}`,
    });
  } catch {
    await statement(env, "UPDATE registrations SET mail_state='failed' WHERE id=? AND mail_started_at=?", row.id, now).run();
    return;
  }
  await statement(env, "UPDATE registrations SET mail_state='sent', mail_sent_at=? WHERE id=? AND mail_started_at=?", Date.now(), row.id, now).run();
}

async function review(request, env, id) {
  const { action, note } = await readJson(request);
  const now = Date.now();
  if (action === 'request_update') {
    const message = typeof note === 'string' ? note.trim() : '';
    if (!message || message.length > 500) throw new HttpError(400, 'Enter a message of up to 500 characters.');
    const result = await statement(env, "UPDATE registrations SET status='needs_update', review_note=?, updated_at=? WHERE id=? AND status='review'", message, now, id).run();
    if (!result.meta.changes) throw new HttpError(409, 'This payment is no longer awaiting review.');
  } else if (action === 'approve' || action === 'retry_email') {
    if (action === 'approve') {
      const result = await statement(env, "UPDATE registrations SET status='confirmed', mail_state='pending', review_note=NULL, approved_at=?, updated_at=? WHERE id=? AND status='review' AND email_verified=1 AND phone_verified=1 AND proof_key IS NOT NULL", now, now, id).run();
      if (!result.meta.changes) throw new HttpError(409, 'This payment is no longer awaiting review.');
    }
    const row = await statement(env, 'SELECT id, name, email, status FROM registrations WHERE id=?', id).first();
    if (!row || row.status !== 'confirmed') throw new HttpError(409, 'Confirm the payment before sending the email.');
    await deliverConfirmation(env, row);
  } else {
    throw new HttpError(400, 'Choose an available review action.');
  }
  const row = await statement(env, `SELECT ${columns} FROM registrations WHERE id=?`, id).first();
  return json({ registration: row });
}

export async function admin(request, env, path) {
  const method = request.method;
  if (path === '/admin/session' && method === 'POST') return signIn(request, env);
  const access = await organizerAccess(request, env);
  if (!access) throw new HttpError(401, 'Organizer authorization required.');
  if (path === '/admin/session' && method === 'GET') return json({ authenticated: true, managedIdentity: access === 'hosted' });
  if (path === '/admin/session' && method === 'DELETE' && access === 'local') return json({ authenticated: false }, 200, { 'Set-Cookie': cookie(request, adminCookie, '', 0) });
  if (path === '/admin/list' && method === 'GET') return list(request, env);
  if (path === '/admin/export' && method === 'GET') {
    const { results } = await statement(env, `SELECT ${columns} FROM registrations ORDER BY created_at DESC, id DESC`).all();
    return new Response(makeWorkbook(results), { headers: { 'Content-Disposition': 'attachment; filename="genius-summit-registrations.xlsx"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
  const match = path.match(/^\/admin\/(GS-[A-F0-9]{12})\/(proof|review)$/);
  if (!match) throw new HttpError(404, 'That organizer page is unavailable.');
  const [, id, action] = match;
  if (action === 'review' && method === 'POST') return review(request, env, id);
  if (action === 'proof' && method === 'GET') {
    const row = await statement(env, 'SELECT proof_key, proof_type FROM registrations WHERE id=?', id).first();
    const object = row?.proof_key && await env.BUCKET.get(row.proof_key);
    if (!object) throw new HttpError(404, 'There is no screenshot for this registration.');
    return new Response(object.body, { headers: { 'Content-Type': row.proof_type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  }
  throw new HttpError(405, 'This action is unavailable.');
}
