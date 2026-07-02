const express = require('express');
const fs = require('fs');
const path = require('path');
const { parseCsvFile } = require('../services/csvService');
const { pickLatestVendingsFile } = require('../services/vendingsFileService');
const { parseVendingsForPolygonStats, resolveCityPolygonsDir } = require('../services/polygonStatsService');
const { readPolygon, pointInPolygonGeometry, listPolygonFiles } = require('../services/heatmapService');
const { resolveCity } = require('../services/cityDirectory');
const { readNrpRecords } = require('../services/nrpService');

const router = express.Router();
const DEFAULT_CITY = 'Москва';
const DEFAULT_POLYGON = 'Катки';
const TASK_TYPE_LABELS = new Map([
  ['charging_search', 'Поиск зарядки'],
  ['nrp', 'NRP'],
  ['device_diagnostics', 'Диагностика аппарата'],
  ['wrapping_and_branding', 'Оклейка и брейдинг'],
  ['modular_repair', 'Модульный ремонт'],
  ['charging_diagnostics', 'Диагностика зарядки']
]);

function normalizeText(value = '') {
  const text = String(value ?? '').trim();
  return text === '<nil>' ? '' : text;
}

function normalizeNumberKey(value = '') {
  return String(value || '').trim().replace(/\.0+$/, '').replace(/\D+/g, '').replace(/^0+(?=\d)/, '') || String(value || '').trim().toLowerCase();
}

function requestedCity(req) {
  return resolveCity(req.query.city || DEFAULT_CITY) || DEFAULT_CITY;
}

function taskCsvPath(req) {
  const dataDir = req.app.locals.polygonStatsDataDir || path.join(process.cwd(), 'data');
  const configured = req.app.locals.tasksMapCsvPath;
  if (configured) return configured;
  const csv = path.join(dataDir, 'task.csv');
  if (fs.existsSync(csv)) return csv;
  return path.join(dataDir, 'task.cvs');
}

function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => String(value || '').trim().toLowerCase());
  const idx = normalized.findIndex((value) => patterns.some((pattern) => pattern.test(value)));
  return idx >= 0 ? idx : fallback;
}

