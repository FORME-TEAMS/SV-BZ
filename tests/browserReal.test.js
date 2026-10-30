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
  const operationFixture = require('./fixtures/operationBrowser').install(app);
  const vendingDir=path.join(root,'vending-data');await fs.mkdir(vendingDir);app.locals.vendingsDataDir=vendingDir;
  const vendingCsv=number=>'display_number,franchisee_id,status,latitude,longitude\n'+number+',76663cd1-710b-490f-aabc-997660fee3f7,ok,55,37\n';
  await fs.writeFile(path.join(vendingDir,'vending.csv'),vendingCsv(1));app.use('/api/public/vending',require('../routes/vendingUpload'));
  app.get('/vending-upload',(_req,res)=>res.sendFile(path.join(codeRoot,'public/vending-upload.html')));

  app.get('/operation-statistics', (_req,res) => res.sendFile(path.join(codeRoot,'public/operation-statistics.html')));
  app.get('/operation-upload', (_req,res) => res.sendFile(path.join(codeRoot,'public/operation-upload.html')));
  const lostResponses = new Set(), submissionCounts = new Map(), stagingCounts = new Map();
  app.use((req, res, next) => {
    const engine = req.headers['x-ci-lost-reply'];
    if (engine && req.method === 'POST' && req.path === '/api/public/report-form/uploads') {
      stagingCounts.set(engine, (stagingCounts.get(engine) || 0) + 1);
      return res.status(503).json(engine==='firefox'?{error:'Очередь загрузок заполнена. Повторите позже.'}:engine==='webkit'?{error:'Временная очередь фото заполнена.',code:'UPLOAD_CAPACITY_FULL',fallbackAllowed:true,retryable:false}:{error:'Не удалось обработать фото. Повторите позже.'});
    }
    if (engine && req.path === '/api/public/report-form/submit') {
      submissionCounts.set(engine, (submissionCounts.get(engine) || 0) + 1);
      const end = res.end;
      res.end = function (body, ...args) {
        if (!lostResponses.has(engine) && (typeof body === 'string' || Buffer.isBuffer(body)) && /"success":true/.test(String(body))) {
          lostResponses.add(engine); const socket = res.socket;
          res.write(String(body).slice(0, 1)); res.flushHeaders();
          setTimeout(() => socket.destroy(), 20); return res;
        }
        return end.call(this, body, ...args);
      };
    }
    next();
  });
  app.use('/api', require('../routes/reportForm')); app.get('/report-form-statistics', (_req, res) => res.sendFile(path.join(codeRoot, 'public/report-form-statistics.html'))); app.get('/report-form', (_req, res) => res.sendFile(path.join(codeRoot, 'public/report-form.html'))); app.use(express.static(path.join(codeRoot, 'public')));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); const base = 'http://127.0.0.1:' + server.address().port;
  const photo = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#aaffaa' } }).jpeg().toBuffer();
  async function fill(page, number) {
    await page.goto(base + '/report-form');
    await page.locator('#fioSelect').selectOption('Иван'); await page.locator('#category').selectOption('NRP'); await page.locator('#machine').fill(number); await page.locator('#onlineYes').locator('..').click();
    await page.waitForFunction(() => ['required', 'completed', 'unavailable'].includes(document.getElementById('placementSurveyStatus').dataset.state));
    const needsSurvey = await page.locator('#placementSurveySection').isVisible();
    if (needsSurvey) for (const question of PLACEMENT_SURVEY.questions) await page.locator(`input[name="survey_${question.id}"][value="${question.options[0].id}"]`).locator('..').click();
    for (const field of needsSurvey ? ['photos', 'surveyEntrancePhoto', 'surveyStationPhoto'] : ['photos']) await page.locator('#' + field).setInputFiles({ name: field + '.jpg', mimeType: 'image/jpeg', buffer: photo });
  }
  try {
    for (const [engine, launcher] of Object.entries({ chromium, firefox, webkit })) {
      const browser = await launcher.launch({ headless: true });
      try {
        // Inject staging failure and a truncated reply on the server.
        // Network interception can alter WebKit multipart bytes.
        // Block workers only for the staging fault; test the real worker separately below.
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', extraHTTPHeaders: { 'X-CI-Lost-Reply': engine } }), page = await context.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const duplicateLookups = []; page.on('request', request => { if (request.url().includes('/report-form/duplicates')) duplicateLookups.push(request.url()); });
        await fill(page, 'ci-' + engine);
        await page.evaluate(() => { window.__formMessages = []; new MutationObserver(() => window.__formMessages.push(document.getElementById('msg').textContent)).observe(document.getElementById('msg'), { childList: true, subtree: true, characterData: true }); });
        await page.locator('#rf [type="submit"]').click();
        try { await page.waitForFunction(() => window.__formMessages.some(text => text.includes('Отправка подтверждена')), null, { timeout: 30000 }); }
        catch (error) { console.error(engine, { submitted: submissionCounts.get(engine), lostReply: lostResponses.has(engine), errors, messages: await page.evaluate(() => window.__formMessages), current: await page.locator('#msg').textContent() }); throw error; }
        assert.equal(stagingCounts.get(engine), 1, engine + ' bypasses an unavailable staging store'); assert.equal(lostResponses.has(engine), true); assert.equal(submissionCounts.get(engine), 1, engine + ' confirms lost reply without uploading again'); assert.deepEqual(errors, [], engine + ' JS errors');
        const rows = JSON.parse(await fs.readFile(path.join(root, 'data/report_form_submissions.json'), 'utf8')); assert.equal(rows.filter(row => row.machineNumber === 'ci-' + engine).length, 1);
        await page.waitForTimeout(1200); assert.match(await page.locator('#msg').textContent(), /Отправка подтверждена/, 'confirmation remains visible');
        await fill(page, 'ci-' + engine);
        assert.equal(await page.locator('#duplicateWarning').count(), 0);
        assert.equal(await page.locator('#placementSurveySection').isVisible(), false, 'completed station hides questions and survey photos');
        assert.equal(await page.locator('#surveyEntrancePhoto').isDisabled(), true);
        assert.equal(await page.locator('#photos').isEnabled(), true, 'main photos remain available');
        await page.locator('#rf [type="submit"]').click();
        await page.waitForFunction(() => /Форма успешно отправлена/.test(document.getElementById('msg').textContent), null, { timeout: 30000 });
        const independentRows = JSON.parse(await fs.readFile(path.join(root, 'data/report_form_submissions.json'), 'utf8'));
        assert.equal(independentRows.filter(row => row.machineNumber === 'ci-' + engine).length, 1, 'automatic five-minute deduplication keeps the first report without a browser warning');
        assert.deepEqual(duplicateLookups, [], 'submission never requests duplicate checks');
        const week = require('../services/reportFormSurveyStatus').SURVEY_INTERVAL_MS;
        for (const record of independentRows.filter(row => row.machineNumber === 'ci-' + engine)) record.formListsSnapshot.placementSurvey.submittedAt = new Date(Date.now() - week - 1).toISOString();
        await fs.writeFile(path.join(root, 'data/report_form_submissions.json'), JSON.stringify(independentRows));
        await fill(page, 'ci-' + engine);
        assert.equal(await page.locator('#placementSurveySection').isVisible(), true, 'seven-day expiry requires a new questionnaire and separate photos');
        assert.equal(await page.locator('#surveyEntrancePhoto').isEnabled(), true);
        await page.locator('#rf [type="submit"]').click();
        try { await page.waitForFunction(() => /Форма успешно отправлена|Отправка подтверждена/.test(document.getElementById('msg').textContent), null, { timeout: 30000 }); }
        catch (error) {
          console.error(engine, 'weekly renewal', { errors, submits: submissionCounts.get(engine), stages: stagingCounts.get(engine), state: await page.evaluate(() => ({
            message: document.getElementById('msg').textContent, survey: placementSurveyState, submitting: reportSubmitting,
            number: currentMachineNumberValue(), fio: document.getElementById('fioSelect').value, category: document.getElementById('category').value,
            online: currentOnlineValue(), answers: placementSurveyAnswers(), mainPhotos: selectedReportPhotos.length,
            surveyFiles: surveyPhotoSlots.map(slot => [slot.key, Boolean(selectedSurveyPhotos[slot.key]), document.getElementById(slot.field).files.length])
          })) }); throw error;
        }
        const renewedRows = JSON.parse(await fs.readFile(path.join(root, 'data/report_form_submissions.json'), 'utf8')).filter(row => row.machineNumber === 'ci-' + engine);
        assert.equal(renewedRows.length, 1, 'weekly renewal preserves the five-minute deduplication rule');
        assert.ok(Date.parse(renewedRows[0].formListsSnapshot.placementSurvey.submittedAt) > Date.now() - 60000);

        await page.locator('#machine').fill('draft-' + engine); await page.waitForTimeout(700); await page.reload(); await page.waitForFunction(expected => document.getElementById('machine').value === expected, 'draft-' + engine);
        await context.close();
        const workerContext = await browser.newContext({ viewport: { width: 390, height: 844 } }), workerPage = await workerContext.newPage();
        workerPage.on('pageerror', error => errors.push(error.message)); await fill(workerPage, 'sw-' + engine);
        await workerPage.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(Error('service worker not ready')), 15000))]).then(() => true));
        await workerPage.locator('#rf [type="submit"]').click();
        await workerPage.waitForFunction(() => /успешно отправлена|Отправка подтверждена/.test(document.getElementById('msg').textContent), null, { timeout: 30000 });
        assert.deepEqual(errors, [], engine + ' worker JS errors'); await workerContext.close();
        const statsPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
        statsPage.on('pageerror', error => errors.push(error.message));
        await statsPage.goto(base + '/report-form-statistics');
        await statsPage.waitForFunction(() => !document.getElementById('statsResults').hidden && document.querySelector('#statisticsTable tbody tr'));
        assert.equal(await statsPage.locator('#statisticsTable tbody tr').count(), 30);
        assert.ok(await statsPage.locator('#dailyChart svg rect').count() >= 1);
        assert.equal(await statsPage.locator('#exportStats').isEnabled(), true);
        const downloadPromise = statsPage.waitForEvent('download'); await statsPage.locator('#exportStats').click();
        assert.match((await downloadPromise).suggestedFilename(), /^form-statistics-.*\.csv$/);
        await statsPage.locator('#period').selectOption('7');
        await statsPage.waitForFunction(() => document.querySelectorAll('#statisticsTable tbody tr').length === 7 && document.getElementById('statsResults').getAttribute('aria-busy') === 'false');
        assert.deepEqual(errors, [], engine + ' statistics JS errors'); await statsPage.close();
        console.log(engine + ': statistics page, mobile graph, daily table, period and CSV passed');
        const operationsPage = await browser.newPage({ viewport:{width:390,height:844} });
        operationsPage.on('pageerror',error=>errors.push(error.message));
        await operationsPage.goto(base+'/operation-statistics');
        await operationsPage.waitForFunction(()=>!document.getElementById('operationResults').hidden && document.querySelectorAll('#operationDetails tbody tr').length===2);
        assert.equal(await operationsPage.locator('#operationChart svg').count(),1);
        assert.match(await operationsPage.locator('#operationDetails').textContent(),/Тестов <курьер>/);
        await operationsPage.locator('#taskTypeSummary').click();
        await operationsPage.locator('#taskType input[value="Выгрузка аппарата"]').check();
        let selectedTypesResponse=operationsPage.waitForResponse(response=>response.url().includes('/api/operation-statistics/statistics?')&&new URL(response.url()).searchParams.getAll('taskType').length===1);
        await operationsPage.locator('#operationFilters button[type="submit"]').click();await selectedTypesResponse;
        await operationsPage.waitForFunction(()=>!document.getElementById('operationResults').hidden&&document.querySelectorAll('#operationDetails tbody tr').length===1);
        await operationsPage.locator('#taskType input[value="Загрузка аппарата"]').check();
        selectedTypesResponse=operationsPage.waitForResponse(response=>response.url().includes('/api/operation-statistics/statistics?')&&new URL(response.url()).searchParams.getAll('taskType').length===2);
        await operationsPage.locator('#operationFilters button[type="submit"]').click();await selectedTypesResponse;
        await operationsPage.waitForFunction(()=>!document.getElementById('operationResults').hidden&&document.querySelectorAll('#operationDetails tbody tr').length===2);
        await operationsPage.locator('#clearTaskTypes').click();assert.equal(await operationsPage.locator('#taskType input:checked').count(),0);
        await operationsPage.locator('#selectAllTaskTypes').click();assert.equal(await operationsPage.locator('#taskType input:checked').count(),2);
        await operationsPage.locator('#clearTaskTypes').click();assert.equal(await operationsPage.locator('#taskTypeSummary').textContent(),'Все типы задач');
        await operationsPage.locator('#taskTypeSummary').click();
        await operationsPage.locator('#dateBasis').selectOption('completed');await operationsPage.locator('#operationFilters button[type="submit"]').click();
        await operationsPage.waitForFunction(()=>!document.getElementById('operationResults').hidden && document.querySelectorAll('#operationDetails tbody tr').length===1);
        await operationsPage.locator('#dateBasis').selectOption('created');await operationsPage.locator('#operationFilters button[type="submit"]').click();
        await operationsPage.waitForFunction(()=>!document.getElementById('operationResults').hidden && document.querySelectorAll('#operationDetails tbody tr').length===2);
        await operationsPage.locator('#status').selectOption('aborted');await operationsPage.locator('#operationFilters button[type="submit"]').click();
        await operationsPage.waitForFunction(()=>!document.getElementById('operationResults').hidden && document.getElementById('operationDetails').textContent.includes('Прервана'));
        assert.equal(await operationsPage.locator('#city option[value="spb"]').textContent(),'Санкт-Петербург');
        await operationsPage.locator('#city').selectOption('spb');
        const cityResponse=operationsPage.waitForResponse(response=>response.url().includes('/api/operation-statistics/statistics?')&&new URL(response.url()).searchParams.get('city')==='spb');
        await operationsPage.locator('#operationFilters button[type="submit"]').click();await cityResponse;
        await operationsPage.waitForFunction(()=>!document.getElementById('operationResults').hidden&&document.getElementById('operationDetails').textContent.includes('Санкт-Петербург'));
        await operationsPage.goto(base+'/operation-upload');
        await operationsPage.locator('#operationsFile').setInputFiles({name:'operations.csv',mimeType:'text/csv',buffer:operationFixture.source});
        await operationsPage.locator('#uploadOperations').click();
        await operationsPage.waitForFunction(()=>document.getElementById('importMessage').textContent.includes('Импорт завершён'));
        assert.match(await operationsPage.locator('#importResult').textContent(),/Добавлено/);
        assert.equal(await operationsPage.locator('#uploadOperations').isEnabled(),true);
        assert.deepEqual(errors,[],engine+' operation pages JS errors');await operationsPage.close();
        const vendingPage=await browser.newPage({viewport:{width:390,height:844}});let commits=0;
        vendingPage.on('request',request=>{if(request.url().endsWith('/api/public/vending/commit'))commits++;});
        await vendingPage.goto(base+'/vending-upload');
        await vendingPage.locator('#vendingFile').setInputFiles({name:'vending.csv',mimeType:'text/csv',buffer:Buffer.from(vendingCsv({chromium:2,firefox:3,webkit:4}[engine]))});
        await vendingPage.locator('#vendingUploadButton').click();await vendingPage.locator('#vendingPreview').waitFor({state:'visible'});
        await vendingPage.locator('#vendingCommit').click();await vendingPage.waitForFunction(()=>document.getElementById('vendingUploadStatus').textContent.includes('Замена подтверждена по содержимому'));
        await vendingPage.reload();await vendingPage.waitForFunction(()=>document.getElementById('vendingUploadStatus').textContent.includes('Замена подтверждена по содержимому'));assert.equal(commits,1);
        await vendingPage.close();console.log(engine+': vending replacement content verification and reload recovery passed');
        console.log(engine+': operation charts, employee/city detail, status/date filters and immediate upload progress passed');
        console.log(engine + ': real form, failed staging fallback, required photos, lost reply, persistent confirmation, draft reload and active service worker passed');
      } finally { await browser.close(); }
    }
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); process.chdir(previous); await fs.rm(root, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
