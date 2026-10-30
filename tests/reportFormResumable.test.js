process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fss = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const vm = require('node:vm');
const express = require('express');
const sharp = require('sharp');
const { createUploadStore, TTL_MS, CHUNK_BYTES } = require('../services/reportResumableUploads');
const key = crypto.randomUUID();
async function temporary(t) { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'resumable-')); t.after(() => fs.rm(root, { recursive: true, force: true })); return root; }

test('durable offset survives a new store, retries are idempotent and mismatched chunks are rejected', async t => {
  const root = await temporary(t), store = createUploadStore({ root });
  const created = await store.create({ requestKey: key, name: 'photo.jpg', type: 'image/jpeg', size: 10 });
  assert.equal((await store.append(created.token, 0, Buffer.from('01234'))).offset, 5);
  const restarted = createUploadStore({ root }); assert.equal((await restarted.status(created.token)).offset, 5);
  assert.equal((await restarted.append(created.token, 0, Buffer.from('01234'))).offset, 5);
  await assert.rejects(restarted.append(created.token, 0, Buffer.from('xxxxx')), error => error.status === 409 && error.offset === 5);
  await assert.rejects(restarted.append(created.token, 8, Buffer.from('ab')), error => error.status === 409);
  assert.equal((await restarted.append(created.token, 5, Buffer.from('56789'))).offset, 10);
  assert.equal(await fs.readFile(path.join(root, created.token + '.part'), 'utf8'), '0123456789');
});

test('concurrent writers cannot corrupt a file, and finalize enforces ownership, fields and completion', async t => {
  const root = await temporary(t), store = createUploadStore({ root: path.join(root, 'stage') });
  const a = await store.create({ requestKey: key, name: '../../camera.jpg', type: 'image/jpeg', size: 4 });
  const results = await Promise.allSettled([store.append(a.token, 0, Buffer.from('1234')), store.append(a.token, 0, Buffer.from('1234'))]);
  assert.ok(results.some(r => r.status === 'fulfilled')); assert.equal((await store.status(a.token)).offset, 4);
  await assert.rejects(store.materialize(crypto.randomUUID(), [{ token: a.token, fieldname: 'photos' }], path.join(root, 'out')), e => e.status === 403);
  await assert.rejects(store.materialize(key, [{ token: a.token, fieldname: '../../x' }], path.join(root, 'out')), e => e.status === 400);
  await assert.rejects(store.materialize(key, [{ token: a.token, fieldname: 'photos' }, { token: a.token, fieldname: 'surveyEntrancePhoto' }], path.join(root, 'out')), e => e.status === 400);
  const b = await store.create({ requestKey: key, name: 'b.jpg', size: 2 });
  await assert.rejects(store.materialize(key, [{ token: a.token, fieldname: 'photos' }, { token: b.token, fieldname: 'photos' }], path.join(root, 'out')), e => e.status === 409);
  assert.deepEqual(await fs.readdir(path.join(root, 'out')), []);
  const [file] = await store.materialize(key, [{ token: a.token, fieldname: 'photos' }], path.join(root, 'out'));
  assert.equal(file.originalname, 'camera.jpg'); assert.equal(await fs.readFile(file.path, 'utf8'), '1234');
});

test('expired sessions are cleaned and quotas, lengths and invalid tokens fail without allocations', async t => {
  const root = await temporary(t); let now = Date.now();
  const store = createUploadStore({ root, maxReservedBytes: 8, now: () => now });
  const a = await store.create({ requestKey: key, name: 'a.jpg', size: 8 });
  await assert.rejects(store.create({ requestKey: key, name: 'b.jpg', size: 1 }), e => e.status === 503);
  await assert.rejects(store.create({ requestKey: key, name: 'x.html', size: 1 }), e => e.status === 400);
  await assert.rejects(store.status('../../etc/passwd'), e => e.status === 400);
  await assert.rejects(store.append(a.token, 0, Buffer.alloc(CHUNK_BYTES + 1)), e => e.status === 400);
  now += TTL_MS + 1; await assert.rejects(store.status(a.token), e => e.status === 410);
  await store.clean(); assert.deepEqual(await fs.readdir(root), []);
});

