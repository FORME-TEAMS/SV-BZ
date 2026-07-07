const fs = require('fs');
const path = require('path');

const DEFAULT_LAYERS = [
  { id: 'vobler', label: 'Воблер', fileName: 'vobler.csv', color: '#7c3aed', categoryPattern: 'воблер', donePattern: '', enabled: true },
  { id: 'sim', label: 'Замена СИМ', fileName: 'sim.csv', color: '#0891b2', categoryPattern: 'замена\\s*сим|сим|sim', donePattern: 'замен|готов|да|done|replaced', enabled: true },
];

function layersConfigPath(dataDir = path.join(process.cwd(), 'data')) {
  return path.join(dataDir, 'polygon-map-layers.json');
}

function safeId(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function safeCsvName(value = '') {
  const name = path.basename(String(value || '').trim());
  return /\.csv$/i.test(name) ? name : `${name || 'layer'}.csv`;
}

function normalizeLayer(input = {}, index = 0) {
  const label = String(input.label || input.title || `Фильтр ${index + 1}`).trim() || `Фильтр ${index + 1}`;
  const id = safeId(input.id || label) || `layer-${index + 1}`;
  return {
    id,
    label,
    fileName: safeCsvName(input.fileName || `${id}.csv`),
    color: /^#[0-9a-f]{6}$/i.test(String(input.color || '')) ? String(input.color) : '#2563eb',
    categoryPattern: String(input.categoryPattern || label).trim() || label,
    donePattern: String(input.donePattern || '').trim(),
    enabled: input.enabled !== false,
  };
}

function readCustomLayers(filePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed.layers) ? parsed.layers : (Array.isArray(parsed) ? parsed : []);
  } catch (_error) {
    return [];
  }
}

function listMarkerLayers(dataDir = path.join(process.cwd(), 'data'), options = {}) {
  const filePath = layersConfigPath(dataDir);
  const byId = new Map(DEFAULT_LAYERS.map((layer, index) => [layer.id, normalizeLayer(layer, index)]));
  readCustomLayers(filePath).forEach((layer, index) => {
    const normalized = normalizeLayer(layer, index + DEFAULT_LAYERS.length);
    byId.set(normalized.id, normalized);
  });
  const layers = Array.from(byId.values());
  return options.includeDisabled ? layers : layers.filter((layer) => layer.enabled !== false);
}

function saveMarkerLayers(dataDir, layers = []) {
  const normalized = (Array.isArray(layers) ? layers : []).map(normalizeLayer);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(layersConfigPath(dataDir), `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), layers: normalized }, null, 2)}\n`);
  return normalized;
}

module.exports = { DEFAULT_LAYERS, layersConfigPath, listMarkerLayers, saveMarkerLayers, normalizeLayer, safeId };
