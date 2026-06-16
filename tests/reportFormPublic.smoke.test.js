const assert = require('assert');
const fs = require('fs');

const server = fs.readFileSync('server.js', 'utf8');
const accessRoutes = fs.readFileSync('config/accessRoutes.js', 'utf8');
const html = fs.readFileSync('public/report-form.html', 'utf8');
const js = fs.readFileSync('public/report-form.js', 'utf8');

assert.ok(server.includes('isPublicPageAsset'));
assert.ok(accessRoutes.includes("'/report-form-api.js'"));
assert.ok(accessRoutes.includes("'/apiClient.js'"));
assert.ok(accessRoutes.includes("'/report-form.js'"));
assert.ok(accessRoutes.includes("'/api/public/report-form'"));
assert.ok(html.includes('id="retryConfig"'));
assert.ok(html.includes('id="citySelect"'));
assert.ok(html.includes('/apiClient.js'));
assert.ok(html.indexOf('/apiClient.js') < html.indexOf('/report-form-api.js'));
assert.ok(html.includes('aria-live="polite"'));
assert.ok(js.includes('CONFIG_ENDPOINTS'));
assert.ok(js.includes('MAX_REPORT_PHOTOS'));
assert.ok(js.includes('MAX_REPORT_PHOTO_SIZE'));
assert.ok(js.includes('REPORT_PHOTO_TYPES'));
assert.ok(js.includes('function validatePhotos(fileList)'));
assert.ok(js.includes('photoValidation.valid'));
assert.ok(html.includes('accept="image/*"'));
assert.ok(js.includes('Можно прикрепить не больше'));
assert.ok(js.includes('фото больше 10 МБ'));
assert.ok(js.includes('ReportFormApi.requestJsonWithFallback(CONFIG_ENDPOINTS'));
assert.ok(js.includes('updateFioOptionsForCity'));
assert.ok(js.includes('const options = Array.isArray(fioOptionsByCity?.[city]) ? fioOptionsByCity[city] : []'));
assert.ok(!js.includes('fallbackOptions'));
assert.ok(js.includes("formData.append('city', selectedCity)"));
assert.ok(js.includes("retryConfig.addEventListener('click', init)"));
assert.ok(!js.includes('rf.onsubmit'));
assert.ok(!js.includes('msg.style.color'));

console.log('reportFormPublic.smoke.test.js passed');
