const assert = require('assert');
const { findVendorInRows, nameVariants, normalizeName } = require('../services/vendorMap');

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

console.log('vendorMap.test.js passed');
