function makeError(field, reason, value = '') {
  return { field, reason, value: value ?? '' };
}

function normalizeString(value) {
  return String(value ?? '').trim();
}

function validateCreateOrUpdateNrp(body = {}, { isUpdate = false } = {}) {
  const errors = [];
  const rawDisplayNumber = normalizeString(body.displayNumber || body.display_number);
  const normalizedDisplayNumber = rawDisplayNumber.replace(/\s+/g, '').replace(/^#/, '');
  const payload = {
    displayNumber: normalizedDisplayNumber,
    placeName: normalizeString(body.placeName),
    address: normalizeString(body.address),
    reason: normalizeString(body.reason),
    tracker: normalizeString(body.tracker),
    processingStatus: normalizeString(body.processingStatus || body.processing_status)
  };

  if (!isUpdate && !payload.displayNumber) errors.push(makeError('displayNumber', 'DisplayNumber обязателен'));
  if (payload.displayNumber && !/^\d+$/.test(payload.displayNumber)) errors.push(makeError('displayNumber', 'DisplayNumber должен содержать только цифры', rawDisplayNumber));
  if (!isUpdate && !payload.placeName) errors.push(makeError('placeName', 'PlaceName обязателен'));
  if (!isUpdate && !payload.address) errors.push(makeError('address', 'Address обязателен'));
  return { valid: errors.length === 0, errors, payload };
}

function mapValidationErrors(errors = [], row = 0) {
  return errors.map((e) => ({ row, column: e.field, value: e.value || '', reason: e.reason }));
}

module.exports = { validateCreateOrUpdateNrp, mapValidationErrors };
