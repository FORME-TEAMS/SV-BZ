const assert = require('assert');
const fs = require('fs');

const packageJson = fs.readFileSync('package.json', 'utf8');
const bookingsRoute = fs.readFileSync('routes/bookings.js', 'utf8');
const scheduleSmoke = fs.readFileSync('tests/scheduleFrontend.smoke.test.js', 'utf8');
const bookingsSource = fs.readFileSync('tests/bookingsSource.contract.test.js', 'utf8');
const securityAccess = fs.readFileSync('tests/securityAccess.contract.test.js', 'utf8');
const financeApi = fs.readFileSync('tests/financeOpsApi.contract.test.js', 'utf8');
const reportFormApi = fs.readFileSync('tests/reportFormApi.contract.test.js', 'utf8');
const reportFormPublic = fs.readFileSync('tests/reportFormPublic.smoke.test.js', 'utf8');
const uiUtils = fs.readFileSync('public/ui-utils.js', 'utf8');
const observabilityApi = fs.readFileSync('tests/observabilityApi.contract.test.js', 'utf8');
const healthService = fs.readFileSync('tests/healthService.test.js', 'utf8');
const operationsRunbook = fs.readFileSync('docs/operations-runbook.md', 'utf8');
const mobileChecklist = fs.readFileSync('docs/mobile-ux-checklist.md', 'utf8');
const roadmap = fs.readFileSync('docs/mobile-design-roadmap-2026-05.md', 'utf8');

assert.ok(packageJson.includes('npm test') || packageJson.includes('"test"'));
assert.ok(packageJson.includes('tests/heatmapService.test.js'));
assert.ok(packageJson.includes('tests/heatmapFrontend.smoke.test.js'));
assert.ok(packageJson.includes('tests/observabilityApi.contract.test.js'));
assert.ok(packageJson.includes('tests/mobileBackendChecks.test.js'));

['/schedule/workers', '/schedule/day-status', '/schedule/range'].forEach((route)=>assert.ok(bookingsRoute.includes(route), `${route} route should exist`));
assert.ok(bookingsRoute.includes('csvSource'));
assert.ok(bookingsRoute.includes('lastResolvedCsvSource'));
assert.ok(scheduleSmoke.includes("apiJson('/api/bookings/schedule/workers'"));
assert.ok(scheduleSmoke.includes("apiJson('/api/bookings/schedule/day-status'"));
assert.ok(scheduleSmoke.includes('data.csvSource'));
assert.ok(bookingsSource.includes('/api/bookings/source'));
assert.ok(bookingsSource.includes("source, 'local'"));

['403', '401', 'moduleForPath', '/uploads/report-form/private.jpg', 'CSRF', 'Basic'].forEach((token)=>assert.ok(securityAccess.includes(token), `securityAccess should cover ${token}`));
['/api/consumables/export.csv', '/api/red-list/export.csv', '/api/compensations/download'].forEach((route)=>assert.ok(financeApi.includes(route), `${route} should be covered`));
assert.ok(reportFormApi.includes('/api/report-form/export.csv'));
assert.ok(reportFormApi.includes('/api/public/report-form/submit'));
assert.ok(reportFormApi.includes('invalidFileForm'));
assert.ok(reportFormApi.includes('retry-after'));
assert.ok(reportFormApi.includes('429'));
assert.ok(reportFormPublic.includes('MAX_REPORT_PHOTOS'));
assert.ok(reportFormPublic.includes('MAX_REPORT_PHOTO_SIZE'));

['401', '403', '500'].forEach((status)=>assert.ok(uiUtils.includes(status), `UI error mapper should include ${status}`));
assert.ok(uiUtils.includes('Недостаточно прав'));
assert.ok(uiUtils.includes('Ошибка сервера'));

assert.ok(observabilityApi.includes("'/health'"));
assert.ok(observabilityApi.includes("'/ready'"));
assert.ok(observabilityApi.includes('x-request-id'));
assert.ok(healthService.includes('buildHealthReport'));

assert.ok(operationsRunbook.includes('Mobile Backend/API gate'));
assert.ok(operationsRunbook.includes('/api/bookings/schedule/range'));
assert.ok(operationsRunbook.includes('/api/public/report-form/submit'));
assert.ok(operationsRunbook.includes('heatmap'));
assert.ok(mobileChecklist.includes('Backend/API checks for mobile flows'));
assert.ok(mobileChecklist.includes('tests/mobileBackendChecks.test.js'));
assert.ok(roadmap.includes('Backend/API checks для mobile flows'));

console.log('mobileBackendChecks.test.js passed');
