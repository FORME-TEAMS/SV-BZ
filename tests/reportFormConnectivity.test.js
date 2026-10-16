const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const main = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
function queueContext() {
  let sent = 0, signature = { machine: '77' }; const timers = [], pending = [];
  const context = { pendingReport: null, pendingTimer: null, reportSubmitting: false, resumingQueuedReport: false,
    navigator: { onLine: true }, document: { hidden: false }, draftPayload: () => signature,
    ReportFormApi: { setPending: async value => { pending.push(value); } },
    setTimeout: (fn, delay) => { const timer = { fn, delay }; timers.push(timer); return timer; }, clearTimeout: timer => { if (timer) timer.cancelled = true; } };
  vm.createContext(context); vm.runInContext(main.slice(main.indexOf('function cancelQueuedReport()'), main.indexOf('async function submitReportForm(')), context);
  context.submitReportForm = async () => { sent++; await context.queueReport(JSON.stringify(signature), context.pendingReport.tries + 1); };
  return { context, timers, pending, sent: () => sent, change: () => { signature = { machine: '88' }; } };
}
test('queue persists retries with bounded delays and stops after three automatic attempts', async () => {
  const b = queueContext(); await b.context.queueReport(JSON.stringify({ machine: '77' }));
  assert.equal(b.timers.at(-1).delay, 10000); await b.context.resumeQueuedReport(); assert.equal(b.timers.at(-1).delay, 30000);
  await b.context.resumeQueuedReport(); assert.equal(b.timers.at(-1).delay, 90000);
  await b.context.resumeQueuedReport(); assert.equal(b.context.pendingReport.tries, 3); assert.equal(b.sent(), 3);
  const count = b.timers.length; b.context.scheduleQueuedReport(); assert.equal(b.timers.length, count);
});
test('hidden/offline tabs wait, and changing the form cancels pending automatic sends', async () => {
  const b = queueContext(); await b.context.queueReport(JSON.stringify({ machine: '77' }));
  b.context.navigator.onLine = false; await b.context.resumeQueuedReport(); assert.equal(b.sent(), 0);
  b.context.navigator.onLine = true; b.context.document.hidden = true; await b.context.resumeQueuedReport(); assert.equal(b.sent(), 0);
  b.context.document.hidden = false; b.change(); await b.context.resumeQueuedReport();
  assert.equal(b.sent(), 0); assert.equal(b.context.pendingReport, null); assert.equal(b.pending.at(-1), null);
});

test('saved lists are shown before a network response, and a fresh response preserves entered fields', async () => {
  let resolve, displayed = [], applied = [], entered = { city: 'Москва', machineNumber: '77', comment: 'already typed' };
  const cached = { cityOptions: ['Москва'] }, fresh = { cityOptions: ['Москва', 'Сочи'] };
  const context = { CONFIG_ENDPOINTS: ['/config'], localStorage: { getItem: () => JSON.stringify({ value: cached, savedAt: Date.now() }), setItem() {} },
    ReportFormApi: { requestJsonWithFallback: () => new Promise(done => { resolve = done; }), cacheConfig: async () => {} },
    setListsLoading() {}, setListsReady: data => displayed.push(data), setMessage() {}, setListsFallback() { throw Error('unexpected fallback'); },
    draftPayload: () => entered, applyDraftFields: value => applied.push(value) };
  vm.createContext(context); vm.runInContext(main.slice(main.indexOf('async function savedFormConfig()'), main.indexOf('function fileExtension(')), context);
  const pending = context.init(); for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(displayed.length, 1); assert.deepEqual(Array.from(displayed[0].cityOptions), ['Москва']);
  resolve({ ok: true, data: fresh }); await pending; assert.equal(displayed.length, 2); assert.equal(applied[0].comment, 'already typed');
});
test('known offline state opens cached lists without trying network requests', async () => {
  let requests = 0, displayed = 0;
  const context = { navigator: { onLine: false }, localStorage: { getItem() { throw Error('denied'); } },
    ReportFormApi: { cachedConfig: async () => ({ cityOptions: ['Москва'] }), requestJsonWithFallback: async () => { requests++; } },
    setListsLoading() {}, setListsReady() { displayed++; }, setMessage() {} };
  vm.createContext(context); vm.runInContext(main.slice(main.indexOf('async function savedFormConfig()'), main.indexOf('function fileExtension(')), context);
  await context.init(); assert.equal(displayed, 1); assert.equal(requests, 0);
});

