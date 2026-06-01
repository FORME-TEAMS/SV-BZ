const express = require('express');
const {
  collectDailyCheck,
  getDailyCheckConfig,
  getDailyCheckReport,
  listPolygonFiles,
  saveDailyCheckConfig
} = require('../services/dailyCheckService');

const router = express.Router();

function dailyCheckOptions(req) {
  return {
    dataDir: req.app.locals.dailyCheckDataDir,
    polygonsDir: req.app.locals.dailyCheckPolygonsDir,
    statePath: req.app.locals.dailyCheckStatePath,
    configPath: req.app.locals.dailyCheckConfigPath
  };
}

router.get('/polygons', (req, res) => {
  try {
    res.json({ polygons: listPolygonFiles(req.app.locals.dailyCheckPolygonsDir, req.app.locals.dailyCheckDataDir) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/config', (req, res) => {
  try {
    res.json({
      config: getDailyCheckConfig(req.app.locals.dailyCheckConfigPath),
      polygons: listPolygonFiles(req.app.locals.dailyCheckPolygonsDir, req.app.locals.dailyCheckDataDir)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/config', (req, res) => {
  try {
    const body = req.body || {};
    const selectedPolygons = Array.isArray(body.selectedPolygons) ? body.selectedPolygons : [];
    res.json({ success: true, config: saveDailyCheckConfig({ selectedPolygons, active: body.active !== false }, req.app.locals.dailyCheckConfigPath) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/report', (req, res) => {
  try {
    res.json(getDailyCheckReport(dailyCheckOptions(req)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/collect', async (req, res) => {
  try {
    const result = await collectDailyCheck(dailyCheckOptions(req));
    res.json({ success: true, result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
