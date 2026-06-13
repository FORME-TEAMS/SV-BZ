const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { buildOperationsHeatmap, listOperationsFiles, parseOperationsFileMeta, listPolygonFiles, readPolygon } = require('../services/heatmapService');
const { describeVendingsSource, pickLatestVendingsFile } = require('../services/vendingsFileService');
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 120 * 1024 * 1024 } });
const DATA_DIR = path.join(process.cwd(), 'data');
function latestByPattern(pattern) {
  if (!fs.existsSync(DATA_DIR)) return '';
  return fs.readdirSync(DATA_DIR).filter((name) => pattern.test(name)).sort().reverse()[0] || '';
}
router.get('/vendings-source', (_req, res) => {
  try { res.json(describeVendingsSource(DATA_DIR)); }
  catch (error) { res.status(500).json({ error: error.message }); }
});

router.get('/files', (req, res) => {
  const files = listOperationsFiles();
  const meta = files.map((name) => {
    const fullPath = path.join(DATA_DIR, name);
    const mtimeMs = fs.existsSync(fullPath) ? fs.statSync(fullPath).mtimeMs : 0;
    return parseOperationsFileMeta(name, mtimeMs);
  });
  res.json({ files, meta });
});
router.get('/polygon', (req, res) => {
  try {
    const polygon = readPolygon(String(req.query.name || ''));
    if (!polygon) return res.status(404).json({ error: 'Полигон не найден' });
    res.json({ polygon: { name: polygon.name, type: 'Feature', geometry: polygon.geometry, properties: {} } });
  } catch (error) { res.status(500).json({ error: error.message }); }
});
router.get('/polygons', (req, res) => {
  try { res.json({ polygons: listPolygonFiles() }); }
  catch (error) { res.status(500).json({ error: error.message }); }
});
router.get('/operations', (req, res) => {
  try { res.json(buildOperationsHeatmap(String(req.query.file || ''), { polygon: String(req.query.polygon || '') })); }
  catch (error) { res.status(500).json({ error: error.message }); }
});
router.post('/upload', upload.fields([{ name: 'operations', maxCount: 1 }, { name: 'vendings', maxCount: 1 }]), (req, res) => {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const operationsFile = req.files?.operations?.[0];
    const vendingsFile = req.files?.vendings?.[0];
    if (!operationsFile && !vendingsFile) return res.status(400).json({ error: 'Нужно приложить operations и/или vendings файл' });
    const ts = new Date().toISOString().replace(/[-:]/g, '_').replace(/\..+/, '').replace('T', 'T');
    if (operationsFile) {
      const latestOperations = latestByPattern(/^operations_export_.*\.csv$/i);
      const targetName = latestOperations || `operations_export_${ts}.csv`;
      fs.writeFileSync(path.join(DATA_DIR, targetName), operationsFile.buffer);
    }
    if (vendingsFile) {
      const latestVendings = pickLatestVendingsFile(DATA_DIR);
      const targetName = latestVendings?.name || 'vendings.csv';
      fs.writeFileSync(path.join(DATA_DIR, targetName), vendingsFile.buffer);
    }
    return res.json({ success: true, files: listOperationsFiles() });
  } catch (error) { return res.status(500).json({ error: error.message }); }
});
module.exports = router;
