const fs = require('fs');
const readline = require('readline');
const { detectDelimiter, parseDelimitedLine } = require('./csvService');

function normalizeDisplayNumber(value = '') {
  return String(value || '').trim().replace(/\.0+$/, '').replace(/\s+/g, '').replace(/^#/, '');
}

function headerIndex(headers, names, fallback) {
  const normalized = headers.map((value) => String(value || '').replace(/^\uFEFF/, '').trim().toLowerCase());
  const index = normalized.findIndex((value) => names.includes(value));
  return index >= 0 ? index : fallback;
}

function parseDelimitedPrefix(line, delimiter, lastIndex) {
  const values = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"') {
      if (quoted && next === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      values.push(value.trim());
      value = '';
      if (values.length > lastIndex) return values;
    } else {
      value += char;
    }
  }
  values.push(value.trim());
  return values;
}

async function readVendingStatusesForDisplays(filePath, displayNumbers = []) {
  const wanted = new Set([...displayNumbers].map(normalizeDisplayNumber).filter(Boolean));
  const rows = [];
  if (!wanted.size || !filePath || !fs.existsSync(filePath)) return rows;
  const input = fs.createReadStream(filePath);
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let delimiter = ',';
  let displayIndex = 2;
  let statusIndex = 8;
  let cityIndex = 22;
  let lastIndex = 22;
  let headerRead = false;
  try {
    for await (const line of lines) {
      if (!headerRead) {
        if (!String(line || '').trim()) continue;
        delimiter = detectDelimiter(line);
        const headers = parseDelimitedLine(String(line).replace(/^\uFEFF/, ''), delimiter);
        displayIndex = headerIndex(headers, ['displaynumber', 'display_number'], 2);
        statusIndex = headerIndex(headers, ['status', 'статус'], 8);
        cityIndex = headerIndex(headers, ['city', 'город'], 22);
        lastIndex = Math.max(displayIndex, statusIndex, cityIndex);
        headerRead = true;
        continue;
      }
      const values = parseDelimitedPrefix(line, delimiter, lastIndex);
      const displayNumber = normalizeDisplayNumber(values[displayIndex]);
      if (!wanted.has(displayNumber)) continue;
      const status = String(values[statusIndex] || '').trim().toLowerCase();
      if (!status) continue;
      rows.push({ displayNumber, status, city: String(values[cityIndex] || '').trim() });
      wanted.delete(displayNumber);
      if (!wanted.size) break;
    }
  } finally {
    lines.close();
    input.destroy();
  }
  return rows;
}

module.exports = { normalizeDisplayNumber, parseDelimitedPrefix, readVendingStatusesForDisplays };
