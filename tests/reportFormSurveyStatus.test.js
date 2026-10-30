process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const express = require('express');
const sharp = require('sharp');
const { PLACEMENT_SURVEY, readPlacementSurvey } = require('../services/reportFormSurvey');
const { completedSurvey, surveyCompletedInRows } = require('../services/reportFormSurveyStatus');
const { saveJsonSubmissionDeduplicated, drainDuplicatePhotoCleanup, photoNames } = require('../services/reportFormDuplicateFiles');
const answers = Object.fromEntries(PLACEMENT_SURVEY.questions.map(question => [question.id, question.options[0].id]));
const complete = (competition = 'none') => ({ ...readPlacementSurvey({ ...answers, competition }, '1'), photos: {
  entrance: '/uploads/report-form/entry.webp', station: '/uploads/report-form/station.webp',
  ...(competition !== 'none' ? { competitor: '/uploads/report-form/competitor.webp' } : {})
} });
const row = (survey = complete(), extra = {}) => ({ city: 'Москва', machineNumber: '77', category: 'NRP', formListsSnapshot: { placementSurvey: survey }, ...extra });

test('completion requires all valid answers and the separate required survey photos', () => {
  assert.ok(completedSurvey(row()));
  assert.ok(completedSurvey({ form_lists_snapshot_json: JSON.stringify(row().formListsSnapshot) }));
  for (const competition of ['better', 'equal', 'worse']) {
    const survey = complete(competition); assert.ok(completedSurvey(row(survey)));
    delete survey.photos.competitor; assert.equal(completedSurvey(row(survey)), null);
    survey.photos.competitorInStationPhoto = true; assert.ok(completedSurvey(row(survey)));
  }
  for (const invalid of [null, {}, { ...complete(), responses: [] }, { ...complete(), responses: Array(5).fill(complete().responses[0]) },
    { ...complete(), photos: {} }, { ...complete(), photos: { entrance: '/uploads/report-form/entry.webp', station: 'https://example.com/photo' } }]) {
    assert.equal(completedSurvey(row(invalid)), null);
  }
  assert.equal(completedSurvey({ form_lists_snapshot_json: '{broken' }), null);
});

test('station lookup normalizes numbers across cities/authors/categories and ignores deleted or partial reports', () => {
  assert.equal(surveyCompletedInRows([row()], ' 00077.0 '), true);
  assert.equal(surveyCompletedInRows([row(complete(), { city: 'Сочи', category: 'Другое', fio: 'Пётр' })], '77'), true);
  for (const rows of [[row(complete(), { deletedAt: '2026-10-30' })], [row(complete(), { deleted_at: new Date() })],
    [row(complete(), { machineNumber: '177' })], [row({ responses: complete().responses })]]) {
    assert.equal(surveyCompletedInRows(rows, '77'), false);
  }
});

test('MySQL eligibility uses one bounded station query and never reads photos or the general report list', async t => {
  const dbPath = require.resolve('../services/db'), repoPath = require.resolve('../services/reportFormDb');
  const previous = new Map([dbPath, repoPath].map(key => [key, require.cache[key]]));
  let snapshot = row().formListsSnapshot, queries = [];
  require.cache[dbPath] = { id: dbPath, loaded: true, exports: { getPool: async () => ({ query: async (sql, params) => {
    queries.push({ sql, params }); return [[{ form_lists_snapshot_json: JSON.stringify(snapshot) }]];
  } }) } };
  delete require.cache[repoPath]; t.after(() => { for (const [key, value] of previous) if (value) require.cache[key] = value; else delete require.cache[key]; });
  const repo = require('../services/reportFormDb');
  assert.equal(await repo.hasCompletedPlacementSurvey('00077.0'), true);
  assert.match(queries[0].sql, /machine_number = \?/); assert.match(queries[0].sql, /deleted_at IS NULL/);
  assert.doesNotMatch(queries[0].sql, /SELECT \*|photos_json|category =|city =/); assert.deepEqual(queries[0].params, ['77', 5]);
  snapshot = { placementSurvey: { responses: complete().responses } };
  assert.equal(await repo.hasCompletedPlacementSurvey('77'), false);
  assert.equal(await repo.hasCompletedPlacementSurvey('1'.repeat(256)), false); assert.equal(queries.length, 2);
});

