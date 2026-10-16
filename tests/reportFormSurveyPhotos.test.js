process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const sharp = require('sharp');
const { PLACEMENT_SURVEY, readPlacementSurvey, validateSurveyPhotos } = require('../services/reportFormSurvey');
const answers = Object.fromEntries(PLACEMENT_SURVEY.questions.map(q => [q.id, q.options[0].id]));
const survey = competition => readPlacementSurvey({ ...answers, competition }, '1');
const file = fieldname => ({ fieldname, path: '/fixture/' + fieldname + '.jpg' });
const firstTwo = ['surveyEntrancePhoto', 'surveyStationPhoto'].map(file);

test('server requires distinct survey slots and a competitor photo for every competitor answer', () => {
  for (const competition of ['none', 'better', 'equal', 'worse']) {
    const value = survey(competition);
    assert.throws(() => validateSurveyPhotos(value, []), { status: 400 });
    assert.throws(() => validateSurveyPhotos(value, [firstTwo[0], file('photos')]), { status: 400 });
    if (competition === 'none') {
      assert.ok(validateSurveyPhotos(value, firstTwo));
      assert.throws(() => validateSurveyPhotos(value, [...firstTwo, file('surveyCompetitorPhoto')]), { status: 400 });
      assert.throws(() => validateSurveyPhotos(value, firstTwo, true), { status: 400 });
    } else {
      assert.throws(() => validateSurveyPhotos(value, firstTwo), { status: 400 });
      assert.ok(validateSurveyPhotos(value, [...firstTwo, file('surveyCompetitorPhoto')]));
      assert.equal(validateSurveyPhotos(value, firstTwo, true).competitorInStationPhoto, true);
    }
  }
  assert.throws(() => validateSurveyPhotos(null, firstTwo), { status: 400 });
  assert.equal(validateSurveyPhotos(null, [file('photos')]), null);
});

