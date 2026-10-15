const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const flights = new Map();
async function reportPhotoPreview(root, name) {
  if (!name || path.basename(name) !== name || /[\\\x00]/.test(name) || !/\.(?:jpg|jpeg|png|webp|gif|heic|heif)$/i.test(name)) {
    throw Object.assign(new Error('Фото не найдено'), { status: 404 });
  }
  const source = path.join(root, name), output = path.join(root, '.previews', name + '.webp');
  const stat = await fs.stat(source);
  const cached = await fs.stat(output).catch(() => null);
  if (cached && cached.mtimeMs >= stat.mtimeMs) return output;
  if (flights.has(source)) return flights.get(source);
  const promise = require('./reportPhotoService').runPhotoTask(async () => {
    await fs.mkdir(path.dirname(output), { recursive: true });
    const temporary = output + '.' + process.pid + '.tmp';
    try {
      await sharp(source, { limitInputPixels: 100000000 }).rotate().resize({ width: 400, height: 300, fit: 'inside', withoutEnlargement: true }).webp({ quality: 76 }).toFile(temporary);
      await fs.rename(temporary, output);
      try { await fs.access(source); } catch (error) { await fs.rm(output, { force: true }); throw error; }
      return output;
    } finally { await fs.rm(temporary, { force: true }); }
  });
  flights.set(source, promise);
  try { return await promise; } finally { flights.delete(source); }
}
module.exports = { reportPhotoPreview };
