import { eventInfo, registrationDates, workshopDateLabel } from './summit-event.mjs';
import { makeDailyPaymentWorkbook, makeDailyRegistrationWorkbook } from './summit-excel.mjs';
import { insertOnce, statement } from './summit-http.mjs';
import { digest, sendEmail } from './summit-providers.mjs';

const day = 86_400_000;
const minute = 60_000;
const reportSizeLimit = 15 * 1024 * 1024;
const istOffset = 330 * minute;
const displayDate = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short', hour12: true,
});

export function dailyReportSettings(env) {
  if (!env.SUMMIT_DAILY_REPORT_RECIPIENTS?.trim()) return null;
  const recipients = env.SUMMIT_DAILY_REPORT_RECIPIENTS.split(',').map(address => address.trim().toLowerCase());
  if (recipients.length !== 3 || new Set(recipients).size !== 3 || recipients.some(address => !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(address))) {
    throw new Error('Set SUMMIT_DAILY_REPORT_RECIPIENTS to three distinct, comma-separated email addresses.');
  }
  const time = env.SUMMIT_DAILY_REPORT_TIME?.trim() || '09:00';
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Set SUMMIT_DAILY_REPORT_TIME to an IST time in HH:MM format.');
  const [hour, minutes] = time.split(':').map(Number);
  return { recipients, time, offset: (hour * 60 + minutes) * minute };
}

function nextCutoff(now, config) {
  const midnight = Math.floor((now + istOffset) / day) * day - istOffset;
  const cutoff = midnight + config.offset;
  return cutoff > now ? cutoff : cutoff + day;
}

async function scheduleNext(env, config, now) {
  const last = await statement(env, 'SELECT scheduled_at, prepared_at FROM daily_report_runs ORDER BY scheduled_at DESC LIMIT 1').first();
  if (last?.prepared_at == null && last?.scheduled_at <= now) return last.scheduled_at;
  const next = nextCutoff(last?.prepared_at != null ? last.scheduled_at : now, config);
  if (last?.prepared_at == null && last?.scheduled_at != null) {
    if (last.scheduled_at !== next) await statement(env, 'UPDATE daily_report_runs SET scheduled_at=? WHERE scheduled_at=? AND prepared_at IS NULL', next, last.scheduled_at).run();
  } else {
    await insertOnce(env, 'daily_report_runs', 'scheduled_at', '(scheduled_at) VALUES (?)', next).run();
  }
  return next;
}

