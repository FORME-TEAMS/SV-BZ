ALTER TABLE report_form_config
  ADD COLUMN is_disabled TINYINT(1) NOT NULL DEFAULT 0 AFTER category_options_json;
