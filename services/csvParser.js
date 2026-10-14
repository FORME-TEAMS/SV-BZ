const fs = require('fs');
const { normalizeZone, isAllowedZone, getShortZoneName } = require('../config/zones');
const {
  parseCsvFile,
  parseCsvFileCached,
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

function bookingDate(value) {
  const text = String(value || '').trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[ T])/);
  const ru = text.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:$|\s)/);
  if (!iso && !ru) return '';
  const [year, month, day] = iso ? iso.slice(1).map(Number) : [Number(ru[3]), Number(ru[2]), Number(ru[1])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Detect CSV/TSV delimiters and named columns; old positional exports still work.
async function readBookings(csvPath, options = {}) {
  if (!fs.existsSync(csvPath)) {
    console.log('❌ CSV файл не найден:', csvPath);
    return [];
  }
  const parsed = parseCsvFileCached(csvPath, { headers: false });
  const first = (parsed.rows[0]?.values || []).map(value => String(value).toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]/g, ''));
  const column = pattern => first.findIndex(header => pattern.test(header));
  const named = {
    fullname: column(/^(fullname|workername|performername|name|фио|фиоисполнителя|фиосотрудника|фиоработника|имяисполнителя|сотрудник|исполнитель)$/),
    zone: column(/^(zone|zonename|polygon|polygonname|зона|полигон|локация|названиезоны|наименованиезоны)$/),
    date: column(/^(date|workdate|shiftdate|startdate|дата|датасмены|датаначала|датаначаласмены|датабронирования)$/),
    status: column(/^(status|статус|статусслота|статусбронирования)$/),
    startTime: column(/^(starttime|timestart|времяначала|началосмены|времяначаласмены)$/),
    endDate: column(/^(enddate|датаокончания|датаконца|датаокончаниясмены)$/),
    endTime: column(/^(endtime|timeend|времяокончания|времяконца|конецсмены|времяокончаниясмены)$/),
    role: column(/^(role|roletype|роль|типслота|типсмены|специализация)$/)
  };
  const hasHeaders = named.fullname >= 0 && named.zone >= 0 && named.date >= 0;
  const indices = hasHeaders ? named : { fullname: 2, status: 3, zone: 5, role: 6, date: 10, startTime: 11, endDate: 12, endTime: 13 };
  const rows = hasHeaders ? parsed.rows.slice(1) : parsed.rows;
  const allowedZones = Array.isArray(options.allowedZones) ? new Set(options.allowedZones.map(normalizeZone)) : null;
  const selectedDates = options.dates ? new Set(Array.from(options.dates).map(date => String(date || '').trim()).filter(Boolean)) : null;
  const isZoneAllowed = zone => allowedZones ? allowedZones.has(normalizeZone(zone)) : isAllowedZone(zone);
  const bookings = [];
  for (const row of rows) {
    const get = key => String(row.values[indices[key]] || '').trim();
    const date = bookingDate(get('date'));
    if (!date || (selectedDates && !selectedDates.has(date))) continue;
    const status = get('status');
    if (/^отмен[её]н(?:а|о)?$/i.test(status) || /^cancelled$|^canceled$/i.test(status)) continue;
    const zone = get('zone'), fullname = get('fullname');
    if (!zone || !isZoneAllowed(zone) || !fullname) continue;
    const normalizedZone = normalizeZone(zone);
    bookings.push({
      fullname, zone: getShortZoneName(normalizedZone), zoneFull: normalizedZone, date,
      startTime: get('startTime'), endDate: get('endDate'), endTime: get('endTime'),
      status, role: get('role')
    });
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

