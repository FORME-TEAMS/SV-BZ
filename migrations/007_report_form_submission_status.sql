SET @has_rf_status := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'report_form_submissions'
    AND COLUMN_NAME = 'status'
);
SET @add_rf_status_sql := IF(
  @has_rf_status = 0,
  "ALTER TABLE report_form_submissions ADD COLUMN status VARCHAR(32) NOT NULL DEFAULT 'new' AFTER form_lists_snapshot_json",
  'SELECT 1'
);
PREPARE add_rf_status_stmt FROM @add_rf_status_sql;
EXECUTE add_rf_status_stmt;
DEALLOCATE PREPARE add_rf_status_stmt;

SET @has_rf_status_idx := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'report_form_submissions'
    AND INDEX_NAME = 'idx_rf_status_created'
);
SET @add_rf_status_idx_sql := IF(
  @has_rf_status_idx = 0,
  'CREATE INDEX idx_rf_status_created ON report_form_submissions (status, created_at)',
  'SELECT 1'
);
PREPARE add_rf_status_idx_stmt FROM @add_rf_status_idx_sql;
EXECUTE add_rf_status_idx_stmt;
DEALLOCATE PREPARE add_rf_status_idx_stmt;
