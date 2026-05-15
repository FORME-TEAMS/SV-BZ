const assert = require('assert');
const { validateScheduleWorkerPayload, validateUserPayload } = require('../services/requestValidation');
assert.strictEqual(validateScheduleWorkerPayload({ fullname: '', roleType: 'x' }).valid, false);
assert.strictEqual(validateScheduleWorkerPayload({ fullname: 'A', roleType: 'engineer' }).valid, true);
assert.strictEqual(validateUserPayload({ login: '', password: '' }, true).valid, false);
assert.strictEqual(validateUserPayload({ role: 'viewer' }, false).valid, true);
console.log('requestValidation tests passed');
