const fs = require('fs');
const path = require('path');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const MAP_EXPORT_FILE = 'vendings_map_export_ru.csv';
const BASE_VENDINGS_FILE = 'vendings.csv';

function vendingsSequence(name = '') {
  const fileName = path.basename(String(name || ''));
  if (!/\.csv$/i.test(fileName)) return null;
  if (fileName.toLowerCase() === MAP_EXPORT_FILE) return null;
  if (/^vendings\.csv$/i.test(fileName)) return 0;
  const match = fileName.match(/^vendings \((\d+)\)\.csv$/i);
  if (!match) return null;
  return Number(match[1]);
}

function isVendingsCsvName(name = '') {
  return vendingsSequence(name) !== null;
}

function fileMeta(dataDir, name) {
  const fullPath = path.join(dataDir, name);
  const stat = fs.statSync(fullPath);
  return { name, fullPath, mtimeMs: stat.mtimeMs, sequence: vendingsSequence(name) };
}

function compareNewestFirst(a, b) {
  const sequenceDiff = Number(b.sequence || 0) - Number(a.sequence || 0);
  if (sequenceDiff) return sequenceDiff;
  return String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true, sensitivity: 'base' });
}

function listVendingsCsvFiles(dataDir = DEFAULT_DATA_DIR) {
  if (!fs.existsSync(dataDir)) return [];
  return fs.readdirSync(dataDir)
    .filter(isVendingsCsvName)
    .map((name) => fileMeta(dataDir, name))
    .sort(compareNewestFirst);
}

function listVendingsFileNames(dataDir = DEFAULT_DATA_DIR) {
  return listVendingsCsvFiles(dataDir).map((file) => file.name);
}

function pickLatestVendingsFile(dataDir = DEFAULT_DATA_DIR) {
  return listVendingsCsvFiles(dataDir)[0] || null;
}

module.exports = {
  BASE_VENDINGS_FILE,
  DEFAULT_DATA_DIR,
  isVendingsCsvName,
  listVendingsCsvFiles,
  listVendingsFileNames,
  pickLatestVendingsFile,
  vendingsSequence
};
