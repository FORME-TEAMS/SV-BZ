CREATE TABLE IF NOT EXISTS report_form_submission_attempts (
  request_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  submission_id BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_rf_attempt_submission (submission_id)
) ENGINE=InnoDB;
