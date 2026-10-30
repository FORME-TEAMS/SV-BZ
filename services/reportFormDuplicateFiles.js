const fs = require('fs');
const path = require('path');
const { normalizeReportMachineNumber } = require('./reportFormMachineNumber');
const { normalizeCityName, DEFAULT_CITY_SCOPE } = require('./reportFormCityDirectory');

const DUPLICATE_WINDOW_MS = 5 * 60 * 1000;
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

function saveJsonSubmissionDeduplicated(submissionsPath, payload, now = Date.now()) {
  // All reads/writes here are synchronous: concurrent requests in the development
  // JSON fallback cannot interleave their decision and persistence.
  const rows = readJson(submissionsPath, []);
  const city = value => normalizeCityName(value) || DEFAULT_CITY_SCOPE[0];
  const attempt = payload.requestKey ? rows.find(row => row.requestKey === payload.requestKey || row.attemptAliases?.some(alias => alias.key === payload.requestKey)) : null;
  const expectedFingerprint = attempt?.attemptAliases?.find(alias => alias.key === payload.requestKey)?.fingerprint || (attempt ? require('./reportSubmissionAttempt').requestFingerprint(attempt) : '');
  if (attempt && (attempt.deletedAt || expectedFingerprint !== require('./reportSubmissionAttempt').requestFingerprint(payload))) throw Object.assign(new Error('Ключ отправки уже использован или отчёт удалён'), { status: 409 });
  const matches = attempt ? [attempt] : rows.filter(row => !row.deletedAt && city(row.city) === city(payload.city)
    && normalizeReportMachineNumber(row.machineNumber) === normalizeReportMachineNumber(payload.machineNumber)
    && Date.parse(row.createdAt) >= now - DUPLICATE_WINDOW_MS && Date.parse(row.createdAt) <= now)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || Number(a.id) - Number(b.id));
  if (!matches.length) {
    const id = rows.reduce((max, row) => Number.isFinite(Number(row.id)) ? Math.max(max, Number(row.id) + 1) : max, now);
    writeJson(submissionsPath, [{ ...require('./reportFormSurveyStatus').stampSurveyPayload(payload, now), id, createdAt: new Date(now).toISOString(), assignee: '', adminNote: '', statusHistory: [] }, ...rows]);
    return { submissionId: id, deduplicated: false, removedCount: 0 };
  }
  let retiredSurveyPhotos = [];
  const { completedSurvey, surveyCompletedInRows, surveySubmittedAt } = require('./reportFormSurveyStatus');
  const historical = matches.slice(1).filter(record => completedSurvey(record) && Number.isFinite(surveySubmittedAt(record)) && surveySubmittedAt(record) <= now)
    .sort((a, b) => surveySubmittedAt(b) - surveySubmittedAt(a));
  const source = !attempt && !surveyCompletedInRows([matches[0]], payload.machineNumber, now)
    && (completedSurvey(payload) ? payload : historical[0]);
  const retainedSurvey = source && { ...completedSurvey(source), submittedAt: new Date(source === payload ? now : surveySubmittedAt(source)).toISOString() };
  if (retainedSurvey) {
    retiredSurveyPhotos = photoNames({ formListsSnapshot: { placementSurvey: require('./reportFormSurveyStatus').snapshotOf(matches[0]).placementSurvey } });
    // Preserve the fingerprint of an older network attempt before enriching its
    // report with the first completed placement survey.
    if (matches[0].requestKey && !matches[0].attemptAliases?.some(alias => alias.key === matches[0].requestKey)) {
      matches[0].attemptAliases = [...(matches[0].attemptAliases || []), { key: matches[0].requestKey, fingerprint: require('./reportSubmissionAttempt').requestFingerprint(matches[0]) }];
    }
    matches[0].formListsSnapshot = { ...require('./reportFormSurveyStatus').snapshotOf(matches[0]), placementSurvey: retainedSurvey };
  }
  const removed = new Set(matches.slice(1).map(row => String(row.id)));
  const queuePath = path.join(path.dirname(submissionsPath), 'report_form_duplicate_photo_cleanup.json');
  const queue = new Set([...readJson(queuePath, []), ...retiredSurveyPhotos]);
  for (const record of [payload, ...matches.slice(1)]) for (const name of photoNames(record)) queue.add(name);
  // Journal file cleanup before removing records, so a crash cannot lose the work.
  writeJson(queuePath, [...queue]);
  for (const extra of matches.slice(1)) {
    const aliases = [...(extra.attemptAliases || [])];
    if (extra.requestKey) aliases.push({ key: extra.requestKey, fingerprint: require("./reportSubmissionAttempt").requestFingerprint(extra) });
    if (aliases.length) matches[0].attemptAliases = [...(matches[0].attemptAliases || []), ...aliases];
  }
  if (payload.requestKey && !attempt) {
    matches[0].attemptAliases = [...(matches[0].attemptAliases || []), { key: payload.requestKey, fingerprint: require('./reportSubmissionAttempt').requestFingerprint(payload) }];
  }
  writeJson(submissionsPath, rows.filter(row => !removed.has(String(row.id))));
  return { submissionId: matches[0].id, deduplicated: true, ...(attempt ? { replayed: true } : {}), removedCount: removed.size };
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

module.exports = { DUPLICATE_WINDOW_MS, photoNames, saveJsonSubmissionDeduplicated, drainDuplicatePhotoCleanup, startDuplicatePhotoCleanup };