test('multipart keeps five main photos separate, validates survey uploads, compresses and exposes labelled links', async t => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.survey-photos-')), cwd = process.cwd();
  const dbPath = require.resolve('../services/reportFormDb'), auditPath = require.resolve('../services/auditService'), routePath = require.resolve('../routes/reportForm');
  const previous = new Map([dbPath, auditPath, routePath].map(key => [key, require.cache[key]]));
  const stored = []; let requireMain = false;
  process.chdir(dir);
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
    isReady: async () => true,
    getConfig: async () => ({ fioOptionsByCity: { Москва: ['Иван'] }, categoryOptions: ['NRP'], categoryRules: { NRP: { photoRequired: requireMain } } }),
    saveSubmissionDeduplicated: async record => { stored.push({ ...record, id: stored.length + 1 }); return { submissionId: stored.length, deduplicated: false, removedCount: 0 }; },
    listSubmissions: async () => stored
  } };
  require.cache[auditPath] = { id: auditPath, filename: auditPath, loaded: true, exports: { logAudit: async () => true } };
  delete require.cache[routePath];
  const app = express(); app.use(express.json()); app.use((req, res, next) => { req.authUser = { role: 'admin' }; next(); });
  app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve)); process.chdir(cwd);
    for (const [key, value] of previous) { if (value) require.cache[key] = value; else delete require.cache[key]; }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const image = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#345678' } }).jpeg({ quality: 98 }).toBuffer();
  const append = (body, field) => body.append(field, new Blob([image], { type: 'image/jpeg' }), field + '.jpg');
  async function submit(competition = 'none', fields = ['surveyEntrancePhoto', 'surveyStationPhoto'], included = false, mainCount = 0) {
    const body = new FormData();
    for (const [key, value] of Object.entries({ city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да', surveyVersion: '1', surveyAnswers: JSON.stringify({ ...answers, competition }), surveyCompetitorInStationPhoto: String(included) })) body.append(key, value);
    for (const field of fields) append(body, field);
    for (let i = 0; i < mainCount; i++) append(body, 'photos');
    const r = await fetch(base + '/api/public/report-form/submit', { method: 'POST', body });
    return { status: r.status, data: await r.json() };
  }
  assert.equal((await submit('none', [])).status, 400);
  assert.equal((await submit('none', ['surveyEntrancePhoto'])).status, 400);
  assert.equal((await submit('none', undefined, false, 5)).status, 200);
  const record = stored[0], separate = record.formListsSnapshot.placementSurvey.photos;
  assert.equal(record.photos.length, 5, 'main upload retains its five-photo limit');
  assert.ok(separate.entrance && separate.station && !separate.competitor);
  for (const url of [...record.photos, separate.entrance, separate.station]) {
    assert.match(url, /\.webp$/); assert.ok(fs.existsSync(path.join(dir, url)));
    assert.ok(fs.statSync(path.join(dir, url)).size < image.length);
  }
  assert.ok(!record.photos.includes(separate.entrance), 'survey photos never enter the main photo list');
  assert.equal((await submit('better')).status, 400);
  assert.equal((await submit('equal', ['surveyEntrancePhoto', 'surveyStationPhoto', 'surveyCompetitorPhoto'], false, 5)).status, 200, 'eight photos accepted in separate fields');
  assert.ok(stored[1].formListsSnapshot.placementSurvey.photos.competitor);
  assert.equal((await submit('worse', undefined, true)).status, 200);
  assert.equal(stored[2].formListsSnapshot.placementSurvey.photos.competitorInStationPhoto, true);
  assert.equal((await submit('none', ['surveyEntrancePhoto', 'surveyStationPhoto', 'surveyCompetitorPhoto'])).status, 400);
  assert.equal((await submit('none', undefined, false, 6)).status, 400, 'main limit remains five');
  requireMain = true;
  assert.equal((await submit()).status, 400, 'survey photos cannot satisfy the primary photo requirement');
  assert.equal(stored.length, 3);
  const admin = await (await fetch(base + '/api/report-form/submissions')).json();
  assert.equal(admin.items[0].formListsSnapshot.placementSurvey.photos.entrance, separate.entrance);
  const csv = await (await fetch(base + '/api/report-form/export.csv')).text();
  assert.match(csv, /survey_photo_entrance/); assert.ok(csv.includes(separate.entrance));
  assert.equal(fs.readdirSync(path.join(dir, 'uploads/report-form')).length, 17, 'rejected requests leave no uploaded files');
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form-admin.js'), 'utf8');
  const context = {}; vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function renderPlacementSurvey('), source.indexOf('function esc(')) + source.slice(source.indexOf('function esc('), source.indexOf('\n', source.indexOf('function esc('))), context);
  const html = context.renderPlacementSurvey(record);
  assert.match(html, /Фото 1: от входа/); assert.match(html, /photo-link/); assert.ok(html.includes(encodeURIComponent(separate.entrance)));
});

test('browser toggles third slot, validates missing files, clears obsolete photo and releases previews', () => {
  const elements = new Map(); const revoked = []; let competition = 'none', message = '';
  for (const id of ['surveyEntrancePhoto', 'surveyStationPhoto', 'surveyCompetitorPhoto', 'surveyCompetitorSection', 'surveyCompetitorInStationPhoto']) {
    elements.set(id, { checked: false, value: '', focus() { this.focused = true; }, scrollIntoView() {}, addEventListener() {} });
  }
  const context = {
    placementSurveyQuestions: PLACEMENT_SURVEY.questions,
    document: { getElementById: id => elements.get(id), querySelector: () => null },
    URL: { revokeObjectURL: url => revoked.push(url) },
    validatePhotos: files => ({ valid: files.length === 1, files }), setMessage: text => { message = text; }
  };
  vm.createContext(context);
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  vm.runInContext(source.slice(source.indexOf('function focusReportField('), source.indexOf('function setListsReady(')), context);
  context.placementSurveyAnswers = () => ({ competition });
  context.updateSurveyPhotoRequirements();
  assert.equal(elements.get('surveyEntrancePhoto').required, true);
  assert.equal(elements.get('surveyStationPhoto').required, true);
  assert.equal(elements.get('surveyCompetitorSection').hidden, true);
  assert.equal(context.validateSurveyPhotoSelection(), false); assert.match(message, /Фото 1/);
  vm.runInContext("selectedSurveyPhotos.entrance={name:'entrance.jpg'}; selectedSurveyPhotos.station={name:'station.jpg'};", context);
  assert.equal(context.validateSurveyPhotoSelection(), true);
  for (competition of ['better', 'equal', 'worse']) {
    context.updateSurveyPhotoRequirements();
    assert.equal(elements.get('surveyCompetitorSection').hidden, false);
    assert.equal(elements.get('surveyCompetitorPhoto').required, true);
    assert.equal(context.validateSurveyPhotoSelection(), false); assert.match(message, /Фото 3/);
  }
  vm.runInContext("selectedSurveyPhotos.competitor={name:'competitor.jpg'}; surveyPreviewUrls.competitor='blob:third';", context);
  assert.equal(context.validateSurveyPhotoSelection(), true);
  elements.get('surveyCompetitorInStationPhoto').checked = true; context.updateSurveyPhotoRequirements();
  assert.equal(elements.get('surveyCompetitorPhoto').required, false); assert.equal(context.surveyPhotosToUpload().length, 2);
  assert.equal(context.validateSurveyPhotoSelection(), true); assert.deepEqual(revoked, ['blob:third']);
  competition = 'none'; context.updateSurveyPhotoRequirements();
  assert.equal(elements.get('surveyCompetitorInStationPhoto').checked, false);
  context.resetSurveyPhotos(); assert.equal(context.validateSurveyPhotoSelection(), false);
});

test('browser submission compresses all eight photos and preserves their independent multipart fields on retry', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  const main = Array.from({ length: 5 }, (_, i) => new File(['fixture'], 'main-' + i + '.jpg', { type: 'image/jpeg' }));
  const slots = ['Entrance', 'Station', 'Competitor'].map(name => ({ field: 'survey' + name + 'Photo', file: new File(['fixture'], name + '.jpg', { type: 'image/jpeg' }) }));
  let captured, preparedCount;
  const button = {};
  const context = {
    window: {}, console, FormData, reportSubmitting: false, selectedReportPhotos: main, placementSurveyQuestions: PLACEMENT_SURVEY.questions,
    rf: { querySelector: () => button }, fioSelect: { value: 'Иван' }, citySelect: { value: 'Москва' }, category: { value: 'NRP' },
    comment: { value: '' }, offlineReason: { value: '' }, offlineReasonOptions: [], document: { querySelector: () => ({ value: 'Да' }) },
    currentMachineNumberValue: () => '77', currentCategoryRule: () => ({ offlineReasonRequired: false }),
    validatePhotos: files => ({ valid: true, files }), validatePlacementSurvey: () => ({ valid: true, answers: { ...answers, competition: 'better' } }),
    validateSurveyPhotoSelection: () => true, surveyPhotosToUpload: () => slots, competitorAlreadyPictured: () => false,
    setMessage() {}, checkDuplicatesBeforeSubmit: async () => true,
    ReportFormApi: {
      preparePhotos: async files => { preparedCount = files.length; return files.map(f => new File(['webp'], f.name.replace('.jpg', '.webp'), { type: 'image/webp' })); },
      upload: async (_url, options) => { captured = options.body; return { ok: false, data: { error: 'connection lost' } }; }
    }, SUBMIT_ENDPOINTS: ['/submit'], REPORT_FORM_SUBMIT_TIMEOUT_MS: 300000
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('async function submitReportForm('), source.indexOf("rf.addEventListener('submit'")), context);
  await context.submitReportForm({ preventDefault() {} });
  assert.equal(preparedCount, 8); assert.equal(captured.getAll('photos').length, 5);
  for (const slot of slots) {
    assert.equal(captured.getAll(slot.field).length, 1);
    assert.equal(captured.get(slot.field).name, slot.file.name.replace('.jpg', '.webp'));
  }
  assert.equal(captured.get('surveyCompetitorInStationPhoto'), 'false');
  assert.equal(context.reportSubmitting, false); assert.equal(button.disabled, false);
  assert.equal(context.selectedReportPhotos, main); assert.equal(slots[0].file.name, 'Entrance.jpg');
});
