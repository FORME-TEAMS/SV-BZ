process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const express = require('express');
const { compressReportPhoto } = require('../services/reportPhotoService');

async function directory(t) {
  const dir = await fs.mkdtemp(path.join(__dirname, '.report-photo-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
async function upload(dir, name, buffer) {
  const file = { path: path.join(dir, name), filename: name, size: buffer.length };
  await fs.writeFile(file.path, buffer);
  return file;
}
async function photo() {
  const width = 3200, height = 2400;
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = (y * width + x) * 3;
    pixels[offset] = Math.round(x / width * 200 + 20);
    pixels[offset + 1] = Math.round(y / height * 200 + 20);
    pixels[offset + 2] = Math.round(100 + 60 * Math.sin(x / 15) * Math.cos(y / 15));
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } }).jpeg({ quality: 98 }).toBuffer();
}
test('large photo becomes a smaller WebP without crop; resized detail remains close', async (t) => {
  const dir = await directory(t);
  const source = await photo();
  const file = await upload(dir, 'phone.jpg', source);
  const result = await compressReportPhoto(file);
  assert.equal(result.compressed, true);
  assert.ok(result.bytes < source.length / 2);
  assert.equal(file.filename, 'phone.webp');
  assert.equal(file.mimetype, 'image/webp');
  assert.deepEqual(await fs.readdir(dir), ['phone.webp'], 'original and temporary files are removed');
  const meta = await sharp(file.path).metadata();
  assert.equal(meta.width, 2560); assert.equal(meta.height, 1920);
  const before = await sharp(source).resize(2560, 1920).raw().toBuffer();
  const after = await sharp(file.path).raw().toBuffer();
  let error = 0;
  for (let i = 0; i < before.length; i++) error += Math.abs(before[i] - after[i]);
  assert.ok(error / before.length < 5, 'mean channel error on the detailed fixture < 5/255');
  t.diagnostic('Fixture: ' + source.length + ' → ' + result.bytes + ' bytes');
  const webp = await upload(dir, 'original.webp', await sharp(source).webp({ quality: 98 }).toBuffer());
  assert.equal((await compressReportPhoto(webp)).compressed, true);
  assert.equal(webp.filename, 'original.webp');
  assert.equal((await sharp(webp.path).metadata()).width, 2560);
  assert.ok(!(await fs.readdir(dir)).some((name) => name.endsWith('.tmp')));
});

test('phone EXIF orientation is applied, metadata stripped and small dimensions not enlarged', async (t) => {
  const dir = await directory(t);
  const source = await sharp({ create: { width: 600, height: 300, channels: 3, background: '#5599bb' } })
    .jpeg({ quality: 98 }).withMetadata({ orientation: 6 }).toBuffer();
  const file = await upload(dir, 'rotated.jpg', source);
  assert.equal((await compressReportPhoto(file)).compressed, true);
  const meta = await sharp(file.path).metadata();
  assert.equal(meta.width, 300); assert.equal(meta.height, 600);
  assert.equal(meta.orientation, undefined);
  assert.equal(meta.exif, undefined);
});

test('transparent PNG keeps alpha; already small input is preserved byte for byte', async (t) => {
  const dir = await directory(t);
  const source = await sharp({ create: { width: 800, height: 600, channels: 4, background: '#ffffff00' } }).png().toBuffer();
  const file = await upload(dir, 'transparent.png', source);
  await compressReportPhoto(file);
  assert.equal((await sharp(file.path).metadata()).hasAlpha, true);
  const small = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#fff' } }).webp({ quality: 10 }).toBuffer();
  const tiny = await upload(dir, 'tiny.webp', small);
  assert.equal((await compressReportPhoto(tiny)).compressed, false);
  assert.deepEqual(await fs.readFile(tiny.path), small);
  assert.ok(!(await fs.readdir(dir)).some((name) => name.endsWith('.tmp')));
});

test('animated GIF retains frames and corrupt JPG fails without conversion leftovers', async (t) => {
  const dir = await directory(t);
  const frames = Buffer.concat([Buffer.alloc(60 * 60 * 3, 0), Buffer.alloc(60 * 60 * 3, 255)]);
  const animated = await sharp(frames, { raw: { width: 60, height: 120, channels: 3, pageHeight: 60 } })
    .gif({ delay: [100, 100], loop: 0 }).toBuffer();
  assert.equal((await sharp(animated).metadata()).pages, 2);
  const file = await upload(dir, 'animation.gif', animated);
  assert.equal((await compressReportPhoto(file)).reason, 'animated');
  assert.deepEqual(await fs.readFile(file.path), animated);
  const corrupt = await upload(dir, 'broken.jpg', Buffer.from('not a photo'));
  await assert.rejects(compressReportPhoto(corrupt), { status: 400 });
  const fakeHeic = await upload(dir, 'broken.heic', Buffer.from('not a photo'));
  await assert.rejects(compressReportPhoto(fakeHeic), { status: 400 });
  assert.deepEqual((await fs.readdir(dir)).sort(), ['animation.gif', 'broken.heic', 'broken.jpg']);
});

test('submit stores compressed URLs and cleans files on bad photo or database failure', async (t) => {
  const dir = await directory(t);
  const previousCwd = process.cwd();
  const dbPath = require.resolve('../services/reportFormDb');
  const auditPath = require.resolve('../services/auditService');
  const routePath = require.resolve('../routes/reportForm');
  const previous = new Map([dbPath, auditPath, routePath].map((file) => [file, require.cache[file]]));
  const submissions = [];
  let failDb = false;
  process.chdir(dir);
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
    isReady: async () => true,
    getConfig: async () => ({ fioOptionsByCity: { 'Москва': ['Иван'] }, categoryOptions: ['NRP'] }),
    saveSubmissionDeduplicated: async (payload) => { if (failDb) throw new Error('database offline'); submissions.push(payload); return { submissionId: 42, deduplicated: false, removedCount: 0 }; }
  } };
  require.cache[auditPath] = { id: auditPath, filename: auditPath, loaded: true, exports: { logAudit: async () => {} } };
  delete require.cache[routePath];
  const app = express();
  app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    process.chdir(previousCwd);
    for (const [file, original] of previous) { if (original) require.cache[file] = original; else delete require.cache[file]; }
  });
  const source = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#4455aa' } }).jpeg({ quality: 98 }).toBuffer();
  async function submit(buffers) {
    const form = new FormData();
    for (const [key, value] of Object.entries({ city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да' })) form.append(key, value);
    buffers.forEach((buffer, i) => form.append('photos', new Blob([buffer], { type: 'image/jpeg' }), 'photo' + i + '.jpg'));
    return fetch('http://127.0.0.1:' + server.address().port + '/api/public/report-form/submit', { method: 'POST', body: form });
  }
  assert.equal((await submit([source, source])).status, 200);
  assert.equal(submissions[0].city, 'Москва');
  assert.equal(submissions[0].photos.length, 2);
  const uploadDir = path.join(dir, 'uploads/report-form');
  const saved = await fs.readdir(uploadDir);
  assert.ok(saved.every((file) => file.endsWith('.webp')));
  assert.ok(submissions[0].photos.every((url) => saved.includes(path.basename(url))));
  assert.equal((await submit([source, Buffer.from('broken')])).status, 400);
  failDb = true;
  assert.equal((await submit([source])).status, 500);
  // Route cleanup uses asynchronous unlink, let those pending callbacks finish.
  for (let i = 0; i < 20; i++) {
    if ((await fs.readdir(uploadDir)).length === saved.length) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.deepEqual((await fs.readdir(uploadDir)).sort(), saved.sort());
  assert.equal(submissions.length, 1);
});
