const fs = require('fs');
const { normalizeZone, isAllowedZone, getShortZoneName } = require('../config/zones');
const {
  parseCsvFile,
  parseCsvBuffer,
  parseCsvText,
  buildCsv,
  csvEscape,
  csvTemplate,
  createImportError,
  validateRequiredColumns
} = require('./csvService');

// Чтение CSV/TSV файла с бронированиями через общий CSV-сервис.
async function readBookings(csvPath) {
  if (!fs.existsSync(csvPath)) {
    console.log('❌ CSV файл не найден:', csvPath);
    return [];
  }

  const parsed = parseCsvFile(csvPath, { headers: false, delimiter: '\t' });
  const bookings = [];

  for (const row of parsed.rows) {
    const values = row.values;
    if (values.length < 11) continue;

    const fullname = values[2] ? values[2].trim() : '';
    const status = values[3] ? values[3].trim() : '';
    const zone = values[5] ? values[5].trim() : '';
    const date = values[10] ? values[10].trim() : '';
    const role = values[6] ? values[6].trim() : '';

    if (!fullname || !zone || !date) continue;
    if (status === 'Отменён') continue;

    if (isAllowedZone(zone)) {
      const normalizedZone = normalizeZone(zone);
      const shortZone = getShortZoneName(normalizedZone);
      bookings.push({ fullname, zone: shortZone, zoneFull: normalizedZone, date, status, role });
    }
  }

  console.log(`📊 Загружено ${bookings.length} активных бронирований`);
  return bookings;
}

module.exports = {
  readBookings,
  parseCsvFile,
  parseCsvBuffer,
  parseCsvText,
  buildCsv,
  csvEscape,
  csvTemplate,
  createImportError,
  validateRequiredColumns
};
