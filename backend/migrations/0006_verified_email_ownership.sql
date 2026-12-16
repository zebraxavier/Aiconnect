-- Only a verified registration owns its email. Unverified drafts no longer lock an address,
-- so a typo, an abandoned draft or a second device never blocks the real student.
DROP TRIGGER IF EXISTS `registrations_email_before_insert`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `registrations_email_before_update`;
--> statement-breakpoint
CREATE TRIGGER `registrations_verified_email_before_insert`
BEFORE INSERT ON `registrations`
WHEN NEW.email_verified = 1 AND EXISTS (
  SELECT 1 FROM `registrations`
  WHERE `email_verified` = 1 AND lower(trim(`email`)) = lower(trim(NEW.email))
)
BEGIN
  SELECT RAISE(ABORT, 'registration_email_exists');
END;
--> statement-breakpoint
CREATE TRIGGER `registrations_verified_email_before_update`
BEFORE UPDATE OF `email`, `email_verified` ON `registrations`
WHEN NEW.email_verified = 1
  AND (OLD.email_verified = 0 OR lower(trim(NEW.email)) <> lower(trim(OLD.email)))
  AND EXISTS (
    SELECT 1 FROM `registrations`
    WHERE `email_verified` = 1 AND `id` <> OLD.id AND lower(trim(`email`)) = lower(trim(NEW.email))
  )
BEGIN
  SELECT RAISE(ABORT, 'registration_email_exists');
END;
