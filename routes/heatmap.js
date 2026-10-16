const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { buildOperationsHeatmap, listOperationsFiles, parseOperationsFileMeta, listPolygonFiles, readPolygon } = require('../services/heatmapService');
const { describeVendingsSource, pickLatestVendingsFile, vendingsSourceDir } = require('../services/vendingsFileService');
const authService = require('../services/authService');
const canAccessCity = authService.canAccessCity || (() => true);
const cityScopeForQuery = authService.cityScopeForQuery || (() => []);
const { resolveCity } = require('../services/cityDirectory');
const { resolveCityDataDir, cityPolygonDir } = require('../services/polygonCityService');
const { logAudit } = require('../services/auditService');
const { cityMeta: buildCityMeta } = require('../services/cityMeta');
const { recordCityScopeDenied } = require('../services/observability');
const router = express.Router();
const upload = multer({ storage: multer.diskStorage({
  destination(_req, _file, callback) { const dir = path.join(process.cwd(), 'data/.heatmap-upload'); fs.mkdir(dir, { recursive: true }, error => callback(error, dir)); },
  filename(_req, _file, callback) { callback(null, require('crypto').randomUUID() + '.csv'); }
}), limits: { fileSize: 120 * 1024 * 1024, files: 2, fields: 4 } });
const DATA_DIR = path.join(process.cwd(), 'data');
function requestedCity(req) {
  const scope = cityScopeForQuery(req.authUser);
  const city = resolveCity(req.query.city || req.body?.city || scope[0] || '76663cd1-710b-490f-aabc-997660fee3f7');
  if (!canAccessCity(req.authUser, city)) {
    recordCityScopeDenied({ module: 'heatmap', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: req.authUser?.login || req.authUser?.username || '' });
    const error = new Error('Нет доступа к выбранной франшизе');
    error.status = 403;
    throw error;
  }
  return city;
}
function heatmapCityMeta(req, city = '') {
  const scope = city ? [city] : cityScopeForQuery(req.authUser);
  return buildCityMeta({ scope, cityFilter: city || '', allCitiesLabel: 'Все франшизы' });
}

function cityOptions(req) {
  const city = requestedCity(req);
  const dataDir = resolveCityDataDir(DATA_DIR, city);
  return { city, dataDir, polygonsDir: cityPolygonDir(DATA_DIR, path.join(DATA_DIR, 'polygons'), city), cityMeta: heatmapCityMeta(req, city) };
}
function latestByPattern(pattern, dataDir = DATA_DIR) {
  if (!fs.existsSync(dataDir)) return '';
  return fs.readdirSync(dataDir).filter((name) => pattern.test(name)).sort().reverse()[0] || '';
}
router.get('/vendings-source', (_req, res) => {
  try { const opts = cityOptions(_req); res.json({ ...describeVendingsSource(opts.dataDir), city: opts.city, ...opts.cityMeta }); }
  catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});

router.get('/files', (req, res) => {
  try {
    const opts = cityOptions(req);
    const files = listOperationsFiles(opts.dataDir);
    const meta = files.map((name) => {
      const fullPath = path.join(opts.dataDir, name);
      const mtimeMs = fs.existsSync(fullPath) ? fs.statSync(fullPath).mtimeMs : 0;
      return parseOperationsFileMeta(name, mtimeMs);
    });
    res.json({ city: opts.city, files, meta, ...opts.cityMeta });
  } catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});
router.get('/polygon', (req, res) => {
  try {
    const opts = cityOptions(req);
    const polygon = readPolygon(String(req.query.name || ''), opts.polygonsDir);
    if (!polygon) return res.status(404).json({ error: 'Полигон не найден' });
    res.json({ city: opts.city, ...opts.cityMeta, polygon: { name: polygon.name, type: 'Feature', geometry: polygon.geometry, properties: {} } });
  } catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});
router.get('/polygons', (req, res) => {
  try { const opts = cityOptions(req); res.json({ city: opts.city, ...opts.cityMeta, polygons: listPolygonFiles(opts.polygonsDir) }); }
  catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});
router.get('/operations', (req, res) => {
  try { const opts = cityOptions(req); res.json({ ...buildOperationsHeatmap(String(req.query.file || ''), { dataDir: opts.dataDir, polygonsDir: opts.polygonsDir, polygon: String(req.query.polygon || ''), city: opts.city }), ...opts.cityMeta }); }
  catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});
router.post('/upload', upload.fields([{ name: 'operations', maxCount: 1 }, { name: 'vendings', maxCount: 1 }]), async (req, res) => {
  try {
    const opts = cityOptions(req);
    await fs.promises.mkdir(opts.dataDir, { recursive: true });
    const operationsFile = req.files?.operations?.[0];
    const vendingsFile = req.files?.vendings?.[0];
    if (vendingsFile && !authService.canManageUsers(req.authUser)) return res.status(403).json({ error: 'Общий vending может загружать только администратор' });
    if (!operationsFile && !vendingsFile) return res.status(400).json({ error: 'Нужно приложить operations и/или vendings файл' });
    const ts = new Date().toISOString().replace(/[-:]/g, '_').replace(/\..+/, '').replace('T', 'T');
    const savedFiles = [];
    if (operationsFile) {
      const latestOperations = latestByPattern(/^operations_export_.*\.csv$/i, opts.dataDir);
      const targetName = latestOperations || `operations_export_${ts}.csv`;
      const target = path.join(opts.dataDir, targetName), temporary = target + '.' + require('crypto').randomUUID() + '.tmp';
      try { await fs.promises.copyFile(operationsFile.path, temporary); await fs.promises.rename(temporary, target); } finally { await fs.promises.rm(temporary, { force: true }); }
      savedFiles.push({ kind: 'operations', originalName: operationsFile.originalname || 'operations.csv', targetName, bytes: operationsFile.size });
    }
    if (vendingsFile) {
      const sourceDir = vendingsSourceDir(opts.dataDir);
      await require('../services/vendingImportService').replaceFile(sourceDir, vendingsFile.path);
      savedFiles.push({ kind: 'vendings', originalName: vendingsFile.originalname || 'vending.csv', targetName: 'vending.csv', bytes: vendingsFile.size });
    }
    const files = listOperationsFiles(opts.dataDir);
    await logAudit({ entityType: 'heatmap', entityId: opts.city || 'all', action: 'upload_files', createdBy: req.authUser?.login || '', after: { ...opts.cityMeta, savedFiles, files } });
    return res.json({ success: true, city: opts.city, ...opts.cityMeta, savedFiles, files });
  } catch (error) { return res.status(error.status || 500).json({ error: error.message }); }
  finally { await Promise.all(Object.values(req.files || {}).flat().map(file => fs.promises.rm(file.path, { force: true }).catch(() => {}))); }
});
module.exports = router;

