UPDATE report_form_submissions
   SET city = 'Москва'
 WHERE city IS NULL OR TRIM(city) = '';

ALTER TABLE report_form_submissions
  MODIFY COLUMN city VARCHAR(255) NOT NULL DEFAULT 'Москва';

CREATE INDEX idx_rf_city_created ON report_form_submissions (city, created_at);
