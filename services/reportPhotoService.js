const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');

const MAX_PHOTO_EDGE = 2560;
const WEBP_QUALITY = 88;
const MAX_INPUT_PIXELS = 100 * 1000 * 1000;
function unsupportedHeifDecoder(error) {
  return /(?:heif|heic).*unsupported|unsupported.*(?:hevc|heif|heic)|no decoding plugin|not compiled.*(?:heif|heic)/i.test(error.message);
}

async function compressReportPhoto(file) {
  const originalPath = file.path;
  const outputPath = path.join(path.dirname(originalPath), path.basename(originalPath, path.extname(originalPath)) + '.webp');
  const temporaryPath = outputPath + '.tmp';
  let metadata;
  try {
    metadata = await sharp(originalPath, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch (error) {
    // Some libvips builds cannot decode HEIC/HEIF. Keep the uploaded photo
    // available in that case; do not substitute a failed or empty conversion.
    const ext = path.extname(originalPath).toLowerCase();
    if (['.heic', '.heif'].includes(ext) && unsupportedHeifDecoder(error)) {
      return { compressed: false, reason: 'unsupported_heif', originalBytes: file.size, bytes: file.size };
    }
    const invalid = new Error('Не удалось прочитать фото. Загрузите корректное изображение JPG, PNG или WEBP.');
    invalid.status = 400;
    throw invalid;
  }
  if (!['jpeg', 'png', 'webp', 'gif', 'heif'].includes(metadata.format)) {
    throw Object.assign(new Error('Недопустимый формат фотографии. Выберите JPG, PNG, WEBP, GIF или HEIC/HEIF.'), { status: 400 });
  }
  // Preserve animated images in full rather than losing all but the first frame.
  if ((metadata.pages || 1) > 1) {
    return { compressed: false, reason: 'animated', originalBytes: file.size, bytes: file.size };
  }
  const originalBytes = (await fs.stat(originalPath)).size;
  // Canvas output from the form is already bounded and encoded. Avoid another
  // lossy pass and unnecessary CPU for small, correctly oriented WebP uploads.
  if (metadata.format === 'webp' && metadata.width <= MAX_PHOTO_EDGE && metadata.height <= MAX_PHOTO_EDGE
    && !metadata.orientation && originalBytes <= 1024 * 1024) {
    return { compressed: false, reason: 'optimized_webp', originalBytes, bytes: originalBytes };
  }
  try {
    const result = await sharp(originalPath, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({ width: MAX_PHOTO_EDGE, height: MAX_PHOTO_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY, effort: 4 })
      .toFile(temporaryPath);
    if (result.size >= originalBytes) {
      await fs.rm(temporaryPath, { force: true });
      return { compressed: false, reason: 'already_small', originalBytes, bytes: originalBytes };
    }
    // A WebP input can have the same output name. Rename atomically over it.
    await fs.rename(temporaryPath, outputPath);
    if (originalPath !== outputPath) await fs.unlink(originalPath);
    file.path = outputPath;
    file.filename = path.basename(outputPath);
    file.mimetype = 'image/webp';
    file.size = result.size;
    return { compressed: true, originalBytes, bytes: result.size };
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    if (outputPath !== originalPath) await fs.rm(outputPath, { force: true }).catch(() => {});
    // HEIC metadata can be readable even when its HEVC decoder is unavailable.
    if (metadata.format === 'heif' && unsupportedHeifDecoder(error)) {
      return { compressed: false, reason: 'unsupported_heif', originalBytes, bytes: originalBytes };
    }
    throw error;
  }
}

function photoConcurrency(value = process.env.REPORT_PHOTO_CONCURRENCY) {
  // Explicit opt-in, capped at two. Unknown values keep the safe serial mode.
  return String(value || '').trim() === '2' ? 2 : 1;
}

function createReportPhotoProcessor({ concurrency = 1, processPhoto = compressReportPhoto } = {}) {
  const limit = photoConcurrency(concurrency);
  const waiting = [];
  let active = 0;
  async function run(task) {
    const queuedAt = Date.now();
    if (waiting.length >= 200) throw Object.assign(new Error('Очередь обработки фото заполнена'), { status: 503 });
    if (active >= limit) await new Promise(resolve => waiting.push(resolve));
    else active++;
    require('./observability').observeMetric('photo.wait_ms', Date.now() - queuedAt);
    const began = Date.now();
    try { return await task(); }
    finally {
      require('./observability').observeMetric('photo.processing_ms', Date.now() - began);
      const next = waiting.shift();
      if (next) next(); else active--;
    }
  }
  const processPhotos = async function(files = []) {
    const results = new Array(files.length);
    let index = 0, failure;
    async function worker() {
      while (!failure && index < files.length) {
        const current = index++;
        try { await run(async () => {
          if (failure) return;
          try { results[current] = await processPhoto(files[current]); }
          catch (error) { failure = failure || error; }
        }); } catch (error) { failure = failure || error; }
      }
    }
    // Wait for all started conversions even on error. The route can then safely
    // clean originals/outputs without racing a conversion that is still writing.
    await Promise.all(Array.from({ length: Math.min(limit, files.length) }, worker));
    if (failure) throw failure;
    return results;
  };
  processPhotos.runTask = run;
  processPhotos.queueStats = () => ({ active, queued: waiting.length, limit });
  return processPhotos;
}

const REPORT_PHOTO_CONCURRENCY = photoConcurrency();
// One shared limiter for all report requests in this process, not two per user.
const compressReportPhotos = createReportPhotoProcessor({ concurrency: REPORT_PHOTO_CONCURRENCY });

module.exports = { compressReportPhoto, compressReportPhotos, createReportPhotoProcessor, photoConcurrency,
  photoQueueStats: () => compressReportPhotos.queueStats(), runPhotoTask: task => compressReportPhotos.runTask(task), REPORT_PHOTO_CONCURRENCY, MAX_PHOTO_EDGE, WEBP_QUALITY };
