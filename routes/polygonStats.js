const express = require('express');
const nrpRepository = require('../services/nrpRepository');
const authService = require('../services/authService');
const canAccessCity = authService.canAccessCity || (() => true);
const cityScopeForQuery = authService.cityScopeForQuery || (() => []);
const { listCities, resolveCity } = require('../services/cityDirectory');

const polygonStatsService = require('../services/polygonStatsService');
const {
  buildPolygonStats,
  buildPolygonStatsHistoryViewAsync,
  buildPolygonStatsMonthlyAverageViewAsync,
  listPolygonFiles,
  recordPolygonStatsMonthlyAverageAsync,
  recordPolygonStatsSnapshotAsync
} = polygonStatsService;
const resolveCityDataDir = polygonStatsService.resolveCityDataDir || ((dataDir) => dataDir);
const resolveCityPolygonsDir = polygonStatsService.resolveCityPolygonsDir || ((polygonsDir) => polygonsDir);

const router = express.Router();
const PUBLIC_MAP_POLYGON = 'Корецкий';
const PUBLIC_MAP_CACHE_TTL_MS = Number(process.env.POLYGON_STATS_PUBLIC_MAP_CACHE_TTL_MS || 60 * 1000);
const publicMapCache = new Map();


function requestedCity(req) {
  const scope = cityScopeForQuery(req.authUser);
  const requested = resolveCity(req.query.city || req.body?.city || scope[0] || 'Москва');
  if (!canAccessCity(req.authUser, requested)) {
    const error = new Error('Нет доступа к статистике полигонов выбранного города');
    error.status = 403;
    throw error;
  }
  return requested;
}

function cityOptions(req) {
  const city = requestedCity(req);
  const dataDir = resolveCityDataDir(req.app.locals.polygonStatsDataDir, city);
  const polygonsDir = resolveCityPolygonsDir(req.app.locals.polygonStatsPolygonsDir, req.app.locals.polygonStatsDataDir, city);
  return { city, dataDir, polygonsDir };
}

function allowedCities(req) {
  const scope = cityScopeForQuery(req.authUser);
  const names = scope.length ? scope : listCities().filter((city) => city.isActive !== false).map((city) => city.name);
  return names.filter((city) => canAccessCity(req.authUser, city));
}

function polygonStatsOptions(req) {
  const cityConfig = cityOptions(req);
  return {
    city: cityConfig.city,
    dataDir: cityConfig.dataDir,
    polygonsDir: cityConfig.polygonsDir,
    historyPath: req.app.locals.polygonStatsHistoryPath,
    monthlyPath: req.app.locals.polygonStatsMonthlyAveragesPath
  };
}

