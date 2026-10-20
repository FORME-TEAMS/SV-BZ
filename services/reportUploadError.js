const { logStructured, createRequestId } = require('./observability');
function reportUploadError(error, req = {}, operation = 'stage') {
  const requestId = req.requestId || createRequestId();
  const systemCode = error.code || error.name || 'UNKNOWN';
  let status = error.status || 503, code = 'UPLOAD_PAUSED', retryable = true, fallbackAllowed = false;
  let message = error.status ? error.message : 'Временная загрузка фото недоступна. Попробуем другой способ отправки.';
  if (systemCode === 'UPLOAD_CAPACITY_FULL') {
    status = 503; code = 'UPLOAD_CAPACITY_FULL'; retryable = false; fallbackAllowed = true;
    message = 'Временная очередь фото заполнена. Переключаемся на отправку целиком.';
  } else if (['ENOSPC', 'EDQUOT'].includes(systemCode)) {
    status = 507; code = 'UPLOAD_STORAGE_FULL'; retryable = false; fallbackAllowed = true;
    message = 'На сервере недостаточно места для фото. Если резервная отправка не поможет, сообщите администратору код ошибки.';
  } else if (!error.status || ['EACCES', 'EPERM', 'EROFS', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EBADF', 'EINVAL'].includes(systemCode)) {
    code = 'UPLOAD_STORAGE_UNAVAILABLE'; retryable = false; fallbackAllowed = true;
  } else if (status === 410) { code = 'UPLOAD_SESSION_GONE'; }
  else if (status === 400 || status === 403 || status === 413) { code = 'UPLOAD_REJECTED'; retryable = false; }
  if (operation === 'multipart') { fallbackAllowed = false; if (code === 'UPLOAD_STORAGE_UNAVAILABLE') message = 'Сервер не может сохранить фото. Сообщите администратору код ошибки; поля и фото остаются в форме.'; }
  if (!error.status || status >= 500) logStructured('error', 'report_form_upload_error', { requestId, operation, systemCode, status, node: process.version });
  return { status, data: { error: message, code, retryable, fallbackAllowed, requestId, ...(Number.isSafeInteger(error.offset) ? { offset: error.offset } : {}) } };
}
module.exports = { reportUploadError };
