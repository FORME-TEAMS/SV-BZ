const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../public/report-form-api.js'), 'utf8');
function clock() {
  let now = Date.now(), id = 0; const timers = new Map();
  const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  return { flush, timers, Date: class extends Date { static now() { return now; } },
    setTimeout(fn, ms) { const key = ++id; timers.set(key, { fn, at: now + ms }); return key; }, clearTimeout(key) { timers.delete(key); },
    async advance(ms) {
      const end = now + ms; await flush();
      for (;;) { const first = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!first) break; now = first[1].at; timers.delete(first[0]); first[1].fn(); await flush(); }
      now = end; await flush();
    }
  };
}
function memoryStorage() { const rows = new Map(); return { rows, getItem: key => rows.get(key) || null, setItem: (key, value) => rows.set(key, value), removeItem: key => rows.delete(key) }; }
function browser(extra = {}, runtime = {}) {
  const uploads = [];
  const window = { FormData, File, localStorage: memoryStorage(), navigator: { onLine: true }, fetch() {}, AbortController,
    XMLHttpRequest: class { constructor() { this.upload = {}; } open(method, url) { this.method = method; this.url = url; } send(body) { this.body = body; uploads.push(this); } }, ...extra };
  vm.runInNewContext(source, { window, setTimeout, clearTimeout, ...runtime });
  return { window, api: window.ReportFormApi, uploads };
}
function body() { const value = new FormData(); for (const [key, item] of Object.entries({ city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да' })) value.append(key, item); return value; }

test('lost acknowledgement is checked with pauses and confirmed without sending photos a second time', async () => {
  const c = clock(); let checks = 0, recovering = 0;
  const b = browser({ apiClient: { json: async (url, options) => {
    assert.equal(url, '/api/public/report-form/attempt'); assert.ok(options.body.requestKey); assert.equal(options.body.photos, undefined);
    return ++checks === 1 ? { completed: false } : { success: true, submissionId: 42, replayed: true };
  } } }, c);
  const form = body(), pending = b.api.upload('/submit', { body: form, onRecover() { recovering++; } });
  b.uploads[0].onerror(); await c.flush(); assert.equal(checks, 1);
  await c.advance(999); assert.equal(checks, 1); await c.advance(1);
  const result = await pending; assert.equal(result.data.submissionId, 42); assert.equal(recovering, 1);
  assert.equal(b.uploads.length, 1); assert.equal(b.window.localStorage.getItem('report-form:attempt'), null);
});

test('unconfirmed timeout stops after four checks and retains the same key for manual retry', async () => {
  const c = clock(); let checks = 0;
  const b = browser({ apiClient: { json: async () => { checks++; return { completed: false }; } } }, c);
  const form = body(), pending = b.api.upload('/submit', { body: form }); const key = form.get('requestKey');
  b.uploads[0].ontimeout(); await c.advance(8500);
  const result = await pending; assert.equal(checks, 4); assert.equal(result.data.code, 'UPLOAD_TIMEOUT');
  assert.match(result.data.error, /время ожидания/); assert.equal(b.uploads.length, 1);
  const retry = body(); await b.api.checkAttempt(retry); assert.equal(retry.get('requestKey'), key);
});

test('offline, abort and server errors have distinct reasons; definitive validation errors never poll', async () => {
  for (const event of ['onerror', 'ontimeout', 'onabort']) {
    let checks = 0; const b = browser({ navigator: { onLine: false }, apiClient: { json: async () => { checks++; } } });
    const pending = b.api.upload('/submit', { body: body() }); b.uploads[0][event]();
    const result = await pending; assert.equal(checks, 0);
    assert.equal(result.data.code, { onerror: 'UPLOAD_NETWORK_ERROR', ontimeout: 'UPLOAD_TIMEOUT', onabort: 'UPLOAD_ABORTED' }[event]);
  }
  for (const status of [400, 413]) {
    let checks = 0; const b = browser({ apiClient: { json: async () => { checks++; } } });
    const pending = b.api.upload('/submit', { body: body() }); const xhr = b.uploads[0]; xhr.status = status;
    xhr.responseText = status === 413 ? '<html>too big</html>' : '{"error":"Заполните поля"}'; xhr.onload();
    assert.equal((await pending).status, status); assert.equal(checks, 0);
  }
  for (const [status, responseText] of [[502, '{"error":"gateway"}'], [200, '<html>broken</html>'], [200, 'null'], [200, '{}']]) {
    const b = browser({ apiClient: { json: async () => ({ success: true, submissionId: 99, replayed: true }) } });
    const pending = b.api.upload('/submit', { body: body() }); Object.assign(b.uploads[0], { status, responseText }); b.uploads[0].onload();
    assert.equal((await pending).data.submissionId, 99); assert.equal(b.uploads.length, 1);
  }
});

test('rate limiting terminates recovery and keeps the attempt for a later retry', async () => {
  let checks = 0; const b = browser({ apiClient: { json: async () => { checks++; throw Object.assign(new Error('later'), { status: 429 }); } } });
  const pending = b.api.upload('/submit', { body: body() }); b.uploads[0].onerror();
  assert.equal((await pending).data.code, 'UPLOAD_NETWORK_ERROR'); assert.equal(checks, 1);
  assert.ok(b.window.localStorage.getItem('report-form:attempt'));
});

test('XHR-only browsers can recover an accepted report too', async () => {
  const calls = []; let uploading;
  const b = browser({ fetch: undefined, AbortController: undefined, XMLHttpRequest: class {
    constructor() { this.upload = {}; } open(method, url) { this.url = url; } setRequestHeader() {}
    send(payload) {
      calls.push(this.url);
      if (this.url === '/submit') { uploading = this; return; }
      assert.ok(JSON.parse(payload).requestKey); this.status = 200; this.responseText = '{"success":true,"submissionId":77,"replayed":true}'; this.onload();
    }
  } });
  const pending = b.api.upload('/submit', { body: body() }); uploading.onerror();
  assert.equal((await pending).data.submissionId, 77); assert.deepEqual(calls, ['/submit', '/api/public/report-form/attempt']);
});

// Model committed transactions rather than returning values directly from put/get.
function indexedDatabase(options = {}) {
  const records = new Map(), writes = []; let created = false;
  return { records, writes, open() {
    const request = {};
    queueMicrotask(() => {
      if (options.blocked) { request.onblocked(); return; }
      const db = { objectStoreNames: { contains: () => created }, createObjectStore() { created = true; }, close() {},
        transaction() {
          const changes = []; let aborted = false, pending = 0;
          const tx = { abort() { aborted = true; if (tx.onabort) tx.onabort(); }, objectStore() {
            function operation(mode, key, value) {
              const req = {}; const cloned = value === undefined ? undefined : structuredClone(value); pending++;
              queueMicrotask(() => {
                if (aborted) return;
                if (options.quota && mode === 'put') { tx.onerror(); return; }
                if (mode === 'get') req.result = structuredClone(records.get(key));
                else changes.push(() => { if (mode === 'clear') records.clear(); else if (mode === 'delete') records.delete(key); else { records.set(key, cloned); writes.push(key); } });
                if (req.onsuccess) req.onsuccess();
                pending--; if (pending) return;
                const commit = () => { if (aborted) return; changes.forEach(change => change()); tx.oncomplete(); };
                if (options.hold && mode === 'put') options.hold.push(commit); else queueMicrotask(commit);
              }); return req;
            }
            return { get: key => operation('get', key), put: (value, key) => operation('put', key, value), delete: key => operation('delete', key), clear: () => operation('clear') };
          } }; return tx;
        }
      };
      request.result = db; if (!created) request.onupgradeneeded(); request.onsuccess();
    }); return request;
  } };
}
function snapshot() {
  const file = name => new File(['original bytes: ' + name], name, { type: 'image/jpeg', lastModified: 123 });
  return { savedAt: Date.now(), fields: { city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', surveyAnswers: { competition: 'equal' } },
    photos: [file('main1.jpg'), file('main2.jpg')], surveyPhotos: { entrance: file('entry.jpg'), station: file('station.jpg'), competitor: file('competitor.jpg') } };
}

test('IndexedDB restores fields, every photo slot and the attempt key after reload with localStorage denied', async () => {
  const db = indexedDatabase(); const denied = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); }, removeItem() { throw Error('denied'); } };
  const first = browser({ indexedDB: db, localStorage: denied }); const form = body(); await first.api.checkAttempt(form);
  const saved = snapshot(); assert.equal((await first.api.saveDraft(saved)).ok, true);
  const second = browser({ indexedDB: db, localStorage: denied, apiClient: { json: async () => ({ completed: false }) } });
  const restored = await second.api.loadDraft(); assert.equal(JSON.stringify(restored.fields), JSON.stringify(saved.fields));
  for (let i = 0; i < saved.photos.length; i++) { assert.equal(restored.photos[i].name, saved.photos[i].name); assert.equal(await restored.photos[i].text(), await saved.photos[i].text()); }
  for (const key of ['entrance', 'station', 'competitor']) { assert.equal(restored.surveyPhotos[key].name, saved.surveyPhotos[key].name); assert.equal(await restored.surveyPhotos[key].text(), await saved.surveyPhotos[key].text()); }
  const retry = body(); await second.api.checkAttempt(retry); assert.equal(retry.get('requestKey'), form.get('requestKey'));
});

test('clearing waits behind an in-flight write and deletes photos and keys atomically', async () => {
  const held = [], db = indexedDatabase({ hold: held }), c = clock(); const b = browser({ indexedDB: db }, c);
  const saving = b.api.saveDraft(snapshot()); await c.flush(); assert.equal(held.length, 1); assert.equal(db.records.size, 0);
  const clearing = b.api.deleteDraft(); held.shift()(); await saving; await clearing;
  assert.equal(db.records.size, 0); assert.equal(await b.api.loadDraft(), null);
});

test('quota, blocked or missing IndexedDB fail honestly without hanging the form; stale drafts expire', async () => {
  assert.equal((await browser().api.saveDraft(snapshot())).ok, false);
  for (const options of [{ quota: true }, { blocked: true }]) {
    const b = browser({ indexedDB: indexedDatabase(options) }); assert.equal((await b.api.saveDraft(snapshot())).ok, false);
  }
  const c = clock(), neverOpens = { open: () => ({}) }, b = browser({ indexedDB: neverOpens }, c);
  const pending = b.api.saveDraft(snapshot()); await c.advance(3000); assert.equal((await pending).ok, false);
  const db = indexedDatabase(), other = browser({ indexedDB: db }), old = snapshot(); old.savedAt -= 8 * 86400000;
  await other.api.saveDraft(old); assert.equal(await other.api.loadDraft(), null); assert.equal(db.records.size, 0);
});

test('older browser restores Blob filenames when File constructor is unavailable', async () => {
  const db = indexedDatabase(), b = browser({ indexedDB: db }); await b.api.saveDraft(snapshot());
  const old = browser({ indexedDB: db, File: undefined }); const restored = await old.api.loadDraft();
  assert.equal(restored.photos[0].name, 'main1.jpg'); assert.equal(await restored.photos[0].text(), 'original bytes: main1.jpg');
});

test('asynchronous restoration never overwrites user edits made while the draft is loading', async () => {
  const main = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8'); let resolve, applied = 0, rendered = 0;
  const context = { REPORT_FORM_DRAFT_KEY: 'report-form:draft:v2', draftRestored: false, draftRevision: 0, reportSubmitting: false, localStorage: { getItem: () => '{"city":"Москва"}' },
    ReportFormApi: { loadDraft: () => new Promise(done => { resolve = done; }) }, console };
  vm.createContext(context);
  vm.runInContext(main.slice(main.indexOf('async function restoreDraftOnce()'), main.indexOf('function normalizeMachineNumberValue(')), context);
  context.applyDraftFields = () => { applied++; }; context.renderSelectedPhotos = () => { rendered++; };
  const pending = context.restoreDraftOnce(); context.draftRevision++;
  resolve(snapshot()); await pending; assert.equal(applied, 1); assert.equal(rendered, 0);
});

test('editing fields does not rewrite unchanged blobs; replacement and cross-tab writes keep photos matched', async () => {
  const db = indexedDatabase(), first = browser({ indexedDB: db }), draft = snapshot();
  await first.api.saveDraft(draft); draft.fields.machineNumber = '78'; await first.api.saveDraft(draft);
  assert.equal(db.writes.filter(key => key === 'photos').length, 1);
  const second = browser({ indexedDB: db }), different = snapshot(); different.fields.machineNumber = '88';
  await second.api.saveDraft(different); await first.api.saveDraft(draft);
  const restored = await first.api.loadDraft(); assert.equal(restored.fields.machineNumber, '78');
  assert.equal(db.writes.filter(key => key === 'photos').length, 3, 'own photos are restored after another tab replaced them');
  draft.photos[0] = new File(['replacement'], 'new.jpg', { type: 'image/jpeg' }); await first.api.saveDraft(draft);
  assert.equal((await first.api.loadDraft()).photos[0].name, 'new.jpg');
});

test('form restoration fills main photos and each survey slot and respects a newer local form', async () => {
  const main = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  for (const newer of [false, true]) {
    const saved = snapshot(), applied = [], rendered = [];
    const local = { ...saved.fields, comment: 'new text', _savedAt: saved.savedAt + 1 };
    const context = { REPORT_FORM_DRAFT_KEY: 'report-form:draft:v2', draftRestored: false, draftRevision: 0, reportSubmitting: false, draftPhotosSaved: false,
      selectedReportPhotos: [], selectedSurveyPhotos: {}, surveyPhotoSlots: ['entrance', 'station', 'competitor'].map(key => ({ key })),
      localStorage: { getItem: () => newer ? JSON.stringify(local) : null }, ReportFormApi: { loadDraft: async () => saved },
      applyDraftFields: draft => { if (draft) applied.push(draft); }, validatePhotos: files => ({ files, valid: true }),
      renderSurveyPhoto: slot => rendered.push(slot.key), renderSelectedPhotos() {}, updateSurveyPhotoRequirements() {}, updateProgress() {}, draftStorageStatus() {}, showDraftNotice() {} };
    vm.createContext(context); vm.runInContext(main.slice(main.indexOf('async function restoreDraftOnce()'), main.indexOf('function normalizeMachineNumberValue(')), context);
    await context.restoreDraftOnce();
    assert.equal(context.selectedReportPhotos.length, 2); assert.equal(context.selectedSurveyPhotos.competitor.name, 'competitor.jpg');
    assert.equal(context.draftPhotosSaved, true); assert.equal(applied.length, 1);
    assert.equal(applied[0].comment, newer ? 'new text' : undefined); assert.equal(rendered.length, 3);
  }
});

test('corrupted persisted attempt keys are replaced rather than blocking every retry with validation errors', async () => {
  for (const invalid of [undefined, '', 'not-a-uuid', 123, {}]) {
    const storage = memoryStorage(), first = browser({ localStorage: storage });
    const original = body(); first.api.ensureAttempt(original);
    const saved = JSON.parse(storage.getItem('report-form:attempt')); saved.key = invalid;
    storage.setItem('report-form:attempt', JSON.stringify(saved));
    let checks = 0; const next = browser({ localStorage: storage, apiClient: { json: async () => { checks++; return {}; } } });
    const retry = body(); await next.api.checkAttempt(retry);
    assert.match(retry.get('requestKey'), /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/); assert.equal(checks, 0);
  }
});

test('permanent storage errors keep actionable server details without polling an unaccepted report', async () => {
  let checks = 0; const b = browser({ apiClient: { json: async () => { checks++; return {}; } } });
  const pending = b.api.upload('/submit', { body: body() }), xhr = b.uploads[0];
  xhr.status = 507; xhr.responseText = JSON.stringify({ error: 'Нет места', code: 'UPLOAD_STORAGE_FULL', retryable: false, requestId: 'reference' }); xhr.onload();
  const result = await pending; assert.equal(result.data.code, 'UPLOAD_STORAGE_FULL'); assert.equal(result.data.requestId, 'reference'); assert.equal(checks, 0);
});


test('small restored photos prepare independent readable bytes once while retaining their ID, filename and quality', async () => {
  const db = indexedDatabase(), first = browser({ indexedDB: db }); const saved = snapshot();
  await first.api.saveDraft(saved);
  const second = browser({ indexedDB: db }); const restored = await second.api.loadDraft();
  const files = [restored.photos[0], restored.surveyPhotos.entrance];
  const prepared = await second.api.preparePhotos(files);
  for (let i = 0; i < files.length; i++) {
    assert.notEqual(prepared[i], files[i], 'multipart receives a memory-backed file rather than an IndexedDB file handle');
    assert.equal(prepared[i].name, files[i].name); assert.equal(prepared[i].type, files[i].type);
    assert.equal(await prepared[i].text(), await files[i].text()); assert.equal(prepared[i].size, files[i].size);
    assert.equal(second.api.photoId(prepared[i]), second.api.photoId(files[i]));
  }
  const retry = await second.api.preparePhotos(files); assert.equal(retry[0], prepared[0], 'retry reuses the readable copy');
});
