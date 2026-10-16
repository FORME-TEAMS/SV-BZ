const assert = require('assert');
const path = require('path');
const express = require('express');

const reportFormDbPath = path.resolve(__dirname, '../services/reportFormDb.js');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const auditLogs = [];
const auditOutbox = [];
const submissions = [{
  id: 1,
  createdAt: '2026-05-15T10:00:00.000Z',
  status: 'new',
  city: 'Москва',
  fio: 'Иван Иванов',
  machineNumber: 'A-001',
  category: 'NRP',
  online: 'Да',
  description: 'Проверка',
  photos: ['/uploads/report-form/a.png'],
  formListsSnapshot: { fioOptions: ['Иван Иванов'], categoryOptions: ['NRP'] },
}, {
  id: 2,
  createdAt: '2026-05-15T11:00:00.000Z',
  status: 'new',
  city: 'Санкт-Петербург',
  fio: 'Петр Петров',
  machineNumber: 'B-002',
  category: 'NRP',
  online: 'Да',
  description: 'Другой город',
  photos: ['/uploads/report-form/b.png'],
  formListsSnapshot: { fioOptions: ['Петр Петров'], categoryOptions: ['NRP'] },
}, {
  id: 3,
  createdAt: '2026-05-14T12:00:00.000Z',
  status: 'new',
  city: '',
  fio: 'Legacy Blank City',
  machineNumber: 'C-003',
  category: 'NRP',
  online: 'Нет',
  description: 'Старая заявка без города',
  photos: ['/uploads/report-form/c.png'],
  formListsSnapshot: { fioOptions: ['Legacy Blank City'], categoryOptions: ['NRP'] },
}];
const config = { fioOptionsByCity: { 'Москва': ['Иван Иванов'], 'Санкт-Петербург': ['Петр Петров'], 'Неизвестный город': ['Старый сотрудник'] }, categoryOptions: ['NRP', 'Другое'] };
const defaultCity = 'Москва';
const reportCity = (city) => city || defaultCity;

require.cache[reportFormDbPath] = {
  id: reportFormDbPath,
  filename: reportFormDbPath,
  loaded: true,
  exports: {
    isReady: async () => true,
    getConfig: async () => config,
    saveConfig: async () => true,
    saveSubmissionDeduplicated: async (payload) => { submissions.push({ id: submissions.length + 1, status: 'new', ...payload }); const result = { submissionId: submissions.length, deduplicated: false, removedCount: 0 }; await require('../services/reportFormBackground').queueSubmissionAudit({ query: async (_sql, params) => { auditOutbox.push(JSON.parse(params[0])); return [{}]; } }, payload, result); return result; },
    listSubmissions: async (filters = {}) => submissions.filter((item) => {
      const city = reportCity(item.city);
      if (Array.isArray(filters.cityScope) && filters.cityScope.length && !filters.cityScope.includes(city)) return false;
      if (filters.city && city !== reportCity(filters.city)) return false;
      if (filters.status && item.status !== filters.status) return false;
      if (filters.category && item.category !== filters.category) return false;
      if (filters.from && String(item.createdAt).slice(0, 10) < filters.from) return false;
      if (filters.to && String(item.createdAt).slice(0, 10) > filters.to) return false;
      if (filters.q && !`${city} ${item.fio} ${item.machineNumber} ${item.category} ${item.description} ${item.online}`.toLowerCase().includes(String(filters.q).toLowerCase())) return false;
      return true;
    }),
    getSubmissionById: async (id) => submissions.find((item) => Number(item.id) === Number(id)) || null,
    updateSubmissionStatus: async (id, status) => { const item = submissions.find((row) => Number(row.id) === Number(id)); if (!item) return null; item.status = status; return item; },
    deleteSubmission: async () => true,
    SUBMISSION_STATUSES: ['new', 'in_progress', 'done', 'rejected'],
  }
};

require.cache[auditServicePath] = {
  id: auditServicePath,
  filename: auditServicePath,
  loaded: true,
  exports: { logAudit: async (record) => { auditLogs.push(record); return true; } }
};

const { getObservabilitySnapshot } = require('../services/observability');
const reportFormRouter = require('../routes/reportForm');
const app = express();
app.set('trust proxy', 'loopback');
app.use(express.json());
app.use((req, _res, next) => { req.authUser = { login: 'forms-manager', role: 'manager', cityScope: ['Москва'] }; next(); });
app.use('/api', reportFormRouter);

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers: options.body instanceof FormData ? (options.headers || {}) : { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body && !(options.body instanceof FormData) && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data, headers: response.headers };
}


async function requestText(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  return { status: response.status, ok: response.ok, text: await response.text(), headers: response.headers };
}

