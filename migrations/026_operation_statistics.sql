CREATE TABLE IF NOT EXISTS operation_imports (
 id CHAR(36) CHARACTER SET ascii PRIMARY KEY, request_key CHAR(36) CHARACTER SET ascii NOT NULL UNIQUE,
 owner_login VARCHAR(128) NOT NULL, original_name VARCHAR(255) NOT NULL,
 file_name CHAR(40) CHARACTER SET ascii NOT NULL, checksum CHAR(64) CHARACTER SET ascii NOT NULL,
 file_bytes BIGINT UNSIGNED NOT NULL, state VARCHAR(16) NOT NULL DEFAULT 'queued',
 phase VARCHAR(32) NOT NULL DEFAULT 'queued', total_rows INT NOT NULL DEFAULT 0, processed_rows INT NOT NULL DEFAULT 0,
 inserted_count INT NOT NULL DEFAULT 0, updated_count INT NOT NULL DEFAULT 0, unchanged_count INT NOT NULL DEFAULT 0,
 stale_count INT NOT NULL DEFAULT 0, summary_json JSON NULL, error_message TEXT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), started_at DATETIME(6) NULL, finished_at DATETIME(6) NULL,
 INDEX idx_op_import_queue (state, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS operation_tasks (
task_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
contractor_id VARCHAR(128) NOT NULL DEFAULT '', full_name VARCHAR(255) NOT NULL,
last_status_dttm DATETIME(6) NULL, last_status_name VARCHAR(255) NOT NULL,
location_id VARCHAR(128) NOT NULL DEFAULT '', location_name VARCHAR(255) NOT NULL DEFAULT '',
park_id VARCHAR(128) NOT NULL DEFAULT '', priority VARCHAR(255) NOT NULL DEFAULT '',
processed_fact DECIMAL(16,3) NULL, region_code VARCHAR(128) NOT NULL DEFAULT '', region_name VARCHAR(255) NOT NULL,
resolution TEXT NULL, specialization_id VARCHAR(128) NOT NULL DEFAULT '', specialization_name VARCHAR(255) NOT NULL DEFAULT '',
station_id VARCHAR(128) NOT NULL DEFAULT '', task_type VARCHAR(255) NOT NULL,
to_process_plan DECIMAL(16,3) NULL, utc_assigned_dttm DATETIME(6) NULL, utc_created_dttm DATETIME(6) NOT NULL,
vendor_id VARCHAR(128) NOT NULL DEFAULT '', workshift_id VARCHAR(128) NOT NULL DEFAULT '',
status_kind VARCHAR(16) NOT NULL, completed_at DATETIME(6) NULL, region_key VARCHAR(255) NOT NULL,
franchisee_id CHAR(36) NULL, source_version DATETIME(6) NOT NULL, row_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 import_id CHAR(36) CHARACTER SET ascii NOT NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY (task_id),
 INDEX idx_op_created (utc_created_dttm), INDEX idx_op_completed (completed_at), INDEX idx_op_status_date (last_status_dttm),
 INDEX idx_op_scope_created (franchisee_id, utc_created_dttm), INDEX idx_op_scope_completed (franchisee_id, completed_at),
 INDEX idx_op_scope_status (franchisee_id, last_status_dttm), INDEX idx_op_region (region_key), INDEX idx_op_contractor (contractor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS operation_import_rows (
 import_id CHAR(36) CHARACTER SET ascii NOT NULL,
task_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
contractor_id VARCHAR(128) NOT NULL DEFAULT '', full_name VARCHAR(255) NOT NULL,
last_status_dttm DATETIME(6) NULL, last_status_name VARCHAR(255) NOT NULL,
location_id VARCHAR(128) NOT NULL DEFAULT '', location_name VARCHAR(255) NOT NULL DEFAULT '',
park_id VARCHAR(128) NOT NULL DEFAULT '', priority VARCHAR(255) NOT NULL DEFAULT '',
processed_fact DECIMAL(16,3) NULL, region_code VARCHAR(128) NOT NULL DEFAULT '', region_name VARCHAR(255) NOT NULL,
resolution TEXT NULL, specialization_id VARCHAR(128) NOT NULL DEFAULT '', specialization_name VARCHAR(255) NOT NULL DEFAULT '',
station_id VARCHAR(128) NOT NULL DEFAULT '', task_type VARCHAR(255) NOT NULL,
to_process_plan DECIMAL(16,3) NULL, utc_assigned_dttm DATETIME(6) NULL, utc_created_dttm DATETIME(6) NOT NULL,
vendor_id VARCHAR(128) NOT NULL DEFAULT '', workshift_id VARCHAR(128) NOT NULL DEFAULT '',
status_kind VARCHAR(16) NOT NULL, completed_at DATETIME(6) NULL, region_key VARCHAR(255) NOT NULL,
franchisee_id CHAR(36) NULL, source_version DATETIME(6) NOT NULL, row_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 PRIMARY KEY (import_id, task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
