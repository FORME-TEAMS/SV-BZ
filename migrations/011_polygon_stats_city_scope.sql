ALTER TABLE polygon_stats_snapshots
  ADD COLUMN city VARCHAR(255) NOT NULL DEFAULT 'Москва' AFTER id,
  DROP INDEX uniq_polygon_stats_snapshot,
  DROP INDEX idx_polygon_stats_polygon_date,
  ADD UNIQUE KEY uniq_polygon_stats_snapshot_city (city, snapshot_date, polygon),
  ADD INDEX idx_polygon_stats_city_polygon_date (city, polygon, snapshot_date);

ALTER TABLE polygon_stats_monthly_averages
  ADD COLUMN city VARCHAR(255) NOT NULL DEFAULT 'Москва' AFTER id,
  DROP INDEX uniq_polygon_stats_monthly_average,
  DROP INDEX idx_polygon_stats_monthly_polygon,
  ADD UNIQUE KEY uniq_polygon_stats_monthly_average_city (city, month_key, polygon),
  ADD INDEX idx_polygon_stats_monthly_city_polygon (city, polygon, month_key);