(async () => {
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await request(baseUrl, '/api/public/report-form/config');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.fioOptionsByCity['Москва'], ['Иван Иванов']);
    assert.deepStrictEqual(res.data.fioOptionsByCity['Санкт-Петербург'], ['Петр Петров']);
    assert.deepStrictEqual(res.data.categoryOptions, ['NRP', 'Другое', 'Воблеры', 'Замена СИМ']);
    assert.ok(res.data.cityOptions.includes('Москва'));
    assert.strictEqual(res.data.citySource, 'cityDirectory');
    assert.ok(res.data.cityDirectory.some((city) => city.key === 'moscow' && city.name === 'Москва'));
    assert.deepStrictEqual(res.data.cityDiagnostics.unknownFioCities, []);
    assert.strictEqual(res.data.fioOptionsByCity['Неизвестный город'], undefined);

    let csv = await requestText(baseUrl, '/api/report-form/export.csv');
    assert.strictEqual(csv.status, 200);
    assert.match(csv.text, /date;status;assignee;admin_note;status_history;city;applied_city_scope;applied_city_filter;visible_city_counts;missing_city_rows;unknown_city_rows;unknown_fio_cities;applied_city_directory;fio;machine_number;category/);
    assert.match(csv.text, /Москва;Москва;;Москва: 2;1;0;Неизвестный город;Москва | Санкт-Петербург | Сочи;Иван Иванов/);
    assert.match(csv.text, /Иван Иванов/);
    assert.match(csv.text, /Legacy Blank City/);
    assert.match(csv.text, /Москва;Москва;;Москва: 2;1;0;Неизвестный город;Москва | Санкт-Петербург | Сочи;Legacy Blank City/);
    assert.doesNotMatch(csv.text, /Петр Петров/);
    assert.ok(auditLogs.some((log) => log.entityType === 'report_form_submission' && log.action === 'export_csv' && log.after.cityScopeLabel === 'Москва' && log.after.cityStats.visibleRowsByCity['Москва'] === 2 && log.after.cityValueDiagnostics.reasons.unknown_city === 0));

    csv = await requestText(baseUrl, '/api/report-form/export.csv?from=2026-05-15&to=2026-05-15');
    assert.strictEqual(csv.status, 200);
    assert.match(csv.text, /Иван Иванов/);
    assert.doesNotMatch(csv.text, /Legacy Blank City/);
    assert.doesNotMatch(csv.text, /Петр Петров/);

    res = await request(baseUrl, '/api/report-form/submissions?from=2026-05-15&to=2026-05-15&category=NRP&q=проверка');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.cityScope, ['Москва']);
    assert.strictEqual(res.data.cityScopeLabel, 'Москва');
    assert.strictEqual(res.data.cityFilter, '');
    assert.strictEqual(res.data.cityStats.totalVisibleRows, 1);
    assert.deepStrictEqual(res.data.cityStats.visibleRowsByCity, { 'Москва': 1 });
    assert.deepStrictEqual(res.data.cityStats.emptyFioCities, ['Сочи']);
    assert.deepStrictEqual(res.data.cityStats.unknownFioCities, ['Неизвестный город']);
    assert.strictEqual(res.data.cityStats.missingCityRows, 0);
    assert.deepStrictEqual(res.data.items.map((item) => item.fio), ['Иван Иванов']);
    csv = await requestText(baseUrl, '/api/report-form/export.csv?from=2026-05-15&to=2026-05-15&category=NRP&q=проверка');
    assert.strictEqual(csv.status, 200);
    assert.match(csv.text, /Иван Иванов/);
    assert.doesNotMatch(csv.text, /Legacy Blank City/);
    assert.doesNotMatch(csv.text, /Петр Петров/);

    res = await request(baseUrl, '/api/report-form/submissions');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.items.map((item) => item.fio).sort(), ['Иван Иванов', 'Legacy Blank City'].sort());
    assert.ok(res.data.items.every((item) => item.city === 'Москва'));

    res = await request(baseUrl, '/api/report-form/submissions?debugCity=1');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.cityDebug.enabled, true);
    assert.deepStrictEqual(res.data.cityDebug.scope, ['Москва']);
    assert.strictEqual(res.data.cityDebug.filter, '');
    assert.strictEqual(res.data.cityDebug.diagnostics.reasons.missing_city, 1);
    assert.strictEqual(res.data.cityDebug.diagnostics.reasons.valid_city, 1);
    assert.deepStrictEqual(res.data.cityDebug.diagnostics.samples.missing_city[0].fio, 'Legacy Blank City');

    res = await request(baseUrl, '/api/report-form/statuses');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.statuses.map((item) => item.value), ['new', 'in_progress', 'done', 'rejected']);

    res = await request(baseUrl, '/api/report-form/config');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.cityDiagnostics.unknownFioCities, ['Неизвестный город']);
    assert.deepStrictEqual(res.data.fioOptionsByCity['Неизвестный город'], ['Старый сотрудник']);

    res = await request(baseUrl, '/api/report-form/config', { method: 'PUT', body: { fioOptionsByCity: { 'Москва': ['Иван Иванов'], 'Санкт-Петербург': ['Петр Петров'], 'Сочи': [] }, categoryOptions: ['NRP'] } });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.config.cityOptions, ['Москва', 'Санкт-Петербург', 'Сочи']);
    assert.deepStrictEqual(res.data.config.categoryOptions, ['NRP', 'Воблеры', 'Замена СИМ']);
    assert.ok(auditLogs.some((log) => log.entityType === 'report_form_config' && log.action === 'update'));

    res = await request(baseUrl, '/api/report-form/submissions/1/status', { method: 'PATCH', body: { status: 'in_progress' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.status, 'in_progress');
    assert.ok(auditLogs.some((log) => log.entityType === 'report_form_submission' && log.action === 'status_change' && log.after.cityScopeLabel === 'Москва' && log.after.cityFilter === 'Москва'));

    res = await request(baseUrl, '/api/report-form/submissions?status=in_progress');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.items.length, 1);
    assert.strictEqual(res.data.items[0].city, 'Москва');

    res = await request(baseUrl, '/api/report-form/submissions?city=Санкт-Петербург');
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /городу/);
    csv = await requestText(baseUrl, '/api/report-form/export.csv?city=Санкт-Петербург');
    assert.strictEqual(csv.status, 403);
    assert.ok(auditLogs.some((log) => log.entityType === 'security' && log.action === 'city_scope_denied' && log.after.route === '/report-form/export.csv' && log.after.cityScopeLabel === 'Москва'));

    res = await request(baseUrl, '/api/report-form/submissions/2/status', { method: 'PATCH', body: { status: 'in_progress' } });
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /городу/);
    assert.ok(auditLogs.some((log) => log.entityType === 'security' && log.action === 'city_scope_denied' && log.after.cityScopeLabel === 'Москва'));
    const denialSnapshot = getObservabilitySnapshot();
    assert.ok(denialSnapshot.cityScopeDenied >= 3);
    assert.strictEqual(denialSnapshot.cityScopeDeniedByTarget['report-form|/report-form/submissions|Санкт-Петербург'], 1);
    assert.strictEqual(denialSnapshot.cityScopeDeniedByTarget['report-form|/report-form/export.csv|Санкт-Петербург'], 1);
    assert.strictEqual(denialSnapshot.cityScopeDeniedByTarget['report-form|/report-form/submissions/:id/status|Санкт-Петербург'], 1);

    res = await request(baseUrl, '/api/report-form/submissions/1/status', { method: 'PATCH', body: { status: 'bad' } });
    assert.strictEqual(res.status, 400);

    const wrongCityFioForm = new FormData();
    wrongCityFioForm.append('city', 'Санкт-Петербург');
    wrongCityFioForm.append('fio', 'Иван Иванов');
    wrongCityFioForm.append('machineNumber', 'B-003');
    wrongCityFioForm.append('category', 'NRP');
    wrongCityFioForm.append('online', 'Да');
    wrongCityFioForm.append('photos', new Blob(['fake heic'], { type: 'application/octet-stream' }), 'photo.HEIC');
    res = await request(baseUrl, '/api/public/report-form/submit', { method: 'POST', body: wrongCityFioForm, headers: { 'x-forwarded-for': '198.51.100.2' } });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /ФИО не относится/);
    assert.ok(auditLogs.some((log) => log.entityType === 'report_form_public_submit' && log.action === 'validation_error' && log.after.reason === 'fio_city_mismatch'));

    const invalidCategoryForm = new FormData();
    invalidCategoryForm.append('city', 'Москва');
    invalidCategoryForm.append('fio', 'Иван Иванов');
    invalidCategoryForm.append('machineNumber', 'A-002');
    invalidCategoryForm.append('category', 'Чужая категория');
    invalidCategoryForm.append('online', 'Да');
    invalidCategoryForm.append('photos', new Blob(['fake png'], { type: 'image/png' }), 'photo.png');
    res = await request(baseUrl, '/api/public/report-form/submit', { method: 'POST', body: invalidCategoryForm, headers: { 'x-forwarded-for': '198.51.100.3' } });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /Некорректная категория/);
    assert.ok(auditLogs.some((log) => log.entityType === 'report_form_public_submit' && log.action === 'validation_error' && log.after.reason === 'invalid_category'));

    const offlineWithoutReasonForm = new FormData();
    offlineWithoutReasonForm.append('city', 'Москва');
    offlineWithoutReasonForm.append('fio', 'Иван Иванов');
    offlineWithoutReasonForm.append('machineNumber', 'A-003');
    offlineWithoutReasonForm.append('category', 'NRP');
    offlineWithoutReasonForm.append('online', 'Нет');
    offlineWithoutReasonForm.append('photos', new Blob(['fake png'], { type: 'image/png' }), 'photo.png');
    res = await request(baseUrl, '/api/public/report-form/submit', { method: 'POST', body: offlineWithoutReasonForm, headers: { 'x-forwarded-for': '198.51.100.30' } });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /причину.*не в сети/i);
    assert.ok(auditLogs.some((log) => log.entityType === 'report_form_public_submit' && log.action === 'validation_error' && log.after.reason === 'offline_reason_required'));

    const nextSubmissionId = submissions.length + 1;
    const validSubmitForm = new FormData();
    validSubmitForm.append('city', ' мск ');
    validSubmitForm.append('fio', ' Иван Иванов ');
    validSubmitForm.append('machineNumber', ' A-099 ');
    validSubmitForm.append('category', ' NRP ');
    validSubmitForm.append('online', 'Да');
    validSubmitForm.append('description', ' trim check ');
    validSubmitForm.append('photos', new Blob([await require('sharp')({ create: { width: 64, height: 64, channels: 3, background: '#fff' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'blob');
    res = await request(baseUrl, '/api/public/report-form/submit', { method: 'POST', body: validSubmitForm, headers: { 'x-forwarded-for': '198.51.100.4' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.city, 'Москва');
    assert.strictEqual(res.data.submissionId, nextSubmissionId);
    assert.ok(auditOutbox.some((log) => log.entityType === 'report_form_public_submit' && log.action === 'accepted' && log.after.city === 'Москва' && log.after.machineNumber === 'a-099'));
    assert.ok(submissions.some((item) => item.machineNumber === 'a-099' && item.formListsSnapshot.selectedCity === 'Москва' && item.formListsSnapshot.selectedCategory === 'NRP'));
    res = await request(baseUrl, '/api/public/report-form/status/' + nextSubmissionId);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.submission.statusLabel, 'Новая');

    const validOfflineReasonForm = new FormData();
    validOfflineReasonForm.append('city', 'Москва');
    validOfflineReasonForm.append('fio', 'Иван Иванов');
    validOfflineReasonForm.append('machineNumber', 'A-100');
    validOfflineReasonForm.append('category', 'NRP');
    validOfflineReasonForm.append('online', 'Нет');
    validOfflineReasonForm.append('offlineReason', 'Сломана розетка');
    validOfflineReasonForm.append('description', 'Нужна проверка электрики');
    validOfflineReasonForm.append('photos', new Blob([await require('sharp')({ create: { width: 64, height: 64, channels: 3, background: '#fff' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'photo.jpg');
    res = await request(baseUrl, '/api/public/report-form/submit', { method: 'POST', body: validOfflineReasonForm, headers: { 'x-forwarded-for': '198.51.100.31' } });
    assert.strictEqual(res.status, 200);
    assert.ok(submissions.some((item) => item.machineNumber === 'a-100' && item.online === 'Нет' && item.description.includes('Причина не в сети: Сломана розетка') && item.description.includes('Нужна проверка электрики')));

    const invalidFileForm = new FormData();
    invalidFileForm.append('city', 'Москва');
    invalidFileForm.append('fio', 'Иван Иванов');
    invalidFileForm.append('machineNumber', 'A-001');
    invalidFileForm.append('category', 'NRP');
    invalidFileForm.append('online', 'Да');
    invalidFileForm.append('photos', new Blob(['not image'], { type: 'text/plain' }), 'note.txt');
    res = await request(baseUrl, '/api/public/report-form/submit', { method: 'POST', body: invalidFileForm, headers: { 'x-forwarded-for': '198.51.100.1' } });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /только изображения/i);

    for (let i = 0; i < 40; i += 1) {
      res = await request(baseUrl, '/api/public/report-form/submit', { method: 'POST', body: {}, headers: { Cookie: 'report_form_client=' + 'a'.repeat(32) } });
      assert.strictEqual(res.status, 400);
    }
    res = await request(baseUrl, '/api/public/report-form/submit', { method: 'POST', body: {}, headers: { Cookie: 'report_form_client=' + 'a'.repeat(32) } });
    assert.strictEqual(res.status, 429);
    assert.match(res.data.error, /Слишком много запросов/);
    assert.ok(Number(res.headers.get('retry-after')) > 0);
  } finally {
    server.close();
  }
})().then(() => {
  console.log('reportFormApi.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});

