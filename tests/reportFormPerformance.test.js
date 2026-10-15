process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');

function browserApi(extra = {}) {
  const window = { ...extra };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/report-form-api.js'), 'utf8'),
    { window, setTimeout, clearTimeout, Uint8Array });
  return window.ReportFormApi;
}
test('client prepares photos serially, scales without crop and reuses preparation on retry', async () => {
  let draws = 0, releases = 0;
  const sizes = [];
  const api = browserApi({
    File, URL: { createObjectURL: () => 'blob:photo', revokeObjectURL: () => releases++ },
    Image: class { constructor() { this.naturalWidth = 4000; this.naturalHeight = 3000; } set src(value) { if (value) queueMicrotask(() => this.onload()); } },
    document: { createElement: () => {
      const canvas = { getContext: () => ({ drawImage: (_image, x, y, width, height) => { draws++; sizes.push([x, y, width, height]); } }),
        toBlob: (callback, type, quality) => { assert.equal(type, 'image/webp'); assert.equal(quality, 0.88); callback(new Blob(['compressed'], { type })); } };
      return canvas;
    } }
  });
  const source = new File([new Uint8Array(600000)], 'phone.jpg', { type: 'image/jpeg' });
  const gif = new File(['frames'], 'animation.gif', { type: 'image/gif' });
  const heic = new File(['heic'], 'phone.heic', { type: 'image/heic' });
  const progress = [];
  const result = await api.preparePhotos([source, gif, heic], (done, total) => progress.push([done, total]));
  assert.equal(result[0].name, 'phone.webp');
  assert.ok(result[0].size < source.size);
  assert.equal(result[1], gif); assert.equal(result[2], heic);
  assert.equal(JSON.stringify(sizes), JSON.stringify([[0, 0, 2560, 1920]]));
  assert.equal(JSON.stringify(progress), JSON.stringify([[1, 3], [2, 3], [3, 3]]));
  assert.equal((await api.preparePhotos([source]))[0], result[0]);
  assert.equal(draws, 1); assert.equal(releases, 1);
});
test('old browser, decode failure and animated WebP preserve original uploads', async () => {
  const source = new File([new Uint8Array(600000)], 'photo.jpg', { type: 'image/jpeg' });
  assert.equal((await browserApi().preparePhotos([source]))[0], source);
  let released = false;
  const api = browserApi({
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => { released = true; } },
    Image: class { set src(value) { if (value) queueMicrotask(() => this.onerror()); } }
  });
  assert.equal((await api.preparePhotos([source]))[0], source);
  assert.equal(released, true);
  const bytes = new Uint8Array(600000); bytes.set([86, 80, 56, 88], 12); bytes[20] = 2;
  const animation = new File([bytes], 'animated.webp', { type: 'image/webp' });
  assert.equal((await api.preparePhotos([animation]))[0], animation);
});
test('upload reports progress, handles proxy/timeout errors and never retries POST automatically', async () => {
  let request, sends = 0;
  class XHR {
    constructor() { this.upload = {}; request = this; }
    open(method, url) { assert.equal(method, 'POST'); assert.equal(url, '/submit'); }
    send(body) { this.body = body; sends++; }
  }
  const api = browserApi({ XMLHttpRequest: XHR });
  const progress = [];
  let result = api.upload('/submit', { body: 'multipart', onProgress: value => progress.push(value) });
  request.upload.onprogress({ lengthComputable: true, loaded: 5, total: 10 });
  request.upload.onload();
  request.status = 200; request.responseText = '{"success":true,"submissionId":42}'; request.onload();
  assert.equal((await result).data.submissionId, 42);
  assert.deepEqual(progress, [50, 100]);
  result = api.upload('/submit', { body: 'multipart' });
  request.status = 413; request.responseText = '<html>too big</html>'; request.onload();
  assert.match((await result).data.error, /лимит сервера/);
  result = api.upload('/submit', { body: 'multipart' });
  request.ontimeout();
  assert.match((await result).data.error, /подтверждение/);
  assert.equal(sends, 3, 'one send for each explicit request');
});
test('public config coalesces concurrent loads and invalidates after admin settings save', async (t) => {
  const root = fs.mkdtempSync(path.join(__dirname, '.form-perf-'));
  const priorCwd = process.cwd();
  const dbPath = require.resolve('../services/reportFormDb'), auditPath = require.resolve('../services/auditService'), routePath = require.resolve('../routes/reportForm');
  const previous = new Map([dbPath, auditPath, routePath].map(file => [file, require.cache[file]]));
  let failNext = true;
  let reads = 0, config = { fioOptionsByCity: { 'Москва': ['Иван'] }, categoryOptions: ['NRP'] };
  process.chdir(root);
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
    isReady: async () => true,
    getConfig: async () => { reads++; if (failNext) { failNext = false; throw new Error('temporary database error'); } await new Promise(resolve => setTimeout(resolve, 25)); return config; },
    saveConfig: async value => { config = value; }
  } };
  require.cache[auditPath] = { id: auditPath, filename: auditPath, loaded: true, exports: { logAudit: async () => true } };
  delete require.cache[routePath];
  const app = express(); app.use(express.json());
  app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve)); process.chdir(priorCwd);
    for (const [file, value] of previous) { if (value) require.cache[file] = value; else delete require.cache[file]; }
    fs.rmSync(root, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await fetch(base + '/api/public/report-form/config')).status, 500, 'a failed load must not poison the cache');
  const responses = await Promise.all(Array.from({ length: 12 }, () => fetch(base + '/api/public/report-form/config')));
  for (const response of responses) { assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store'); }
  assert.equal(reads, 2);
  assert.deepEqual((await responses[0].json()).cityOptions, ['Москва', 'Санкт-Петербург', 'Сочи']);
  const save = await fetch(base + '/api/report-form/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fioOptionsByCity: { 'Москва': ['Пётр'] }, categoryOptions: ['NRP'] }) });
  assert.equal(save.status, 200, await save.text());
  const after = await fetch(base + '/api/public/report-form/config');
  assert.deepEqual((await after.json()).fioOptionsByCity['Москва'], ['Пётр']);
  assert.equal(reads, 4, 'one failed read, one shared read, one admin read, one read after invalidation');
});

