CREATE TABLE IF NOT EXISTS registrations (
  id VARCHAR(32) PRIMARY KEY,
  session_hash CHAR(64) NOT NULL,
  name VARCHAR(100) NOT NULL,
  college VARCHAR(160) NOT NULL,
  degree VARCHAR(100) NOT NULL,
  department VARCHAR(100),
  interest VARCHAR(80) NOT NULL,
  address VARCHAR(500) NOT NULL,
  email VARCHAR(254) NOT NULL,
  email_normalized VARCHAR(254) GENERATED ALWAYS AS (LOWER(TRIM(email))) STORED,
  phone VARCHAR(23) NOT NULL,
  workshop_date VARCHAR(120),
  hold_expires_at BIGINT,
  email_verified TINYINT NOT NULL DEFAULT 0,
  verified_email VARCHAR(254) GENERATED ALWAYS AS (IF(email_verified = 1, LOWER(TRIM(email)), NULL)) STORED,
  phone_verified TINYINT NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'unpaid',
  deferred TINYINT NOT NULL DEFAULT 0,
  proof_key VARCHAR(255),
  proof_type VARCHAR(32),
  payment_reference VARCHAR(32),
  payment_fee VARCHAR(32),
  review_note VARCHAR(500),
  submitted_at BIGINT,
  approved_at BIGINT,
  mail_state VARCHAR(16) NOT NULL DEFAULT 'none',
  mail_started_at BIGINT,
  mail_sent_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  UNIQUE KEY registrations_session_hash_unique (session_hash),
  UNIQUE KEY registrations_verified_email_unique (verified_email),
  KEY registrations_email_normalized (email_normalized),
  KEY registrations_created (created_at),
  KEY registrations_status (status),
  KEY registrations_workshop_date (workshop_date),
  KEY registrations_payment_reference (payment_reference)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS verification_codes (
  registration_id VARCHAR(32) NOT NULL,
  channel VARCHAR(16) NOT NULL,
  destination VARCHAR(254) NOT NULL,
  proof CHAR(64) NOT NULL,
  sent_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  PRIMARY KEY (registration_id, channel),
  FOREIGN KEY (registration_id) REFERENCES registrations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS request_limits (
  bucket VARCHAR(255) PRIMARY KEY,
  hits INT NOT NULL,
  expires_at BIGINT NOT NULL,
  KEY request_limits_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS pending_registration_file_deletions (
  file_key VARCHAR(255) PRIMARY KEY,
  registration_id VARCHAR(32) NOT NULL,
  KEY pending_files_registration (registration_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS registration_proofs (
  proof_key VARCHAR(255) PRIMARY KEY,
  registration_id VARCHAR(32) NOT NULL,
  fingerprint CHAR(64) NOT NULL,
  KEY registration_proofs_fingerprint (fingerprint),
  FOREIGN KEY (registration_id) REFERENCES registrations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS daily_report_runs (
  scheduled_at BIGINT PRIMARY KEY,
  prepared_at BIGINT,
  payment_workbook LONGBLOB,
  registration_workbook LONGBLOB,
  payment_count INT,
  registration_count INT,
  recipients TEXT,
  sent_to VARCHAR(1024) NOT NULL DEFAULT '[]'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS daily_reported_payments (
  payment_reference VARCHAR(32) PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS summit_locks (
  name VARCHAR(32) PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT IGNORE INTO summit_locks (name) VALUES ('payment_review'), ('workshop_slots');
