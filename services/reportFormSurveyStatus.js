const { PLACEMENT_SURVEY } = require('./reportFormSurvey');
const { normalizeReportMachineNumber } = require('./reportFormMachineNumber');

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
function surveyCompletedInRows(rows, machineNumber) {
  const machine = normalizeReportMachineNumber(machineNumber);
  return Boolean(machine && rows.some(row => !row.deletedAt && !row.deleted_at
    && normalizeReportMachineNumber(row.machineNumber ?? row.machine_number) === machine && completedSurvey(row)));
}
module.exports = { snapshotOf, completedSurvey, surveyCompletedInRows };
