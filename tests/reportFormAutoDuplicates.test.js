process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const sharp = require('sharp');
const { photoNames, saveJsonSubmissionDeduplicated, drainDuplicatePhotoCleanup } = require('../services/reportFormDuplicateFiles');

const now = Date.parse('2026-10-15T12:00:00Z');
const url = name => '/uploads/report-form/' + name;
const record = (id, age = 0, extra = {}) => ({ id, city: 'Москва', machineNumber: '77', category: 'NRP', createdAt: new Date(now - age).toISOString(), photos: [url(id + '-main.webp')], formListsSnapshot: { placementSurvey: { photos: { entrance: url(id + '-entry.webp'), station: url(id + '-station.webp'), competitor: url(id + '-competitor.webp') } } }, ...extra });
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.auto-duplicates-'));
  fs.mkdirSync(path.join(dir, 'data')); fs.mkdirSync(path.join(dir, 'uploads/report-form'), { recursive: true });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir;
}
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, rows) => fs.writeFileSync(file, JSON.stringify(rows));
function createPhotos(root, rows) { for (const row of rows) for (const name of photoNames(row)) fs.writeFileSync(path.join(root, 'uploads/report-form', name), 'photo'); }

test('JSON keeps separate reports for the same city/station/category and preserves every photo', async t => {
  const root = temporary(t), file = path.join(root, 'data/report_form_submissions.json');
  const existing = [record(1, 1000), record(2, 1000, { category: 'Другое' }), record(3, 1000, { city: 'Сочи' })];
  const incoming = record(4); write(file, existing); createPhotos(root, [...existing, incoming]);
  const accepted = saveJsonSubmissionDeduplicated(file, incoming, now);
  assert.equal(accepted.deduplicated, false); assert.ok(!existing.some(row => row.id === accepted.submissionId));
  assert.equal(read(file).length, 4); assert.deepEqual(read(file).slice(1), existing);
  await drainDuplicatePhotoCleanup({ rootDir: root });
  for (const row of [...existing, incoming]) for (const name of photoNames(row)) assert.ok(fs.existsSync(path.join(root, 'uploads/report-form', name)));
});

test('JSON uses only requestKey for retries, keeps new keys and rejects changed content', t => {
  const root = temporary(t), file = path.join(root, 'data/report_form_submissions.json');
  const payload = { ...record(1), requestKey: 'first', fio: 'Иван', online: 'Да' };
  const first = saveJsonSubmissionDeduplicated(file, payload, now);
  const second = saveJsonSubmissionDeduplicated(file, { ...payload, requestKey: 'second' }, now + 1);
  assert.notEqual(first.submissionId, second.submissionId);
  const replay = saveJsonSubmissionDeduplicated(file, payload, now + 600000);
  assert.equal(replay.replayed, true); assert.equal(replay.submissionId, first.submissionId); assert.equal(read(file).length, 2);
  assert.throws(() => saveJsonSubmissionDeduplicated(file, { ...payload, category: 'Другое' }, now), error => error.status === 409);
});

test('cleanup retries after disk errors/restart and protects shared and outside files', async t => {
  const root = temporary(t), file = path.join(root, 'data/report_form_submissions.json');
  const keeper = record(1, 0, { requestKey: 'same' }), incoming = record(2, 0, { requestKey: 'same' });
  incoming.photos.push(...keeper.photos, '/uploads/report-form/../outside.txt', '/uploads/report-form/sub/file.webp', '/uploads/report-form/..', 'https://example.com/file.jpg');
  assert.equal(photoNames(incoming).length, 5);
  write(file, [keeper]); createPhotos(root, [keeper, incoming]);
  fs.writeFileSync(path.join(root, 'uploads/outside.txt'), 'preserve');
  saveJsonSubmissionDeduplicated(file, incoming, now);
  const unlink = fs.promises.unlink; let failed = false;
  fs.promises.unlink = async name => { if (name.endsWith('2-entry.webp') && !failed) { failed = true; throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } return unlink(name); };
  try { await drainDuplicatePhotoCleanup({ rootDir: root }); } finally { fs.promises.unlink = unlink; }
  const queue = path.join(root, 'data/report_form_duplicate_photo_cleanup.json');
  assert.deepEqual(read(queue), ['2-entry.webp']);
  await drainDuplicatePhotoCleanup({ rootDir: root }); // durable queue, no in-memory job needed
  assert.deepEqual(read(queue), []);
  for (const name of photoNames(keeper)) assert.ok(fs.existsSync(path.join(root, 'uploads/report-form', name)));
  assert.ok(fs.existsSync(path.join(root, 'uploads/outside.txt')));
});

