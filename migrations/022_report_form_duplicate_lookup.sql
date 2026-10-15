-- Scope and recency for the public duplicate lookup; no report data is changed.
CREATE INDEX idx_rf_duplicate_lookup
  ON report_form_submissions (city, category, deleted_at, created_at, id);
