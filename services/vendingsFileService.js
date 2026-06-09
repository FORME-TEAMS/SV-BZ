const fs = require('fs');
const path = require('path');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const MAP_EXPORT_FILE = 'vendings_map_export_ru.csv';

function isVendingsCsvName(name = '') {
  const fileName = path.basename(String(name || ''));
  if (!/\.csv$/i.test(fileName)) return false;
  if (fileName.toLowerCase() === MAP_EXPORT_FILE) return false;
  return /^vendings(?:\.csv|\s*\(\d+\)\.csv|_\d{4}_\d{2}_\d{2}T\d{2}_\d{2}_\d{2}\.csv)$/i.test(fileName);
}

function fileMeta(dataDir, name) {
  const fullPath = path.join(dataDir, name);
  const stat = fs.statSync(fullPath);
  return { name, fullPath, mtimeMs: stat.mtimeMs };
}

function compareNewestFirst(a, b) {
  const mtimeDiff = Number(b.mtimeMs || 0) - Number(a.mtimeMs || 0);
  if (mtimeDiff) return mtimeDiff;
  return String(b.name || '').localeCompare(String(a.name || ''), 'ru', { numeric: true, sensitivity: 'base' });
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
  DEFAULT_DATA_DIR,
  isVendingsCsvName,
  listVendingsCsvFiles,
  listVendingsFileNames,
  pickLatestVendingsFile
};
