const fs = require('fs/promises');
const fss = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { spawn } = require('child_process');
const excluded = name => ['.vending-cache', '.vending-import', '.report-form-upload', '.heatmap-upload', '.photo-previews', '.previews'].includes(name) || /\.lock$|\.tmp$/.test(name);
async function hash(file) { const digest = crypto.createHash('sha256'); for await (const bytes of fss.createReadStream(file)) digest.update(bytes); return digest.digest('hex'); }
async function filesUnder(root, prefix = '') {
  const result = [];
  for (const entry of await fs.readdir(path.join(root, prefix), { withFileTypes: true })) {
    if (excluded(entry.name)) continue;
    const relative = path.join(prefix, entry.name);
    if (entry.isSymbolicLink()) throw Error('Резервная копия не поддерживает символические ссылки: ' + relative);
    if (entry.isDirectory()) result.push(...await filesUnder(root, relative));
    else if (entry.isFile()) result.push(relative);
    else throw Error('Неподдерживаемый тип файла: ' + relative);
  }
  return result.sort();
}
function inside(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw Error('Некорректный путь в резервной копии');
  const target = path.resolve(root, relative);
  if (!target.startsWith(path.resolve(root) + path.sep)) throw Error('Некорректный путь в резервной копии');
  return target;
}
async function dumpDatabase(output, env) {
  const child = spawn('mysqldump', ['--single-transaction', '--quick', '--routines', '--triggers', '--events', '--no-tablespaces', '--set-gtid-purged=OFF', '--host', env.MYSQL_HOST, '--port', env.MYSQL_PORT || '3306', '--user', env.MYSQL_USER, env.MYSQL_DATABASE], { env: { ...process.env, MYSQL_PWD: env.MYSQL_PASSWORD || '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let message = ''; child.stderr.on('data', bytes => { if (message.length < 2000) message += bytes.toString(); });
  const exited = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(Error('mysqldump завершился с ошибкой: ' + message))); });
  try { await Promise.all([pipeline(child.stdout, fss.createWriteStream(output, { flags: 'wx', mode: 0o600 })), exited]); }
  catch (error) { child.kill(); throw error; }
}
async function createBackup({ root, destination, offline = false, env = process.env }) {
  if (!offline) throw Error('Остановите приложение и укажите --offline для согласованного снимка БД и фотографий.');
  root = path.resolve(root); destination = path.resolve(destination);
  if (destination === root || destination.startsWith(root + path.sep)) throw Error('Копия должна храниться вне каталога проекта.');
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.mkdir(destination, { mode: 0o700 });
  const manifest = { schema: 1, createdAt: new Date().toISOString(), database: false, files: [] };
  try {
    for (const directory of ['data', 'uploads']) {
      const source = path.join(root, directory); if (!(await fs.stat(source).catch(() => null))) continue;
      for (const relative of await filesUnder(source)) {
        const input = inside(source, relative), name = path.join(directory, relative), target = inside(destination, name), before = await fs.stat(input);
        await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 }); await fs.copyFile(input, target); await fs.chmod(target, 0o600);
        const after = await fs.stat(input);
        if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino) throw Error('Исходный файл изменился во время копирования. Остановите приложение.');
        manifest.files.push({ path: name, bytes: before.size, sha256: await hash(target) });
      }
    }
    if (env.MYSQL_DATABASE || env.MYSQL_HOST || env.MYSQL_USER) {
      if (!env.MYSQL_DATABASE || !env.MYSQL_HOST || !env.MYSQL_USER) throw Error('Укажите полные параметры MYSQL_HOST, MYSQL_USER, MYSQL_DATABASE.');
      const target = path.join(destination, 'database.sql'); await dumpDatabase(target, env); const stat = await fs.stat(target);
      if (!stat.size) throw Error('Пустой дамп базы данных.');
      manifest.database = true; manifest.files.push({ path: 'database.sql', bytes: stat.size, sha256: await hash(target) });
    }
    await fs.writeFile(path.join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx', mode: 0o600 });
    await verifyBackup(destination); return manifest;
  } catch (error) { await fs.rm(destination, { recursive: true, force: true }); throw error; }
}
async function verifyBackup(root) {
  root = path.resolve(root); const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
  if (manifest.schema !== 1 || !Array.isArray(manifest.files) || manifest.files.length > 1000000) throw Error('Некорректный манифест');
  const actual = await filesUnder(root), expected = new Set(['manifest.json']);
  for (const entry of manifest.files) {
    const file = inside(root, entry.path);
    if (expected.has(entry.path)) throw Error('Повторный путь в манифесте'); expected.add(entry.path);
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size !== entry.bytes || !/^[a-f0-9]{64}$/.test(entry.sha256 || '') || await hash(file) !== entry.sha256) throw Error('Проверка файла не пройдена: ' + entry.path);
  }
  if (actual.some(name => !expected.has(name)) || actual.length !== expected.size) throw Error('Состав резервной копии не совпадает с манифестом');
  return manifest;
}
async function restoreBackup({ source, destination }) {
  const manifest = await verifyBackup(source);
  if (await fs.lstat(destination).catch(() => null)) throw Error('Восстановление разрешено только в новый, несуществующий каталог.');
  await fs.mkdir(destination, { recursive: true, mode: 0o700 });
  try {
    for (const entry of manifest.files) { const output = inside(destination, entry.path); await fs.mkdir(path.dirname(output), { recursive: true, mode: 0o700 }); await fs.copyFile(inside(source, entry.path), output); await fs.chmod(output, 0o600); if (await hash(output) !== entry.sha256) throw Error('Ошибка проверки восстановленного файла'); }
    return manifest;
  } catch (error) { await fs.rm(destination, { recursive: true, force: true }); throw error; }
}
async function pruneBackups(root, keep = 14) {
  if (!Number.isSafeInteger(keep) || keep < 2 || keep > 365) throw Error('Храните от 2 до 365 резервных копий');
  const names = (await fs.readdir(root)).filter(name => /^money-\d{8}T\d{6}Z-[a-f0-9]{8}$/.test(name)).sort().reverse();
  if (!names.length) return { files: [], database: false };
  await verifyBackup(path.join(root, names[0]));
  for (const name of names.slice(keep)) {
    const target = path.join(root, name); if (!(await fs.lstat(target)).isDirectory()) throw Error('Некорректный каталог копии');
    await verifyBackup(target); await fs.rm(target, { recursive: true });
  }
  return { files: [], database: false, retained: Math.min(keep, names.length) };
}
module.exports = { createBackup, verifyBackup, restoreBackup, pruneBackups };
