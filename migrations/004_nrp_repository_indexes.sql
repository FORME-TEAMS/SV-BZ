-- NRP repository support indexes for point operations and optimistic reads.
-- Apply:
--   mysql < migrations/004_nrp_repository_indexes.sql
-- Rollback:
--   ALTER TABLE nrp_records DROP INDEX idx_nrp_deleted_at;
--   ALTER TABLE nrp_records DROP INDEX idx_nrp_processing_status;
--   ALTER TABLE nrp_records DROP INDEX idx_nrp_updated_at;
--   ALTER TABLE nrp_records DROP INDEX idx_nrp_display_created_by;

ALTER TABLE nrp_records ADD INDEX idx_nrp_deleted_at (deleted_at);
ALTER TABLE nrp_records ADD INDEX idx_nrp_processing_status (processing_status);
ALTER TABLE nrp_records ADD INDEX idx_nrp_updated_at (updated_at);
ALTER TABLE nrp_records ADD INDEX idx_nrp_display_created_by (display_number, created_by);
