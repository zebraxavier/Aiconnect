CREATE TABLE `daily_report_runs` (
	`scheduled_at` integer PRIMARY KEY NOT NULL,
	`prepared_at` integer,
	`payment_workbook` blob,
	`registration_workbook` blob,
	`payment_count` integer,
	`registration_count` integer,
	`recipients` text,
	`sent_to` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `daily_reported_payments` (
	`payment_reference` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE `registrations` ADD `department` text;