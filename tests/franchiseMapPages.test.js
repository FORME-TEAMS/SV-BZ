process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const M = '76663cd1-710b-490f-aabc-997660fee3f7', S = '77058ee0-dccc-4341-96bd-0d2f13951df4';
async function serve(t, app) { const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => new Promise(resolve => server.close(resolve))); return 'http://127.0.0.1:' + server.address().port; }
test('every directory ID and the three short URLs serve an anonymous dedicated map, invalid IDs never fall back', async t => {
  const { app } = require('../server'), { listFranchisees } = require('../services/franchiseDirectory');
  const base = await serve(t, app), rows = require('../services/franchiseMapSlugs').mapSlugs(listFranchisees());
  for (const row of rows) {
    const response = await fetch(base + '/polygon-stats-map/' + row.mapSlug); assert.equal(response.status, 200, row.name);
    assert.ok(response.url.endsWith('/' + row.mapSlug));
    const legacy = await fetch(base + '/polygon-stats-map/' + row.id + '?state=empty', { redirect: 'manual' }); assert.equal(legacy.status, 308); assert.equal(legacy.headers.get('location'), '/polygon-stats-map/' + row.mapSlug + '?state=empty'); await legacy.text();
    const html = await response.text(); assert.ok(html.includes('data-franchisee-id="' + row.id + '"'));
  }
  for (const [slug, id] of [['msk', M], ['spb', S], ['sochi', 'd6292266-0163-443d-ba68-ae5250b15fe2']]) {
    const response = await fetch(base + '/polygon-stats-map/' + slug); assert.equal(response.status, 200); assert.ok((await response.text()).includes('data-franchisee-id="' + id + '"'));
  }
  assert.equal((await fetch(base + '/polygon-stats-map/unknown')).status, 404);
  assert.equal((await fetch(base + '/polygon-stats-map/11111111-1111-1111-1111-111111111111')).status, 404);
  const catalog = await fetch(base + '/polygon-stats-map/franchises'); assert.equal(catalog.status, 200); const html = await catalog.text();
  for (const row of rows) { assert.ok(html.includes('/polygon-stats-map/' + row.mapSlug)); assert.ok(!html.includes('/polygon-stats-map/' + row.id)); }
  const searched = await (await fetch(base + '/polygon-stats-map/franchises?q=' + S)).text(); assert.ok(searched.includes('/polygon-stats-map/beri-zaryad-spb')); assert.ok(!searched.includes('/polygon-stats-map/beri-zaryad-msk'));
  const csv = await (await fetch(base + '/polygon-stats-map/addresses.csv')).text();
  const parsed = require('../services/csvService').parseCsvText(csv); assert.equal(parsed.rows.length, rows.length);
  assert.ok(parsed.rows.every(row => !/\/[a-f0-9]{8}-[a-f0-9-]{27}/.test(row.values[2])));
});

test('fixed franchise bootstrap loads only its polygons, selects automatic filters and requests the entire franchise', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/polygon-stats-map.js'), 'utf8');
  const elements = Object.fromEntries(['publicPolygonMapCity','publicPolygonMapPriority','publicPolygonMapState','publicPolygonMapIntro','publicPolygonMapPolygon'].map(id => [id, { value: '', innerHTML: '' }]));
  const calls = [];
  const context = { fixedFranchiseeId: S, fixedFranchiseeName: 'Бери Заряд СПБ!', byId: id => elements[id], option: (_label, value) => '<option value="' + value + '">',
    apiJson: async url => { calls.push(url); return { polygons: ['Зона.geojson'] }; }, loadMarkerLayers: async () => {}, window: { Franchisees: { label: id => id } } };
  vm.createContext(context); vm.runInContext(source.slice(source.indexOf('  async function loadFilterOptions('), source.indexOf('  const markerEntries =')), context);
  await context.loadFilterOptions();
  assert.equal(elements.publicPolygonMapCity.value, S); assert.equal(elements.publicPolygonMapCity.disabled, true);
  assert.equal(elements.publicPolygonMapPriority.value, 'all'); assert.equal(elements.publicPolygonMapState.value, 'nrp');
  assert.equal(elements.publicPolygonMapPolygon.value, ''); assert.equal(calls.length, 1); assert.ok(calls[0].endsWith('city=' + S));
  assert.ok(source.includes("else if (fixedFranchiseeId) params.set('scope', 'franchise')"));
});

test('whole franchise scope includes stations outside configured polygons and remains isolated by franchise ID', async t => {
  const root = fs.mkdtempSync(path.join(__dirname, '.franchise-map-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'msk/polygons'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Катки.geojson'), JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[37,55],[38,55],[38,56],[37,56],[37,55]]] } }));
  fs.writeFileSync(path.join(root, 'vending.csv'), 'id;display_number;franchisee_id;status;latitude;longitude;offline_hours\n;77;' + M + ';not_responding;55.5;37.5;30\n;78;' + M + ';not_responding;60;40;30\n;79;' + S + ';not_responding;60;40;30');
  const app = express(); app.locals.polygonStatsDataDir = root; app.use('/api', require('../routes/polygonStats'));
  const base = await serve(t, app);
  const general = await (await fetch(base + '/api/public-map?city=' + M + '&priority=all&state=nrp')).json();
  assert.deepEqual(general.machines.map(row => row.displayNumber), ['77']);
  const whole = await (await fetch(base + '/api/public-map?city=' + M + '&priority=all&state=nrp&scope=franchise')).json();
  assert.deepEqual(whole.machines.map(row => row.displayNumber), ['77','78']); assert.equal(whole.selectedPolygon, '');
  const selected = await (await fetch(base + '/api/public-map?city=' + M + '&priority=all&state=nrp&scope=franchise&polygon=' + encodeURIComponent('Катки.geojson'))).json();
  assert.deepEqual(selected.machines.map(row => row.displayNumber), ['77']);
});

test('Latin map addresses are unique, reserve route names and keep saved URLs after renaming', () => {
  const { latinName, mapSlugs } = require('../services/franchiseMapSlugs');
  assert.equal(latinName('Казань, ИП Кабатова В.В.'), 'kazan-ip-kabatova-v-v');
  assert.equal(latinName('Бери Заряд Сочи!'), 'beri-zaryad-sochi');
  const rows = [{ id: 'a', name: 'ИП Иванов' }, { id: 'b', name: 'ИП Иванов' }, { id: 'c', name: 'Franchises' }, { id: 'd', name: 'МСК', aliases: ['msk'] }];
  const mapped = mapSlugs(rows, {});
  assert.deepEqual(mapped.map(row => row.mapSlug), ['ip-ivanov', 'ip-ivanov-2', 'franchises-2', 'msk-2']);
  const saved = Object.fromEntries(mapped.map(row => [row.id, row.mapSlug]));
  const renamed = mapSlugs([...rows].reverse().map(row => ({ ...row, name: 'Новое название' })), saved);
  for (const row of renamed) assert.equal(row.mapSlug, saved[row.id]);
  assert.throws(() => mapSlugs([], { a: 'duplicate', b: 'duplicate' }), /Повтор/);
});
