const SNAPSHOT_VERSION = 2;

function buildReportFormSnapshot({ city, fio, category, offlineReason = '', categoryRule = {}, placementSurvey }) {
  const rule = {};
  // Store only the effective rules of the submitted category. Suggestions and
  // other cities/categories are global settings, not part of this report.
  for (const key of ['onlineTitle', 'positiveAnswer', 'negativeAnswer', 'photoLabel', 'photoRequired',
    'offlineReasonRequired', 'commentRequiredWhenNegative', 'slaHours']) {
    if (categoryRule[key] !== undefined) rule[key] = categoryRule[key];
  }
  rule.onlineTitle = rule.onlineTitle || 'Аппарат в сети?';
  rule.positiveAnswer = rule.positiveAnswer || 'Да';
  rule.negativeAnswer = rule.negativeAnswer || 'Нет';
  rule.photoLabel = rule.photoLabel || 'Фото аппарата';
  rule.photoRequired = rule.photoRequired !== false;
  rule.offlineReasonRequired = rule.offlineReasonRequired !== false;
  rule.commentRequiredWhenNegative = Boolean(rule.commentRequiredWhenNegative);
  rule.slaHours = Number.isFinite(Number(rule.slaHours)) ? Number(rule.slaHours) : 0;
  rule.slaText = categoryRule.slaByCity?.[city] || categoryRule.slaText || '';
  return {
    schemaVersion: SNAPSHOT_VERSION,
    selectedCity: city,
    selectedFio: fio,
    selectedCategory: category,
    selectedOfflineReason: offlineReason,
    categoryRule: rule,
    // Retain the same survey object: upload processing attaches its photo URLs.
    ...(placementSurvey ? { placementSurvey } : {}),
  };
}

module.exports = { SNAPSHOT_VERSION, buildReportFormSnapshot };
