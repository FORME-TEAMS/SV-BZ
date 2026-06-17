const assert = require('assert');
const fs = require('fs');

const migration = fs.readFileSync('migrations/013_report_form_submissions_city_required.sql', 'utf8');
const db = fs.readFileSync('services/reportFormDb.js', 'utf8');
const route = fs.readFileSync('routes/reportForm.js', 'utf8');

assert.ok(migration.includes("UPDATE report_form_submissions"));
assert.ok(migration.includes("SET city = 'Москва'"));
assert.ok(migration.includes("WHERE city IS NULL OR TRIM(city) = ''"));
assert.ok(migration.includes('MODIFY COLUMN city VARCHAR(255) NOT NULL DEFAULT'));
assert.ok(migration.includes('CREATE INDEX idx_rf_city_created ON report_form_submissions (city, created_at)'));
assert.ok(db.includes('normalizeReportFormCity(city)'));
assert.ok(db.includes('city = normalizeReportFormCity(filters.city)') || db.includes('city = ?'));
assert.ok(route.includes('const normalizedCity = normalizeReportFormCity(selectedCity)'));
assert.ok(route.includes("if (!selectedCity"));

console.log('reportFormCityMigration.test.js passed');
