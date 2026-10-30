process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const sharp = require('sharp');
const { PLACEMENT_SURVEY } = require('../services/reportFormSurvey');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, 'public', name), 'utf8');

function browserProfile(options = {}) {
  const nodes = new Map(), requests = [], globalListeners = {}, timers = new Set();
  const collection = items => Object.assign({ length: items.length }, items);
  class Element {
    constructor(tag = 'div') {
      this.nodeType = 1; this.tagName = tag.toUpperCase(); this.children = []; this.listeners = {}; this._value = ''; this._text = ''; this.checked = false;
      const names = new Set();
      this.classList = { add: (...values) => values.forEach(v => names.add(v)), remove: (...values) => values.forEach(v => names.delete(v)), contains: value => names.has(value),
        toggle(value, force) { const enabled = force === undefined ? !names.has(value) : !!force; enabled ? names.add(value) : names.delete(value); return enabled; } };
      Object.defineProperty(this, 'className', { get: () => [...names].join(' '), set: value => { names.clear(); String(value).split(/\s+/).filter(Boolean).forEach(v => names.add(v)); } });
      this.files = collection([]); this.style = { setProperty() {} }; this.dataset = {};
    }
    get firstChild() { return this.children[0] || null; }
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentElement = null; return child; }
    set textContent(value) { this._text = value; this.children = []; }
    get textContent() { return this._text; }
    get options() { return collection(this.children.filter(child => child.tagName === 'OPTION')); }
    get value() { return this._value; }
    set value(value) { this._value = value; if (this.type === 'file' && value === '') this.files = collection([]); }
    setAttribute(name, value) { this[name] = value; }
    addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
    async fire(name) { for (const callback of this.listeners[name] || []) await callback({ target: this, preventDefault() {} }); }
    focus(options) { if (options) throw new TypeError('focus options unsupported'); this.focused = true; }
    scrollIntoView(options) { if (options && typeof options === 'object') throw new TypeError('scroll options unsupported'); this.scrolled = true; }
    querySelector() { return submitButton; }
    querySelectorAll() { return allNodes().filter(node => node.tagName === 'INPUT' && String(node.name || '').startsWith('survey_')); }
    reset() { this.resetCount = (this.resetCount || 0) + 1; }
  }
  const html = read('report-form.html');
  for (const match of html.matchAll(/<([a-z]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const element = new Element(match[1]); element.id = match[3];
    for (const key of ['type', 'name', 'value', 'class']) { const value = match[2].match(new RegExp('\\b' + key + '="([^"]*)"')); if (value) element[key === 'class' ? 'className' : key] = value[1]; }
    element.parentElement = new Element('label'); nodes.set(element.id, element);
  }
  const submitButton = new Element('button');
  function allNodes() {
    const result = new Set();
    function visit(node) { if (result.has(node)) return; result.add(node); node.children.forEach(visit); }
    nodes.forEach(visit); return [...result];
  }
  function find(selector) {
    const name = selector.match(/name="([^"]+)"/), type = selector.match(/type="([^"]+)"/);
    return allNodes().filter(node => node.tagName === 'INPUT' && (!name || node.name === name[1]) && (!type || node.type === type[1]) && (!selector.includes(':checked') || node.checked));
  }
  const config = { cityOptions: ['Москва', 'Санкт-Петербург', 'Сочи'], fioOptionsByCity: { Москва: ['Иван'] }, categoryOptions: ['NRP'], offlineReasonOptions: [], categoryRules: { NRP: { photoRequired: true } }, placementSurvey: PLACEMENT_SURVEY };
  class XHR {
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader() {}
    send(body) {
      requests.push({ method: this.method, url: this.url, body });
      const data = this.method === 'POST' ? { success: true, submissionId: 77 } : this.url.includes('/config') ? config : this.url.includes('/survey-status?') ? { machineNumber: new URLSearchParams(this.url.split('?')[1]).get('machineNumber'), completed: false } : this.url.includes('/duplicates') ? { count: 0 } : { items: [] };
      this.status = 200; this.responseText = JSON.stringify(data); queueMicrotask(() => this.onload());
    }
  }
  const context = {
    console: { log() {}, error() {} }, Element, FormData, XMLHttpRequest: XHR, URLSearchParams,
    File: undefined, fetch: undefined, AbortController: undefined,
    URL: { createObjectURL() { throw new Error('preview blocked'); }, revokeObjectURL() {} },
    localStorage: { getItem() { throw new Error('storage denied'); }, setItem() { throw new Error('storage denied'); }, removeItem() { throw new Error('storage denied'); } },
    setTimeout(callback, delay) { const timer = setTimeout(() => { timers.delete(timer); callback(); }, delay); timers.add(timer); timer.unref(); return timer; },
    clearTimeout(timer) { timers.delete(timer); clearTimeout(timer); },
    document: { getElementById: id => nodes.get(id), createElement: tag => new Element(tag), createTextNode: value => ({ nodeType: 3, textContent: value, children: [] }),
      querySelectorAll: find, querySelector: selector => find(selector)[0], documentElement: new Element('html') },
    addEventListener(name, callback) { globalListeners[name] = callback; }
  };
  if (options.blockedWorker) context.navigator = Object.defineProperty({}, 'serviceWorker', { get() { throw new Error('Service worker denied'); } });
  context.window = context;
  vm.createContext(context);
  vm.runInContext('Object.entries=undefined;Object.fromEntries=undefined;Promise.prototype.finally=undefined;', context);
  const scripts = ['report-form-compat.js', 'apiClient.js', 'report-form-api.js', 'report-form.js'];
  scripts.forEach(name => vm.runInContext(read(name), context, { filename: name }));
  return { context, nodes, requests, find, collection, submitButton, globalListeners, flush: () => new Promise(resolve => setImmediate(resolve)),
    dispose() { timers.forEach(clearTimeout); timers.clear(); } };
}

test('whole form starts and submits with XHR, old DOM methods, non-iterable FileList, denied storage and blocked previews', async t => {
  const browser = browserProfile(); t.after(() => browser.dispose()); await browser.flush();
  const { nodes, context, requests } = browser;
  const warmCalls = [], originalPrewarm = context.ReportFormApi.prewarmPhotos;
  context.ReportFormApi.prewarmPhotos = files => { warmCalls.push(Array.from(files, file => file.name)); originalPrewarm(files); };
  assert.equal(context.ReportFormStarted, true);
  assert.equal(nodes.get('citySelect').value, 'Москва', nodes.get('msg').textContent);
  assert.ok(Array.from(nodes.get('fioSelect').options).some(option => option.value === 'Иван'));
  nodes.get('fioSelect').value = 'Иван'; nodes.get('machine').value = '77'; nodes.get('category').value = 'NRP'; nodes.get('onlineYes').checked = true;
  await nodes.get('machine').fire('input'); await context.refreshPlacementSurveyStatus();
  await nodes.get('onlineYes').fire('change');
  assert.equal(nodes.get('onlineYes').parentElement.classList.contains('is-selected'), true, 'checked state works without CSS :has');
  for (const question of PLACEMENT_SURVEY.questions) {
    const input = browser.find(`input[name="survey_${question.id}"]`).find(option => option.value === question.options[0].id);
    input.checked = true; await input.fire('change');
  }
  for (const id of ['photos', 'surveyEntrancePhoto', 'surveyStationPhoto']) {
    nodes.get(id).files = browser.collection([new File(['original'], id + '.jpg', { type: '' })]);
    await nodes.get(id).fire('change');
  }
  nodes.get('surveyEntrancePhoto').files = browser.collection([]); await nodes.get('surveyEntrancePhoto').fire('change');
  assert.ok(warmCalls.some(names => names.includes('photos.jpg') && names.includes('surveyEntrancePhoto.jpg') && names.includes('surveyStationPhoto.jpg')), 'both photo blocks start preparation before submit');
  await nodes.get('rf').fire('submit');
  const post = requests.find(request => request.method === 'POST');
  assert.ok(post, nodes.get('msg').textContent);
  assert.equal(post.body.get('city'), 'Москва'); assert.equal(post.body.getAll('photos').length, 1);
  assert.equal(post.body.get('surveyEntrancePhoto').name, 'surveyEntrancePhoto.jpg', 'picker cancellation preserves previous selection');
  assert.equal(post.body.get('surveyStationPhoto').name, 'surveyStationPhoto.jpg');
  assert.equal(post.body.getAll('surveyCompetitorPhoto').length, 0);
  assert.match(nodes.get('msg').textContent, /77/); assert.equal(browser.submitButton.disabled, false);
});

test('unsupported startup errors show a message and all compatibility assets are public and versioned', t => {
  const browser = browserProfile(); t.after(() => browser.dispose()); browser.context.ReportFormStarted = false;
  browser.globalListeners.error({ filename: 'https://example.test/report-form.js?v=old' });
  assert.match(browser.nodes.get('msg').textContent, /Не удалось запустить форму/);
  const access = require('../config/accessRoutes'); assert.equal(access.isPublicPageAsset('/report-form-compat.js?v=20261015b'), true);
  const html = read('report-form.html'); assert.ok(html.indexOf('/report-form-compat.js?') < html.indexOf('/report-form.js?'));
  assert.match(html, /<noscript>/);
  for (const name of ['report-form-compat.js', 'report-form-api.js', 'report-form.js']) assert.doesNotMatch(read(name), /\?\.|\?\?/, name + ' must avoid ES2020 syntax');
});

test('server accepts genuine photos with missing/generic browser MIME and still rejects fake image bytes', async t => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.browser-photo-')), cwd = process.cwd();
  const dbPath = require.resolve('../services/reportFormDb'), routePath = require.resolve('../routes/reportForm'), auditPath = require.resolve('../services/auditService');
  const previous = new Map([dbPath, routePath, auditPath].map(key => [key, require.cache[key]]));
  process.chdir(dir); const stored = [];
  require.cache[dbPath] = { id: dbPath, loaded: true, exports: { isReady: async () => true, getConfig: async () => ({ fioOptionsByCity: { Москва: ['Иван'] }, categoryOptions: ['NRP'] }), saveSubmissionDeduplicated: async record => { stored.push(record); return { submissionId: stored.length, deduplicated: false, removedCount: 0 }; } } };
  require.cache[auditPath] = { id: auditPath, loaded: true, exports: { logAudit: async () => true } }; delete require.cache[routePath];
  const app = express(); app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); process.chdir(cwd); for (const [key, value] of previous) { if (value) require.cache[key] = value; else delete require.cache[key]; } fs.rmSync(dir, { recursive: true, force: true }); });
  const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#789abc' } }).jpeg().toBuffer();
  async function submit(type, bytes = image) {
    const body = new FormData(); for (const [key, value] of Object.entries({ city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да' })) body.append(key, value);
    body.append('photos', new Blob([bytes], { type }), 'camera.jpg');
    return fetch('http://127.0.0.1:' + server.address().port + '/api/public/report-form/submit', { method: 'POST', body });
  }
  for (const type of ['', 'application/octet-stream', 'binary/octet-stream', 'image/pjpeg', 'image/x-png']) assert.equal((await submit(type)).status, 200);
  assert.equal((await submit('application/octet-stream', 'not an image')).status, 400);
  assert.equal((await submit('text/plain')).status, 400);
  assert.equal(stored.length, 5);
});


test('denied service worker access does not prevent the form from starting', async t => {
  const browser = browserProfile({ blockedWorker: true }); t.after(() => browser.dispose()); await browser.flush();
  assert.equal(browser.context.ReportFormStarted, true);
  assert.ok(Array.from(browser.nodes.get('fioSelect').options).some(option => option.value === 'Иван'));
});
