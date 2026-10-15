-- Serialize submissions per city/machine across all application workers.
CREATE TABLE IF NOT EXISTS report_form_submission_locks (
  lock_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  touched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Transactional outbox: retry file removal after disk errors or process restarts.
CREATE TABLE IF NOT EXISTS report_form_duplicate_photo_cleanup (
  filename VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin PRIMARY KEY,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE INDEX idx_rf_machine_duplicate_window
  ON report_form_submissions (city, deleted_at, created_at, id);
