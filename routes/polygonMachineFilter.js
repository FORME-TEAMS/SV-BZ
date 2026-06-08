const express = require('express');
const multer = require('multer');
const { buildPolygonMachineFilter, listPolygonFiles } = require('../services/polygonMachineFilterService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function options(req) {
  return {
    dataDir: req.app.locals.polygonMachineFilterDataDir,
    polygonsDir: req.app.locals.polygonMachineFilterPolygonsDir
  };
}

router.get('/polygons', (req, res) => {
  try { res.json({ polygons: listPolygonFiles(req.app.locals.polygonMachineFilterPolygonsDir) }); }
  catch (error) { res.status(500).json({ error: error.message }); }
});

router.post('/filter', upload.single('file'), (req, res) => {
  try {
    const selectedPolygons = Array.isArray(req.body?.polygons)
      ? req.body.polygons
      : String(req.body?.polygons || '').split(',').map((item) => item.trim()).filter(Boolean);
    const result = buildPolygonMachineFilter({ ...options(req), selectedPolygons, uploadBuffer: req.file?.buffer, uploadFileName: req.file?.originalname || '' });
    res.json(result);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

module.exports = router;
