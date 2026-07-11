const fs = require('fs');
const { normalizeZone, isAllowedZone, getShortZoneName } = require('../config/zones');
const {
  parseCsvFile,
  parseCsvBuffer,
  decodeCsvBuffer,
  parseDelimitedLine,
  parseCsvText,
  buildCsv,
  csvEscape,
  csvTemplate,
  createImportError,
  validateRequiredColumns
} = require('./csvService');

// Чтение CSV/TSV файла с бронированиями через общий CSV-сервис.
async function readBookings(csvPath, options = {}) {
  if (!fs.existsSync(csvPath)) {
    console.log('❌ CSV файл не найден:', csvPath);
    return [];
  }

  const rows = decodeCsvBuffer(fs.readFileSync(csvPath))
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);
  const allowedZones = Array.isArray(options.allowedZones) ? new Set(options.allowedZones.map(normalizeZone)) : null;
  const selectedDates = options.dates ? new Set(Array.from(options.dates).map((date) => String(date || '').trim()).filter(Boolean)) : null;
  const isZoneAllowed = (zone) => allowedZones ? allowedZones.has(normalizeZone(zone)) : isAllowedZone(zone);
  const bookings = [];

  for (const line of rows) {
    if (!line.trim()) continue;
    const values = parseDelimitedLine(line, '\t');
    if (values.length < 11) continue;

    const date = values[10] ? values[10].trim() : '';
    if (!date || (selectedDates && !selectedDates.has(date))) continue;

    const rawStatus = values[3] ? values[3].trim() : '';
    if (rawStatus === 'Отменён') continue;
    const noShowValue = values[20] ? values[20].trim() : '';
    const isNoShowStatus = /невыход|провал/i.test(rawStatus);
    const status = isNoShowStatus || (!rawStatus && noShowValue) ? 'Невыход на слот' : rawStatus;

    const zone = values[5] ? values[5].trim() : '';
    if (!zone || !isZoneAllowed(zone)) continue;

    const fullname = values[2] ? values[2].trim() : '';
    if (!fullname) continue;

    const startTime = values[11] ? values[11].trim() : '';
    const endDate = values[12] ? values[12].trim() : '';
    const endTime = values[13] ? values[13].trim() : '';
    const role = values[6] ? values[6].trim() : '';

    const normalizedZone = normalizeZone(zone);
    const shortZone = getShortZoneName(normalizedZone);
    bookings.push({ fullname, zone: shortZone, zoneFull: normalizedZone, date, startTime, endDate, endTime, status, role });
  }

  console.log(`📊 Загружено ${bookings.length} активных бронирований`);
  return bookings;
}

module.exports = {
  readBookings,
  parseCsvFile,
  parseCsvBuffer,
  decodeCsvBuffer,
  parseDelimitedLine,
  parseCsvText,
  buildCsv,
  csvEscape,
  csvTemplate,
  createImportError,
  validateRequiredColumns
};