test('real API accepts chunked survey photos, completes one report and acknowledges an identical finalize twice', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'resumable-api-')), previous = process.cwd(); process.chdir(root);
  let configReads = 0; const originalRead = fss.readFileSync; fss.readFileSync = function (file, ...args) { if (String(file) === path.join(root, 'data/report_form_config.json')) configReads++; return originalRead.call(this, file, ...args); };
  const routePath = require.resolve('../routes/reportForm'), oldRoute = require.cache[routePath]; delete require.cache[routePath];
  await fs.mkdir('data'); await fs.writeFile('data/report_form_config.json', JSON.stringify({ fioOptionsByCity: { 'Москва': ['Иван'] }, categoryOptions: ['NRP'] }));
  const app = express(); app.use(express.json()); app.use('/api', require('../routes/reportForm')); const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { fss.readFileSync = originalRead; await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); process.chdir(previous); if (oldRoute) require.cache[routePath] = oldRoute; else delete require.cache[routePath]; await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = async (url, body, raw = false) => { const res = await fetch(base + '/api/public/report-form/' + url, { method: 'POST', headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', Cookie: 'report_form_client=' + 'b'.repeat(32) }, body: raw ? body : JSON.stringify(body) }); return { status: res.status, data: await res.json() }; };
  const bytes = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#fff' } }).png().toBuffer();
  const refs = [], requestKey = crypto.randomUUID();
  for (const fieldname of ['photos', 'surveyEntrancePhoto', 'surveyStationPhoto']) {
    const created = await request('uploads', { requestKey, name: 'photo.png', type: 'image/png', size: bytes.length }); assert.equal(created.status, 200);
    const cut = Math.floor(bytes.length / 2);
    assert.equal((await request('uploads/' + created.data.token + '/chunk?offset=0', bytes.subarray(0, cut), true)).status, 200);
    assert.equal((await request('uploads/' + created.data.token + '/chunk?offset=' + cut, bytes.subarray(cut), true)).status, 200);
    refs.push({ fieldname, token: created.data.token });
  }
  const { PLACEMENT_SURVEY } = require('../services/reportFormSurvey');
  const payload = { requestKey, city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да', surveyVersion: '1', surveyAnswers: JSON.stringify(Object.fromEntries(PLACEMENT_SURVEY.questions.map(q => [q.id, q.options[0].id]))), surveyCompetitorInStationPhoto: 'false', uploadedPhotos: refs };
  const first = await request('submit', payload); assert.equal(first.status, 200, JSON.stringify(first.data)); assert.equal(first.data.success, true); assert.equal(configReads, 1, 'finalization reads settings once');
  const again = await request('submit', payload); assert.equal(again.status, 200); assert.equal(again.data.submissionId, first.data.submissionId);
  const rows = JSON.parse(await fs.readFile('data/report_form_submissions.json', 'utf8')); assert.equal(rows.length, 1);
  assert.equal(rows[0].photos.length, 1); assert.ok(rows[0].formListsSnapshot.placementSurvey.photos.entrance);
  const invalid = await request('uploads/' + refs[0].token + '/chunk?offset=0', Buffer.alloc(CHUNK_BYTES + 1), true); assert.equal(invalid.status, 413);
  // Finalize intentionally acknowledges before its background discard finishes.
  // A new upload can legitimately pause while the quota lock is held.
  let cleanupPhoto;
  for (let attempt = 0; attempt < 20; attempt++) {
    cleanupPhoto = await request('uploads', { requestKey, name: 'cleanup.jpg', size: 1 });
    if (cleanupPhoto.status !== 409 || cleanupPhoto.data.code !== 'UPLOAD_PAUSED') break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(cleanupPhoto.status,200,JSON.stringify(cleanupPhoto.data));
  const cleanupRefs=[{token:cleanupPhoto.data.token}];
  assert.equal((await request('uploads/discard',{requestKey:crypto.randomUUID(),uploadedPhotos:cleanupRefs})).status,200);
  assert.equal((await fetch(base+'/api/public/report-form/uploads/'+cleanupPhoto.data.token)).status,200,'another request key cannot delete the session');
  assert.equal((await request('uploads/discard',{requestKey,uploadedPhotos:cleanupRefs})).status,200);
  assert.equal((await fetch(base+'/api/public/report-form/uploads/'+cleanupPhoto.data.token)).status,410);
  const originalProbe = fs.statfs;
  fs.statfs = async () => { throw Object.assign(new Error('private filesystem path'), { code: 'EACCES' }); };
  try {
    const brokenStorage = await request('uploads', { requestKey, name: 'photo.png', type: 'image/png', size: bytes.length });
    assert.equal(brokenStorage.status, 503); assert.equal(brokenStorage.data.code, 'UPLOAD_STORAGE_UNAVAILABLE'); assert.equal(brokenStorage.data.fallbackAllowed, true); assert.equal(brokenStorage.data.retryable, false); assert.ok(brokenStorage.data.requestId); assert.equal(JSON.stringify(brokenStorage.data).includes('private filesystem path'), false);
  } finally { fs.statfs = originalProbe; }

});

test('shared VPN addresses have independent device limits and a separate coarse IP budget', () => {
  const { clientKey, limit } = require('../services/reportFormClientLimit'); const check = limit('test-' + crypto.randomUUID(), { perClient: 2, perIp: 10 });
  let status = 200, allowed = 0;
  const response = { cookie() {}, set() { return this; }, status(value) { status = value; return this; }, json() {} };
  function run(id) { status = 200; const req = { ip: 'shared-vpn', headers: { cookie: 'report_form_client=' + id.repeat(32) } }; clientKey(req, response, () => {}); check(req, response, () => allowed++); return status; }
  assert.equal(run('a'), 200); assert.equal(run('a'), 200); assert.equal(run('a'), 429);
  assert.equal(run('b'), 200); assert.equal(run('b'), 200); assert.equal(allowed, 4);
});

function transferBrowser(api, XHR) {
  const window = { ReportFormApi: api, XMLHttpRequest: XHR, navigator: { onLine: true } };
  vm.runInNewContext(fss.readFileSync(path.join(__dirname, '../public/report-form-transfer.js'), 'utf8'), { window, setTimeout: (fn, ms) => ms < 4000 ? setTimeout(fn, 0) : setTimeout(fn, ms), clearTimeout }); return window.ReportFormApi;
}
test('client recovers a lost chunk acknowledgement using server offset and submits only small final JSON', async () => {
  let offset = 0, lost = false, creates = 0, finals = 0; const chunks = [];
  const file = new File([Buffer.alloc(600000, 7)], 'photo.jpg', { type: 'image/jpeg' }), form = new FormData(); form.append('requestKey', key); form.append('photos', file);
  const api = { photoId: () => 'stable', ensureAttempt() {}, deleteDraft() {}, loadTransfers: async () => ({ ok: true }), saveTransfers: async () => ({ ok: true }),
    requestJson: async (url, options) => url.endsWith('/uploads') ? (++creates, { ok: true, data: { token: 'a'.repeat(48) } }) : { ok: true, data: { offset, size: file.size } },
    upload: async (_url, options) => { finals++; assert.equal(options.contentType, 'application/json'); const value = JSON.parse(options.requestBody); assert.equal(value.uploadedPhotos[0].fieldname, 'photos'); assert.equal(options.body, form); return { ok: true, data: { success: true, submissionId: 5 } }; }
  };
  transferBrowser(api, class {
    constructor() { this.upload = {}; } open(_method, url) { this.url = url; } setRequestHeader() {} abort() { this.onabort(); }
    send(blob) { const start = Number(new URL(this.url, 'http://localhost').searchParams.get('offset')); chunks.push([start, blob.size]); offset += blob.size;
      if (!lost) { lost = true; this.onerror(); } else { this.status = 200; this.responseText = JSON.stringify({ offset }); this.onload(); } }
  });
  const result = await api.uploadResumable('/submit', { body: form });
  assert.equal(result.data.submissionId, 5); assert.equal(creates, 1); assert.equal(finals, 1);
  assert.deepEqual(chunks.map(x => x[0]), [0, 262144, 524288]); assert.ok(chunks.every(x => x[1] <= CHUNK_BYTES));
});

test('reloaded client reuses persisted bytes and session even if a new compression differs', async () => {
  const original = new Blob(['original bytes'], { type: 'image/jpeg' }); let sent;
  const form = new FormData(); form.append('requestKey', key); form.append('photos', new File(['different'], 'photo.jpg'));
  const api = { photoId: () => 'stable', ensureAttempt() {}, deleteDraft() {}, loadTransfers: async () => ({ ok: true, value: { requestKey: key, files: { 'photos:0:stable': { token: 'a'.repeat(48), blob: original, name: 'photo.jpg' } } } }), saveTransfers: async () => ({}),
    requestJson: async () => ({ ok: true, data: { offset: 8, size: original.size } }), upload: async () => ({ ok: true, data: { success: true } }) };
  transferBrowser(api, class { constructor() { this.upload = {}; } open() {} setRequestHeader() {} send(blob) { sent = blob; this.status = 200; this.responseText = JSON.stringify({ offset: original.size }); this.onload(); } });
  assert.equal((await api.uploadResumable('/submit', { body: form })).ok, true); assert.equal(await sent.text(), ' bytes');
});


test('staging and photo processing reject unsupported image formats disguised as JPEG', async t => {
  const root = await temporary(t), store = createUploadStore({ root: path.join(root, 'stage') });
  await assert.rejects(store.create({ requestKey: key, name: 'x.jpg', type: 'image/svg+xml', size: 10 }), error => error.status === 400);
  const file = path.join(root, 'fake.jpg'); await fs.writeFile(file, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  await assert.rejects(require('../services/reportPhotoService').compressReportPhoto({ path: file, size: 100 }), error => error.status === 400);
});

test('expired stages release quota and disk files before the next photo is accepted', async t => {
  const root = await temporary(t); let now = Date.now(); const store = createUploadStore({ root, maxReservedBytes: 8, now: () => now });
  const old = await store.create({ requestKey: key, name: 'old.jpg', size: 8 }); await store.append(old.token, 0, Buffer.from('oldphoto'));
  now += TTL_MS + 1; const next = await store.create({ requestKey: key, name: 'new.jpg', size: 8 });
  assert.ok(next.token); assert.equal((await fs.readdir(root)).some(name => name.startsWith(old.token)), false);
});

test('malformed saved transfers are discarded and the original selected photo remains sendable', async () => {
  for (const saved of [{ requestKey: key }, { requestKey: key, files: [] }, { requestKey: key, files: { 'photos:0:stable': { token: 'bad', blob: {} } } }]) {
    const form = new FormData(); form.append('requestKey', key); form.append('photos', new File(['photo'], 'photo.jpg'));
    let creates = 0; const api = { photoId: () => 'stable', ensureAttempt() {}, deleteDraft() {}, loadTransfers: async () => ({ ok: true, value: saved }), saveTransfers: async () => ({}),
      requestJson: async url => url.endsWith('/uploads') ? (++creates, { ok: true, data: { token: 'a'.repeat(48) } }) : { ok: true, data: { offset: 5, size: 5 } },
      upload: async () => ({ ok: true, data: { success: true } }) };
    transferBrowser(api, class {}); assert.equal((await api.uploadResumable('/submit', { body: form })).ok, true); assert.equal(creates, 1);
  }
});

test('expiration during a chunk or lost-ack status check restarts only that photo with bounded retries', async () => {
  for (const expireAt of ['chunk', 'status', 'always']) {
    const form = new FormData(); form.append('requestKey', key); form.append('photos', new File(['photo'], 'photo.jpg'));
    let creates = 0, chunks = 0, checks = 0, finalized = 0;
    const api = { photoId: () => 'stable', ensureAttempt() {}, deleteDraft() {}, loadTransfers: async () => ({ ok: false }), saveTransfers: async () => ({}),
      requestJson: async url => {
        if (url.endsWith('/uploads')) { creates++; return { ok: true, data: { token: String(creates).repeat(48) } }; }
        checks++;
        if (expireAt === 'status' && checks === 2) return { ok: false, status: 410 };
        return { ok: true, data: { offset: 0, size: 5 } };
      }, upload: async () => { finalized++; return { ok: true, data: { success: true } }; } };
    transferBrowser(api, class {
      constructor() { this.upload = {}; } open() {} setRequestHeader() {}
      send() { chunks++; if (chunks === 1 && expireAt === 'status') return this.onerror();
        this.status = (chunks === 1 || expireAt === 'always') ? 410 : 200; this.responseText = JSON.stringify({ offset: 5 }); this.onload(); }
    });
    const result = await api.uploadResumable('/submit', { body: form });
    assert.equal(result.ok, expireAt !== 'always'); assert.equal(creates, expireAt === 'always' ? 3 : 2); assert.equal(finalized, expireAt === 'always' ? 0 : 1);
  }
});

test('malformed successful upload responses pause safely and retain the report for retry', async () => {
  for (const stage of ['create', 'status', 'chunk']) {
    const form = new FormData(); form.append('requestKey', key); form.append('photos', new File(['photo'], 'photo.jpg'));
    const api = { photoId: () => 'stable', ensureAttempt() {}, deleteDraft() {}, loadTransfers: async () => ({ ok: false }), saveTransfers: async () => ({}),
      requestJson: async url => url.endsWith('/uploads') ? { ok: true, data: stage === 'create' ? null : { token: 'a'.repeat(48) } } : { ok: true, data: stage === 'status' ? null : { offset: 0, size: 5 } },
      upload() { throw Error('invalid replies must never finalize a report'); } };
    transferBrowser(api, class { constructor() { this.upload = {}; } open() {} setRequestHeader() {} send() { this.status = 200; this.responseText = 'null'; this.onload(); } });
    const result = await api.uploadResumable('/submit', { body: form }); assert.equal(result.ok, false); assert.equal(result.status, 0); assert.equal(result.data.code, 'UPLOAD_PAUSED');
  }
});

test('a missing staged part or corrupted metadata expires the session instead of returning an endless server error', async t => {
  const root = await temporary(t), store = createUploadStore({ root });
  for (const damage of ['missing-part', 'broken-json', 'invalid-metadata']) {
    const created = await store.create({ requestKey: key, name: 'photo.jpg', size: 5 });
    if (damage === 'missing-part') await fs.rm(path.join(root, created.token + '.part'));
    else await fs.writeFile(path.join(root, created.token + '.json'), damage === 'broken-json' ? '{broken' : '{"expiresAt":99999999999999}');
    await assert.rejects(store.status(created.token), error => error.status === 410);
    assert.equal((await fs.readdir(root)).some(name => name.startsWith(created.token)), false);
    const next = await store.create({ requestKey: key, name: 'photo.jpg', size: 5 }); assert.equal((await store.append(next.token, 0, Buffer.from('photo'))).offset, 5);
  }
});

test('staging does not require statfs on older Node versions or filesystems without the disk-space probe', async t => {
  const root = await temporary(t), original = fs.statfs;
  try {
    for (const probe of [undefined, async () => { throw Object.assign(Error('not supported'), { code: 'ENOSYS' }); }]) {
      fs.statfs = probe; const store = createUploadStore({ root }); const created = await store.create({ requestKey: key, name: 'photo.jpg', size: 5 });
      assert.equal((await store.append(created.token, 0, Buffer.from('photo'))).offset, 5); assert.equal((await store.status(created.token)).offset, 5);
    }
  } finally { fs.statfs = original; }
});

test('storage errors carry actionable codes without exposing server paths and stop permanent automatic retries', () => {
  const { reportUploadError } = require('../services/reportUploadError');
  for (const code of ['EACCES', 'EROFS', 'ENOSPC', 'EDQUOT', 'ENOSYS']) {
    const response = reportUploadError(Object.assign(Error('/private/server/photo-secret.jpg'), { code }), { requestId: 'test-reference' }, 'stage');
    assert.equal(response.data.retryable, false); assert.equal(response.data.fallbackAllowed, true); assert.equal(response.data.requestId, 'test-reference');
    assert.equal(JSON.stringify(response.data).includes('/private'), false); assert.ok([503, 507].includes(response.status));
  }
  const disk = reportUploadError(Object.assign(Error('permission'), { code: 'EACCES' }), {}, 'multipart'); assert.equal(disk.data.fallbackAllowed, false);
});

test('old generic staging failures switch to a complete multipart report with the same request key, once', async () => {
  for (const failedPhase of ['create', 'status', 'chunk']) {
    const form = new FormData(); form.append('requestKey', key); for (const field of ['photos', 'surveyEntrancePhoto', 'surveyStationPhoto']) form.append(field, new File(['photo'], field + '.jpg'));
    let fallbacks = 0, uploads = 0, requests = 0, saved;
    const broken = { ok: false, status: 503, data: { error: 'Не удалось обработать фото. Повторите позже.' } };
    const api = { photoId: file => file.name, ensureAttempt() {}, deleteDraft() {}, loadTransfers: async () => ({ ok: false }), saveTransfers: async value => { saved = value; },
      requestJson: async url => { requests++; if (url.endsWith('/uploads')) return failedPhase === 'create' ? broken : { ok: true, data: { token: 'a'.repeat(48) } }; return failedPhase === 'status' ? broken : { ok: true, data: { offset: 0, size: 5 } }; },
      upload: async (_url, options) => { uploads++; assert.equal(options.body, form); assert.equal(options.body.get('requestKey'), key); assert.equal(options.body.getAll('photos').length, 1); assert.ok(options.body.get('surveyEntrancePhoto')); assert.ok(options.body.get('surveyStationPhoto')); assert.equal(options.requestBody, undefined); return { ok: true, data: { success: true, submissionId: 77 } }; } };
    transferBrowser(api, class { constructor() { this.upload = {}; } open() {} setRequestHeader() {} send() { this.status = 503; this.responseText = JSON.stringify(broken.data); this.onload(); } });
    const result = await api.uploadResumable('/submit', { body: form, onFallback: () => fallbacks++ });
    assert.equal(result.data.submissionId, 77); assert.equal(uploads, 1); assert.equal(fallbacks, 1); assert.equal(saved.multipart, true); assert.deepEqual(Object.keys(saved.files), []);
    const previousRequests = requests; await api.uploadResumable('/submit', { body: form }); assert.equal(requests, previousRequests, 'retry bypasses the broken staging directory');
  }
});

test('typed storage failures allow fallback, while ordinary network errors retain chunk progress', async () => {
  for (const unavailable of [true, false]) {
    const form = new FormData(); form.append('requestKey', key); form.append('photos', new File(['photo'], 'photo.jpg')); let uploads = 0;
    const api = { photoId: () => 'stable', ensureAttempt() {}, deleteDraft() {}, loadTransfers: async () => ({ ok: false }), saveTransfers: async () => ({}),
      requestJson: async () => unavailable ? { ok: false, status: 503, data: { code: 'UPLOAD_STORAGE_UNAVAILABLE', retryable: false, fallbackAllowed: true, error: 'storage' } } : { ok: false, status: 0, data: { error: 'offline' } },
      upload: async () => { uploads++; return { ok: true, data: { success: true } }; } };
    transferBrowser(api, class {}); const result = await api.uploadResumable('/submit', { body: form }); assert.equal(uploads, unavailable ? 1 : 0); assert.equal(result.ok, unavailable);
  }
});

test('damaged or missing staging files do not permanently consume reservations; live photos remain intact',async t=>{
  const root=await temporary(t),store=createUploadStore({root,maxReservedBytes:8});
  const live=await store.create({requestKey:key,name:'live.jpg',size:6});
  for(const [index,content] of ['{bad','null',JSON.stringify({size:'bad',expiresAt:Date.now()+TTL_MS}),JSON.stringify({requestKey:key,name:'lost.jpg',ext:'.jpg',size:50*1024*1024,expiresAt:Date.now()+TTL_MS})].entries()){
    const token=String(index+1).repeat(48);await fs.writeFile(path.join(root,token+'.json'),content);if(index<3)await fs.writeFile(path.join(root,token+'.part'),'broken');
  }
  await store.create({requestKey:key,name:'next.jpg',size:2});assert.equal((await store.status(live.token)).size,6);
  const names=await fs.readdir(root);assert.equal(names.filter(name=>name.endsWith('.json')).length,2);
  await assert.rejects(store.create({requestKey:key,name:'full.jpg',size:1}),error=>{
    assert.equal(error.code,'UPLOAD_CAPACITY_FULL');const result=require('../services/reportUploadError').reportUploadError(error);assert.equal(result.data.fallbackAllowed,true);assert.equal(result.data.retryable,false);return true;
  });
});
test('scheduled cleanup removes damaged metadata without deleting live resumable photos',async t=>{
  const root=await temporary(t),store=createUploadStore({root});const live=await store.create({requestKey:key,name:'live.jpg',size:6});
  const token='c'.repeat(48);await fs.writeFile(path.join(root,token+'.json'),'{broken');await fs.writeFile(path.join(root,token+'.part'),'orphan');
  await store.clean();assert.equal((await store.status(live.token)).size,6);await assert.rejects(fs.stat(path.join(root,token+'.part')),{code:'ENOENT'});
});
test('full staging queue switches to multipart with all photos and releases only owned refs after confirmed success',async()=>{
  for(const legacy of [true,false])for(const success of [true,false]){
    const form=new FormData();form.append('requestKey',key);form.append('photos',new File(['photo'],'photo.jpg'));form.append('surveyEntrancePhoto',new File(['entrance'],'entrance.jpg'));form.append('surveyStationPhoto',new File(['station'],'station.jpg'));
    const token='d'.repeat(48);let saved,uploads=0,discarded=0;
    const capacity={ok:false,status:503,data:legacy?{error:'Очередь загрузок заполнена. Повторите позже.'}:{code:'UPLOAD_CAPACITY_FULL',fallbackAllowed:true}};
    const api={photoId:()=> 'stable',ensureAttempt(){},deleteDraft(){},loadTransfers:async()=>({ok:true,value:{requestKey:key,files:{'photos:0:stable':{token,blob:form.get('photos')}}}}),saveTransfers:async value=>{saved=value;},
      requestJson:async(url,options)=>{if(url.endsWith('/discard')){discarded++;assert.equal(options.body.requestKey,key);assert.equal(options.body.uploadedPhotos[0].token,token);return{ok:true};}return capacity;},
      upload:async(_url,options)=>{uploads++;assert.equal(options.body,form);assert.equal(form.getAll('photos').length,1);assert.ok(form.get('surveyEntrancePhoto'));assert.ok(form.get('surveyStationPhoto'));return{ok:success,data:{success}};}};
    transferBrowser(api,class{constructor(){throw Error('chunks must not start when capacity is full');}});
    const result=await api.uploadResumable('/submit',{body:form});assert.equal(result.ok,success);assert.equal(uploads,1);assert.equal(saved.multipart,true);assert.equal(discarded,success?1:0);assert.equal(saved.cleanupRefs.length,success?0:1);
  }
});

test('photo status sync uses a writable descriptor on hosted filesystems',async t=>{
  const root=await temporary(t),store=createUploadStore({root}),created=await store.create({requestKey:key,name:'test.jpg',size:4}),open=fs.open;
  fs.open=async(file,mode,...args)=>{const handle=await open(file,mode,...args);if(mode==='r')handle.sync=async()=>{throw Object.assign(Error('read-only fsync denied'),{code:'EPERM'});};return handle;};
  try{assert.equal((await store.status(created.token)).offset,0);await store.append(created.token,0,Buffer.from('test'));assert.equal((await store.status(created.token)).offset,4);assert.equal(await fs.readFile(path.join(root,created.token+'.part'),'utf8'),'test');}finally{fs.open=open;}
});