test('form blocks double taps across duplicate check and upload, then unlocks without losing selected photos', async () => {
  const script = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  const functionSource = script.slice(script.indexOf('async function submitReportForm('), script.indexOf("\nrf.addEventListener('submit'"));
  let finishDuplicate, finishUpload, sends = 0;
  const button = { disabled: false }, photo = { name: 'original.jpg' };
  const context = {
    console, placementSurveyQuestions: [], validatePlacementSurvey: () => ({ valid: true, answers: {} }), validateSurveyPhotoSelection: () => true, surveyPhotosToUpload: () => [], competitorAlreadyPictured: () => false, reportSubmitting: false, selectedReportPhotos: [photo],
    rf: { querySelector: () => button },
    fioSelect: { value: 'Иван' }, citySelect: { value: 'Москва' }, category: { value: 'NRP' },
    document: { querySelector: () => ({ value: 'Да' }) }, comment: { value: '' },
    offlineReason: { value: '' }, offlineReasonOptions: [],
    currentMachineNumberValue: () => '77', currentCategoryRule: () => ({ offlineReasonRequired: false }),
    validatePhotos: files => ({ valid: true, files }),
    setMessage: () => {}, showError: () => { throw new Error('unexpected validation error'); },
    checkDuplicatesBeforeSubmit: () => new Promise(resolve => { finishDuplicate = resolve; }),
    ReportFormApi: {
      preparePhotos: async files => files,
      upload: () => { sends++; return new Promise(resolve => { finishUpload = resolve; }); }
    },
    FormData: class { append() {} }, SUBMIT_ENDPOINTS: ['/submit'], REPORT_FORM_SUBMIT_TIMEOUT_MS: 300000
  };
  vm.createContext(context); vm.runInContext(functionSource, context);
  const event = { preventDefault() {} };
  let pending = context.submitReportForm(event);
  await context.submitReportForm(event);
  assert.equal(button.disabled, true); assert.equal(sends, 0);
  finishDuplicate(false); await pending;
  assert.equal(button.disabled, false); assert.equal(context.reportSubmitting, false);
  context.checkDuplicatesBeforeSubmit = async () => true;
  pending = context.submitReportForm(event);
  await new Promise(resolve => setImmediate(resolve));
  await context.submitReportForm(event);
  assert.equal(button.disabled, true); assert.equal(sends, 1);
  finishUpload({ ok: false, data: { error: 'connection lost' } }); await pending;
  assert.equal(button.disabled, false); assert.equal(context.reportSubmitting, false);
  assert.equal(context.selectedReportPhotos[0], photo);
});
