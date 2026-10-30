process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const { PLACEMENT_SURVEY, readPlacementSurvey } = require('../services/reportFormSurvey');
const answers = Object.fromEntries(PLACEMENT_SURVEY.questions.map(q => [q.id, q.options[0].id]));

test('survey has all requested topics, simple traffic labels and stable snapshots', () => {
  assert.deepEqual(PLACEMENT_SURVEY.questions.map(q => q.id), ['visibility', 'traffic', 'accessibility', 'competition', 'physical_condition']);
  assert.equal(PLACEMENT_SURVEY.questions.find(q => q.id === 'competition').options.length, 4);
  const traffic = PLACEMENT_SURVEY.questions.find(q => q.id === 'traffic').options.map(o => o.label).join(' ');
  assert.match(traffic, /Проходное место/); assert.match(traffic, /часть гостей/); assert.match(traffic, /Людей рядом почти нет/);
  assert.doesNotMatch(traffic, /барная стойка|боковой проход/);
  const snapshot = readPlacementSurvey(JSON.stringify(answers), '1');
  assert.equal(snapshot.responses.length, 5);
  assert.equal(snapshot.responses[0].question, PLACEMENT_SURVEY.questions[0].title);
  assert.equal(snapshot.responses[0].answerLabel, PLACEMENT_SURVEY.questions[0].options[0].label);
  assert.equal(readPlacementSurvey(undefined, undefined), null, 'old clients keep working');
  for (const invalid of [null, [], {}, { ...answers, traffic: 'arbitrary' }, { ...answers, extra: 'x' }]) {
    assert.throws(() => readPlacementSurvey(JSON.stringify(invalid), '1'), { status: 400 });
  }
  assert.throws(() => readPlacementSurvey('{broken', '1'), { status: 400 });
  assert.throws(() => readPlacementSurvey(JSON.stringify(answers), '2'), { status: 400 });
});
test('survey config, multipart submission, admin API and CSV preserve every answer without DB migration', async (t) => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.survey-')), cwd = process.cwd();
  const dbPath = require.resolve('../services/reportFormDb'), auditPath = require.resolve('../services/auditService'), routePath = require.resolve('../routes/reportForm');
  const previous = new Map([dbPath, auditPath, routePath].map(file => [file, require.cache[file]]));
  const stored = [];
  process.chdir(dir);
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
    isReady: async () => true,
    getConfig: async () => ({ fioOptionsByCity: { 'Москва': ['Иван'] }, categoryOptions: ['NRP'], categoryRules: { NRP: { photoRequired: false } } }),
    saveSubmissionDeduplicated: async payload => { stored.push({ ...payload, id: stored.length + 1 }); return { submissionId: stored.length, deduplicated: false, removedCount: 0 }; },
    listSubmissions: async () => stored,
    countSubmissions: async () => stored.length
  } };
  require.cache[auditPath] = { id: auditPath, filename: auditPath, loaded: true, exports: { logAudit: async () => true } };
  delete require.cache[routePath];
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.authUser = { role: 'admin' }; next(); });
  app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve)); process.chdir(cwd);
    for (const [file, value] of previous) { if (value) require.cache[file] = value; else delete require.cache[file]; }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const config = await (await fetch(base + '/api/public/report-form/config')).json();
  assert.equal(config.placementSurvey.questions.length, 5);
  assert.deepEqual(config.cityOptions, ['Москва', 'Санкт-Петербург', 'Сочи']);
  async function submit(selected, version = '1') {
    const form = new FormData();
    for (const [key, value] of Object.entries({ city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да' })) form.append(key, value);
    if (selected !== undefined) { form.append('surveyAnswers', JSON.stringify(selected)); form.append('surveyVersion', version); }
    if (selected !== undefined) {
      const image = await require('sharp')({ create: { width: 16, height: 16, channels: 3, background: '#456789' } }).png().toBuffer();
      for (const name of ['surveyEntrancePhoto', 'surveyStationPhoto']) form.append(name, new Blob([image], { type: 'image/png' }), name + '.png');
    }
    return fetch(base + '/api/public/report-form/submit', { method: 'POST', body: form });
  }
  let response = await submit(answers);
  assert.equal(response.status, 200, await response.text());
  assert.equal(stored[0].city, 'Москва');
  assert.equal(stored[0].formListsSnapshot.placementSurvey.responses.length, 5);
  assert.equal((await submit({ visibility: 'clear' })).status, 400);
  assert.equal(stored.length, 1);
  assert.equal((await submit(undefined)).status, 200, 'an already opened older form remains accepted');
  assert.equal(stored[1].formListsSnapshot.placementSurvey, undefined);
  response = await fetch(base + '/api/report-form/submissions');
  assert.equal(response.status, 200);
  const admin = await response.json();
  const rows = Array.isArray(admin) ? admin : admin.items;
  assert.equal(rows[0].formListsSnapshot.placementSurvey.responses[0].answerId, answers.visibility);
  response = await fetch(base + '/api/report-form/export.csv');
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /survey_physical_condition/);
  for (const item of stored[0].formListsSnapshot.placementSurvey.responses) assert.ok(csv.includes(item.answerLabel));
});
test('admin output escapes captured answers and handles older reports', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form-admin.js'), 'utf8');
  const context = {};
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function renderPlacementSurvey('), source.indexOf('function esc(')) +
    source.slice(source.indexOf('function esc('), source.indexOf('\n', source.indexOf('function esc('))), context);
  assert.equal(context.renderPlacementSurvey({}), '');
  const output = context.renderPlacementSurvey({ formListsSnapshot: { placementSurvey: { responses: [{ label: '<script>', answerLabel: '<img src=x onerror=alert(1)>' }] } } });
  assert.ok(!output.includes('<script>')); assert.ok(!output.includes('<img ')); assert.match(output, /&lt;img/);
});