router.get('/polygons', (req, res) => {
  try {
    const cityConfig = cityOptions(req);
    res.json({ city: cityConfig.city, cities: allowedCities(req), polygons: listPolygonFiles(cityConfig.polygonsDir, cityConfig.dataDir, cityConfig.city) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});


function publicState(item) {
  if (item.status === 'not_responding') return 'offline';
  if (item.isFull) return 'full';
  if (item.isEmpty) return 'empty';
  return 'partial';
}

function publicMachineMatchesState(item, state) {
  if (state === 'empty') return item.isEmpty;
  if (state === 'full') return item.isFull;
  if (state === 'offline') return item.status === 'not_responding' && item.isOfflineOver24h === true;
  if (state === 'problem') return item.isEmpty || item.isFull || (item.status === 'not_responding' && item.isOfflineOver24h === true);
  return true;
}

function publicMapPolygon(polygonsDir) {
  const polygons = listPolygonFiles(polygonsDir);
  return polygons.find((name) => String(name || '').toLowerCase() === PUBLIC_MAP_POLYGON.toLowerCase())
    || polygons.find((name) => String(name || '').toLowerCase().includes(PUBLIC_MAP_POLYGON.toLowerCase()))
    || PUBLIC_MAP_POLYGON;
}

function publicMachinePayload(item) {
  return {
    displayNumber: item.displayNumber,
    placeName: item.placeName,
    address: item.address,
    status: item.status,
    state: publicState(item),
    totalCells: item.totalCells,
    freeCells: item.freeCells,
    dustPercent: item.dustPercent,
    isEmpty: item.isEmpty,
    isFull: item.isFull,
    isOfflineOver24h: item.isOfflineOver24h,
    offlineHours: item.offlineHours,
    lat: item.lat,
    lon: item.lon
  };
}

function publicMapCacheKey(req, state) {
  return JSON.stringify({
    state,
    city: requestedCity(req),
    dataDir: req.app.locals.polygonStatsDataDir || '',
    polygonsDir: req.app.locals.polygonStatsPolygonsDir || '',
    polygon: PUBLIC_MAP_POLYGON,
  });
}

function publicMapCacheMeta(hit, generatedAt, now = Date.now()) {
  const generatedMs = Date.parse(generatedAt) || now;
  return {
    hit,
    generatedAt,
    ttlSeconds: Math.max(0, Math.round(PUBLIC_MAP_CACHE_TTL_MS / 1000)),
    ageSeconds: Math.max(0, Math.floor((now - generatedMs) / 1000)),
  };
}

function readPublicMapCache(key, now = Date.now()) {
  const cached = publicMapCache.get(key);
  if (!cached) return null;
  if (cached.expiresAt <= now) {
    publicMapCache.delete(key);
    return null;
  }
  return { ...cached.payload, cache: publicMapCacheMeta(true, cached.generatedAt, now) };
}

function writePublicMapCache(key, payload, now = Date.now()) {
  const generatedAt = new Date(now).toISOString();
  const response = { ...payload, cache: publicMapCacheMeta(false, generatedAt, now) };
  if (PUBLIC_MAP_CACHE_TTL_MS > 0) {
    publicMapCache.set(key, { payload, generatedAt, expiresAt: now + PUBLIC_MAP_CACHE_TTL_MS });
  }
  return response;
}

async function buildPublicMapPayload(req, state) {
  const cityConfig = cityOptions(req);
  const data = buildPolygonStats({
    polygon: publicMapPolygon(cityConfig.polygonsDir),
    city: cityConfig.city,
    dataDir: cityConfig.dataDir,
    polygonsDir: cityConfig.polygonsDir,
    includeMachines: true,
    machinesLimit: 0
  });
  const nrpNumbers = new Set((await nrpRepository.listActiveRecords({ sorted: false })).map((record) => String(record.displayNumber || '').trim()).filter(Boolean));
  const machines = (data.machines || [])
    .filter((item) => Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lon)))
    .filter((item) => !nrpNumbers.has(String(item.displayNumber || '').trim()))
    .filter((item) => publicMachineMatchesState(item, state))
    .map(publicMachinePayload);
  return {
    success: true,
    vendingsFile: data.vendingsFile,
    selectedPolygon: data.selectedPolygon,
    excludedNrpCount: (data.machines || []).filter((item) => nrpNumbers.has(String(item.displayNumber || '').trim())).length,
    count: machines.length,
    machines
  };
}

router.get('/public-map', async (req, res) => {
  try {
    const state = String(req.query.state || 'problem');
    const cacheKey = publicMapCacheKey(req, state);
    const cached = readPublicMapCache(cacheKey);
    if (cached) return res.json(cached);
    return res.json(writePublicMapCache(cacheKey, await buildPublicMapPayload(req, state)));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/summary', (req, res) => {
  try {
    res.json(buildPolygonStats({
      polygon: String(req.query.polygon || ''),
      ...cityOptions(req),
      includeMachines: false
    }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/machines', (req, res) => {
  try {
    res.json(buildPolygonStats({
      polygon: String(req.query.polygon || ''),
      ...cityOptions(req),
      includeMachines: true
    }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/history', async (req, res) => {
  try {
    res.json(await buildPolygonStatsHistoryViewAsync({
      polygon: String(req.query.polygon || ''),
      ...cityOptions(req),
      historyPath: req.app.locals.polygonStatsHistoryPath,
      limit: req.query.limit
    }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});


router.get('/monthly-average', async (req, res) => {
  try {
    res.json(await buildPolygonStatsMonthlyAverageViewAsync({
      polygon: String(req.query.polygon || ''),
      ...cityOptions(req),
      month: String(req.query.month || ''),
      monthlyPath: req.app.locals.polygonStatsMonthlyAveragesPath
    }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/monthly-average', async (req, res) => {
  try {
    const result = await recordPolygonStatsMonthlyAverageAsync(polygonStatsOptions(req));
    res.json({ success: true, average: result.average, storage: result.storage });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/snapshot', async (req, res) => {
  try {
    const result = await recordPolygonStatsSnapshotAsync(polygonStatsOptions(req));
    res.json({ success: true, snapshot: result.snapshot, storage: result.storage });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;
