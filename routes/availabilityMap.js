const express = require('express');
const multer = require('multer');
const { buildAvailabilityMapFromBuffer, SLA_RULES } = require('../services/availabilityMapService');
const { listPolygonFiles } = require('../services/heatmapService');
const { cityScopeForQuery, canAccessCity } = require('../services/authService');
const { resolveCity } = require('../services/cityDirectory');
const { cityPolygonDir } = require('../services/polygonCityService');
const { timeAsyncOperation } = require('../services/observability');
const { logAudit } = require('../services/auditService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 120 * 1024 * 1024 } });

router.get('/criteria', (_req, res) => {
  res.json({ rules: SLA_RULES });
});

function requestedCity(req) {
  const scope = cityScopeForQuery(req.authUser);
  const city = resolveCity(req.query.city || req.body?.city || scope[0] || 'Москва');
  if (!canAccessCity(req.authUser, city)) { const error = new Error('Нет доступа к выбранному городу'); error.status = 403; throw error; }
  return city;
}

router.get('/polygons', (req, res) => {
  try { const city = requestedCity(req); res.json({ city, polygons: listPolygonFiles(cityPolygonDir(process.cwd() + '/data', process.cwd() + '/data/polygons', city)) }); }
  catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});

router.post('/preview', upload.single('file'), async (req, res) => timeAsyncOperation('availability_map.preview', async () => {
  if (!req.file?.buffer) return res.status(400).json({ error: 'Прикрепите CSV/XLS-export файл' });
  const selectedCity = requestedCity(req);
  const allowedCities = [selectedCity];
  const debug = String(req.body?.debug || '').toLowerCase() === 'true';
  const data = buildAvailabilityMapFromBuffer(req.file.buffer, { allowedCities, polygon: String(req.body?.polygon || ''), polygonsDir: cityPolygonDir(process.cwd() + '/data', process.cwd() + '/data/polygons', selectedCity), debug });
  if (!data.success) {
    return res.status(400).json({ error: `Не найдены колонки: ${data.missingColumns.join(', ')}`, ...data });
  }
  await logAudit({ entityType: 'availability_map', entityId: 'preview', action: 'preview_upload', createdBy: req.authUser?.login || '', after: { fileName: req.file.originalname || 'upload.csv', selectedCity, cityScope: allowedCities, cityStats: data.cityStats, parsedPoints: data.parsedPoints } });
  return res.json({ ...data, fileName: req.file.originalname || 'upload.csv', selectedCity });
}, { requestId: req.requestId, fileName: req.file?.originalname || '', bytes: req.file?.size || 0 }));

module.exports = router;
