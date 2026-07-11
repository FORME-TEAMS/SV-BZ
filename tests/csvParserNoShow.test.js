const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readBookings } = require('../services/csvParser');

(async () => {
  const csvPath = path.join(os.tmpdir(), `workshift-noshow-${Date.now()}.tsv`);
  const row = [
    '1', '2', 'Иванов Иван', 'Запланирован', 'Регион', 'Юг', 'Мувер', '', '', '',
    '2026-07-10', '09:00', '2026-07-10', '18:00', '', '', '', '', '', '', 'Да', '', ''
  ].join('\t');
  fs.writeFileSync(csvPath, row);
  const bookings = await readBookings(csvPath, { allowedZones: ['Юг'], dates: new Set(['2026-07-10']) });
  assert.strictEqual(bookings.length, 1);
  assert.strictEqual(bookings[0].status, 'Невыход на слот');
  fs.unlinkSync(csvPath);
  console.log('csvParserNoShow.test.js passed');
})();
