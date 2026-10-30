const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { buildCsv } = require('../services/csvService');
const cities = require('../services/reportFormCityDirectory');
const access = require('../services/reportFormCityAccess');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
const S = '77058ee0-dccc-4341-96bd-0d2f13951df4';
const A = '3aa113db-f4af-44d2-94e1-714de13e2d9d';
const root = path.resolve(__dirname, '..');

test('public city form preserves city fields with placement survey and without duplicate warning', () => {
  for (const [file, expected] of [
    ['public/report-form.html', 'd4515416af46f9ad7260e3d50b12228cf933421fe39abad089fa5bdf1cc3f699']
  ]) {
    const content = fs.readFileSync(path.join(root, file), 'utf8')
      .replace(/        <section id="placementSurveySection"[\s\S]*?        <\/section>\n\n/, '')
      .replace(/        <p id="placementSurveyStatus"[^\n]*\n/, '')
      .replace(/        <label id="slowConnectionOption"[^\n]*\n/, '')
      .replace(/        <p id="draftStorageStatus"[^\n]*\n/, '')
      .replace(/<script src="\/report-form-transfer\.js[^"]*"><\/script>\n/, '')
      .replace(/        <noscript>[\s\S]*?<\/noscript>\n/, '')
      .replace(/<script src="\/report-form-compat\.js[^\"]*"><\/script>\n/, '')
      .replace(/<meta name="site-release" content="[^"]*"><script defer src="\/site-update\.js[^"]*"><\/script>/g, '')
      .replace(/\?v=(?:[a-f0-9]{12}|20261015[b-d])/g, '');
    const actual = crypto.createHash('sha256').update(content).digest('hex');
    assert.equal(actual, expected, file);
  }
  const js = fs.readFileSync(path.join(root, 'public/report-form.js'), 'utf8');
  assert.ok(js.includes("formData.append('city', selectedCity)"));
  assert.ok(!js.includes('Franchisees') && !js.includes('franchisee_id'));
});
test('the city form has its own unchanged directory and scope boundary', () => {
  assert.deepEqual(cities.listCities({ filePath: path.join(__dirname, 'no-city-overrides.json') }).map((row) => row.name), ['Москва', 'Санкт-Петербург', 'Сочи']);
  assert.equal(cities.normalizeCityName('мск'), 'Москва');
  const user = { role: 'manager', cityScope: [M] };
  assert.deepEqual(access.cityScopeForQuery(user), ['Москва']);
  assert.equal(access.canAccessCity(user, 'Москва'), true);
  assert.equal(access.canAccessCity(user, 'Санкт-Петербург'), false);
  assert.deepEqual(access.filterRowsByUserCity(user, [{ city: 'Москва' }, { city: 'Санкт-Петербург' }]), [{ city: 'Москва' }]);
  assert.equal(access.canAccessCity({ role: 'manager', cityScope: [A] }, 'Москва'), false);
});
test('public config, common-vending lookup and submission retain city names end to end', async () => {
  const temporary = fs.mkdtempSync(path.join(__dirname, '.report-form-cities-'));
  const previousCwd = process.cwd();
  const dbPath = require.resolve('../services/reportFormDb');
  const auditPath = require.resolve('../services/auditService');
  const routePath = require.resolve('../routes/reportForm');
  const previous = new Map([dbPath, auditPath, routePath].map((file) => [file, require.cache[file]]));
  const inserted = [];
  let server;
  try {
    fs.mkdirSync(path.join(temporary, 'data'));
    fs.writeFileSync(path.join(temporary, 'data/vendings.csv'), buildCsv(
      ['display_number', 'franchisee_id', 'status', 'cells_total'],
      [['77', M, 'ok', '16'], ['77', S, 'not_responding', '8']],
      { delimiter: ',' }
    ));
    process.chdir(temporary);
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
      isReady: async () => true,
      getConfig: async () => ({ fioOptionsByCity: { 'Москва': ['Иван'], 'Санкт-Петербург': ['Пётр'], 'Сочи': ['Мария'] }, categoryOptions: ['NRP'], categoryRules: { NRP: { slaByCity: { 'Москва': '24 часа' } } } }),
      listSubmissions: async () => [],
      saveSubmissionDeduplicated: async (payload) => { inserted.push(payload); return { submissionId: 9, deduplicated: false, removedCount: 0 }; }
    } };
    require.cache[auditPath] = { id: auditPath, filename: auditPath, loaded: true, exports: { logAudit: async () => true } };
    delete require.cache[routePath];
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.authUser = { role: 'manager', cityScope: [M] }; next(); });
    app.use('/api', require('../routes/reportForm'));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const configResponse = await fetch(base + '/api/public/report-form/config');
    assert.equal(configResponse.status, 200);
    const config = await configResponse.json();
    assert.deepEqual(config.cityOptions, ['Москва', 'Санкт-Петербург', 'Сочи']);
    assert.deepEqual(config.fioOptionsByCity['Москва'], ['Иван']);
    assert.equal(config.categoryRules.NRP.slaByCity['Москва'], '24 часа');
    const directoryResponse = await fetch(base + '/api/report-form/cities');
    const directory = await directoryResponse.json();
    assert.deepEqual(directory.cities.map((row) => row.name), ['Москва']);
    assert.deepEqual(directory.cityScope, ['Москва']);
    for (const [city, status] of [['Москва', 'ok'], ['Санкт-Петербург', 'not_responding']]) {
      const response = await fetch(base + '/api/public/report-form/machine-lookup?' + new URLSearchParams({ city, q: '77' }));
      const lookup = await response.json();
      assert.equal(lookup.city, city);
      assert.equal(lookup.items.length, 1);
      assert.equal(lookup.items[0].status, status);
    }
    const form = new FormData();
    for (const [key, value] of Object.entries({ city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да' })) form.append(key, value);
    form.append('photos', new Blob([await require('sharp')({ create: { width: 64, height: 64, channels: 3, background: '#fff' } }).png().toBuffer()], { type: 'image/png' }), 'photo.png');
    const response = await fetch(base + '/api/public/report-form/submit', { method: 'POST', body: form });
    const submission = await response.json();
    assert.equal(response.status, 200, JSON.stringify(submission));
    assert.equal(submission.city, 'Москва');
    assert.equal(inserted[0].city, 'Москва');
    assert.equal(inserted[0].formListsSnapshot.selectedCity, 'Москва');
    assert.equal(inserted[0].formListsSnapshot.schemaVersion, 2);
    assert.equal(inserted[0].formListsSnapshot.cityOptions, undefined, 'global directory stays in config, not every submission');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    process.chdir(previousCwd);
    for (const [file, original] of previous) { if (original) require.cache[file] = original; else delete require.cache[file]; }
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
test('franchise migration leaves form JSON files and DB tables out of its targets', () => {
  const source = fs.readFileSync(path.join(root, 'scripts/migrate-franchisees.js'), 'utf8');
  assert.ok(!source.includes("'report_form_submissions'"));
  assert.ok(!source.includes("'report_form_config'"));
  assert.ok(!source.includes("'report_form_config.json'"));
});