test('automatic duplicate cleanup retains the first completed survey on an older report and its original retry fingerprint', async t => {
  const root = fs.mkdtempSync(path.join(__dirname, '.survey-enrich-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'data')); fs.mkdirSync(path.join(root, 'uploads/report-form'), { recursive: true });
  const file = path.join(root, 'data/report_form_submissions.json');
  const old = { ...row(null), requestKey: crypto.randomUUID(), fio: 'Иван', online: 'Да', photos: ['/uploads/report-form/old.webp'] };
  const first = saveJsonSubmissionDeduplicated(file, old);
  const incoming = { ...row(), requestKey: crypto.randomUUID(), fio: 'Пётр', online: 'Да', photos: ['/uploads/report-form/extra.webp'] };
  for (const name of [...photoNames(old), ...photoNames(incoming)]) fs.writeFileSync(path.join(root, 'uploads/report-form', name), 'photo');
  const enriched = saveJsonSubmissionDeduplicated(file, incoming);
  assert.equal(enriched.submissionId, first.submissionId); assert.equal(enriched.deduplicated, true);
  assert.equal(saveJsonSubmissionDeduplicated(file, old).replayed, true);
  const rows = JSON.parse(fs.readFileSync(file, 'utf8')); assert.equal(rows.length, 1); assert.ok(completedSurvey(rows[0]));
  await drainDuplicatePhotoCleanup({ rootDir: root });
  for (const url of Object.values(incoming.formListsSnapshot.placementSurvey.photos)) assert.ok(fs.existsSync(path.join(root, url)));
  assert.ok(fs.existsSync(path.join(root, old.photos[0]))); assert.equal(fs.existsSync(path.join(root, incoming.photos[0])), false);
});

test('real HTTP hides only complete stations and enforces an omitted first survey while keeping main photos separate', async t => {
  const root = fs.mkdtempSync(path.join(__dirname, '.survey-status-api-')), cwd = process.cwd(); process.chdir(root);
  const route = require.resolve('../routes/reportForm'), previous = require.cache[route]; delete require.cache[route];
  fs.mkdirSync('data'); fs.writeFileSync('data/report_form_config.json', JSON.stringify({ fioOptionsByCity: { Москва: ['Иван'] }, categoryOptions: ['NRP'] }));
  const app = express(); app.use(express.json()); app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); process.chdir(cwd); if (previous) require.cache[route] = previous; else delete require.cache[route]; fs.rmSync(root, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/public/report-form/';
  const status = async number => { const response = await fetch(base + 'survey-status?machineNumber=' + encodeURIComponent(number)); assert.equal(response.headers.get('cache-control'), 'no-store'); return response.json(); };
  assert.deepEqual(await status('00077.0'), { machineNumber: '77', completed: false });
  const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#aabbcc' } }).png().toBuffer();
  async function submit(withSurvey) {
    const body = new FormData();
    for (const [key, value] of Object.entries({ requestKey: crypto.randomUUID(), city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да', surveyPolicy: 'first-report',
      ...(withSurvey ? { surveyVersion: '1', surveyAnswers: JSON.stringify(answers) } : {}) })) body.append(key, value);
    for (const field of withSurvey ? ['photos', 'surveyEntrancePhoto', 'surveyStationPhoto'] : ['photos']) body.append(field, new Blob([image], { type: 'image/png' }), field + '.png');
    const response = await fetch(base + 'submit', { method: 'POST', body }); return { status: response.status, data: await response.json() };
  }
  const rejected = await submit(false); assert.equal(rejected.status, 400); assert.equal(rejected.data.code, 'SURVEY_REQUIRED');
  const accepted = await submit(true); assert.equal(accepted.status, 200);
  assert.deepEqual(await status('77'), { machineNumber: '77', completed: true }); assert.equal((await status('177')).completed, false);
  const repeated = await submit(false); assert.equal(repeated.status, 200); assert.equal(repeated.data.submissionId, accepted.data.submissionId);
  const rows = JSON.parse(fs.readFileSync('data/report_form_submissions.json', 'utf8')); assert.equal(rows.length, 1); assert.ok(completedSurvey(rows[0])); assert.equal(rows[0].photos.length, 1);
  rows[0].deletedAt = new Date().toISOString(); fs.writeFileSync('data/report_form_submissions.json', JSON.stringify(rows));
  assert.equal((await status('77')).completed, false);
});

function browserState() {
  let number = '77', calls = [], resets = 0;
  const section = { classList: { toggle(_key, hidden) { this.hidden = hidden; } }, querySelectorAll: () => [] }, notice = { dataset: {} };
  const context = { placementSurveyQuestions: PLACEMENT_SURVEY.questions, placementSurveyState: { machine: '', status: 'empty' }, placementSurveyRequests: new Map(), Date, URLSearchParams,
    currentMachineNumberValue: () => number, document: { getElementById: id => id === 'placementSurveySection' ? section : notice },
    updateSurveyPhotoRequirements() {}, updateProgress() {}, restorePlacementSurvey() { resets++; }, resetSurveyPhotos() { resets++; },
    ReportFormApi: { requestJson(url) { let resolve; const promise = new Promise(done => { resolve = done; }); calls.push({ url, resolve }); return promise; } } };
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  vm.createContext(context); vm.runInContext(source.slice(source.indexOf('function placementSurveyActive('), source.indexOf('function createReportPreviewUrl(')), context);
  return { context, calls, section, notice, setNumber(value) { number = value; context.invalidatePlacementSurvey(); }, get resets() { return resets; } };
}

test('browser hides pending/completed surveys, clears another station and ignores late responses', async () => {
  const b = browserState(); const first = b.context.refreshPlacementSurveyStatus(); assert.equal(b.section.classList.hidden, true);
  b.setNumber('88'); const second = b.context.refreshPlacementSurveyStatus(); assert.equal(b.resets, 2);
  b.calls[1].resolve({ ok: true, data: { machineNumber: '88', completed: false } }); await second; assert.equal(b.section.classList.hidden, false);
  b.calls[0].resolve({ ok: true, data: { machineNumber: '77', completed: true } }); await first; assert.equal(b.context.placementSurveyState.status, 'required');
  b.setNumber('77'); await b.context.refreshPlacementSurveyStatus(); assert.equal(b.section.classList.hidden, true); assert.match(b.notice.textContent, /уже сохранён/);
  assert.equal(b.calls.length, 2, 'cached results share the same request');
});

test('failed eligibility checks leave a usable survey and are retried rather than cached as completed', async () => {
  const b = browserState(); const first = b.context.refreshPlacementSurveyStatus(); b.calls[0].resolve({ ok: false }); await first;
  assert.equal(b.section.classList.hidden, false); assert.equal(b.context.placementSurveyState.status, 'unavailable');
  const retry = b.context.refreshPlacementSurveyStatus(); b.calls[1].resolve({ ok: true, data: { machineNumber: '77', completed: true } }); await retry;
  assert.equal(b.section.classList.hidden, true);
});
