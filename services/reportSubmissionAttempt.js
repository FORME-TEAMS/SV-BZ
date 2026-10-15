const { createHash } = require('crypto');
function requestKey(value) {
  const key = String(value || '').trim().toLowerCase();
  if (key && !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(key)) {
    throw Object.assign(new Error('Некорректный ключ отправки. Обновите форму.'), { status: 400 });
  }
  return key;
}
function requestFingerprint(payload) {
  return createHash('sha256').update(JSON.stringify([payload.city, payload.fio, payload.machineNumber,
    payload.category, payload.online, payload.description,
    (payload.formListsSnapshot?.placementSurvey?.responses || []).map(row => [row.id, row.answerId])])).digest('hex');
}
module.exports = { requestKey, requestFingerprint };
