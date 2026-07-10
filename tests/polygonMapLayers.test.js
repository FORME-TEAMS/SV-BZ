const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { listMarkerLayers, saveMarkerLayers, normalizeLayer } = require('../services/polygonMapLayers');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-map-layers-'));
let layers = listMarkerLayers(dir);
assert.ok(layers.some((layer) => layer.id === 'vobler' && layer.fileName === 'vobler.csv'));
assert.ok(layers.some((layer) => layer.id === 'sim' && layer.fileName === 'sim.csv'));

const normalized = normalizeLayer({ label: 'Замена АКБ', fileName: '../battery', color: 'red' });
assert.strictEqual(normalized.fileName, 'battery.csv');
assert.strictEqual(normalized.color, '#2563eb');

saveMarkerLayers(dir, [{ label: 'Батареи', fileName: 'battery.csv', categoryPattern: 'Батар', donePattern: 'готов', color: '#ef4444' }]);
layers = listMarkerLayers(dir);
assert.ok(layers.some((layer) => layer.id === 'vobler'));
assert.ok(layers.some((layer) => layer.label === 'Батареи' && layer.fileName === 'battery.csv' && layer.color === '#ef4444'));

saveMarkerLayers(dir, [{ id: 'sim', label: 'Замена СИМ', fileName: 'sim.csv', enabled: false }]);
assert.ok(!listMarkerLayers(dir).some((layer) => layer.id === 'sim'));
assert.ok(listMarkerLayers(dir, { includeDisabled: true }).some((layer) => layer.id === 'sim' && layer.enabled === false));

console.log('polygonMapLayers.test.js passed');