test('new form renders native radio groups, validates missing choices and restores draft answers', () => {
  const inputs = [];
  class Element {
    constructor(tag) { this.tagName = tag; this.children = []; this.classList = { toggle() {} }; }
    append(...children) { this.children.push(...children); }
    appendChild(child) { this.children.push(child); if (child.tagName === 'input') inputs.push(child); }
    replaceChildren() { this.children = []; inputs.length = 0; }
    addEventListener() {}
    focus() { this.focused = true; }
    scrollIntoView() {}
  }
  const container = new Element('div'), section = new Element('section');
  section.querySelectorAll = () => inputs;
  let message;
  const find = selector => {
    const match = selector.match(/name="([^"]+)"/);
    return inputs.filter(input => input.name === match?.[1] && (!selector.includes(':checked') || input.checked));
  };
  const context = {
    placementSurveyQuestions: [], setMessage: text => { message = text; }, saveDraft() {}, updateProgress() {},
    document: {
      getElementById: id => id === 'placementSurveyQuestions' ? container : id === 'placementSurveySection' ? section : null,
      createElement: tag => new Element(tag),
      querySelectorAll: find, querySelector: selector => find(selector)[0]
    }
  };
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function placementSurveyAnswers()'), source.indexOf('function setListsReady(')), context);
  // Labels append radio inputs rather than appendChild; collect rendered inputs.
  context.renderPlacementSurvey(PLACEMENT_SURVEY);
  function collect(node) {
    for (const child of node.children || []) { if (child.tagName === 'input' && !inputs.includes(child)) inputs.push(child); collect(child); }
  }
  collect(container);
  assert.equal(container.children.length, 5);
  assert.equal(inputs.length, 16);
  assert.equal(context.validatePlacementSurvey().valid, false);
  assert.match(message, /Заметность/);
  context.restorePlacementSurvey(answers);
  assert.equal(context.validatePlacementSurvey().valid, true);
  assert.equal(JSON.stringify(context.placementSurveyAnswers()), JSON.stringify(answers));
  const oldDraft = { ...answers, competition: 'removed-choice' };
  context.restorePlacementSurvey(oldDraft);
  assert.equal(context.validatePlacementSurvey().valid, false);
  assert.match(message, /Конкуренция/);
});