// Transactional pool model exercises the real service methods and their SQL
// contract, including lock contention, commit and rollback. Not a live MySQL.
function poolFixture(initial = []) {
  let rows = initial.map(row => ({ id: row.id, city: row.city, machine_number: row.machineNumber, photos_json: JSON.stringify(row.photos), form_lists_snapshot_json: JSON.stringify(row.formListsSnapshot), created_at: new Date(row.createdAt), deleted_at: row.deletedAt || null }));
  let attempts = new Map(), clock = now, refs = new Map(), outbox = [];
  let referenceState = { cursor_id: 0, completed: 0 };
  let queue = [], nextId = 100, lock = Promise.resolve(), failInsert = false;
  const statements = [];
  return {
    rows: () => rows, queue: () => queue, outbox: () => outbox, advance: ms => { clock += ms; }, failInsert: () => { failInsert = true; }, statements,
    async getConnection() {
      let releaseLock, ownRows, ownQueue, ownAttempts, ownRefs, ownOutbox, ownReferenceState;
      async function takeLock() {
        if (releaseLock) return;
        const previous = lock; lock = new Promise(resolve => { releaseLock = resolve; }); await previous;
        ownRows = structuredClone(rows); ownQueue = [...queue]; ownAttempts = structuredClone(attempts); ownRefs = structuredClone(refs); ownOutbox = [...outbox]; ownReferenceState = { ...referenceState };
      }
      return {
        async beginTransaction() { await takeLock(); },
        async query(sql, params = []) {
          statements.push({ sql, params });
          if (sql.includes('SELECT cursor_id, completed')) { await takeLock(); return [[ownReferenceState]]; }
          if (sql.includes('WHERE id > ? ORDER BY id')) return [ownRows.filter(row => row.id > params[0]).sort((a, b) => a.id - b.id).slice(0, params[1])];
          if (sql.includes('UPDATE report_form_photo_reference_state')) { ownReferenceState = { cursor_id: params[0], completed: params[1] }; return [{}]; }
          if (sql.startsWith('INSERT IGNORE INTO report_form_photo_references')) { for (let i = 0; i < params.length; i += 2) ownRefs.set(params[i] + ':' + params[i+1], { filename: params[i], submission_id: params[i+1] }); return [{}]; }
          if (sql.startsWith('DELETE FROM report_form_photo_references')) { for (const [key, ref] of ownRefs) if (ref.submission_id === params[0]) ownRefs.delete(key); return [{}]; }
          if (sql.startsWith('INSERT INTO report_form_audit_outbox')) { ownOutbox.push(JSON.parse(params[0])); return [{}]; }

          if (sql.includes('INSERT INTO report_form_submission_locks')) {
            await takeLock(); return [{}];
          }
          if (sql.startsWith('INSERT IGNORE INTO report_form_submission_attempts')) {
            await takeLock(); if (!ownAttempts.has(params[0])) ownAttempts.set(params[0], { fingerprint: params[1], submission_id: null }); return [{}];
          }
          if (sql.startsWith('SELECT fingerprint, submission_id')) return [[ownAttempts.get(params[0])]];
          if (sql.startsWith('SELECT id FROM report_form_submissions WHERE id')) return [ownRows.filter(row => row.id === params[0] && !row.deleted_at)];
          if (sql === 'SELECT CURRENT_TIMESTAMP AS now') return [[{ now: new Date(clock) }]];
          if (sql.includes('INSERT INTO report_form_submissions')) {
            if (failInsert) { failInsert = false; throw new Error('insert failed'); }
            const id = nextId++;
            ownRows.push({ id, city: params[0], machine_number: params[2], photos_json: params[6], form_lists_snapshot_json: params[7], created_at: params[12] });
            return [{ insertId: id }];
          }
          if (sql.includes('INSERT IGNORE INTO report_form_duplicate_photo_cleanup')) { if (!ownQueue.includes(params[0])) ownQueue.push(params[0]); return [{}]; }
          if (sql.includes('UPDATE report_form_submission_attempts SET submission_id')) {
            if (sql.includes('WHERE request_key')) ownAttempts.get(params[1]).submission_id = params[0];
            else for (const attempt of ownAttempts.values()) if (attempt.submission_id === params[1]) attempt.submission_id = params[0];
            return [{}];
          }
          if (sql.includes('DELETE FROM report_form_submissions')) {
            ownRows = ownRows.filter(row => row.id !== params[0]); return [{}];
          }
          throw new Error('Unexpected transaction query: ' + sql);
        },
        async commit() { rows = ownRows; queue = ownQueue; attempts = ownAttempts; refs = ownRefs; outbox = ownOutbox; referenceState = ownReferenceState; releaseLock(); releaseLock = null; },
        async rollback() { if (releaseLock) releaseLock(); releaseLock = null; },
        release() { assert.equal(releaseLock, null); }
      };
    },
    async query(sql, params = []) {
      statements.push({ sql, params });
      if (sql.startsWith('SELECT submission_id FROM report_form_photo_references')) return [[...refs.values()].filter(ref => ref.filename === params[0]).slice(0, 1)];
      if (sql.startsWith('SELECT filename')) return [queue.map(filename => ({ filename }))];
      if (sql.startsWith('SELECT id')) {
        assert.match(sql, /JSON_CONTAINS/); assert.match(sql, /JSON_SEARCH/);
        assert.equal(params[1], params[0].replace(/[|%_]/g, char => '|' + char));
        return [rows.filter(row => photoNames(row).includes(params[0].slice('/uploads/report-form/'.length))).slice(0, 1)];
      }
      if (sql.startsWith('DELETE FROM report_form_duplicate_photo_cleanup')) { queue = queue.filter(name => name !== params[0]); return [{}]; }
      throw new Error('Unexpected pool query: ' + sql);
    }
  };
}