test('slow mode reduces dimensions and encoding quality without cropping, and IDs survive FormData wrappers', async () => {
  const sizes = [], qualities = []; const window = { File, FormData, localStorage: { getItem: () => null, setItem() {} },
    URL: { createObjectURL: () => 'blob:photo', revokeObjectURL() {} }, Image: class { constructor() { this.naturalWidth = 4000; this.naturalHeight = 3000; } set src(value) { if (value) queueMicrotask(() => this.onload()); } },
    document: { createElement() { const canvas = { getContext: () => ({ drawImage(_image, _x, _y, width, height) { sizes.push([width, height]); } }), toBlob(callback, type, quality) { qualities.push(quality); callback(new Blob(['small'], { type })); } }; return canvas; } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/report-form-api.js'), 'utf8'), { window, setTimeout, clearTimeout });
  const api = window.ReportFormApi, source = new File([Buffer.alloc(600000)], 'camera.jpg', { type: 'image/jpeg' });
  const originalId = api.photoId(source); api.setSlowMode(true); const [photo] = await api.preparePhotos([source]);
  assert.deepEqual(sizes, [[1920, 1440]]); assert.deepEqual(qualities, [0.82]); assert.equal(api.photoId(photo), originalId);
  const form = new FormData(); api.appendPhoto(form, 'photos', photo); assert.equal(api.photoId(form.get('photos')), originalId);
});

function worker(fetcher) {
  const rows = new Map(), handlers = {};
  const absolute = key => typeof key === 'string' ? new URL(key, 'https://example.test').href : key.url;
  const cache = { match: async key => rows.get(absolute(key))?.clone(), put: async (key, value) => { rows.set(absolute(key), value.clone()); }, keys: async () => [...rows.keys()].map(url => ({ url })), delete: async key => rows.delete(absolute(key)) };
  const context = { URL, Set, Promise, setTimeout, clearTimeout, fetch: fetcher, caches: { open: async () => cache, match: cache.match },
    self: { location: { origin: 'https://example.test' }, addEventListener: (name, fn) => { handlers[name] = fn; }, skipWaiting: async () => {}, clients: { claim: async () => {} } } };
  vm.createContext(context); vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/report-form-sw.js'), 'utf8'), context);
  return { context, rows, cache, handlers };
}
test('offline navigation uses a complete cached shell and the worker ignores APIs and private pages', async () => {
  const b = worker(async () => { throw Error('offline'); }); await b.cache.put('/report-form', new Response('<html>cached</html>', { headers: { 'Content-Type': 'text/html' } }));
  let response; const background = [];
  b.handlers.fetch({ request: { method: 'GET', mode: 'navigate', url: 'https://example.test/report-form' }, respondWith: value => { response = value; }, waitUntil: value => background.push(value) });
  assert.equal(await (await response).text(), '<html>cached</html>'); await Promise.all(background);
  for (const url of ['/api/public/report-form/config', '/api/report-form/submissions', '/schedule']) b.handlers.fetch({ request: { method: 'GET', mode: 'navigate', url: 'https://example.test' + url }, respondWith() { throw Error('private/API intercepted'); } });
});
test('a failed asset fetch never replaces the last complete offline form', async () => {
  const b = worker(async () => new Response('unavailable', { status: 503 }));
  await b.cache.put('/report-form', new Response('old form'));
  await assert.rejects(b.context.saveShell(new Response('<html><form id="rf"></form><script src="/report-form.js?v=new"></script><script src="/report-form-api.js?v=new"></script></html>', { headers: { 'Content-Type': 'text/html' } })));
  assert.equal(await (await b.cache.match('/report-form')).text(), 'old form');
});

test('HTTP 200 maintenance HTML is not cached as executable form JavaScript', async () => {
  const b = worker(async () => new Response('<html>maintenance</html>', { headers: { 'Content-Type': 'text/html' } }));
  await b.cache.put('/report-form', new Response('old form'));
  await assert.rejects(b.context.saveShell(new Response('<form id="rf"></form><script src="/report-form.js?v=x"></script><script src="/report-form-api.js?v=x"></script>', { headers: { 'Content-Type': 'text/html' } })));
  assert.equal(await (await b.cache.match('/report-form')).text(), 'old form');
});


test('a proxy maintenance response with status 200 cannot replace or hide an available cached form', async () => {
  const b = worker(async () => new Response('<html>maintenance</html>', { headers: { 'Content-Type': 'text/html' } }));
  await b.cache.put('/report-form', new Response('working cached form'));
  let response; const background = [];
  b.handlers.fetch({ request: { method: 'GET', mode: 'navigate', url: 'https://example.test/report-form' }, respondWith: value => { response = value; }, waitUntil: value => background.push(value) });
  assert.equal(await (await response).text(), 'working cached form'); await Promise.all(background);
  assert.equal(await (await b.cache.match('/report-form')).text(), 'working cached form');
});

function lookupBrowser() {
  let number = '77'; const requests = [], messages = [];
  const context = { URLSearchParams, currentMachineLookupItem: null, citySelect: { value: 'Москва' },
    currentMachineNumberValue: () => number, MACHINE_LOOKUP_ENDPOINT: '/machines',
    ReportFormApi: { requestJson: url => new Promise(resolve => requests.push({ url, resolve })) },
    setMachineLookup: text => messages.push(text), hideCategoryHint() {}, renderCategoryHint() {} };
  vm.createContext(context); vm.runInContext(main.slice(main.indexOf('const machineLookupRequests ='), main.indexOf('function debounce(')), context);
  return { context, requests, messages, number: value => { number = value; } };
}
test('late machine responses cannot replace the current number or city, even before debounce fires', async () => {
  const b = lookupBrowser(), first = b.context.lookupMachine();
  b.number('88'); b.requests[0].resolve({ ok: true, data: { items: [{ displayNumber: '77' }] } }); await first;
  assert.equal(b.messages.length, 0); assert.equal(b.context.currentMachineLookupItem, null);
  const second = b.context.lookupMachine(); b.context.citySelect.value = 'Сочи';
  b.requests[1].resolve({ ok: false }); await second; assert.equal(b.messages.length, 0);
});
test('machine lookup shares in-flight and recent successful queries, but retries failures', async () => {
  const b = lookupBrowser(), first = b.context.lookupMachine(), second = b.context.lookupMachine();
  assert.equal(b.requests.length, 1); b.requests[0].resolve({ ok: true, data: { items: [{ displayNumber: '77' }] } });
  await Promise.all([first, second]); await b.context.lookupMachine(); assert.equal(b.requests.length, 1); assert.equal(b.context.currentMachineLookupItem.displayNumber, '77');
  b.number('88'); const failed = b.context.lookupMachine(); b.requests[1].resolve({ ok: false }); await failed;
  const retry = b.context.lookupMachine(); assert.equal(b.requests.length, 3); b.requests[2].resolve({ ok: true, data: { items: [] } }); await retry;
});

test('refresh after sending a previous report preserves the next report already being filled', async () => {
  let current = { city: 'Сочи', fio: 'Иван', category: 'NRP', machineNumber: '88' }, applied = [], loading = 0;
  const context = { draftRestored: true, navigator: { onLine: false },
    localStorage: { getItem: () => JSON.stringify({ value: { cityOptions: ['Москва', 'Сочи'] }, savedAt: Date.now() }) },
    draftPayload: () => ({ ...current }), setListsLoading() { loading++; current.city = ''; },
    setListsReady() { current.city = 'Москва'; current.fio = ''; }, applyDraftFields(value) { current = value; applied.push(value); }, setMessage() {}, ReportFormApi: {} };
  vm.createContext(context); vm.runInContext(main.slice(main.indexOf('async function savedFormConfig()'), main.indexOf('function fileExtension(')), context);
  await context.init(); assert.equal(loading, 0); assert.equal(current.city, 'Сочи'); assert.equal(current.fio, 'Иван'); assert.equal(applied.length, 1);
});

test('typing while the settings cache opens wins over the fields captured at refresh start', async () => {
  let current = { city: 'Москва', machineNumber: '77' }, release;
  const context = { draftRestored: true, navigator: { onLine: false }, localStorage: { getItem() { throw Error('denied'); } },
    ReportFormApi: { cachedConfig: () => new Promise(resolve => { release = resolve; }) }, draftPayload: () => ({ ...current }),
    setListsLoading() { throw Error('refresh should keep existing lists'); }, setListsReady() { current.city = 'Москва'; },
    applyDraftFields: value => { current = value; }, setMessage() {} };
  vm.createContext(context); vm.runInContext(main.slice(main.indexOf('async function savedFormConfig()'), main.indexOf('function fileExtension(')), context);
  const pending = context.init(); current = { city: 'Сочи', machineNumber: '88' }; release({ cityOptions: ['Москва', 'Сочи'] });
  await pending; assert.equal(current.city, 'Сочи'); assert.equal(current.machineNumber, '88');
});
