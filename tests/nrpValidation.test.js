const assert = require('assert');
const { validateCreateOrUpdateNrp, mapValidationErrors } = require('../services/nrpValidation');

(function testCreateValidation() {
  const invalid = validateCreateOrUpdateNrp({ placeName: '', address: '' }, { isUpdate: false });
  assert.strictEqual(invalid.valid, false);
  assert.ok(invalid.errors.some((e) => e.field === 'displayNumber'));

  const invalidFormat = validateCreateOrUpdateNrp({ displayNumber: '12A', placeName: 'A', address: 'B' }, { isUpdate: false });
  assert.strictEqual(invalidFormat.valid, false);

  const valid = validateCreateOrUpdateNrp({ displayNumber: '123', placeName: 'A', address: 'B' }, { isUpdate: false });
  assert.strictEqual(valid.valid, true);
})();

(function testUpdateValidation() {
  const validPartial = validateCreateOrUpdateNrp({ displayNumber: '123', placeName: '', address: '' }, { isUpdate: true });
  assert.strictEqual(validPartial.valid, true);

  const invalidFormat = validateCreateOrUpdateNrp({ displayNumber: '12A' }, { isUpdate: true });
  assert.strictEqual(invalidFormat.valid, false);
})();

(function testErrorMapping() {
  const mapped = mapValidationErrors([{ field: 'placeName', reason: 'required', value: '' }], 2);
  assert.deepStrictEqual(mapped, [{ row: 2, column: 'placeName', value: '', reason: 'required' }]);
})();

console.log('nrpValidation tests passed');


const normalized = validateCreateOrUpdateNrp({ display_number: '  #12345  ', placeName: 'Точка', address: 'Адрес' }, { isUpdate: false });
assert.strictEqual(normalized.valid, true);
assert.strictEqual(normalized.payload.displayNumber, '12345');
