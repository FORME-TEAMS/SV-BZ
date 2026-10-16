const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const express = require('express');
const root = path.resolve(__dirname, '..');
const initial = '1111111111111111', next = '2222222222222222';

function browser() {
  const ids = {}, requests = [], timers = [], events = {};
  let now = 1000000, reloads = 0;
  const document = { hidden: false, activeElement: null, addEventListener: (name, fn) => { events[name] = fn; } };
  function element(tag) {
    return { tag, hidden: false, disabled: false, style: {}, children: [],
      appendChild(child) { this.children.push(child); if (child.id) ids[child.id] = child; },
      focus() { document.activeElement = this; },
      contains(child) { return this.buttons && this.buttons.includes(child); },
      querySelector() { return this.buttons[0]; },
      querySelectorAll() { return this.buttons; },
      set innerHTML(value) {
        this.html = value;
        this.buttons = ['close', 'siteUpdateLater', 'siteUpdateReload'].map(id => { const button = element('button'); ids[id] = button; return button; });
        ids.siteUpdateBusy = element('p');
      }
    };
  }
  document.head = element('head'); document.body = element('body'); document.body.style.overflow = 'auto';
  const originalFocus = element('input'); originalFocus.focus();
  document.createElement = element;
  document.getElementById = id => ids[id];
  document.querySelector = () => ({ getAttribute: () => initial });
  const window = {
    document, location: { reload() { reloads++; } },
    addEventListener: (name, fn) => { events[name] = fn; },
    setInterval: fn => { events.interval = fn; },
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    XMLHttpRequest: function () {
      this.open = (method, url) => { this.method = method; this.url = url; };
      this.send = () => requests.push(this);
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'public/site-update.js'), 'utf8'), { window, document, Date: { now: () => now } });
  function respond(version, status = 200) {
    const xhr = requests.shift(); assert.ok(xhr, 'a version request exists');
    assert.match(xhr.url, /^\/api\/public\/site-version\?t=/);
    assert.equal(xhr.timeout, 5000);
    xhr.status = status; xhr.responseText = JSON.stringify({ version }); xhr.onload();
  }
  return { window, document, ids, requests, timers, events, originalFocus, respond,
    get reloads() { return reloads; }, advance(ms) { now += ms; },
    confirm() { window.SiteUpdate.check(); respond(next); assert.ok(!ids.siteUpdateOverlay); timers.find(t => t.ms === 1000).fn(); respond(next); }
  };
}

test('a confirmed deployment shows one accessible dialog, and reload requires a click', () => {
  const b = browser(); b.confirm();
  assert.equal(b.ids.siteUpdateOverlay.hidden, false);
  assert.match(b.ids.siteUpdateOverlay.html, /role="alertdialog"/);
  assert.match(b.ids.siteUpdateOverlay.html, /Сайт обновлён/);
  assert.equal(b.reloads, 0);
  b.events.focus(); b.events.interval();
  assert.equal(b.document.body.children.length, 1);
  b.ids.siteUpdateReload.onclick(); assert.equal(b.reloads, 1);
});

test('unchanged versions, failed requests and hidden tabs do not interrupt work', () => {
  const b = browser();
  b.document.hidden = true; b.events.interval(); assert.equal(b.requests.length, 0);
  b.document.hidden = false; b.events.visibilitychange(); b.respond(initial);
  b.window.SiteUpdate.check(); b.requests.shift().onerror();
  b.window.SiteUpdate.check(); b.respond('bad response');
  b.window.SiteUpdate.check(); b.respond(next, 503);
  assert.equal(b.ids.siteUpdateOverlay, undefined);
  assert.equal(b.reloads, 0);
  b.window.SiteUpdate.check(); b.respond(next); // First candidate.
  b.window.SiteUpdate.check(); b.respond(initial); // Rollback cancels candidate.
  b.window.SiteUpdate.check(); b.respond(next);
  assert.equal(b.ids.siteUpdateOverlay, undefined);
});