function usePool(t, pool) {
  const db = require.resolve('../services/db'), service = require.resolve('../services/reportFormDb');
  const previous = new Map([db, service].map(key => [key, require.cache[key]]));
  require.cache[db] = { id: db, loaded: true, exports: { getPool: async () => pool } }; delete require.cache[service];
  t.after(() => { for (const [key, value] of previous) if (value) require.cache[key] = value; else delete require.cache[key]; });
  return require('../services/reportFormDb');
}

test('DB concurrent independent submissions produce distinct reports and keep all photos', async t => {
  const pool = poolFixture(), service = usePool(t, pool), root = temporary(t);
  const payloads = [record(1), record(2), record(3)]; createPhotos(root, payloads);
  const results = await Promise.all(payloads.map(row => service.saveSubmissionDeduplicated(row)));
  assert.equal(new Set(results.map(result => result.submissionId)).size, 3);
  assert.ok(results.every(result => !result.deduplicated)); assert.equal(pool.rows().length, 3);
  assert.equal(pool.outbox().filter(record => record.action === 'accepted').length, 3);
  assert.deepEqual(pool.queue(), []);
  await service.cleanupDuplicatePhotos(root);
  assert.equal(fs.readdirSync(path.join(root, 'uploads/report-form')).length, 12);
  assert.ok(!pool.statements.some(({ sql }) => /INTERVAL 5 MINUTE|REGEXP|report_form_submission_locks/.test(sql)));
});