function categorize(records, key, emptyLabel) {
  const groups = new Map();
  for (const row of records) {
    const label = String(row[key] ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
    const normalized = label.toLowerCase();
    const group = groups.get(normalized) ?? [label || emptyLabel, 0];
    group[1]++;
    groups.set(normalized, group);
    row[key] = group[0];
  }
  return [...groups.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en-IN'));
}

// Every scheduled date appears, in date order, with its slot-holding and confirmed counts.
// A slot is held by a submitted payment, or by an unpaid verified student whose hold has not expired.
function workshopDateCounts(env, students, cutoff) {
  const groups = new Map(registrationDates(eventInfo(env)).map(({ value, label }) => [value, [label, 0, 0, 0]]));
  for (const row of students) {
    const key = row.workshop_date || '';
    if (!groups.has(key)) groups.set(key, [key ? workshopDateLabel(key) : 'Date not chosen', 0, 0, 0]);
    const group = groups.get(key);
    group[1]++;
    if (row.email_verified && (row.status !== 'unpaid' || (row.hold_expires_at || 0) > cutoff)) group[2]++;
    if (row.status === 'confirmed') group[3]++;
  }
  return [...groups.values()].filter((group, index) => index < registrationDates(eventInfo(env)).length || group[1]);
}

async function prepareRun(env, config, cutoff, now) {
  const studentColumns = 'id, name, college, department, degree, phone, email, address, interest, workshop_date, hold_expires_at, email_verified, status';
  const [payments, registrations] = await env.DB.batch([
    statement(env, `SELECT name, phone, proof_key, payment_reference FROM (
      SELECT name, phone, proof_key, payment_reference, submitted_at, id,
        row_number() OVER (PARTITION BY payment_reference ORDER BY submitted_at, id) AS payment_rank
      FROM registrations
      WHERE submitted_at >= ? AND submitted_at < ? AND proof_key IS NOT NULL AND length(payment_reference) = 12
        AND payment_reference NOT IN (SELECT payment_reference FROM daily_reported_payments)
    ) AS ranked_payments WHERE payment_rank = 1 ORDER BY submitted_at, id`, cutoff - day, cutoff),
    statement(env, `SELECT ${studentColumns} FROM (
      SELECT ${studentColumns}, created_at,
        row_number() OVER (
          PARTITION BY coalesce(nullif(lower(trim(email)), ''), id)
          ORDER BY CASE status WHEN 'confirmed' THEN 3 WHEN 'review' THEN 2 WHEN 'needs_update' THEN 1 ELSE 0 END DESC,
            email_verified DESC, updated_at DESC, created_at DESC, id DESC
        ) AS email_rank
      FROM registrations WHERE created_at < ?
    ) AS ranked_students WHERE email_rank = 1 ORDER BY created_at, id`, cutoff),
  ]);
  const readScreenshot = key => env.BUCKET.get(key);
  const students = registrations.results;
  const colleges = categorize(students, 'college', 'College not recorded');
  const departments = categorize(students, 'department', 'Department not recorded');
  const registrationWorkbook = makeDailyRegistrationWorkbook(students, colleges, departments, workshopDateCounts(env, students, cutoff));
  const registrationBytes = await registrationWorkbook.arrayBuffer();
  // Mail providers reject large messages (Gmail: 25 MB after encoding), so shrink or drop screenshots on busy days.
  let paymentBytes;
  for (const size of ['compact', 'small', 'none']) {
    paymentBytes = await (await makeDailyPaymentWorkbook(payments.results, readScreenshot, size)).arrayBuffer();
    if (paymentBytes.byteLength + registrationBytes.byteLength <= reportSizeLimit) break;
  }
  await env.DB.batch([
    statement(env, `UPDATE daily_report_runs SET prepared_at=?, payment_workbook=?, registration_workbook=?, payment_count=?, registration_count=?, recipients=?
      WHERE scheduled_at=? AND prepared_at IS NULL`, now, Buffer.from(paymentBytes), Buffer.from(registrationBytes), payments.results.length, students.length, JSON.stringify(config.recipients), cutoff),
    ...payments.results.map(row => insertOnce(env, 'daily_reported_payments', 'payment_reference', '(payment_reference) VALUES (?)', row.payment_reference)),
  ]);
}

async function deliverRun(env, config, run) {
  const sent = new Set(JSON.parse(run.sent_to));
  const recipients = JSON.parse(run.recipients).filter(address => config.recipients.includes(address));
  const cutoff = run.scheduled_at;
  const date = new Date(cutoff + istOffset).toISOString().slice(0, 10);
  const subject = `Exploring Agentic AI daily reports | ${date}`;
  const text = [
    'The daily workshop reports are attached.',
    `Payment proofs: ${run.payment_count} from ${displayDate.format(cutoff - day)} to ${displayDate.format(cutoff)} IST.`,
    `Registrations: ${run.registration_count} as of ${displayDate.format(cutoff)} IST, with student details and college, department and workshop date counts.`,
  ].join('\n\n');
  const attachments = [
    { filename: `payment-proofs-${date}.xlsx`, content: Buffer.from(run.payment_workbook) },
    { filename: `registration-report-${date}.xlsx`, content: Buffer.from(run.registration_workbook) },
  ];
  for (const address of recipients) {
    if (sent.has(address)) continue;
    try {
      await sendEmail(env, {
        to: address, subject, text, attachments,
        idempotencyKey: `summit-daily-${cutoff}-${(await digest(address)).slice(0, 24)}`,
      });
    } catch (error) {
      console.error('Daily workshop report email failed:', error.code || error.name);
      continue;
    }
    sent.add(address);
    await statement(env, 'UPDATE daily_report_runs SET sent_to=? WHERE scheduled_at=?', JSON.stringify([...sent]), cutoff).run();
  }
  if (recipients.every(address => sent.has(address))) {
    await statement(env, 'UPDATE daily_report_runs SET payment_workbook=NULL, registration_workbook=NULL WHERE scheduled_at=?', cutoff).run();
  }
}

async function processDailyReports(env, config, now) {
  const cutoff = await scheduleNext(env, config, now);
  if (cutoff <= now) {
    await prepareRun(env, config, cutoff, now);
    await scheduleNext(env, config, now);
  }
  const { results: pending } = await statement(env, `SELECT scheduled_at FROM daily_report_runs WHERE payment_workbook IS NOT NULL ORDER BY scheduled_at LIMIT 5`).all();
  for (const { scheduled_at: scheduledAt } of pending) {
    const run = await statement(env, 'SELECT * FROM daily_report_runs WHERE scheduled_at=?', scheduledAt).first();
    await deliverRun(env, config, run);
  }
}

export async function runDailyReports(env, config, now = Date.now()) {
  if (env.DB.withReportLock) return env.DB.withReportLock(() => processDailyReports(env, config, now));
  return processDailyReports(env, config, now);
}

export function startDailyReports(env, config) {
  let active;
  let timer;
  let stopped = false;
  const tick = () => {
    active = runDailyReports(env, config).catch(error => {
      console.error('Daily workshop report task failed:', error.code || error.name);
    }).finally(() => {
      if (!stopped) {
        const now = Date.now();
        const untilCutoff = nextCutoff(now, config) - now;
        timer = setTimeout(tick, Math.max(1, Math.min(minute, untilCutoff)));
        timer.unref();
      }
    });
  };
  tick();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await active;
  };
}
