const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const {
  isWorkshiftsFile,
  DEFAULT_WORKSHIFTS_DIR,
  REMOTE_CACHE_DIR,
  fileMeta,
  parseHrefCandidates,
  inferRemoteTime,
  getLocalCandidateDirs,
  findNewestLocalWorkshiftsFile,
  findNewestRemoteWorkshiftsFile,
  downloadRemoteWorkshiftsFile
} = require('../services/workshiftsSource');

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workshifts-source-'));
  const remoteNewName = `workshifts_2026_05_15_${process.pid}.csv`;
  const remoteOldName = `workshifts_2026_05_14_${process.pid}.csv`;
  const older = path.join(dir, 'workshifts_2026_05_14.csv');
  const newer = path.join(dir, 'workshifts_2026_05_15.csv');
  fs.writeFileSync(older, 'old');
  fs.writeFileSync(newer, 'new');
  fs.utimesSync(older, new Date('2026-05-14T00:00:00Z'), new Date('2026-05-14T00:00:00Z'));
  fs.utimesSync(newer, new Date('2099-05-15T00:00:00Z'), new Date('2099-05-15T00:00:00Z'));

  assert.strictEqual(isWorkshiftsFile('workshifts_2026_05_15.csv'), true);
  assert.strictEqual(DEFAULT_WORKSHIFTS_DIR.endsWith(`${path.sep}data`), true);
  assert.strictEqual(REMOTE_CACHE_DIR, path.join(DEFAULT_WORKSHIFTS_DIR, 'remote_workshifts'));
  const defaultDirs = getLocalCandidateDirs({ locals: {} });
  assert.ok(defaultDirs.includes(path.resolve(DEFAULT_WORKSHIFTS_DIR)));
  assert.ok(defaultDirs.every((candidate) => !candidate.toLowerCase().includes('downloads')));
  assert.strictEqual(isWorkshiftsFile('other.csv'), false);
  assert.strictEqual(findNewestLocalWorkshiftsFile({ locals: { workshiftsDir: dir } }), newer);
  assert.strictEqual(fileMeta(newer).name, 'workshifts_2026_05_15.csv');
  assert.deepStrictEqual(parseHrefCandidates('<a href="workshifts_2026_05_14.csv">old</a><a href="/files/workshifts_2026_05_15.cvs">new</a><a href="notes.txt">x</a>'), ['workshifts_2026_05_14.csv', 'workshifts_2026_05_15.cvs']);
  assert.ok(inferRemoteTime('workshifts_2026_05_15.csv') > inferRemoteTime('workshifts_2026_05_14.csv'));

  const server = http.createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<a href="${remoteOldName}">old</a><a href="${remoteNewName}">new</a>`);
      return;
    }
    if (req.method === 'HEAD') {
      res.setHeader('Last-Modified', req.url.includes('15') ? 'Fri, 15 May 2026 10:00:00 GMT' : 'Thu, 14 May 2026 10:00:00 GMT');
      res.end();
      return;
    }
    if (req.url === `/${remoteNewName}`) {
      res.end('remote-new');
      return;
    }
    res.statusCode = 404;
    res.end('missing');
  });

  await listen(server);
  try {
    const base = `http://127.0.0.1:${server.address().port}/`;
    const newestRemote = await findNewestRemoteWorkshiftsFile(base);
    assert.strictEqual(newestRemote, `${base}${remoteNewName}`);
    const app = { locals: {} };
    const downloaded = await downloadRemoteWorkshiftsFile(newestRemote, app);
    assert.strictEqual(fs.readFileSync(downloaded, 'utf8'), 'remote-new');
    assert.strictEqual(app.locals.lastResolvedCsvSource, 'remote');
    fs.unlinkSync(downloaded);
    fs.rmSync(REMOTE_CACHE_DIR, { recursive: true, force: true });
  } finally {
    server.close();
  }

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('workshiftsSource.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
