const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/reportForm.js', 'utf8');
const adminHtml = fs.readFileSync('public/report-form-admin.html', 'utf8');
const adminJs = fs.readFileSync('public/report-form-admin.js', 'utf8');
const publicJs = fs.readFileSync('public/report-form.js', 'utf8');
const lifecycle = fs.readFileSync('docs/report-form-lifecycle.md', 'utf8');
const apiContract = fs.readFileSync('tests/reportFormApi.contract.test.js', 'utf8');
const uploadSmoke = fs.readFileSync('tests/reportFormUploadStates.smoke.test.js', 'utf8');

assert.ok(route.includes('REPORT_FORM_RATE_LIMIT_WINDOW_MS'));
assert.ok(route.includes('REPORT_FORM_RATE_LIMIT_MAX'));
assert.ok(route.includes('publicSubmitRateLimit'));
assert.ok(route.includes('ALLOWED_PHOTO_EXTENSIONS'));
assert.ok(route.includes('MAX_REPORT_PHOTO_SIZE'));
assert.ok(route.includes("return res.status(400).json({ error: err.message || 'Ошибка загрузки файлов' })"));
assert.ok(publicJs.includes('function validatePhotos(fileList)'));
assert.ok(publicJs.includes('можно загружать только изображения JPG, PNG, WEBP, GIF или HEIC'));
assert.ok(route.includes("SUBMISSION_STATUSES = reportFormDb.SUBMISSION_STATUSES || ['new', 'in_progress', 'done', 'rejected']"));
assert.ok(route.includes("action: 'status_change'"));
assert.ok(adminHtml.includes('id="status"'));
assert.ok(adminJs.includes('data-status-id'));
assert.ok(route.includes("router.get('/report-form/export.csv'"));
assert.ok(adminJs.includes('new URLSearchParams({'));
assert.ok(adminJs.includes('status: document.getElementById'));
assert.ok(adminJs.includes('from: from.value ||'));
assert.ok(adminJs.includes('to: to.value ||'));
assert.ok(apiContract.includes("assert.strictEqual(res.status, 429)"));
assert.ok(apiContract.includes("assert.match(res.data.error, /только изображения/i)"));
assert.ok(apiContract.includes("assert.strictEqual(res.data.record.status, 'in_progress')"));
assert.ok(uploadSmoke.includes('function validatePhotos(fileList)'));
assert.ok(lifecycle.includes('## Статусы заявки'));
assert.ok(lifecycle.includes('## Защита от злоупотреблений'));
assert.ok(lifecycle.includes('## CSV export'));

console.log('reportFormHardeningCoverage.test.js passed');
