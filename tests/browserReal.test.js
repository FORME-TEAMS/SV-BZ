process.env.DB_ENABLED = 'false';
process.env.NODE_ENV = 'development';
process.env.ALLOW_JSON_FALLBACK = 'true';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const express = require('express');
const sharp = require('sharp');
const { chromium, firefox, webkit } = require('playwright');
const { PLACEMENT_SURVEY } = require('../services/reportFormSurvey');
const codeRoot = path.resolve(__dirname, '..');
(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'real-form-')), previous = process.cwd(); process.chdir(root);
  await fs.mkdir('data'); await fs.writeFile('data/report_form_config.json', JSON.stringify({ fioOptionsByCity: { Москва: ['Иван'] }, categoryOptions: ['NRP'], placementSurvey: PLACEMENT_SURVEY }));
  const app = express(); app.use(express.json()); app.post('/api/public/client-metrics', (_req, res) => res.status(204).end()); app.get('/api/public/site-version', (_req, res) => res.json(require('../config/siteRelease.json')));
  app.use('/api', require('../routes/reportForm')); app.get('/report-form', (_req, res) => res.sendFile(path.join(codeRoot, 'public/report-form.html'))); app.use(express.static(path.join(codeRoot, 'public')));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); const base = 'http://127.0.0.1:' + server.address().port;
  const photo = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#aaffaa' } }).jpeg().toBuffer();
  async function fill(page, number) {
    await page.goto(base + '/report-form');
    await page.locator('#fioSelect').selectOption('Иван'); await page.locator('#category').selectOption('NRP'); await page.locator('#machine').fill(number); await page.locator('#onlineYes').locator('..').click();
    for (const question of PLACEMENT_SURVEY.questions) await page.locator(`input[name="survey_${question.id}"][value="${question.options[0].id}"]`).locator('..').click();
    for (const field of ['photos', 'surveyEntrancePhoto', 'surveyStationPhoto']) await page.locator('#' + field).setInputFiles({ name: field + '.jpg', mimeType: 'image/jpeg', buffer: photo });
  }
  try {
    for (const [engine, launcher] of Object.entries({ chromium, firefox, webkit })) {
      const browser = await launcher.launch({ headless: true });
      try {
        // Worker-owned requests cannot reliably be intercepted by Playwright in every engine.
        // Inject the lost reply with workers blocked; test the real worker separately below.
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), page = await context.newPage(), errors = []; let lostReply = false, submitted = 0, stagingFailures = 0;
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/api/public/report-form/uploads', async route => { stagingFailures++; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Не удалось обработать фото. Повторите позже.' }) }); });
        await page.route('**/api/public/report-form/submit', async route => { submitted++; const response = await route.fetch(); if (!lostReply) { lostReply = true; await route.abort('failed'); } else await route.fulfill({ response }); });
        await fill(page, 'ci-' + engine);
        await page.evaluate(() => { window.__formMessages = []; new MutationObserver(() => window.__formMessages.push(document.getElementById('msg').textContent)).observe(document.getElementById('msg'), { childList: true, subtree: true, characterData: true }); });
        await page.locator('#rf [type="submit"]').click();
        try { await page.waitForFunction(() => window.__formMessages.some(text => text.includes('Отправка подтверждена')), null, { timeout: 30000 }); }
        catch (error) { console.error(engine, { submitted, lostReply, errors, messages: await page.evaluate(() => window.__formMessages), current: await page.locator('#msg').textContent() }); throw error; }
        assert.equal(stagingFailures, 1, engine + ' bypasses an unavailable staging store'); assert.equal(lostReply, true); assert.equal(submitted, 1, engine + ' confirms lost reply without uploading again'); assert.deepEqual(errors, [], engine + ' JS errors');
        const rows = JSON.parse(await fs.readFile(path.join(root, 'data/report_form_submissions.json'), 'utf8')); assert.equal(rows.filter(row => row.machineNumber === 'ci-' + engine).length, 1);
        await page.waitForTimeout(1200); assert.match(await page.locator('#msg').textContent(), /Отправка подтверждена/, 'confirmation remains visible');
        await page.locator('#machine').fill('draft-' + engine); await page.waitForTimeout(700); await page.reload(); await page.waitForFunction(expected => document.getElementById('machine').value === expected, 'draft-' + engine);
        await context.close();
        const workerContext = await browser.newContext({ viewport: { width: 390, height: 844 } }), workerPage = await workerContext.newPage();
        workerPage.on('pageerror', error => errors.push(error.message)); await fill(workerPage, 'sw-' + engine);
        await workerPage.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(Error('service worker not ready')), 15000))]).then(() => true));
        await workerPage.locator('#rf [type="submit"]').click();
        await workerPage.waitForFunction(() => /успешно отправлена|Отправка подтверждена/.test(document.getElementById('msg').textContent), null, { timeout: 30000 });
        assert.deepEqual(errors, [], engine + ' worker JS errors'); await workerContext.close();
        console.log(engine + ': real form, failed staging fallback, required photos, lost reply, persistent confirmation, draft reload and active service worker passed');
      } finally { await browser.close(); }
    }
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); process.chdir(previous); await fs.rm(root, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
