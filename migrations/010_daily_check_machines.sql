CREATE TABLE IF NOT EXISTS daily_check_machines (
  id INT AUTO_INCREMENT PRIMARY KEY,
  check_date VARCHAR(10) NOT NULL,
  polygon VARCHAR(255) NOT NULL DEFAULT '',
  display_number VARCHAR(128) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  payload_json JSON NULL,
  first_seen VARCHAR(64) NOT NULL,
  last_seen VARCHAR(64) NOT NULL,
  touched_at VARCHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_daily_check_machine (check_date, polygon, display_number),
  INDEX idx_daily_check_status (check_date, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
