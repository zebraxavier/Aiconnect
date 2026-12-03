CREATE TABLE `registration_proofs` (
	`proof_key` text PRIMARY KEY NOT NULL,
	`registration_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	FOREIGN KEY (`registration_id`) REFERENCES `registrations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `registration_proofs_fingerprint` ON `registration_proofs` (`fingerprint`);