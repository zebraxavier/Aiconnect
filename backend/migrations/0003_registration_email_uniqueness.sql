CREATE INDEX `registrations_email_normalized` ON `registrations` (lower(trim("email")));
--> statement-breakpoint
-- Keep registrations made before this migration, including any historical duplicates.
CREATE TRIGGER `registrations_email_before_insert`
BEFORE INSERT ON `registrations`
WHEN EXISTS (
  SELECT 1 FROM `registrations`
  WHERE lower(trim(`email`)) = lower(trim(NEW.email)) AND `session_hash` <> NEW.session_hash
)
BEGIN
  SELECT RAISE(ABORT, 'registration_email_exists');
END;
--> statement-breakpoint
CREATE TRIGGER `registrations_email_before_update`
BEFORE UPDATE OF `email` ON `registrations`
WHEN lower(trim(NEW.email)) <> lower(trim(OLD.email)) AND EXISTS (
  SELECT 1 FROM `registrations`
  WHERE lower(trim(`email`)) = lower(trim(NEW.email)) AND `id` <> OLD.id
)
BEGIN
  SELECT RAISE(ABORT, 'registration_email_exists');
END;
