const fs = require('fs');
const path = require('path');
const { decodeCsvBuffer, parseCsvText } = require('./csvService');
const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
let cache = { key: '', data: null, ts: 0 };

function parseOperationsFileMeta(name) {
  const match = String(name || '').match(/operations_export_(\d{4})_(\d{2})_(\d{2})T(\d{2})_(\d{2})_(\d{2})/);
  if (!match) return { name, isoDate: '', displayDate: name };
  const [, y, m, d, hh, mm, ss] = match;
  return { name, isoDate: `${y}-${m}-${d}T${hh}:${mm}:${ss}Z`, displayDate: `${d}.${m}.${y} ${hh}:${mm}` };
}


function listOperationsFiles(dataDir = DEFAULT_DATA_DIR) {
  if (!fs.existsSync(dataDir)) return [];
  return fs.readdirSync(dataDir).filter((name) => /^operations_export_.*\.csv$/i.test(name)).sort().reverse();
}
function pickOperationsFile(fileName = '', dataDir = DEFAULT_DATA_DIR) {
  const files = listOperationsFiles(dataDir);
  if (!files.length) return null;
  if (fileName && files.includes(fileName)) return { name: fileName, fullPath: path.join(dataDir, fileName) };
  return { name: files[0], fullPath: path.join(dataDir, files[0]) };
}
function parseRows(filePath) { const text = decodeCsvBuffer(fs.readFileSync(filePath)); return parseCsvText(text, { headers: false }).rows.map((r) => r.values || []); }
function normalizeNum(v) { return String(v || '').trim().replace(',', '.'); }

function buildOperationsHeatmap(fileName = '', options = {}) {
  const dataDir = options.dataDir || DEFAULT_DATA_DIR;
  const selected = pickOperationsFile(fileName, dataDir);
  const vendingsFile = path.join(dataDir, 'vendings.csv');
  if (!selected) throw new Error('Файл operations_export_*.csv не найден в /data');
  if (!fs.existsSync(vendingsFile)) throw new Error('Файл vendings.csv не найден в /data');
  const cacheKey = `${selected.name}:${fs.statSync(selected.fullPath).mtimeMs}:${fs.statSync(vendingsFile).mtimeMs}`;
  if (cache.data && cache.key === cacheKey && Date.now() - cache.ts < 60_000) return cache.data;

  const operationsRows = parseRows(selected.fullPath);
  const vendingRows = parseRows(vendingsFile);
  const counts = new Map();
  operationsRows.forEach((cells) => { const n = String(cells[6] || '').trim(); if (!n || /номер|аппарат/i.test(n)) return; counts.set(n, (counts.get(n) || 0) + 1); });
  const coords = new Map();
  vendingRows.forEach((cells) => { const n = String(cells[2] || '').trim(); const lat = Number(normalizeNum(cells[20])); const lon = Number(normalizeNum(cells[21])); if (!n || Number.isNaN(lat) || Number.isNaN(lon)) return; coords.set(n, { lat, lon }); });
  const points = [];
  counts.forEach((count, displayNumber) => { const c = coords.get(displayNumber); if (!c) return; points.push({ displayNumber, count, lat: c.lat, lon: c.lon }); });
  const maxCount = points.reduce((max, item) => Math.max(max, item.count), 0);
  const data = { operationsFile: selected.name, files: listOperationsFiles(dataDir), vendingsFile: 'vendings.csv', totalOperations: Array.from(counts.values()).reduce((a,b)=>a+b,0), matchedPoints: points.length, maxCount, points };
  cache = { key: cacheKey, data, ts: Date.now() };
  return data;
}
module.exports = { buildOperationsHeatmap, listOperationsFiles, parseOperationsFileMeta };