test('request UUID returns the same report after five minutes, rejects changed content and queues new photos', async t => {
  const pool = poolFixture(), service = usePool(t, pool);
  const payload = { ...record(1), requestKey: 'cb0e1fc0-b05c-4c29-b1c1-626246619f47', fio: 'Иван', online: 'Да' };
  const first = await service.saveSubmissionDeduplicated(payload);
  pool.advance(10 * 60000);
  const replay = await service.saveSubmissionDeduplicated(payload);
  assert.equal(replay.submissionId, first.submissionId); assert.equal(replay.replayed, true); assert.equal(pool.rows().length, 1);
  assert.equal(pool.queue().length, 4);
  await assert.rejects(service.saveSubmissionDeduplicated({ ...payload, category: 'Другое' }), error => error.status === 409);
  assert.equal(pool.rows().length, 1);
});

test('DB keeps historical matching reports and their snapshots', async t => {
  const existing = [record(1, 1000), record(2, 2000)], incoming = record(3);
  const pool = poolFixture(existing), service = usePool(t, pool);
  const accepted = await service.saveSubmissionDeduplicated(incoming);
  assert.equal(accepted.deduplicated, false); assert.deepEqual(pool.rows().map(row => row.id), [1, 2, accepted.submissionId]);
  assert.deepEqual(pool.queue(), []);
});

test('DB insertion rollback preserves reports and cleanup queue', async t => {
  const pool = poolFixture([record(1)]), service = usePool(t, pool);
  pool.failInsert();
  await assert.rejects(service.saveSubmissionDeduplicated(record(2)), /insert failed/);
  assert.equal(pool.rows().length, 1); assert.deepEqual(pool.queue(), []);
  assert.equal((await service.saveSubmissionDeduplicated(record(2))).deduplicated, false);
  assert.equal(pool.rows().length, 2);
});

test('HTTP independent multipart submissions keep separate reports and every survey photo', async t => {
  const root = temporary(t), cwd = process.cwd(); process.chdir(root);
  const route = require.resolve('../routes/reportForm'), previous = require.cache[route]; delete require.cache[route];
  const config = { fioOptionsByCity: { Москва: ['Иван', 'Пётр'] }, categoryOptions: ['NRP', 'Другое'] };
  write(path.join(root, 'data/report_form_config.json'), config);
  const app = express(); app.use(express.json()); app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); process.chdir(cwd); if (previous) require.cache[route] = previous; else delete require.cache[route]; });
  const base = 'http://127.0.0.1:' + server.address().port;
  const image = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#345678' } }).png().toBuffer();
  const answers = Object.fromEntries(require('../services/reportFormSurvey').PLACEMENT_SURVEY.questions.map(q => [q.id, q.options[0].id]));
  async function submit(fio, category = 'NRP') {
    const form = new FormData();
    for (const [key, value] of Object.entries({ city: 'Москва', fio, machineNumber: '00077.0', category, online: 'Да', surveyVersion: '1', surveyAnswers: JSON.stringify(answers) })) form.append(key, value);
    for (const field of ['photos', 'surveyEntrancePhoto', 'surveyStationPhoto']) form.append(field, new Blob([image], { type: 'image/png' }), field + '.png');
    const response = await fetch(base + '/api/public/report-form/submit', { method: 'POST', body: form });
    const data = await response.json(); assert.equal(response.status, 200, JSON.stringify(data)); return data;
  }
  const first = await submit('Иван');
  const repeats = await Promise.all([submit('Пётр', 'Другое'), submit('Иван')]);
  assert.equal(first.deduplicated, false);
  for (const result of repeats) assert.equal(result.deduplicated, false);
  assert.equal(new Set([first, ...repeats].map(row => row.submissionId)).size, 3);
  const rows = read(path.join(root, 'data/report_form_submissions.json'));
  assert.equal(rows.length, 3); assert.ok(rows.every(row => row.machineNumber === '77'));
  assert.equal(photoNames(rows[0]).length, 3);
  for (let i = 0; i < 100 && fs.readdirSync(path.join(root, 'uploads/report-form')).length !== 9; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(fs.readdirSync(path.join(root, 'uploads/report-form')).length, 9);
  const status = await (await fetch(base + '/api/public/report-form/status/' + first.submissionId)).json();
  assert.equal(status.submission.id, first.submissionId);
});
