process.env.DB_ENABLED = 'false';
process.env.NODE_ENV = 'test';
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { chromium, firefox, webkit } = require('playwright');
const root = path.resolve(__dirname, '..');

(async () => {
  const app = express();
  app.get('/api/public/site-version', (_req, res) => res.json({ version: 'map-mobile-network-test' }));
  app.get('/api/polygon-stats/marker-layers', (_req, res) => res.json({ layers: [] }));
  app.get('/api/polygon-stats/polygons', (_req, res) => res.json({ cities: ['76663cd1-710b-490f-aabc-997660fee3f7'], polygons: [] }));
  app.get('/api/polygon-stats/public-map', (_req, res) => res.json({ machines: [], count: 0, sourceVersion: 'test', city: '76663cd1-710b-490f-aabc-997660fee3f7' }));
  app.get('/polygon-stats-map', (_req, res) => res.sendFile(path.join(root, 'public/polygon-stats-map.html')));
  app.use(express.static(path.join(root, 'public')));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [name, launcher] of Object.entries({ chromium, firefox, webkit })) {
      const browser = await launcher.launch({ headless: true });
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(error.message));
        await page.route('https://api-maps.yandex.ru/**', route => route.abort('failed'));
        const filtersReady = page.waitForResponse(response => response.url().includes('/api/polygon-stats/polygons?city='));
        await page.goto(base + '/polygon-stats-map');
        await filtersReady;
        await page.locator('#publicPolygonMapPriority').selectOption('all');
        await page.locator('.polygon-stats-map-empty-message').waitFor({ state: 'visible', timeout: 10000 });
        const fallback = await page.locator('.polygon-stats-map-empty-message').textContent();
        assert.match(fallback, /Яндекс.Карты недоступны в этой сети/);
        assert.match(fallback, /api-maps\.yandex\.ru/);
        assert.match(await page.locator('#publicPolygonMapStatus').textContent(), /api-maps\.yandex\.ru/);
        assert.deepEqual(pageErrors, [], name + ' should not throw on a blocked Yandex Maps host');
        await context.close();
        console.log(name + ': mobile network block displays actionable map fallback');
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
