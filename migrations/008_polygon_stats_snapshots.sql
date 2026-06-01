CREATE TABLE IF NOT EXISTS polygon_stats_snapshots (
  id INT AUTO_INCREMENT PRIMARY KEY,
  snapshot_date VARCHAR(10) NOT NULL,
  polygon VARCHAR(255) NOT NULL DEFAULT '',
  label VARCHAR(255) NOT NULL DEFAULT '',
  captured_at VARCHAR(64) NOT NULL,
  vendings_file VARCHAR(255) NOT NULL DEFAULT '',
  stats_json JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_polygon_stats_snapshot (snapshot_date, polygon),
  INDEX idx_polygon_stats_polygon_date (polygon, snapshot_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
