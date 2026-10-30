const assert = require('node:assert/strict');
const crypto = require('node:crypto');
if (!/^money_ci_[a-z0-9_]+$/.test(process.env.MYSQL_DATABASE || '') || process.env.DB_ENABLED === 'false') throw Error('Use an isolated money_ci_* database with DB_ENABLED=true');
(async () => {
  const db = require('../services/db'), pool = await db.getPool();
  assert.ok(pool, 'real MySQL must be reachable');
  try {
    assert.equal(await db.initDb(), true, 'fresh migrations and compatibility schema');
    assert.deepEqual(await require('../services/operationImportService').readiness(), {ready:true}, 'operation upload verifies migrated tables and durable file storage');
    const [[before]] = await pool.query('SELECT COUNT(*) AS count FROM schema_migrations');
    await db.runMigrations(pool); const [[after]] = await pool.query('SELECT COUNT(*) AS count FROM schema_migrations'); assert.equal(before.count, after.count, 'migrations are repeatable');
    const reports = require('../services/reportFormDb'), machine = 'ci-' + crypto.randomBytes(6).toString('hex');
    const payload = { city: 'Москва', fio: 'CI', machineNumber: machine, category: 'NRP', description: '', online: 'Да', photos: [], formListsSnapshot: {} };
    const attempts = Array.from({ length: 4 }, () => ({ ...payload, requestKey: crypto.randomUUID() }));
    const results = await Promise.all(attempts.map(value => reports.saveSubmissionDeduplicated(value)));
    assert.equal(new Set(results.map(row => row.submissionId)).size, 1, 'concurrent requests produce one report');
    const replay = await reports.saveSubmissionDeduplicated(attempts[0]); assert.equal(replay.replayed, true); assert.equal(replay.submissionId, results[0].submissionId);
    await assert.rejects(reports.saveSubmissionDeduplicated({ ...attempts[0], description: 'changed' }), error => error.status === 409);
    const [[count]] = await pool.query('SELECT COUNT(*) AS count FROM report_form_submissions WHERE machine_number = ?', [machine]); assert.equal(count.count, 1);
    const [[outbox]] = await pool.query('SELECT COUNT(*) AS count FROM report_form_audit_outbox'); assert.ok(outbox.count >= 4, 'audits commit with reports');
    await require('../services/reportFormBackground').drainAudits(pool); const [[audits]] = await pool.query('SELECT COUNT(*) AS count FROM audit_logs'); assert.ok(audits.count >= 4);
    const { PLACEMENT_SURVEY, readPlacementSurvey } = require('../services/reportFormSurvey');
    const answers = Object.fromEntries(PLACEMENT_SURVEY.questions.map(q => [q.id, q.options[0].id]));
    const completedSurvey = { ...readPlacementSurvey(answers, '1'), photos: { entrance: '/uploads/report-form/ci-entry.webp', station: '/uploads/report-form/ci-station.webp' } };
    const surveyMachine = 'survey-' + crypto.randomBytes(6).toString('hex');
    const oldAttempt = { ...payload, machineNumber: surveyMachine, requestKey: crypto.randomUUID() };
    const original = await reports.saveSubmissionDeduplicated(oldAttempt);
    assert.equal(await reports.hasCompletedPlacementSurvey(surveyMachine), false);
    const enriched = await reports.saveSubmissionDeduplicated({ ...oldAttempt, requestKey: crypto.randomUUID(), formListsSnapshot: { placementSurvey: completedSurvey } });
    assert.equal(enriched.submissionId, original.submissionId, 'five-minute duplicate still keeps the first report');
    assert.equal(await reports.hasCompletedPlacementSurvey(surveyMachine.toUpperCase()), true, 'completed survey survives automatic deduplication');
    const replayOriginal = await reports.saveSubmissionDeduplicated(oldAttempt); assert.equal(replayOriginal.replayed, true);
    const [[surveyRow]] = await pool.query('SELECT form_lists_snapshot_json FROM report_form_submissions WHERE id = ?', [original.submissionId]);
    assert.equal(JSON.parse(typeof surveyRow.form_lists_snapshot_json === 'string' ? surveyRow.form_lists_snapshot_json : JSON.stringify(surveyRow.form_lists_snapshot_json)).placementSurvey.photos.station, completedSurvey.photos.station);
    const storedSnapshot = typeof surveyRow.form_lists_snapshot_json === 'string' ? JSON.parse(surveyRow.form_lists_snapshot_json) : surveyRow.form_lists_snapshot_json;
    const submittedAt = Date.parse(storedSnapshot.placementSurvey.submittedAt), week = require('../services/reportFormSurveyStatus').SURVEY_INTERVAL_MS;
    assert.ok(Number.isFinite(submittedAt));
    assert.equal(await reports.hasCompletedPlacementSurvey(surveyMachine, submittedAt + week - 1), true);
    assert.equal(await reports.hasCompletedPlacementSurvey(surveyMachine, submittedAt + week), false);
    await reports.insertSubmission({ ...payload, machineNumber: surveyMachine, createdAt: new Date() });
    assert.equal(await reports.hasCompletedPlacementSurvey(surveyMachine, submittedAt + week), false, 'ordinary reports do not renew a survey');
    storedSnapshot.placementSurvey.submittedAt = new Date(Date.now() - week - 1000).toISOString();
    await pool.query('UPDATE report_form_submissions SET form_lists_snapshot_json = ? WHERE id = ?', [JSON.stringify(storedSnapshot), original.submissionId]);
    const renewedSurvey = await reports.saveSubmissionDeduplicated({ ...oldAttempt, requestKey: crypto.randomUUID(), formListsSnapshot: { placementSurvey: completedSurvey } });
    assert.equal(renewedSurvey.submissionId, original.submissionId);
    assert.equal(await reports.hasCompletedPlacementSurvey(surveyMachine), true, 'expired survey is refreshed even inside the duplicate window');
    await pool.query('UPDATE report_form_submissions SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [original.submissionId]);
    assert.equal(await reports.hasCompletedPlacementSurvey(surveyMachine), false);
    console.log('Real MySQL: station survey eligibility, retained first survey, retry and deleted report passed');
    const statistics = require('../services/reportFormStatistics');
    const statsMachine = 'stats-' + crypto.randomBytes(6).toString('hex');
    for (const item of [
      { city: 'Москва', category: 'NRP', createdAt: new Date('2026-10-17T20:59:59Z') },
      { city: 'Москва', category: 'NRP', createdAt: new Date('2026-10-17T21:00:00Z') },
      { city: 'Москва', category: 'Воблеры', createdAt: new Date('2026-10-18T21:00:00Z') },
      { city: 'Санкт-Петербург', category: 'Секрет', createdAt: new Date('2026-10-18T22:00:00Z') }
    ]) await reports.insertSubmission({ ...payload, ...item, machineNumber: statsMachine });
    const range = statistics.statisticsRange('2026-10-18', '2026-10-20');
    const stats = await reports.submissionStatistics({ cityScope: ['Москва'], q: statsMachine, from: range.from, to: range.to }, range);
    assert.equal(stats.total, 2); assert.deepEqual(stats.days.map(row => row.total), [1,1,0]);
    assert.ok(!stats.categories.some(row => row.name === 'Секрет'));
    console.log('Real MySQL: scoped daily category aggregation and Moscow midnight passed');
    await require('./operationMysqlChecks')(pool);
    console.log('Real MySQL: fresh/repeated migrations, concurrent deduplication, replay, conflict rollback and audit outbox passed');
  } finally { await pool.end(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
