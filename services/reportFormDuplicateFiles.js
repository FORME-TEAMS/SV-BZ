const fs = require('fs');
const path = require('path');

const URL_PREFIX = '/uploads/report-form/';
const running = new Map();
const backfillTimers = new Map();

function parse(value, fallback) {
  if (typeof value !== 'string') return value || fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

function photoNames(record) {
  const snapshot = parse(record.formListsSnapshot ?? record.form_lists_snapshot_json, {}) || {};
  const survey = snapshot.placementSurvey?.photos || {};
  const main = parse(record.photos ?? record.photos_json, []);
  const values = [...(Array.isArray(main) ? main : []), survey.entrance, survey.station, survey.competitor];
  return [...new Set(values.filter(value => typeof value === 'string' && value.startsWith(URL_PREFIX))
    .map(value => value.slice(URL_PREFIX.length))
    .filter(name => name && name !== '.' && name !== '..' && !/[\\/\x00]/.test(name)))];
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
  fs.renameSync(temporary, file);
}

// Historical name: only a repeated requestKey is deduplicated.
function saveJsonSubmissionDeduplicated(submissionsPath, payload, now = Date.now()) {
  // All reads/writes here are synchronous: concurrent requests in the development
  // JSON fallback cannot interleave their decision and persistence.
  const rows = readJson(submissionsPath, []);
  const attempt = payload.requestKey ? rows.find(row => row.requestKey === payload.requestKey || row.attemptAliases?.some(alias => alias.key === payload.requestKey)) : null;
  const expectedFingerprint = attempt?.attemptAliases?.find(alias => alias.key === payload.requestKey)?.fingerprint || (attempt ? require('./reportSubmissionAttempt').requestFingerprint(attempt) : '');
  if (attempt && (attempt.deletedAt || expectedFingerprint !== require('./reportSubmissionAttempt').requestFingerprint(payload))) throw Object.assign(new Error('Ключ отправки уже использован или отчёт удалён'), { status: 409 });
  if (!attempt) {
    const id = rows.reduce((max, row) => Number.isFinite(Number(row.id)) ? Math.max(max, Number(row.id) + 1) : max, now);
    writeJson(submissionsPath, [{ ...payload, id, createdAt: new Date(now).toISOString(), assignee: '', adminNote: '', statusHistory: [] }, ...rows]);
    return { submissionId: id, deduplicated: false, removedCount: 0 };
  }
  // Clean only redundant uploads of this exact request. Never remove reports
  // merely because their station, city or category happens to match.
  const queuePath = path.join(path.dirname(submissionsPath), 'report_form_duplicate_photo_cleanup.json');
  const queue = new Set(readJson(queuePath, []));
  for (const name of photoNames(payload)) queue.add(name);
  writeJson(queuePath, [...queue]);
  return { submissionId: attempt.id, deduplicated: true, replayed: true, removedCount: 0 };
}

async function drainDuplicatePhotoCleanup({ pool = null, rootDir = process.cwd() } = {}) {
  const key = path.resolve(rootDir) + (pool ? ':db' : ':json');
  if (running.has(key)) {
    const current = running.get(key); current.again = true; return current.promise;
  }
  const job = { again: false, promise: null };
  const batch = async () => {
    const referencesComplete = pool ? await require("./reportPhotoReferences").backfillPhotoReferences(pool) : false;
    if (pool && !referencesComplete && !backfillTimers.has(key)) {
      const timer = setTimeout(() => { backfillTimers.delete(key); require('./reportFormBackground').scheduleReportBackground({ pool, root: rootDir }); }, 1000);
      timer.unref(); backfillTimers.set(key, timer);
    }
    const queuePath = path.join(rootDir, 'data/report_form_duplicate_photo_cleanup.json');
    const names = pool
      ? (await pool.query('SELECT filename FROM report_form_duplicate_photo_cleanup ORDER BY created_at LIMIT 100'))[0].map(row => row.filename)
      : readJson(queuePath, []).slice(0, 100);
    let completedFiles = 0;
    for (const name of names) {
      if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/\x00]/.test(name)) continue;
      const url = URL_PREFIX + name;
      let referenced;
      if (pool && referencesComplete) {
        const [rows] = await pool.query('SELECT submission_id FROM report_form_photo_references WHERE filename = ? LIMIT 1', [name]);
        referenced = rows.length > 0;
      } else if (pool) {
        // JSON_SEARCH patterns escape their wildcard characters explicitly.
        const escaped = url.replace(/[|%_]/g, char => '|' + char);
        const [rows] = await pool.query(
          `SELECT id FROM report_form_submissions
            WHERE JSON_CONTAINS(photos_json, JSON_QUOTE(?))
               OR JSON_SEARCH(form_lists_snapshot_json, 'one', ?, '|') IS NOT NULL LIMIT 1`, [url, escaped]);
        referenced = rows.length > 0;
      } else {
        referenced = readJson(path.join(rootDir, 'data/report_form_submissions.json'), []).some(row => photoNames(row).includes(name));
      }
      if (!referenced) {
        try { await fs.promises.unlink(path.join(rootDir, 'uploads/report-form', name)); }
        catch (error) {
          if (error.code !== 'ENOENT') { console.error('Report duplicate photo cleanup deferred:', name, error.code); continue; }
        }
      }
      if (!referenced) {
        try { await fs.promises.rm(path.join(rootDir, 'uploads/report-form/.previews', name + '.webp'), { force: true }); }
        catch (error) { console.error('Report preview cleanup deferred:', error.code); continue; }
      }
      if (pool) await pool.query('DELETE FROM report_form_duplicate_photo_cleanup WHERE filename = ?', [name]);
      else writeJson(queuePath, readJson(queuePath, []).filter(value => value !== name));
      completedFiles++;
    }
    return names.length >= 100 && completedFiles > 0;
  };
  running.set(key, job);
  job.promise = (async () => {
    do { job.again = false; if (await batch()) job.again = true; } while (job.again);
  })();
  try { await job.promise; } finally { running.delete(key); }
}

function startDuplicatePhotoCleanup() {
  const rootDir = process.cwd();
  const tick = async () => {
    try {
      const pool = await require('./db').getPool();
      require("./reportFormBackground").scheduleReportBackground({ pool, root: rootDir });
    } catch (error) { console.error('Report duplicate cleanup will retry:', error.message); }
  };
  void tick();
  const timer = setInterval(tick, 60 * 1000);
  timer.unref();
  return timer;
}

module.exports = { photoNames, saveJsonSubmissionDeduplicated, drainDuplicatePhotoCleanup, startDuplicatePhotoCleanup };
