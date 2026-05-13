const assert = require('assert');
const { parseFlexibleBuffer, validateNrpCsvHeaders, analyzeImportBuffer } = require('../services/nrpService');

(function testHeaderlessRows() {
  const input = Buffer.from('75902\tВкусВилл\tДмитровское шоссе 13а\n80371\tКафе Есенин\tРоссия, Москва');
  const parsed = parseFlexibleBuffer(input);
  assert.strictEqual(parsed.length, 2);
  assert.strictEqual(parsed[0].displayNumber, '75902');
  assert.strictEqual(parsed[0].placeName, 'ВкусВилл');
})();

(function testUnknownHeadersFallback() {
  const input = Buffer.from('col1;col2;col3\n111;Point;Addr');
  const parsed = parseFlexibleBuffer(input);
  assert.strictEqual(parsed.length, 1);
  assert.strictEqual(parsed[0].displayNumber, '111');
  assert.strictEqual(parsed[0].placeName, 'Point');
  assert.strictEqual(parsed[0].address, 'Addr');
})();

(function testCommaDelimiter() {
  const input = Buffer.from('display_number,place_name,address\n222,Shop,Street 1');
  const parsed = parseFlexibleBuffer(input);
  assert.strictEqual(parsed.length, 1);
  assert.strictEqual(parsed[0].displayNumber, '222');
})();

(function testBomHeaderValidation() {
  const input = Buffer.from('\uFEFFdisplay_number;place_name;address\n333;Name;Addr', 'utf8');
  const result = validateNrpCsvHeaders(input);
  assert.strictEqual(result.valid, true);
})();

console.log('nrpService CSV parsing tests passed');

(function testAnalyzeHeaderlessMeta() {
  const meta = analyzeImportBuffer(Buffer.from('123\tQWERTY\tZXCV'));
  assert.strictEqual(meta.headerMode, 'headerless');
})();
