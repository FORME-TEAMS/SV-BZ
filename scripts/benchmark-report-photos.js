// Run with: node scripts/benchmark-report-photos.js --rounds=2
// Each measurement runs in a fresh child, excluding fixture creation from RSS.
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { performance } = require('perf_hooks');
const { createHash } = require('crypto');
const sharp = require('sharp');

async function worker() {
  const [source, root, photoCount, requests] = process.argv.slice(3);
  const { compressReportPhotos, REPORT_PHOTO_CONCURRENCY } = require('../services/reportPhotoService');
  const groups = [];
  for (let group = 0; group < Number(requests); group++) {
    const files = [];
    for (let i = 0; i < Number(photoCount); i++) {
      const file = path.join(root, group + '-' + i + path.extname(source));
      await fs.copyFile(source, file);
      files.push({ path: file, filename: path.basename(file), size: (await fs.stat(file)).size });
    }
    groups.push(files);
  }
  const baselineMaxRssMiB = process.resourceUsage().maxRSS / 1024;
  const start = performance.now();
  const results = await Promise.all(groups.map(files => compressReportPhotos(files)));
  const durationMs = performance.now() - start;
  const peakRssMiB = process.resourceUsage().maxRSS / 1024; // Linux KiB
  const hash = createHash('sha256');
  for (const file of groups.flat()) hash.update(await fs.readFile(file.path));
  process.stdout.write(JSON.stringify({ concurrency: REPORT_PHOTO_CONCURRENCY, durationMs, baselineMaxRssMiB, peakRssMiB,
    outputBytes: results.flat().reduce((sum, result) => sum + result.bytes, 0), digest: hash.digest('hex') }));
}

function runWorker(args, concurrency, mode = '--worker') {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [__filename, mode, ...args], {
      env: { ...process.env, REPORT_PHOTO_CONCURRENCY: String(concurrency) }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '', error = '';
    child.stdout.on('data', data => { out += data; }); child.stderr.on('data', data => { error += data; });
    child.on('error', reject);
    child.on('close', code => { if (code) reject(new Error(error || 'Benchmark child exited: ' + code)); else { try { resolve(JSON.parse(out)); } catch (e) { reject(e); } } });
  });
}

async function fixture(root, name, width, height, format) {
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = (y * width + x) * 3, noise = ((x * 13 ^ y * 17) & 31);
    pixels[at] = 20 + x / width * 180 + noise;
    pixels[at + 1] = 20 + y / height * 180 + noise;
    pixels[at + 2] = 80 + 50 * Math.sin(x / 15) * Math.cos(y / 17) + noise;
  }
  const file = path.join(root, name + '.' + format);
  const image = sharp(pixels, { raw: { width, height, channels: 3 } });
  if (format === 'jpg') await image.jpeg({ quality: 98 }).toFile(file);
  else await image.webp({ quality: 88 }).toFile(file);
  return file;
}

function median(values) { const sorted = [...values].sort((a, b) => a - b); return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2; }
async function generateFixtures(root) {
  const jpeg12 = await fixture(root, '12mp', 4000, 3000, 'jpg');
  const jpeg24 = await fixture(root, '24mp', 6000, 4000, 'jpg');
  const webp = await fixture(root, 'prepared', 2560, 1920, 'webp');
  process.stdout.write(JSON.stringify({ jpeg12, jpeg24, webp }));
}
async function benchmark() {
  const rounds = Math.min(5, Math.max(1, Number(process.argv.find(arg => arg.startsWith('--rounds='))?.split('=')[1]) || 2));
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'report-photos-bench-'));
  try {
    // Keep raw fixture buffers out of the parent as well: fork/exec high-water
    // marks can otherwise inflate the measurement child's initial maxRSS.
    const { jpeg12, jpeg24, webp } = await runWorker([root], 1, '--fixtures');
    const cases = [
      { name: '8 JPEG 12 MP', source: jpeg12, photos: 8, requests: 1 },
      { name: '8 JPEG 24 MP', source: jpeg24, photos: 8, requests: 1 },
      { name: '8 prepared WebP', source: webp, photos: 8, requests: 1 },
      { name: '2 simultaneous reports, 8 JPEG 12 MP each', source: jpeg12, photos: 8, requests: 2 },
    ];
    const results = [];
    for (const item of cases) {
      const samples = [];
      for (let round = 0; round < rounds; round++) {
        // Alternate order to reduce systematic warming/order bias.
        for (const concurrency of round % 2 ? [2, 1] : [1, 2]) {
          const output = path.join(root, 'work'); await fs.mkdir(output);
          try { samples.push(await runWorker([item.source, output, String(item.photos), String(item.requests)], concurrency)); }
          finally { await fs.rm(output, { recursive: true, force: true }); }
        }
      }
      if (new Set(samples.map(sample => sample.digest)).size !== 1) throw new Error('Different output bytes for ' + item.name);
      const modes = [1, 2].map(concurrency => {
        const selected = samples.filter(sample => sample.concurrency === concurrency);
        return { concurrency, medianMs: Math.round(median(selected.map(sample => sample.durationMs))),
          maxRssMiB: Math.round(Math.max(...selected.map(sample => sample.peakRssMiB))),
          medianBaselineMaxRssMiB: Math.round(median(selected.map(sample => sample.baselineMaxRssMiB))) };
      });
      results.push({ name: item.name, inputBytesPerPhoto: (await fs.stat(item.source)).size, modes, identicalOutput: true, samples });
    }
    process.stdout.write(JSON.stringify({ node: process.version, platform: process.platform, architecture: process.arch,
      availableCpus: os.availableParallelism(), sharp: sharp.versions.sharp, vips: sharp.versions.vips,
      vipsConcurrency: sharp.concurrency(), rounds, results }, null, 2) + '\n');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

if (require.main === module) (process.argv[2] === '--fixtures' ? generateFixtures(process.argv[3]) : process.argv[2] === '--worker' ? worker() : benchmark()).catch(error => { console.error(error); process.exitCode = 1; });
