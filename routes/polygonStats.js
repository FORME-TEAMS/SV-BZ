const express = require('express');
const { buildPolygonStats, listPolygonFiles } = require('../services/polygonStatsService');

const router = express.Router();

router.get('/polygons', (req, res) => {
  try {
    res.json({ polygons: listPolygonFiles(req.app.locals.polygonStatsPolygonsDir) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/summary', (req, res) => {
  try {
    res.json(buildPolygonStats({ polygon: String(req.query.polygon || ''), dataDir: req.app.locals.polygonStatsDataDir, polygonsDir: req.app.locals.polygonStatsPolygonsDir }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
