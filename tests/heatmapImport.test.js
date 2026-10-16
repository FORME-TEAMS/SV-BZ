process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const express = require('express');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
const csv = number => `display_number,franchisee_id,status,latitude,longitude\n${number},${M},ok,55,37\n`;
test('heatmap import uses the canonical validated vending replacement, backups and disk uploads', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'heatmap-import-')), previous = process.cwd(); process.chdir(root);
  let server;
  try {
    await fs.mkdir('data'); await fs.writeFile('data/vending.csv', csv(1));
    const app = express(); app.use((req, _res, next) => { req.authUser = { role: 'admin' }; next(); }); app.use('/api/heatmap', require('../routes/heatmap'));
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    const upload = async content => { const form = new FormData(); form.append('city', M); form.append('vendings', new Blob([content]), 'vending.csv'); const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/heatmap/upload', { method: 'POST', body: form }); return { status: response.status, data: await response.json() }; };
    const good = await upload(csv(2)); assert.equal(good.status, 200, JSON.stringify(good.data)); assert.equal(good.data.savedFiles[0].targetName, 'vending.csv');
    assert.equal(await fs.readFile('data/vending.csv', 'utf8'), csv(2)); assert.equal((await require('../services/vendingImportService').listBackups(path.join(root, 'data'))).length, 1);
    const bad = await upload('invalid,file\nno,coordinates'); assert.equal(bad.status, 400); assert.equal(await fs.readFile('data/vending.csv', 'utf8'), csv(2));
    assert.deepEqual(await fs.readdir('data/.heatmap-upload'), []);
  } finally { if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } process.chdir(previous); await fs.rm(root, { recursive: true, force: true }); }
});
