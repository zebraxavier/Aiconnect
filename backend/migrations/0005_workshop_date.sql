ALTER TABLE `registrations` ADD `workshop_date` text;
--> statement-breakpoint
CREATE INDEX `registrations_workshop_date` ON `registrations` (`workshop_date`);
