CREATE TABLE IF NOT EXISTS report_form_submissions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  city VARCHAR(255) NULL,
  fio VARCHAR(255) NOT NULL,
  machine_number VARCHAR(255) NOT NULL,
  category VARCHAR(255) NOT NULL,
  description TEXT NULL,
  online VARCHAR(32) NOT NULL,
  photos_json JSON NOT NULL,
  form_lists_snapshot_json JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_rf_created_at (created_at),
  INDEX idx_rf_category (category),
  INDEX idx_rf_fio (fio),
  INDEX idx_rf_machine (machine_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
