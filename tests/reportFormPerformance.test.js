process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');

function browserApi(extra = {}, runtime = {}) {
  const window = { fetch() {}, AbortController: function () {}, ...extra };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/report-form-api.js'), 'utf8'),
    { window, setTimeout, clearTimeout, Uint8Array, ...runtime });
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
  assert.equal(JSON.stringify(progress), JSON.stringify([[0, 3], [1, 3], [2, 3], [3, 3]]));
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
  let finishDuplicate, finishUpload, sends = 0, lastMessage = '', updateTasks = 0;
  const button = { disabled: false }, photo = { name: 'original.jpg' };
  const context = {
    window: { SiteUpdate: { beginTask() { updateTasks++; return () => { updateTasks--; }; } } },
    console, placementSurveyQuestions: [], validatePlacementSurvey: () => ({ valid: true, answers: {} }), validateSurveyPhotoSelection: () => true, surveyPhotosToUpload: () => [], competitorAlreadyPictured: () => false, reportSubmitting: false, selectedReportPhotos: [photo],
    rf: { querySelector: () => button },
    fioSelect: { value: 'Иван' }, citySelect: { value: 'Москва' }, category: { value: 'NRP' },
    document: { querySelector: () => ({ value: 'Да' }) }, comment: { value: '' },
    offlineReason: { value: '' }, offlineReasonOptions: [],
    currentMachineNumberValue: () => '77', currentCategoryRule: () => ({ offlineReasonRequired: false }),
    validatePhotos: files => ({ valid: true, files }),
    setMessage: text => { lastMessage = text; }, showError: () => { throw new Error('unexpected validation error'); },
    checkDuplicatesBeforeSubmit: () => new Promise(resolve => { finishDuplicate = resolve; }),
    ReportFormApi: {
      preparePhotos: async files => { assert.match(lastMessage, /Подготавливаем фото: 1 из 1/); return files; },
      upload: () => { sends++; return new Promise(resolve => { finishUpload = resolve; }); }
    },
    FormData: class { append() {} }, SUBMIT_ENDPOINTS: ['/submit'], REPORT_FORM_SUBMIT_TIMEOUT_MS: 300000
  };
  vm.createContext(context); vm.runInContext(functionSource, context);
  const event = { preventDefault() {} };
  let pending = context.submitReportForm(event);
  await context.submitReportForm(event);
  assert.equal(button.disabled, true); assert.equal(sends, 0); assert.equal(updateTasks, 1);
  finishDuplicate(false); await pending;
  assert.equal(button.disabled, false); assert.equal(context.reportSubmitting, false); assert.equal(updateTasks, 0);
  context.checkDuplicatesBeforeSubmit = async () => true;
  pending = context.submitReportForm(event);
  await new Promise(resolve => setImmediate(resolve));
  await context.submitReportForm(event);
  assert.equal(button.disabled, true); assert.equal(sends, 1);
  finishUpload({ ok: false, data: { error: 'connection lost' } }); await pending;
  assert.equal(button.disabled, false); assert.equal(context.reportSubmitting, false); assert.equal(updateTasks, 0);
  assert.equal(context.selectedReportPhotos[0], photo);
});

function preparationClock() {
  let now = 0, nextId = 0;
  const timers = new Map();
  const runtime = {
    Date: class extends Date { static now() { return now; } },
    setTimeout: (fn, ms) => { const id = ++nextId; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: id => timers.delete(id)
  };
  const flush = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
  return { runtime, timers, flush, now: () => now,
    async advance(ms) {
      const target = now + ms;
      await flush();
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        now = next[1].at; timers.delete(next[0]); next[1].fn(); await flush();
      }
      now = target; await flush();
    }
  };
}

test('eight stalled photos report progress immediately and share one 15-second preparation budget', async () => {
  const clock = preparationClock(), images = [], released = [], progress = [];
  const files = Array.from({ length: 8 }, (_, i) => new File([new Uint8Array(600000)], `phone-${i}.jpg`, { type: 'image/jpeg' }));
  const api = browserApi({
    URL: { createObjectURL: () => 'blob:' + images.length, revokeObjectURL: value => released.push(value) },
    Image: class { constructor() { images.push(this); } set src(value) { this.currentSource = value; } }
  }, clock.runtime);
  let done = false;
  const pending = api.preparePhotos(files, (count, total) => progress.push([count, total])).then(result => { done = true; return result; });
  assert.deepEqual(progress, [[0, 8]], 'first photo never leaves the old checking message in place');
  await clock.advance(4999); assert.equal(done, false);
  await clock.advance(1); assert.ok(progress.some(([count]) => count === 1));
  await clock.advance(10000); assert.equal(done, true);
  const result = await pending;
  assert.deepEqual(Array.from(result, f => f.name), files.map(f => f.name));
  assert.equal(images.length, 3, 'budget exhaustion skips the remaining five decodes');
  assert.equal(released.length, 3);
  assert.ok(images.every(image => image.currentSource === '' && image.onload === null));
  assert.equal(clock.timers.size, 0);
});

