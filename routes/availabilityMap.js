const express = require('express');
const multer = require('multer');
const { buildAvailabilityMapFromBuffer, SLA_RULES } = require('../services/availabilityMapService');
const { listPolygonFiles } = require('../services/heatmapService');
const { cityScopeForQuery } = require('../services/authService');
const { timeAsyncOperation } = require('../services/observability');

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
  const data = buildAvailabilityMapFromBuffer(req.file.buffer, { allowedCities: cityScopeForQuery(req.authUser), polygon: String(req.body?.polygon || '') });
  if (!data.success) {
    return res.status(400).json({ error: data.missingColumns.length ? `Не найдены колонки: ${data.missingColumns.join(', ')}` : 'Нет валидных строк для карты', ...data });
  }
  return res.json({ ...data, fileName: req.file.originalname || 'upload.csv' });
}, { requestId: req.requestId, fileName: req.file?.originalname || '', bytes: req.file?.size || 0 }));

module.exports = router;
