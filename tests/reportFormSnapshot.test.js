process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { parseCsvText } = require('../services/csvService');
const { buildReportFormSnapshot } = require('../services/reportFormSnapshot');
const { PLACEMENT_SURVEY, readPlacementSurvey } = require('../services/reportFormSurvey');

test('compact snapshot freezes selected rules and retains the complete survey without global lists', t => {
  const survey = readPlacementSurvey(Object.fromEntries(PLACEMENT_SURVEY.questions.map(q => [q.id, q.options[0].id])), '1');
  const categoryRule = { onlineTitle: 'В сети?', positiveAnswer: 'Да', negativeAnswer: 'Нет', photoLabel: 'Фото', photoRequired: true,
    offlineReasonRequired: true, commentRequiredWhenNegative: false, slaHours: 24, slaText: 'default',
    slaByCity: { Москва: '3 часа', Сочи: '24 часа' }, commentTemplates: ['Общий шаблон'] };
  const input = { city: 'Москва', fio: 'Иван', category: 'NRP', offlineReason: 'Розетка', categoryRule, placementSurvey: survey };
  const snapshot = buildReportFormSnapshot(input);
  assert.equal(snapshot.schemaVersion, 2); assert.equal(snapshot.selectedCity, 'Москва');
  assert.equal(snapshot.selectedFio, 'Иван'); assert.equal(snapshot.selectedCategory, 'NRP');
  assert.equal(snapshot.selectedOfflineReason, 'Розетка'); assert.equal(snapshot.categoryRule.slaText, '3 часа');
  assert.equal(snapshot.categoryRule.photoRequired, true); assert.equal(snapshot.placementSurvey.responses.length, 5);
  categoryRule.positiveAnswer = 'Changed'; categoryRule.slaByCity.Москва = 'Changed';
  assert.equal(snapshot.categoryRule.positiveAnswer, 'Да'); assert.equal(snapshot.categoryRule.slaText, '3 часа');
  survey.photos = { entrance: '/uploads/report-form/entry.webp', station: '/uploads/report-form/station.webp' };
  assert.equal(snapshot.placementSurvey.photos.station, survey.photos.station);
  assert.equal(snapshot.categoryRule.slaByCity, undefined); assert.equal(snapshot.categoryRule.commentTemplates, undefined);
  for (const name of ['fioOptions', 'fioOptionsByCity', 'cityOptions', 'cityDirectory', 'categoryOptions', 'categoryRules', 'maintenance', 'offlineReasonOptions']) assert.equal(snapshot[name], undefined);
  const lists = { fioOptions: Array.from({ length: 1000 }, (_, i) => 'Сотрудник ' + i), cityOptions: ['Москва', 'Санкт-Петербург', 'Сочи'], categoryOptions: ['NRP', 'Другое'] };
  const previous = { ...snapshot, ...lists, fioOptionsByCity: { Москва: lists.fioOptions } };
  const before = Buffer.byteLength(JSON.stringify(previous)), after = Buffer.byteLength(JSON.stringify(snapshot));
  assert.ok(after < before / 10); t.diagnostic('Synthetic 1000-name settings snapshot: ' + before + ' → ' + after + ' bytes');
  assert.equal(buildReportFormSnapshot({ city: 'Сочи', fio: 'Иван', category: 'NRP', categoryRule: { slaText: 'default' } }).categoryRule.slaText, 'default');
  assert.equal(buildReportFormSnapshot({ city: 'Сочи', fio: 'Иван', category: 'NRP' }).placementSurvey, undefined);
});

test('HTTP saves compact settings while admin and CSV preserve legacy and new snapshots together', async t => {
  const root = fs.mkdtempSync(path.join(__dirname, '.compact-snapshot-')), cwd = process.cwd();
  const db = require.resolve('../services/reportFormDb'), audit = require.resolve('../services/auditService'), route = require.resolve('../routes/reportForm');
  const previous = new Map([db, audit, route].map(key => [key, require.cache[key]]));
  const legacySnapshot = { fioOptions: ['Исторический сотрудник'], cityOptions: ['Москва'], categoryOptions: ['Старая категория'] };
  const rows = [{ id: 1, city: 'Москва', fio: 'Исторический сотрудник', machineNumber: '1', category: 'NRP', status: 'new', createdAt: new Date().toISOString(), formListsSnapshot: legacySnapshot }];
  process.chdir(root);
  require.cache[db] = { id: db, loaded: true, exports: {
    isReady: async () => true,
    getConfig: async () => ({ fioOptionsByCity: { Москва: ['Иван', 'Не выбран'], Сочи: ['Другой город'] }, categoryOptions: ['NRP', 'Другое'], categoryRules: { NRP: { photoRequired: false, slaByCity: { Москва: '3 часа' } } } }),
    saveSubmissionDeduplicated: async payload => { rows.push({ id: 2, ...payload }); return { submissionId: 2, deduplicated: false }; },
    listSubmissions: async () => rows,
  } };
  require.cache[audit] = { id: audit, loaded: true, exports: { logAudit: async () => true } }; delete require.cache[route];
  const app = express(); app.use(express.json()); app.use((req, _res, next) => { req.authUser = { role: 'admin' }; next(); }); app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); process.chdir(cwd); for (const [key, value] of previous) if (value) require.cache[key] = value; else delete require.cache[key]; fs.rmSync(root, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const config = await (await fetch(base + '/api/public/report-form/config')).json();
  assert.deepEqual(config.fioOptionsByCity.Москва, ['Иван', 'Не выбран']); assert.ok(config.cityOptions.includes('Сочи'));
  const form = new FormData();
  for (const [key, value] of Object.entries({ city: 'Москва', fio: 'Иван', machineNumber: '2', category: 'NRP', online: 'Да' })) form.append(key, value);
  assert.equal((await fetch(base + '/api/public/report-form/submit', { method: 'POST', body: form })).status, 200);
  assert.equal(rows[1].formListsSnapshot.schemaVersion, 2); assert.equal(rows[1].formListsSnapshot.categoryRule.slaText, '3 часа');
  assert.doesNotMatch(JSON.stringify(rows[1].formListsSnapshot), /Не выбран|Другой город|fioOptions/);
  const admin = await (await fetch(base + '/api/report-form/submissions')).json();
  assert.deepEqual(admin.items[0].formListsSnapshot, legacySnapshot); assert.deepEqual(admin.items[1].formListsSnapshot, rows[1].formListsSnapshot);
  const csv = parseCsvText(await (await fetch(base + '/api/report-form/export.csv')).text(), { delimiter: ';' });
  const index = name => csv.headers.indexOf(name);
  assert.equal(csv.rows[0].values[index('fio_options_snapshot')], 'Исторический сотрудник');
  assert.equal(csv.rows[0].values[index('settings_snapshot_version')], '1');
  assert.equal(csv.rows[1].values[index('fio_options_snapshot')], ''); assert.equal(csv.rows[1].values[index('settings_snapshot_version')], '2');
  assert.equal(csv.rows[1].values[index('fio')], 'Иван'); assert.equal(csv.rows[1].values[index('city')], 'Москва');
});
