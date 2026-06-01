CREATE TABLE IF NOT EXISTS polygon_stats_monthly_averages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  month_key VARCHAR(7) NOT NULL,
  polygon VARCHAR(255) NOT NULL DEFAULT '',
  label VARCHAR(255) NOT NULL DEFAULT '',
  generated_at VARCHAR(64) NOT NULL,
  sample_count INT NOT NULL DEFAULT 0,
  stats_json JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_polygon_stats_monthly_average (month_key, polygon),
  INDEX idx_polygon_stats_monthly_polygon (polygon, month_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
