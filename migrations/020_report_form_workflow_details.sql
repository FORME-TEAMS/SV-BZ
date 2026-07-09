ALTER TABLE report_form_submissions
  ADD COLUMN assignee VARCHAR(255) NULL AFTER status,
  ADD COLUMN admin_note TEXT NULL AFTER assignee,
  ADD COLUMN status_history_json JSON NULL AFTER admin_note;
