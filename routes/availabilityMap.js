const express = require('express');
const multer = require('multer');
const { buildAvailabilityMapFromBuffer, SLA_RULES } = require('../services/availabilityMapService');
const { listPolygonFiles } = require('../services/heatmapService');
const { cityScopeForQuery, canAccessCity } = require('../services/authService');
const { timeAsyncOperation } = require('../services/observability');
const { logAudit } = require('../services/auditService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 120 * 1024 * 1024 } });

router.get('/criteria', (_req, res) => {
  res.json({ rules: SLA_RULES });
});

router.get('/polygons', (_req, res) => {
  try { res.json({ polygons: listPolygonFiles() }); }
  catch (error) { res.status(500).json({ error: error.message }); }
});

router.post('/preview', upload.single('file'), async (req, res) => timeAsyncOperation('availability_map.preview', async () => {
  if (!req.file?.buffer) return res.status(400).json({ error: 'Прикрепите CSV/XLS-export файл' });
  const selectedCity = String(req.body?.city || '').trim();
  if (selectedCity && !canAccessCity(req.authUser, selectedCity)) return res.status(403).json({ error: 'Нет доступа к выбранному городу' });
  const allowedCities = selectedCity ? [selectedCity] : cityScopeForQuery(req.authUser);
  const debug = String(req.body?.debug || '').toLowerCase() === 'true';
  const data = buildAvailabilityMapFromBuffer(req.file.buffer, { allowedCities, polygon: String(req.body?.polygon || ''), debug });
  if (!data.success) {
    return res.status(400).json({ error: `Не найдены колонки: ${data.missingColumns.join(', ')}`, ...data });
  }
  await logAudit({ entityType: 'availability_map', entityId: 'preview', action: 'preview_upload', createdBy: req.authUser?.login || '', after: { fileName: req.file.originalname || 'upload.csv', selectedCity, cityScope: allowedCities, cityStats: data.cityStats, parsedPoints: data.parsedPoints } });
  return res.json({ ...data, fileName: req.file.originalname || 'upload.csv', selectedCity });
}, { requestId: req.requestId, fileName: req.file?.originalname || '', bytes: req.file?.size || 0 }));

module.exports = router;
