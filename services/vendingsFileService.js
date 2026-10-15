const fs = require('fs');
const path = require('path');
const { franchiseeIdForDataDir } = require('./franchiseDirectory');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const MAP_EXPORT_FILE = 'vendings_map_export_ru.csv';
const BASE_VENDINGS_FILE = 'vending.csv';

function vendingsSequence(name = '') {
  const fileName = path.basename(String(name || ''));
  if (!/\.csv$/i.test(fileName)) return null;
  if (fileName.toLowerCase() === MAP_EXPORT_FILE) return null;
  if (/^vendings?\.csv$/i.test(fileName)) return 0;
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
  if (a.name === BASE_VENDINGS_FILE) return -1;
  if (b.name === BASE_VENDINGS_FILE) return 1;
  const sequenceDiff = Number(b.sequence || 0) - Number(a.sequence || 0);
  if (sequenceDiff) return sequenceDiff;
  return String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true, sensitivity: 'base' });
}

function vendingsSourceDir(dataDir = DEFAULT_DATA_DIR) {
  return franchiseeIdForDataDir(dataDir) ? path.dirname(dataDir) : dataDir;
}

function listVendingsCsvFiles(dataDir = DEFAULT_DATA_DIR) {
  dataDir = vendingsSourceDir(dataDir);
  if (!fs.existsSync(dataDir)) return [];
  return fs.readdirSync(dataDir)
    .filter(isVendingsCsvName)
    .map((name) => fileMeta(dataDir, name))
    .sort(compareNewestFirst);
}

function listVendingsFileNames(dataDir = DEFAULT_DATA_DIR) {
  return listVendingsCsvFiles(dataDir).map((file) => file.name);
}

const sourceSelectionCache = new Map();
function pickLatestVendingsFile(dataDir = DEFAULT_DATA_DIR) {
  const directory = vendingsSourceDir(dataDir);
  if (!fs.existsSync(directory)) return null;
  const stat = fs.statSync(directory), version = stat.mtimeMs + ':' + stat.ctimeMs;
  const previous = sourceSelectionCache.get(directory);
  let selected;
  if (previous?.version === version && (!previous.file || fs.existsSync(previous.file.fullPath))) selected = previous.file;
  else {
    selected = listVendingsCsvFiles(directory)[0] || null;
    if (sourceSelectionCache.size > 32) sourceSelectionCache.clear();
    sourceSelectionCache.set(directory, { version, file: selected });
  }
  return selected ? fileMeta(directory, selected.name) : null;
}


function describeVendingsSource(dataDir = DEFAULT_DATA_DIR) {
  const files = listVendingsCsvFiles(dataDir).map((file) => ({
    name: file.name,
    sequence: file.sequence,
    mtimeMs: file.mtimeMs,
    mtime: new Date(file.mtimeMs).toISOString(),
    isActive: false,
  }));
  if (files[0]) files[0].isActive = true;
  return {
    dataDir: vendingsSourceDir(dataDir),
    requestedDataDir: dataDir,
    found: files.length > 0,
    active: files[0] || null,
    files,
    naming: 'vending.csv — основной файл; если его нет, используется vendings.csv или наибольший vendings (N).csv',
  };
}

module.exports = {
  BASE_VENDINGS_FILE,
  describeVendingsSource,
  DEFAULT_DATA_DIR,
  isVendingsCsvName,
  listVendingsCsvFiles,
  listVendingsFileNames,
  pickLatestVendingsFile,
  vendingsSourceDir,
  vendingsSequence
};