test('Later and Escape defer the reminder for five minutes and restore focus', () => {
  const b = browser(); b.confirm(); b.ids.siteUpdateLater.onclick();
  assert.equal(b.ids.siteUpdateOverlay.hidden, true);
  assert.equal(b.document.body.style.overflow, 'auto');
  assert.equal(b.document.activeElement, b.originalFocus);
  b.advance(299999); b.events.focus(); assert.equal(b.ids.siteUpdateOverlay.hidden, true);
  b.advance(1); b.events.interval(); assert.equal(b.ids.siteUpdateOverlay.hidden, false);
  let prevented = false; b.events.keydown({ key: 'Escape', preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.equal(b.ids.siteUpdateOverlay.hidden, true);
  assert.equal(b.reloads, 0);
});

test('overlapping submissions block reload until every operation finishes, including repeated cleanup', () => {
  const b = browser(), finish1 = b.window.SiteUpdate.beginTask(), finish2 = b.window.SiteUpdate.beginTask();
  b.confirm(); assert.equal(b.ids.siteUpdateReload.disabled, true);
  assert.equal(b.ids.siteUpdateBusy.hidden, false);
  assert.equal(b.document.activeElement, b.ids.siteUpdateLater);
  b.ids.siteUpdateReload.onclick(); assert.equal(b.reloads, 0);
  finish1(); finish1(); assert.equal(b.ids.siteUpdateReload.disabled, true);
  finish2(); assert.equal(b.ids.siteUpdateReload.disabled, false);
  assert.equal(b.ids.siteUpdateBusy.hidden, true);
  b.ids.siteUpdateReload.onclick(); assert.equal(b.reloads, 1);
});

test('keyboard navigation remains inside the dialog', () => {
  const b = browser(); b.confirm(); let prevented = false;
  b.events.keydown({ key: 'Tab', preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.equal(b.document.activeElement, b.ids.close);
  b.events.keydown({ key: 'Tab', shiftKey: true, preventDefault() {} });
  assert.equal(b.document.activeElement, b.ids.siteUpdateReload);
});

test('public version endpoint is lightweight, uncached and matches every static page and dynamic catalog', async () => {
  const service = require('../services/siteRelease');
  const app = express(); app.get('/api/public/site-version', service.sendSiteVersion);
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  try {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/public/site-version');
    assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /no-store/);
    const data = await response.json(); assert.deepEqual(Object.keys(data), ['version']); assert.match(data.version, /^[a-f0-9]{16}$/);
    for (const file of fs.readdirSync(path.join(root, 'public')).filter(file => file.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(root, 'public', file), 'utf8');
      assert.ok(html.includes(service.releaseHead()), file);
      assert.equal((html.match(/name="site-release"/g) || []).length, 1, file);
    }
    assert.ok(fs.readFileSync(path.join(root, 'routes/franchiseMaps.js'), 'utf8').includes('${releaseHead()}'));
    const serverSource = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
    assert.ok(serverSource.indexOf("app.get('/api/public/site-version'") < serverSource.indexOf("app.use('/api',"));
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('release generation is deterministic, detects backend changes and ignores uploaded data', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'site-update-'));
  const put = (file, content) => { fs.mkdirSync(path.dirname(path.join(fixture, file)), { recursive: true }); fs.writeFileSync(path.join(fixture, file), content); };
  const run = (...args) => execFileSync(process.execPath, ['scripts/version-assets.js', ...args], { cwd: fixture, stdio: 'pipe' });
  const version = () => JSON.parse(fs.readFileSync(path.join(fixture, 'config/siteRelease.json'), 'utf8')).version;
  try {
    put('scripts/version-assets.js', fs.readFileSync(path.join(root, 'scripts/version-assets.js')));
    put('public/index.html', '<html><head></head><body><script src="/app.js"></script></body></html>');
    put('public/app.js', 'hello'); put('public/site-update.js', 'notifier');
    put('services/example.js', 'backend1'); put('config/settings.json', '{}');
    put('server.js', 'server'); put('package.json', '{}'); put('package-lock.json', '{}');
    run(); const first = version(); run(); assert.equal(version(), first); run('--check');
    put('data/vending.csv', 'new data'); run(); assert.equal(version(), first);
    put('services/example.js', 'backend2');
    assert.throws(() => run('--check'));
    assert.equal(version(), first, 'check never mutates generated files');
    run(); assert.notEqual(version(), first); run('--check');
    const html = fs.readFileSync(path.join(fixture, 'public/index.html'), 'utf8');
    assert.equal((html.match(/name="site-release"/g) || []).length, 1);
  } finally { fs.rmSync(fixture, { recursive: true, force: true }); }
});

test('the deployed Express app serves the notifier anonymously while protected pages still require login', async () => {
  process.env.DB_ENABLED = 'false';
  process.env.AUTH_SECRET = 'site-update-test-secret';
  const { app } = require('../server');
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const version = await fetch(base + '/api/public/site-version');
    assert.equal(version.status, 200); assert.match(version.headers.get('cache-control'), /no-store/);
    assert.equal((await version.json()).version, require('../config/siteRelease.json').version);
    const script = await fetch(base + '/site-update.js?v=' + require('../config/assetVersions.json')['site-update.js']);
    assert.equal(script.status, 200); assert.match(script.headers.get('content-type'), /javascript/);
    assert.match(await script.text(), /Сайт обновлён/);
    const form = await fetch(base + '/report-form');
    assert.equal(form.status, 200); assert.ok((await form.text()).includes(require('../services/siteRelease').releaseHead()));
    const protectedPage = await fetch(base + '/schedule', { redirect: 'manual' });
    assert.equal(protectedPage.status, 302); assert.equal(protectedPage.headers.get('location'), '/login');
  } finally { await new Promise(resolve => server.close(resolve)); }
});
