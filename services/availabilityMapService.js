const { parseCsvBuffer } = require('./csvService');
const { cityKey } = require('./cityDirectory');
const { readPolygon, pointInPolygonGeometry } = require('./heatmapService');

const SLA_RULES = [
  { totalCells: 48, refillEmpty: 10, roundedSlaAtRule: 80 },
  { totalCells: 24, refillEmpty: 4, roundedSlaAtRule: 85 },
  { totalCells: 18, refillEmpty: 4, roundedSlaAtRule: 80 },
  { totalCells: 16, refillEmpty: 4, roundedSlaAtRule: 75 },
  { totalCells: 12, refillEmpty: 4, roundedSlaAtRule: 70 },
  { totalCells: 8, refillEmpty: 2, roundedSlaAtRule: 75 },
  { totalCells: 6, refillEmpty: 2, roundedSlaAtRule: 70 },
].map((rule) => ({
  ...rule,
  occupiedAtRule: rule.totalCells - rule.refillEmpty,
  actualSlaAtRule: Number((((rule.totalCells - rule.refillEmpty) / rule.totalCells) * 100).toFixed(2)),
}));

function roundSla(value) {
  const number = Number(value || 0);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.floor(number / 5) * 5;
}

function normalizeHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,№#()\[\]{}]/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function findColumn(headers, patterns, fallback = -1) {
  const normalized = headers.map(normalizeHeader);
  const index = normalized.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
  return index >= 0 ? index : fallback;
}

function findOptionalColumns(headers, patterns, limit = 3) {
  const normalized = headers.map(normalizeHeader);
  return normalized
    .map((header, index) => ({ header, index }))
    .filter(({ header }) => patterns.some((pattern) => pattern.test(header)))
    .map(({ index }) => index)
    .slice(0, limit);
}