test('decode and stalled encoding share a five-second deadline and late callbacks cannot replace the original', async () => {
  const clock = preparationClock(); let canvas, encoded, revoked = 0;
  const source = new File([new Uint8Array(600000)], 'phone.jpg', { type: 'image/jpeg' });
  const api = browserApi({
    URL: { createObjectURL: () => 'blob:slow', revokeObjectURL: () => revoked++ },
    Image: class {
      constructor() { this.naturalWidth = 4000; this.naturalHeight = 3000; }
      set src(value) { if (value) clock.runtime.setTimeout(() => this.onload?.(), 4000); }
    },
    document: { createElement: () => canvas = { getContext: () => ({ drawImage() {} }), toBlob: callback => { encoded = callback; } } }
  }, clock.runtime);
  let result;
  const pending = api.preparePhotos([source]).then(value => { result = value; });
  await clock.advance(4000); assert.equal(typeof encoded, 'function'); assert.equal(result, undefined);
  await clock.advance(1000); await pending;
  assert.equal(result[0], source); assert.equal(canvas.width, 0); assert.equal(canvas.height, 0); assert.equal(revoked, 1);
  encoded(new Blob(['late'], { type: 'image/webp' })); await clock.flush();
  assert.equal(result[0], source); assert.equal(clock.timers.size, 0);
});

test('duplicate lookup cannot hold submission beyond 1.5 seconds even when the API client never settles', async () => {
  const clock = preparationClock();
  const api = browserApi({ apiClient: { json: () => new Promise(() => {}) } }, clock.runtime);
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  const context = { ReportFormApi: api, URLSearchParams, DUPLICATE_CHECK_ENDPOINT: '/duplicates', duplicateOverrideKey: '', duplicateCheckKey: () => 'key', hideDuplicateWarning() {}, showDuplicateWarning() {}, setMessage() {} };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('async function checkDuplicatesBeforeSubmit('), source.indexOf('function showError(')), context);
  let accepted;
  const pending = context.checkDuplicatesBeforeSubmit('Москва', '77', 'NRP').then(result => { accepted = result; });
  await clock.advance(1499); assert.equal(accepted, undefined);
  await clock.advance(1); await pending; assert.equal(accepted, true); assert.equal(clock.timers.size, 0);
});

test('a detected duplicate ends the loading message and prompts a decision instead of looking stuck', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  let message, tone, count;
  const context = { URLSearchParams, DUPLICATE_CHECK_ENDPOINT: '/duplicates', duplicateOverrideKey: '', duplicateCheckKey: () => 'key', hideDuplicateWarning() {},
    ReportFormApi: { requestJson: async () => ({ ok: true, data: { count: 2 } }) },
    showDuplicateWarning: value => { count = value; }, setMessage: (text, type) => { message = text; tone = type; }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('async function checkDuplicatesBeforeSubmit('), source.indexOf('function showError(')), context);
  assert.equal(await context.checkDuplicatesBeforeSubmit('Москва', '77', 'NRP'), false);
  assert.equal(count, 2); assert.notEqual(tone, 'loading'); assert.match(message, /Отправить всё равно/);
});

test('selection prewarms photos in one shared queue, drops replaced files and reuses results for submission', async () => {
  const images = [], released = []; let active = 0, peak = 0, draws = 0;
  const files = ['main', 'removed', 'entrance', 'station'].map(name => new File([new Uint8Array(600000)], name + '.jpg', { type: 'image/jpeg' }));
  const api = browserApi({
    File, URL: { createObjectURL: file => file.name, revokeObjectURL: value => released.push(value) },
    Image: class {
      constructor() { images.push(this); this.naturalWidth = 4000; this.naturalHeight = 3000; }
      set src(value) { this.name = value; if (value) { active++; peak = Math.max(peak, active); } else active--; }
    },
    document: { createElement: () => ({ getContext: () => ({ drawImage() { draws++; } }), toBlob: callback => callback(new Blob(['webp'], { type: 'image/webp' })) }) }
  });
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  api.prewarmPhotos(files.slice(0, 3)); assert.equal(images.length, 1);
  api.prewarmPhotos([files[0], files[2], files[3]]); assert.equal(images.length, 1);
  images[0].onload(); await flush(); assert.equal(images[1].name, 'entrance.jpg');
  images[1].onload(); await flush(); assert.equal(images[2].name, 'station.jpg');
  images[2].onload(); await flush();
  const result = await api.preparePhotos([files[0], files[2], files[3]]);
  assert.deepEqual(Array.from(result, file => file.name), ['main.webp', 'entrance.webp', 'station.webp']);
  assert.equal(images.length, 3); assert.equal(draws, 3); assert.equal(peak, 1); assert.equal(active, 0);
  assert.deepEqual(released, ['main.jpg', 'entrance.jpg', 'station.jpg']);
});

