ALTER TABLE report_form_config
  ADD COLUMN config_extra_json JSON NULL AFTER category_options_json;
