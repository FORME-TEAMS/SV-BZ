const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { logStructured } = require('./observability');
const UNSUPPORTED_DIRECTORY_SYNC = new Set(['EPERM','EINVAL','ENOTSUP','EOPNOTSUPP','ENOSYS']);
let warnedDirectorySync = false;

const directory = () => path.resolve(process.env.OPERATION_IMPORT_DIR || path.join(process.cwd(), 'data/.operation-imports'));
async function step(stage, action) {
  try { return await action(); }
  catch (error) { error.storageStage = stage; throw error; }
}
async function ensureDirectory() {
  await step('create_directory', () => fs.mkdir(directory(), { recursive: true, mode: 0o700 }));
}
async function syncFile(file) {
  await step('sync_file', async () => {
    // fsync requires a writable descriptor on some hosted filesystems.
    // r+ opens an existing upload without truncating or creating it.
    const handle = await fs.open(file, 'r+');
    try { await handle.sync(); } finally { await handle.close(); }
  });
}
async function syncDirectory() {
  return step('sync_directory', async () => {
    const handle = await fs.open(directory(), 'r');
    try {
      try { await handle.sync(); return true; }
      catch (error) {
        // Some hosted filesystems forbid fsync on directories, even though file
        // writes/fsync work. Never relax file sync or directory open failures.
        if (!UNSUPPORTED_DIRECTORY_SYNC.has(error.code)) throw error;
        if (!warnedDirectorySync) {
          warnedDirectorySync = true;
          logStructured('warn', 'operation_directory_sync_unavailable', { code: error.code, path: directory(), syscall: 'fsync' });
        }
        return false;
      }
    } finally { await handle.close(); }
  });
}
async function probe() {
  await ensureDirectory();
  const file = path.join(directory(), crypto.randomUUID() + '.probe');
  let created = false;
  try {
    await step('write_file', async () => {
      const handle = await fs.open(file, 'wx', 0o600); created = true;
      try { await handle.writeFile('ready'); await handle.sync(); } finally { await handle.close(); }
    });
    // Exercise the exact reopen/sync path used after multipart uploads too.
    await syncFile(file);
    await syncDirectory();
    await step('remove_file', async () => { await fs.rm(file); created = false; });
  } finally { if (created) await fs.rm(file, { force: true }).catch(() => {}); }
}
function failure(error) {
  const descriptions = {
    EACCES: 'У процесса сайта нет прав доступа к папке импорта. Владельцем папки должен быть пользователь, от которого запущен Node.js, либо ему нужно предоставить доступ.',
    EPERM: 'Операция с папкой импорта запрещена правами или политикой сервера. Проверьте пользователя Node.js и ограничения хостинга.',
    EROFS: 'Папка импорта находится в файловой системе «только чтение». Настройте постоянную папку с записью через OPERATION_IMPORT_DIR.',
    ENOSPC: 'На диске папки импорта закончилось место или свободные inode.',
    EDQUOT: 'Исчерпана дисковая квота пользователя или проекта, даже если на диске есть свободное место.',
    EIO: 'Ошибка ввода-вывода при сохранении файла. Проверьте состояние диска папки импорта.',
    ENOTDIR: 'В пути папки импорта найден файл вместо каталога. Проверьте OPERATION_IMPORT_DIR.',
    EMFILE: 'У процесса сайта исчерпан лимит открытых файлов. Повторите позже; администратору нужно проверить лимиты.',
    ENFILE: 'На сервере исчерпан лимит открытых файлов. Администратору нужно проверить системные лимиты.'
  };
  let message = descriptions[error.code];
  if (!message && error.storageStage) message = 'Не удалось выполнить операцию с папкой импорта.';
  if (!message) return null;
  const stages = { create_directory:'создание папки', write_file:'запись файла', sync_file:'синхронизация файла', sync_directory:'синхронизация папки', remove_file:'удаление проверочного файла' };
  return { message: message + ' Ошибка: ' + (error.code || 'STORAGE_ERROR') + (stages[error.storageStage] ? '; этап: ' + stages[error.storageStage] : '') + '.', code: 'IMPORT_STORAGE_UNAVAILABLE' };
}
module.exports = { directory, ensureDirectory, syncFile, syncDirectory, probe, failure };
