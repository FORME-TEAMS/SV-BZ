const { PLACEMENT_SURVEY } = require('./reportFormSurvey');
const { normalizeReportMachineNumber } = require('./reportFormMachineNumber');
const SURVEY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

function snapshotOf(record) {
  const value = record?.formListsSnapshot ?? record?.form_lists_snapshot_json;
  if (typeof value !== 'string') return value || {};
  try { return JSON.parse(value); } catch { return {}; }
}
function completedSurvey(record) {
  const survey = snapshotOf(record).placementSurvey;
  if (!survey || !Array.isArray(survey.responses) || survey.responses.length !== PLACEMENT_SURVEY.questions.length) return null;
  if (!PLACEMENT_SURVEY.questions.every(question => survey.responses.filter(response => response?.id === question.id
    && question.options.some(option => option.id === response.answerId)).length === 1)) return null;
  const photo = value => typeof value === 'string' && /^\/uploads\/report-form\/[^/\\\x00]+$/.test(value);
  if (!photo(survey.photos?.entrance) || !photo(survey.photos?.station)) return null;
  const competition = survey.responses.find(response => response.id === 'competition').answerId;
  if (competition !== 'none' && survey.photos.competitorInStationPhoto !== true && !photo(survey.photos.competitor)) return null;
  return survey;
}
function surveySubmittedAt(record) {
  const survey = completedSurvey(record);
  if (!survey) return NaN;
  const value = survey.submittedAt ?? record.createdAt ?? record.created_at;
  return value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(String(value || ''));
}
function surveyStatusFromRows(rows, machineNumber, now = Date.now()) {
  const machine = normalizeReportMachineNumber(machineNumber);
  let latest = -Infinity;
  if (machine) for (const row of rows) {
    if (row.deletedAt || row.deleted_at || normalizeReportMachineNumber(row.machineNumber ?? row.machine_number) !== machine) continue;
    const submittedAt = surveySubmittedAt(row);
    if (Number.isFinite(submittedAt) && submittedAt <= now && submittedAt > latest) latest = submittedAt;
  }
  const known = Number.isFinite(latest), dueAt = latest + SURVEY_INTERVAL_MS;
  return { completed: known && now < dueAt, lastSurveyAt: known ? new Date(latest).toISOString() : null,
    nextSurveyAt: known ? new Date(dueAt).toISOString() : null, remainingMs: known ? Math.max(0, dueAt - now) : 0 };
}
function surveyCompletedInRows(rows, machineNumber, now = Date.now()) {
  return surveyStatusFromRows(rows, machineNumber, now).completed;
}
function stampSurveyPayload(payload, now) {
  const survey = completedSurvey(payload);
  if (!survey) return payload;
  return { ...payload, formListsSnapshot: { ...snapshotOf(payload), placementSurvey: { ...survey, submittedAt: new Date(now).toISOString() } } };
}
module.exports = { SURVEY_INTERVAL_MS, snapshotOf, completedSurvey, surveySubmittedAt, surveyStatusFromRows, surveyCompletedInRows, stampSurveyPayload };