function parseTaskDate(value = '') {
  const raw = normalizeText(value);
  if (!raw) return null;
  const date = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeTaskTypeFilter(value = '') {
  const normalized = String(value || '').trim().toLowerCase();
  return TASK_TYPE_LABELS.has(normalized) ? normalized : '';
}

function taskTypeOptions() {
  return Array.from(TASK_TYPE_LABELS.entries()).map(([value, label]) => ({ value, label }));
}

function taskAgeInfo(createdAt, now = new Date()) {
  if (!createdAt) return { ageDays: 0, color: 'red', severity: 'unknown' };
  const elapsed = Math.max(0, now.getTime() - createdAt.getTime());
  const ageDays = Math.max(1, Math.ceil(elapsed / 86400000));
  if (ageDays <= 1) return { ageDays, color: 'green', severity: 'one_day' };
  if (ageDays === 2) return { ageDays, color: 'yellow', severity: 'two_days' };
  return { ageDays, color: 'red', severity: 'three_days' };
}

function parseTasks(filePath, now = new Date()) {
  if (!filePath || !fs.existsSync(filePath)) return { rows: [], fileName: filePath ? path.basename(filePath) : 'task.csv', exists: false };
  const parsed = parseCsvFile(filePath, { headers: true });
  const headers = parsed.headers || [];
  const stationIdx = findHeaderIndex(headers, [/^station_id$/, /station.*id/, /аппарат/, /номер/], 4);
  const taskIdx = findHeaderIndex(headers, [/^task_id$/, /task.*id/, /задач/], 1);
  const statusIdx = findHeaderIndex(headers, [/^status_name$/, /status/, /статус/], 2);
  const typeIdx = findHeaderIndex(headers, [/^task_type$/, /type/, /тип/], 3);
  const commentIdx = findHeaderIndex(headers, [/^comment$/, /коммент/, /описан/], 6);
  const createdIdx = findHeaderIndex(headers, [/^utc_created_dttm$/, /created/, /создан/], 8);
  const closedIdx = findHeaderIndex(headers, [/^utc_closed_dttm$/, /closed/, /закрыт/], 10);
  const rows = (parsed.rows || []).map((row) => {
    const values = row.values || [];
    const createdAt = parseTaskDate(values[createdIdx]);
    const closedAt = parseTaskDate(values[closedIdx]);
    const age = taskAgeInfo(createdAt, now);
    return {
      taskId: normalizeText(values[taskIdx]),
      statusName: normalizeText(values[statusIdx]),
      taskType: normalizeText(values[typeIdx]).toLowerCase(),
      stationId: normalizeText(values[stationIdx]),
      comment: normalizeText(values[commentIdx]),
      createdAt: createdAt ? createdAt.toISOString() : '',
      closedAt: closedAt ? closedAt.toISOString() : '',
      ...age
    };
  }).filter((row) => row.stationId && !row.closedAt && !/^closed$/i.test(row.statusName));
  return { rows, fileName: path.basename(filePath), exists: true };
}

function taskPolygon(req, city) {
  const dataDir = req.app.locals.polygonStatsDataDir || path.join(process.cwd(), 'data');
  const polygonsRoot = req.app.locals.polygonStatsPolygonsDir || path.join(dataDir, 'polygons');
  const polygonsDir = resolveCityPolygonsDir(polygonsRoot, dataDir, city);
  const polygons = listPolygonFiles(polygonsDir);
  const requested = String(req.query.polygon || '').trim();
  const selectedName = requested
    ? (polygons.find((name) => name.toLowerCase() === requested.toLowerCase()) || polygons.find((name) => name.toLowerCase().includes(requested.toLowerCase())) || requested)
    : (polygons.find((name) => name.toLowerCase().includes(DEFAULT_POLYGON.toLowerCase())) || polygons[0] || '');
  const selected = selectedName ? readPolygon(selectedName, polygonsDir) : null;
  return { selectedName, selected };
}

async function nrpStationSet(req) {
  const localRecords = req.app.locals.tasksMapNrpRecords;
  try {
    const records = Array.isArray(localRecords) ? localRecords : await readNrpRecords();
    return new Set((records || []).map((record) => normalizeNumberKey(record.displayNumber)).filter(Boolean));
  } catch (error) {
    console.error('⚠️ Не удалось загрузить NRP для карты задач:', error.message);
    return new Set();
  }
}

function vendingsByStation(req) {
  const dataDir = req.app.locals.polygonStatsDataDir || path.join(process.cwd(), 'data');
  const selected = pickLatestVendingsFile(dataDir);
  const rows = selected?.fullPath ? parseVendingsForPolygonStats(selected.fullPath, { includeRawValues: false, cache: true }) : [];
  const map = new Map();
  for (const row of rows) {
    const key = normalizeNumberKey(row.displayNumber);
    if (key && !map.has(key)) map.set(key, row);
  }
  return { map, vendingsFile: selected?.name || '' };
}

router.get('/tasks', async (req, res) => {
  try {
    const city = requestedCity(req);
    const { selectedName, selected } = taskPolygon(req, city);
    const taskType = normalizeTaskTypeFilter(req.query.taskType);
    const taskFile = taskCsvPath(req);
    const parsedTasks = parseTasks(taskFile, req.app.locals.tasksMapNow || new Date());
    const filteredRows = taskType ? parsedTasks.rows.filter((task) => task.taskType === taskType) : parsedTasks.rows;
    const { map: vendings, vendingsFile } = vendingsByStation(req);
    const nrpStations = await nrpStationSet(req);
    let missingVendings = 0;
    let outsidePolygon = 0;
    let hiddenNrp = 0;
    const tasks = [];
    for (const task of filteredRows) {
      const stationKey = normalizeNumberKey(task.stationId);
      if (nrpStations.has(stationKey)) {
        hiddenNrp += 1;
        continue;
      }
      const vending = vendings.get(stationKey);
      if (!vending || !Number.isFinite(vending.lat) || !Number.isFinite(vending.lon)) {
        missingVendings += 1;
        continue;
      }
      if (selected && !pointInPolygonGeometry(vending.lon, vending.lat, selected.geometry)) {
        outsidePolygon += 1;
        continue;
      }
      tasks.push({
        ...task,
        displayNumber: vending.displayNumber || task.stationId,
        placeName: vending.placeName || vending.name || '',
        address: vending.address || '',
        lat: vending.lat,
        lon: vending.lon
      });
    }
    res.json({
      success: true,
      city,
      selectedPolygon: selectedName,
      taskType,
      taskTypes: taskTypeOptions(),
      taskFile: parsedTasks.fileName,
      vendingsFile,
      count: tasks.length,
      stats: {
        totalTasks: parsedTasks.rows.length,
        filteredTasks: filteredRows.length,
        visible: tasks.length,
        missingVendings,
        outsidePolygon,
        hiddenNrp,
        green: tasks.filter((item) => item.color === 'green').length,
        yellow: tasks.filter((item) => item.color === 'yellow').length,
        red: tasks.filter((item) => item.color === 'red').length
      },
      tasks
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;