function parseNumber(value) {
  const raw = String(value ?? '').trim().replace(/\s+/g, '').replace(',', '.');
  if (!raw) return NaN;
  const number = Number(raw);
  return Number.isFinite(number) ? number : NaN;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function statusFor({ totalCells, emptyCells, occupiedCells }) {
  const rule = SLA_RULES.find((item) => item.totalCells === totalCells);

  if (!rule) {
    return {
      status: 'red',
      label: 'Нет правила',
      reason: `Нет SLA-правила для ${totalCells} ячеек`,
    };
  }

  if (emptyCells <= 0) {
    return {
      status: 'green',
      label: 'Полный',
      reason: 'Пустых ячеек нет',
    };
  }

  if (emptyCells >= rule.refillEmpty) {
    return {
      status: 'blue',
      label: 'Требует пополнения',
      reason: `Пустых ${emptyCells} из ${rule.refillEmpty}+ по правилу`,
    };
  }

  if (occupiedCells <= 0) {
    return {
      status: 'red',
      label: 'Критично пустой',
      reason: 'Нет занятых ячеек',
    };
  }

  return {
    status: 'yellow',
    label: 'Норма',
    reason: `Пустых ${emptyCells}, порог пополнения ${rule.refillEmpty}`,
  };
}

function colorForStatus(status) {
  return ({
    red: '#ef4444',
    green: '#22c55e',
    yellow: '#facc15',
    blue: '#2563eb',
  })[status] || '#64748b';
}

function buildAvailabilityMapFromBuffer(buffer, options = {}) {
  const parsed = parseCsvBuffer(buffer, { headers: true });
  const headers = parsed.headers || [];

  /*
    ОБЯЗАТЕЛЬНЫЕ КОЛОНКИ

    CellsTotal          — всего ячеек
    FreeCellsCount      — свободных / пустых ячеек
    LocationLatitude    — широта
    LocationLongitude   — долгота

    Эти 4 колонки обязательны.
    Остальные колонки ниже — необязательные.
  */

  const totalIdx = findColumn(headers, [
    /^cellstotal$/,
    /^cells total$/,
  ]);

  const emptyIdx = findColumn(headers, [
    /^freecellscount$/,
    /^free cells count$/,
  ]);

  const latIdx = findColumn(headers, [
    /^locationlatitude$/,
    /^location latitude$/,
  ]);

  const lonIdx = findColumn(headers, [
    /^locationlongitude$/,
    /^location longitude$/,
  ]);

  /*
    НЕОБЯЗАТЕЛЬНЫЕ КОЛОНКИ

    Если они есть — используем.
    Если их нет — файл всё равно должен работать.
  */

  const occupiedIdx = findColumn(headers, [
    /^occupiedcellscount$/,
    /^occupied cells count$/,
    /^busycellscount$/,
    /^busy cells count$/,
    /^занят/,
    /занят.*яч/,
    /occupied/,
    /busy/,
    /пол.*яч/,
  ]);

  const cityIdx = findColumn(headers, [
    /^city$/,
    /^locationcity$/,
    /^location city$/,
    /город/,
    /city/,
    /регион/,
  ]);

  const titleIdx = findColumn(headers, [
    /^address$/,
    /^locationaddress$/,
    /^location address$/,
    /^name$/,
    /^locationname$/,
    /^location name$/,
    /адрес/,
    /локац/,
    /точк/,
    /place/,
    /address/,
    /назван/,
  ]);

  const displayColumnIndexes = findOptionalColumns(headers, [
    /^address$/,
    /^locationaddress$/,
    /^location address$/,
    /^name$/,
    /^locationname$/,
    /^location name$/,
    /^city$/,
    /^locationcity$/,
    /^location city$/,
    /адрес/,
    /локац/,
    /точк/,
    /place/,
    /address/,
    /назван/,
    /район/,
    /кластер/,
  ], 4);

  const polygon = readPolygon(String(options.polygon || ''), options.polygonsDir);
  const selectedPolygon = polygon?.name || '';
  const selectedPolygonGeometry = polygon?.geometry || null;

  const missingColumns = [];

  if (totalIdx < 0) missingColumns.push('обязательная колонка CellsTotal');
  if (emptyIdx < 0) missingColumns.push('обязательная колонка FreeCellsCount');
  if (latIdx < 0) missingColumns.push('обязательная колонка LocationLatitude');
  if (lonIdx < 0) missingColumns.push('обязательная колонка LocationLongitude');

  const allowedCities = Array.isArray(options.allowedCities)
    ? options.allowedCities.map((city) => String(city || '').trim()).filter(Boolean)
    : [];

  const allowedCitySet = allowedCities.length && cityIdx >= 0
    ? new Set(allowedCities.map(cityKey))
    : null;

  const cityStats = {
    totalRows: parsed.rows.length,
    filteredByCity: 0,
    unknownCity: 0,
  };

  const errors = [];
  const points = [];
  const skippedReasonStats = { city_scope: 0, unknown_city: 0, outside_polygon: 0, invalid_row: 0 };
  const debug = options.debug === true || String(options.debug || '').toLowerCase() === 'true';

  if (!missingColumns.length) {
    parsed.rows.forEach((row) => {
      const values = row.values || [];

      const city = cityIdx >= 0 ? String(values[cityIdx] || '').trim() : '';

      if (!city && cityIdx >= 0) {
        cityStats.unknownCity += 1;
        skippedReasonStats.unknown_city += 1;
      }

      if (allowedCitySet && !allowedCitySet.has(cityKey(city))) {
        cityStats.filteredByCity += 1;
        skippedReasonStats.city_scope += 1;
        return;
      }

      const lat = parseNumber(values[latIdx]);
      const lon = parseNumber(values[lonIdx]);

      const parsedTotal = Math.round(parseNumber(values[totalIdx]));
      const parsedEmpty = Math.round(parseNumber(values[emptyIdx]));
      const parsedOccupied = occupiedIdx >= 0 ? Math.round(parseNumber(values[occupiedIdx])) : NaN;

      const totalCells = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : NaN;
      const emptyCells = Number.isFinite(parsedEmpty) && parsedEmpty >= 0 ? parsedEmpty : NaN;

      const occupiedCells = Number.isFinite(parsedOccupied) && parsedOccupied >= 0
        ? parsedOccupied
        : Math.max(0, totalCells - emptyCells);

      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        errors.push({
          row: row.rowNumber,
          reason: 'Некорректные координаты',
          code: 'invalid_row',
        });
        skippedReasonStats.invalid_row += 1;
        return;
      }

      if (!Number.isFinite(totalCells) || totalCells <= 0) {
        errors.push({
          row: row.rowNumber,
          reason: 'Некорректное значение CellsTotal',
          code: 'invalid_row',
        });
        skippedReasonStats.invalid_row += 1;
        return;
      }

      if (!Number.isFinite(emptyCells) || emptyCells < 0) {
        errors.push({
          row: row.rowNumber,
          reason: 'Некорректное значение FreeCellsCount',
          code: 'invalid_row',
        });
        skippedReasonStats.invalid_row += 1;
        return;
      }

      const safeEmpty = clamp(emptyCells, 0, totalCells);
      const safeOccupied = clamp(occupiedCells, 0, totalCells);

      const actualSla = totalCells ? (safeOccupied / totalCells) * 100 : 0;
      const roundedSla = roundSla(actualSla);

      if (!pointInPolygonGeometry(lon, lat, selectedPolygonGeometry)) {
        skippedReasonStats.outside_polygon += 1;
        return;
      }

      const status = statusFor({
        totalCells,
        emptyCells: safeEmpty,
        occupiedCells: safeOccupied,
      });

      const rule = SLA_RULES.find((item) => item.totalCells === totalCells) || null;

      const displayFields = displayColumnIndexes
        .map((index) => ({
          name: headers[index],
          value: String(values[index] || '').trim(),
        }))
        .filter((item) => item.value);

      points.push({
        row: row.rowNumber,

        title: titleIdx >= 0 ? String(values[titleIdx] || '').trim() : '',
        city,

        lat,
        lon,

        totalCells,
        emptyCells: safeEmpty,
        occupiedCells: safeOccupied,

        actualSla: Number(actualSla.toFixed(2)),
        roundedSla: rule?.roundedSlaAtRule ?? roundedSla,

        displayFields,

        ruleEmpty: rule?.refillEmpty ?? null,
        ruleRoundedSla: rule?.roundedSlaAtRule ?? null,

        status: status.status,
        label: status.label,
        reason: status.reason,
        color: colorForStatus(status.status),
      });
    });
  }

  const stats = points.reduce((acc, point) => {
    acc.total += 1;
    acc.emptyCells += point.emptyCells;
    acc.occupiedCells += point.occupiedCells;
    acc.totalCells += point.totalCells;
    acc[point.status] = (acc[point.status] || 0) + 1;
    return acc;
  }, {
    total: 0,
    totalCells: 0,
    emptyCells: 0,
    occupiedCells: 0,
    red: 0,
    green: 0,
    yellow: 0,
    blue: 0,
  });

  stats.actualSla = stats.totalCells
    ? Number(((stats.occupiedCells / stats.totalCells) * 100).toFixed(2))
    : 0;

  stats.roundedSla = roundSla(stats.actualSla);

  return {
    success: !missingColumns.length,

    delimiter: parsed.delimiter,
    headers,

    missingColumns,

    uploadedRows: parsed.rows.length,
    parsedPoints: points.length,
    skippedRows: errors.length,

    errors: errors.slice(0, 50),

    points,
    stats,
    rules: SLA_RULES,

    selectedPolygon,
    selectedPolygonGeometry,

    cityScope: allowedCities,
    cityStats,
    ...(debug ? { debug: { skippedReasonStats } } : {}),
  };
}

module.exports = {
  SLA_RULES,
  roundSla,
  buildAvailabilityMapFromBuffer,
  statusFor,
};