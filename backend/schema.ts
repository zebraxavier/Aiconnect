import { sql } from 'drizzle-orm';
import { blob, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const registrations = sqliteTable('registrations', {
  id: text().primaryKey().notNull(),
  session_hash: text().notNull().unique(),
  name: text().notNull(),
  college: text().notNull(),
  degree: text().notNull(),
  department: text(),
  interest: text().notNull(),
  address: text().notNull(),
  email: text().notNull(),
  phone: text().notNull(),
  workshop_date: text(),
  email_verified: integer().notNull().default(0),
  phone_verified: integer().notNull().default(0),
  status: text().notNull().default('unpaid'),
  deferred: integer().notNull().default(0),
  proof_key: text(),
  proof_type: text(),
  payment_reference: text(),
  payment_fee: text(),
  review_note: text(),
  submitted_at: integer(),
  approved_at: integer(),
  mail_state: text().notNull().default('none'),
  mail_started_at: integer(),
  mail_sent_at: integer(),
  created_at: integer().notNull(),
  updated_at: integer().notNull(),
}, table => [
  index('registrations_created').on(table.created_at),
  index('registrations_status').on(table.status),
  index('registrations_workshop_date').on(table.workshop_date),
  index('registrations_email_normalized').on(sql`lower(trim(${table.email}))`),
]);

export const verificationCodes = sqliteTable('verification_codes', {
  registration_id: text().notNull().references(() => registrations.id, { onDelete: 'cascade' }),
  channel: text().notNull(),
  destination: text().notNull(),
  proof: text().notNull(),
  sent_at: integer().notNull(),
  expires_at: integer().notNull(),
  attempts: integer().notNull().default(0),
}, table => [primaryKey({ columns: [table.registration_id, table.channel] })]);

export const requestLimits = sqliteTable('request_limits', {
  bucket: text().primaryKey().notNull(),
  hits: integer().notNull(),
  expires_at: integer().notNull(),
}, table => [index('request_limits_expiry').on(table.expires_at)]);

export const pendingRegistrationFileDeletions = sqliteTable('pending_registration_file_deletions', {
  file_key: text().primaryKey().notNull(),
  registration_id: text().notNull(),
});

export const registrationProofs = sqliteTable('registration_proofs', {
  proof_key: text().primaryKey().notNull(),
  registration_id: text().notNull().references(() => registrations.id, { onDelete: 'cascade' }),
  fingerprint: text().notNull(),
}, table => [index('registration_proofs_fingerprint').on(table.fingerprint)]);

export const dailyReportRuns = sqliteTable('daily_report_runs', {
  scheduled_at: integer().primaryKey(),
  prepared_at: integer(),
  payment_workbook: blob(),
  registration_workbook: blob(),
  payment_count: integer(),
  registration_count: integer(),
  recipients: text(),
  sent_to: text().notNull().default('[]'),
});

export const dailyReportedPayments = sqliteTable('daily_reported_payments', {
  payment_reference: text().primaryKey().notNull(),
});
