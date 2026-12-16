-- A verified student who has not paid holds their slot only until hold_expires_at.
-- After that the slot returns to the pool unless they have submitted a payment.
ALTER TABLE `registrations` ADD `hold_expires_at` integer;
--> statement-breakpoint
-- Students already waiting to pay get a fresh 48-hour hold from this upgrade.
UPDATE `registrations` SET `hold_expires_at` = CAST(strftime('%s', 'now') AS INTEGER) * 1000 + 172800000
WHERE `email_verified` = 1 AND `status` = 'unpaid';
