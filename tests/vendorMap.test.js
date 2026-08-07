const assert = require('assert');
const { findVendor, findVendorInRows, nameVariants, normalizeName } = require('../services/vendorMap');

const rows = [
  { name: 'Анастасия Авдонина', vendor: 'ТД' },
  { name: 'Иван Иванов Петрович', vendor: 'Vendor B' },
  { name: 'Семён Ёлкин', vendor: 'Vendor Yo' },
];

assert.strictEqual(normalizeName('  Семён   Ёлкин. '), 'семен елкин');
assert.ok(nameVariants('Авдонина Анастасия Сергеевна').includes('авдонина анастасия'));

assert.strictEqual(findVendorInRows('Анастасия Авдонина', rows), 'ТД');
assert.strictEqual(findVendorInRows('Авдонина Анастасия', rows), 'ТД');
assert.strictEqual(findVendorInRows('Авдонина А.', rows), 'ТД');
assert.strictEqual(findVendorInRows('А. Авдонина', rows), 'ТД');
assert.strictEqual(findVendorInRows('Авдонина Анастасия Сергеевна', rows), 'ТД');
assert.strictEqual(findVendorInRows('Иванов И. П.', rows), 'Vendor B');
assert.strictEqual(findVendorInRows('Иванов И.И.', rows), 'Vendor B');
assert.strictEqual(findVendorInRows('Иванов Иван Петрович', rows), 'Vendor B');
assert.strictEqual(findVendorInRows('Семен Елкин', rows), 'Vendor Yo');

assert.strictEqual(findVendor('Амир Сидаков'), 'CREON');
assert.strictEqual(findVendor('Сергей Мухлынин'), 'CREON');
assert.strictEqual(findVendor('Анна Бутенко'), 'CREON');
assert.strictEqual(findVendor('Бекзод Хакимов'), 'ТД');
assert.strictEqual(findVendor('Илья Бушнев'), 'ИП');
assert.strictEqual(findVendor('Алексей Иванов'), 'ТД');
assert.strictEqual(findVendor('Итого'), '');

console.log('vendorMap.test.js passed');
