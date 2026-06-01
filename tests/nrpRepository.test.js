const assert = require('assert');
const path = require('path');

const dbModulePath = path.resolve(__dirname, '../services/db.js');
const calls = [];
const inserted = [];
const connection = {
  async beginTransaction() { calls.push('begin'); },
  async commit() { calls.push('commit'); },
  async rollback() { calls.push('rollback'); },
  release() { calls.push('release'); },
  async query(sql, params = []) {
    calls.push(String(sql).replace(/\s+/g, ' ').trim());
    if (/SELECT display_number FROM nrp_records/i.test(sql)) return [[{ display_number: '100' }]];
    if (/INSERT INTO nrp_records/i.test(sql)) {
      inserted.push(...params[0]);
      return [{ affectedRows: params[0].length }];
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  }
};

require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: { getPool: async () => ({ getConnection: async () => connection }), isDevFallbackEnabled: () => false }
};

const repository = require('../services/nrpRepository');

(async () => {
  const result = await repository.appendNewRecords([
    { displayNumber: '100', placeName: 'Дубль', address: 'Адрес' },
    { displayNumber: '101', placeName: 'Новая', address: 'Адрес', tracker: 'https://tracker.example/101' }
  ], 'admin');

  assert.deepStrictEqual(result, { addedCount: 1, duplicateCount: 1, total: 2 });
  assert.ok(calls.includes('begin'));
  assert.ok(calls.includes('commit'));
  assert.ok(calls.includes('release'));
  assert.strictEqual(inserted.length, 1);
  assert.strictEqual(inserted[0][0], '101');
  assert.strictEqual(inserted[0][13], 'tracker');
  assert.strictEqual(inserted[0][19], 'admin');
})().then(() => {
  console.log('nrpRepository.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
