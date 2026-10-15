const fs = require('fs');
const path = require('path');
const { TextDecoder } = require('util');
const { recordOperationDuration } = require('./observability');

const CSV_FILE_CACHE_LIMIT = Number(process.env.CSV_FILE_CACHE_LIMIT || 8);
const csvFileCache = new Map();

function decodeCsvBuffer(buffer) {
  if (!buffer || !buffer.length) return '';
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) return buffer.subarray(3).toString('utf8');
  if (buffer.subarray(0, Math.min(buffer.length, 200)).includes(0)) return new TextDecoder('utf-16le').decode(buffer);
  return buffer.toString('utf8');
}

function splitRows(text) {
  const source = String(text || '').replace(/^\uFEFF/, '');
  const rows = []; let start = 0, quoted = false;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '"') {
      if (quoted && source[i + 1] === '"') { i++; continue; }
      quoted = !quoted;
    } else if (!quoted && (source[i] === '\n' || source[i] === '\r')) {
      const row = source.slice(start, i);
      if (row.trim()) rows.push(row);
      if (source[i] === '\r' && source[i + 1] === '\n') i++;
      start = i + 1;
    }
  }
  if (quoted) throw new Error('CSV: незакрытая кавычка');
  const last = source.slice(start); if (last.trim()) rows.push(last);
  return rows;
}

function parseDelimitedLine(line, delimiter) {
  const cells = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];
    if (char === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      cells.push(cell);
      cell = '';
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  return cells.map((value) => value.trim());
}

function detectDelimiter(line) {
  const variants = [',', ';', '\t'];
  return variants
    .map((delimiter) => ({ delimiter, count: parseDelimitedLine(String(line || ''), delimiter).length }))
    .sort((a, b) => b.count - a.count)[0]?.delimiter || ',';
}

function parseCsvText(text, { delimiter = null, headers = true } = {}) {
  const rows = splitRows(text);
  if (!rows.length) return { headers: [], rows: [], delimiter: delimiter || ',' };
  const selectedDelimiter = delimiter || detectDelimiter(rows[0]);
  const first = parseDelimitedLine(rows[0], selectedDelimiter);
  const dataLines = headers ? rows.slice(1) : rows;
  const parsedRows = dataLines.map((line, index) => {
    const values = parseDelimitedLine(line, selectedDelimiter);
    if (!headers) return { rowNumber: index + 1, values };
    const object = {};
    first.forEach((header, columnIndex) => { object[header] = values[columnIndex] ?? ''; });
    return { rowNumber: index + 2, values, object };
  });
  return { headers: headers ? first : [], rows: parsedRows, delimiter: selectedDelimiter };
}

function parseCsvBuffer(buffer, options = {}) {
  const startedAt = process.hrtime.bigint();
  try {
    return parseCsvText(decodeCsvBuffer(buffer), options);
  } finally {
    recordOperationDuration('csv.parse_buffer', startedAt, { bytes: buffer?.length || 0 });
  }
}

function parseCsvFile(filePath, options = {}) {
  const startedAt = process.hrtime.bigint();
  try {
    return parseCsvBuffer(fs.readFileSync(filePath), options);
  } finally {
    recordOperationDuration('csv.parse_file', startedAt, { fileName: filePath ? path.basename(String(filePath)) : '' });
  }
}

function csvCacheKey(filePath, options = {}) {
  const stat = fs.statSync(filePath);
  return JSON.stringify({
    filePath: path.resolve(filePath),
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
    delimiter: options.delimiter || null,
    headers: options.headers !== false
  });
}

function rememberCsvCacheEntry(key, value) {
  csvFileCache.set(key, value);
  while (csvFileCache.size > CSV_FILE_CACHE_LIMIT) {
    const oldest = csvFileCache.keys().next().value;
    csvFileCache.delete(oldest);
  }
  return value;
}

function parseCsvFileCached(filePath, options = {}) {
  const startedAt = process.hrtime.bigint();
  const key = csvCacheKey(filePath, options);
  const fileName = filePath ? path.basename(String(filePath)) : '';
  if (csvFileCache.has(key)) {
    const cached = csvFileCache.get(key);
    csvFileCache.delete(key);
    csvFileCache.set(key, cached);
    recordOperationDuration('csv.parse_file_cache_hit', startedAt, { fileName });
    return cached;
  }
  try {
    return rememberCsvCacheEntry(key, parseCsvBuffer(fs.readFileSync(filePath), options));
  } finally {
    recordOperationDuration('csv.parse_file_cached', startedAt, { fileName });
  }
}

function clearCsvFileCache() {
  csvFileCache.clear();
}

function csvEscape(value, delimiter = ';') {
  let str = String(value ?? '');
  if (/^[=+\-@]/.test(str)) str = `'${str}`;
  const needsQuotes = str.includes('"') || str.includes('\n') || str.includes('\r') || str.includes(delimiter);
  return needsQuotes ? `"${str.replace(/"/g, '""')}"` : str;
}

function buildCsv(headers, rows, { delimiter = ';', bom = true } = {}) {
  const lines = [headers.map((header) => csvEscape(header, delimiter)).join(delimiter)];
  rows.forEach((row) => {
    const values = Array.isArray(row) ? row : headers.map((header) => row[header]);
    lines.push(values.map((value) => csvEscape(value, delimiter)).join(delimiter));
  });
  return `${bom ? '\uFEFF' : ''}${lines.join('\n')}`;
}

function createImportError(row, column, value, reason) {
  return { row, column, value: value ?? '', reason };
}

function validateRequiredColumns(headers, requiredColumns) {
  const normalized = new Set(headers.map((header) => String(header || '').trim().toLowerCase()));
  return requiredColumns
    .filter((column) => !normalized.has(String(column).trim().toLowerCase()))
    .map((column) => createImportError(1, column, '', 'Обязательная колонка отсутствует'));
}

function csvTemplate(headers, sampleRows = [], options = {}) {
  return buildCsv(headers, sampleRows, options);
}

module.exports = {
  decodeCsvBuffer,
  splitRows,
  parseDelimitedLine,
  detectDelimiter,
  parseCsvText,
  parseCsvBuffer,
  parseCsvFile,
  parseCsvFileCached,
  clearCsvFileCache,
  csvEscape,
  buildCsv,
  createImportError,
  validateRequiredColumns,
  csvTemplate
};