test('submission joins an in-flight preparation instead of decoding the same photo again', async () => {
  const clock = preparationClock(); let images = 0;
  const api = browserApi({ URL: { createObjectURL: () => 'blob:one', revokeObjectURL() {} }, Image: class { constructor() { images++; } set src(_value) {} } }, clock.runtime);
  const file = new File([new Uint8Array(600000)], 'phone.jpg', { type: 'image/jpeg' });
  api.prewarmPhotos([file]); await clock.advance(4000);
  let result; const pending = api.preparePhotos([file]).then(value => { result = value; });
  await clock.advance(1000); await pending;
  assert.equal(result[0], file); assert.equal(images, 1); assert.equal(clock.now(), 5000); assert.equal(clock.timers.size, 0);
});

test('an accepted attempt is confirmed before duplicate warnings or photo preparation on retry', async () => {
  const script = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8'); let cleared = 0, message = ''; const callbacks = [];
  const context = { window: {}, console, reportSubmitting: false, selectedReportPhotos: [{ name: 'photo.jpg' }], placementSurveyQuestions: [],
    validatePlacementSurvey: () => ({ valid: true, answers: {} }), validateSurveyPhotoSelection: () => true, surveyPhotosToUpload: () => [], competitorAlreadyPictured: () => false,
    rf: { querySelector: () => ({ disabled: false }), reset() {} }, fioSelect: { value: 'Иван' }, citySelect: { value: 'Москва' }, category: { value: 'NRP' },
    document: { querySelector: () => ({ value: 'Да' }) }, comment: { value: '' }, offlineReasonOptions: [], offlineReason: { value: '' },
    currentMachineNumberValue: () => '77', currentCategoryRule: () => ({ offlineReasonRequired: false }), validatePhotos: files => ({ valid: true, files }),
    setMessage: text => { message = text; }, showToast() {}, clearDraft: async () => { cleared++; }, hideDraftNotice() {}, resetSurveyPhotos() {},
    photos: { value: '' }, renderSelectedPhotos() {}, updateCommentCounter() {}, updateVoblerMode() {}, currentMachineLookupItem: null, hideCategoryHint() {}, setMachineLookup() {}, renderMachineNumberHint() {}, updateProgress() {}, setTimeout: callback => callbacks.push(callback), init() { message = ''; },
    checkDuplicatesBeforeSubmit() { throw Error('accepted reports must not wait for duplicate checks'); },
    ReportFormApi: { checkAttempt: async () => ({ ok: true, data: { success: true, replayed: true, submissionId: 42 } }), preparePhotos() { throw Error('no photos should be prepared'); } }, FormData };
  vm.createContext(context); vm.runInContext(script.slice(script.indexOf('async function submitReportForm('), script.indexOf("\nrf.addEventListener('submit'")), context);
  await context.submitReportForm({ preventDefault() {} }); for (const callback of callbacks) callback(); assert.equal(cleared, 1); assert.match(message, /42/); assert.equal(context.reportSubmitting, false);
});

test('permanent server storage failures show their reference and never claim an automatic retry is queued', async () => {
  const script = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8'); let queued = 0, message = '';
  const context = { window: {}, console, reportSubmitting: false, selectedReportPhotos: [{ name: 'photo.jpg' }], placementSurveyQuestions: [],
    validatePlacementSurvey: () => ({ valid: true, answers: {} }), validateSurveyPhotoSelection: () => true, surveyPhotosToUpload: () => [], competitorAlreadyPictured: () => false,
    rf: { querySelector: () => ({ disabled: false }) }, fioSelect: { value: 'Иван' }, citySelect: { value: 'Москва' }, category: { value: 'NRP' },
    document: { querySelector: () => ({ value: 'Да' }) }, comment: { value: '' }, offlineReasonOptions: [], offlineReason: { value: '' },
    currentMachineNumberValue: () => '77', currentCategoryRule: () => ({ offlineReasonRequired: false }), validatePhotos: files => ({ valid: true, files }),
    draftPayload: () => ({}), draftPhotosSaved: true, pendingReport: null, queueReport: async () => queued++, setMessage: text => { message = text; },
    checkDuplicatesBeforeSubmit: async () => true,
    ReportFormApi: { preparePhotos: async files => files, upload: async () => ({ ok: false, status: 503, data: { error: 'storage', code: 'UPLOAD_STORAGE_UNAVAILABLE', retryable: false, requestId: 'reference' } }) },
    FormData: class { append() {} }, SUBMIT_ENDPOINTS: ['/submit'], REPORT_FORM_SUBMIT_TIMEOUT_MS: 300000 };
  vm.createContext(context); vm.runInContext(script.slice(script.indexOf('async function submitReportForm('), script.indexOf("\nrf.addEventListener('submit'")), context);
  await context.submitReportForm({ preventDefault() {} }); assert.equal(queued, 0); assert.match(message, /reference/); assert.doesNotMatch(message, /ожидает повторной отправки/); assert.equal(context.reportSubmitting, false); assert.equal(context.selectedReportPhotos.length, 1);
});
