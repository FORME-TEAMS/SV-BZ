const express = require('express');
const { buildOperationsHeatmap, listOperationsFiles, parseOperationsFileMeta, listPolygonFiles, readPolygon } = require('../services/heatmapService');
const { cityScopeForQuery } = require('../services/authService');
const router = express.Router();
router.get('/files', (req, res) => { const files = listOperationsFiles(); res.json({ files, meta: files.map(parseOperationsFileMeta) }); });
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
  try { res.json(buildOperationsHeatmap(String(req.query.file || ''), { polygon: String(req.query.polygon || ''), allowedCities: cityScopeForQuery(req.authUser) })); }
  catch (error) { res.status(500).json({ error: error.message }); }
});
module.exports = router;
