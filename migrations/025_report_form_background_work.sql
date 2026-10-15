CREATE TABLE IF NOT EXISTS report_form_photo_references (
  filename VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  submission_id BIGINT NOT NULL,
  PRIMARY KEY (filename, submission_id),
  INDEX idx_rf_photo_submission (submission_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS report_form_photo_reference_state (
  id TINYINT PRIMARY KEY,
  cursor_id BIGINT NOT NULL DEFAULT 0,
  completed TINYINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;
INSERT IGNORE INTO report_form_photo_reference_state (id) VALUES (1);
CREATE TABLE IF NOT EXISTS report_form_audit_outbox (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
