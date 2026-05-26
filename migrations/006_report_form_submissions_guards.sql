SET @rf_updated_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'report_form_submissions'
    AND COLUMN_NAME = 'updated_at'
);
SET @rf_updated_sql := IF(
  @rf_updated_exists = 0,
  'ALTER TABLE report_form_submissions ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
  'SELECT 1'
);
PREPARE rf_updated_stmt FROM @rf_updated_sql;
EXECUTE rf_updated_stmt;
DEALLOCATE PREPARE rf_updated_stmt;

SET @rf_deleted_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'report_form_submissions'
    AND COLUMN_NAME = 'deleted_at'
);
SET @rf_deleted_sql := IF(
  @rf_deleted_exists = 0,
  'ALTER TABLE report_form_submissions ADD COLUMN deleted_at TIMESTAMP NULL DEFAULT NULL',
  'SELECT 1'
);
PREPARE rf_deleted_stmt FROM @rf_deleted_sql;
EXECUTE rf_deleted_stmt;
DEALLOCATE PREPARE rf_deleted_stmt;

SET @rf_idx_cat_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'report_form_submissions'
    AND INDEX_NAME = 'idx_rf_active_created_category'
);
SET @rf_idx_cat_sql := IF(
  @rf_idx_cat_exists = 0,
  'CREATE INDEX idx_rf_active_created_category ON report_form_submissions (deleted_at, created_at, category)',
  'SELECT 1'
);
PREPARE rf_idx_cat_stmt FROM @rf_idx_cat_sql;
EXECUTE rf_idx_cat_stmt;
DEALLOCATE PREPARE rf_idx_cat_stmt;

SET @rf_idx_fio_exists := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'report_form_submissions'
    AND INDEX_NAME = 'idx_rf_active_fio_created'
);
SET @rf_idx_fio_sql := IF(
  @rf_idx_fio_exists = 0,
  'CREATE INDEX idx_rf_active_fio_created ON report_form_submissions (deleted_at, fio, created_at)',
  'SELECT 1'
);
PREPARE rf_idx_fio_stmt FROM @rf_idx_fio_sql;
EXECUTE rf_idx_fio_stmt;
DEALLOCATE PREPARE rf_idx_fio_stmt;
