const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const cityConfigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-city-directory-'));
process.env.CITY_DIRECTORY_PATH = path.join(cityConfigDir, 'cities.json');
const { addCity } = require('../services/cityDirectory');
addCity({ name: 'Казань', key: 'kazan', aliases: ['kzn'] });

const {
  listPolygonCityAdmin,
  assignPolygonToCity,
  savePolygonForCity,
  polygonCityCode,
  resolveCityDataDir,
  cityPolygonDir,
  ensureCityPolygonDir
} = require('../services/polygonCityService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-city-admin-'));
const polygonsDir = path.join(dir, 'polygons');
fs.mkdirSync(polygonsDir, { recursive: true });
const geojson = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37,55],[37,56],[38,56],[38,55],[37,55]]] }, properties: {} };
fs.writeFileSync(path.join(polygonsDir, 'center.geojson'), `${JSON.stringify(geojson)}\n`);

assert.strictEqual(polygonCityCode('Москва'), 'msk');
assert.strictEqual(polygonCityCode('Питер'), 'spb');
assert.strictEqual(polygonCityCode('kzn'), 'kazan');
assert.strictEqual(resolveCityDataDir(path.join(dir, 'kazan'), 'Москва'), path.join(dir, 'msk'));
assert.strictEqual(resolveCityDataDir(path.join(dir, 'msk'), 'Санкт-Петербург'), path.join(dir, 'spb'));
assert.strictEqual(cityPolygonDir(dir, polygonsDir, 'Москва'), path.join(dir, 'msk', 'polygons'));
assert.strictEqual(cityPolygonDir(path.join(dir, 'msk'), polygonsDir, 'Санкт-Петербург'), path.join(dir, 'spb', 'polygons'));
assert.strictEqual(ensureCityPolygonDir(path.join(dir, 'msk'), 'Москва'), path.join(dir, 'msk', 'polygons'));

let view = listPolygonCityAdmin({ dataDir: dir, polygonsDir });
assert.ok(view.unassignedPolygons.includes('center.geojson'));

let assigned = assignPolygonToCity({ polygon: 'center.geojson', city: 'Питер', dataDir: dir, polygonsDir });
assert.strictEqual(assigned.city, 'Санкт-Петербург');
assert.ok(fs.existsSync(path.join(dir, 'spb', 'polygons', 'center.geojson')));

const created = savePolygonForCity({ name: 'north', city: 'Москва', geojson: JSON.stringify(geojson), dataDir: dir });
assert.strictEqual(created.polygon, 'north.geojson');
assert.ok(fs.existsSync(path.join(dir, 'msk', 'polygons', 'north.geojson')));

view = listPolygonCityAdmin({ dataDir: dir, polygonsDir });
const moscow = view.cities.find((city) => city.name === 'Москва');
const spb = view.cities.find((city) => city.name === 'Санкт-Петербург');
assert.ok(moscow.polygons.includes('north.geojson'));
assert.ok(spb.polygons.includes('center.geojson'));

console.log('polygonCityService.test.js passed');
