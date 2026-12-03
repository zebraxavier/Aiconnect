CREATE TABLE `registrations` (
	`id` text PRIMARY KEY NOT NULL,
	`session_hash` text NOT NULL,
	`name` text NOT NULL,
	`college` text NOT NULL,
	`degree` text NOT NULL,
	`interest` text NOT NULL,
	`address` text NOT NULL,
	`email` text NOT NULL,
	`phone` text NOT NULL,
	`email_verified` integer DEFAULT 0 NOT NULL,
	`phone_verified` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'unpaid' NOT NULL,
	`deferred` integer DEFAULT 0 NOT NULL,
	`proof_key` text,
	`proof_type` text,
	`payment_reference` text,
	`payment_fee` text,
	`review_note` text,
	`submitted_at` integer,
	`approved_at` integer,
	`mail_state` text DEFAULT 'none' NOT NULL,
	`mail_started_at` integer,
	`mail_sent_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `registrations_session_hash_unique` ON `registrations` (`session_hash`);--> statement-breakpoint
CREATE INDEX `registrations_created` ON `registrations` (`created_at`);--> statement-breakpoint
CREATE INDEX `registrations_status` ON `registrations` (`status`);--> statement-breakpoint
CREATE TABLE `request_limits` (
	`bucket` text PRIMARY KEY NOT NULL,
	`hits` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `request_limits_expiry` ON `request_limits` (`expires_at`);--> statement-breakpoint
CREATE TABLE `verification_codes` (
	`registration_id` text NOT NULL,
	`channel` text NOT NULL,
	`destination` text NOT NULL,
	`proof` text NOT NULL,
	`sent_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`registration_id`, `channel`),
	FOREIGN KEY (`registration_id`) REFERENCES `registrations`(`id`) ON UPDATE no action ON DELETE cascade
);
