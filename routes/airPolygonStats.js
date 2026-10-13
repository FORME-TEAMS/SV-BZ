const express = require('express');
const path = require('path');
const { buildAirPolygonStats, airPolygonsDir } = require('../services/airPolygonStatsService');
const { listPolygonFiles } = require('../services/heatmapService');

const router = express.Router();

function dataDir(req) {
  return req.app.locals.polygonStatsDataDir || path.join(process.cwd(), 'data');
}

function polygonsDir(req) {
  return req.app.locals.airPolygonStatsPolygonsDir || airPolygonsDir(dataDir(req));
}

router.get('/polygons', (req, res) => {
  try {
    res.json({ success: true, source: 'air', polygons: listPolygonFiles(polygonsDir(req)) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/summary', (req, res) => {
  try {
    res.json(buildAirPolygonStats({
      dataDir: dataDir(req),
      polygonsDir: polygonsDir(req),
      city: req.query.city || '76663cd1-710b-490f-aabc-997660fee3f7',
      polygon: req.query.polygon || '',
    }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;

