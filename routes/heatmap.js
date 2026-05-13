const express = require('express');
const { buildOperationsHeatmap, listOperationsFiles, parseOperationsFileMeta } = require('../services/heatmapService');
const router = express.Router();
router.get('/files', (req, res) => { const files = listOperationsFiles(); res.json({ files, meta: files.map(parseOperationsFileMeta) }); });
router.get('/operations', (req, res) => {
  try { res.json(buildOperationsHeatmap(String(req.query.file || ''))); }
  catch (error) { res.status(500).json({ error: error.message }); }
});
module.exports = router;
