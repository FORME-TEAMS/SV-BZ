const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { createReadStream } = require('fs');
const { BASE_VENDINGS_FILE, vendingsSourceDir } = require('./vendingsFileService');
const prepared = require('./vendingsPreparedService');
const { acquireFileLease } = require('./fileLease');
const TOKEN = /^[a-f0-9]{48}$/;
const TTL = 20 * 60000;
const error = (status, message) => Object.assign(new Error(message), { status });
const source = dir => prepared.vendingSourceVersion(dir);
async function checksum(file) { const hash=crypto.createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex'); }
const checksums=new Map();
async function currentFile(dataDir) {
  const current=source(dataDir);if(!current)return null;
  const key=current.fullPath+':'+current.version;
  let pending=checksums.get(key);
  if(!pending){
    pending=checksum(current.fullPath).then(value=>{if(source(dataDir)?.version!==current.version)throw error(409,'Файл изменился во время проверки. Повторите проверку.');return value;});
    checksums.set(key,pending);while(checksums.size>4)checksums.delete(checksums.keys().next().value);
    pending.catch(()=>{if(checksums.get(key)===pending)checksums.delete(key);});
  }
  const value=await pending;
  if(source(dataDir)?.version!==current.version)throw error(409,'Файл изменился во время проверки. Повторите проверку.');
  return {file:current.name,version:current.version,bytes:current.size,updatedAt:new Date(current.mtimeMs).toISOString(),checksum:value};
}
async function saveMeta(root,token,meta){const file=path.join(root,token+'.meta.json'),temporary=file+'.'+crypto.randomUUID()+'.tmp';try{await fs.writeFile(temporary,JSON.stringify(meta),{mode:0o600});await fs.rename(temporary,file);}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}}
async function readMeta(dataDir,token){
  if(!TOKEN.test(token||''))throw error(400,'Некорректная проверка файла.');
  const root=path.join(vendingsSourceDir(dataDir),'.vending-import');
  let meta;try{meta=JSON.parse(await fs.readFile(path.join(root,token+'.meta.json'),'utf8'));}catch(_){throw error(410,'Проверка файла истекла. Выберите файл повторно.');}
  if(meta.expiresAt<Date.now())throw error(410,'Проверка файла истекла. Выберите файл повторно.');
  if(!meta.checksum){meta.checksum=await checksum(path.join(root,token+'.csv'));await saveMeta(root,token,meta);}
  return {root,meta};
}
async function confirmation(dataDir,token){
  const {meta}=await readMeta(dataDir,token),current=await currentFile(dataDir);
  return {applied:Boolean(current&&current.file===BASE_VENDINGS_FILE&&current.checksum===meta.checksum),previouslyApplied:Boolean(meta.appliedAt),appliedAt:meta.appliedAt||null,rows:meta.summary.rows,checksum:meta.checksum,current};
}
function summary(payload) {
  const known = new Set(require('./franchiseDirectory').listFranchisees().map(row => row.id));
  const franchises = new Set(), unknown = new Set(), seen = new Set(); let coordinatesMissing = 0, duplicateStations = 0;
  for (const row of payload.rows) {
    if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon) || Math.abs(row.lat) > 90 || Math.abs(row.lon) > 180) coordinatesMissing++;
    if (row.franchiseeId) { franchises.add(row.franchiseeId); if (!known.has(row.franchiseeId)) unknown.add(row.franchiseeId); }
    const key = row.id || row.franchiseeId + ':' + row.displayNumber;
    if (seen.has(key)) duplicateStations++; seen.add(key);
  }
  return { rows: payload.rows.length, franchises: franchises.size, unknownFranchisees: [...unknown].slice(0, 100), unknownFranchiseeCount: unknown.size, coordinatesMissing, duplicateStations };
}
async function cleanupPreviews(dir) {
  const root = path.join(dir, '.vending-import');
  for (const name of await fs.readdir(root).catch(() => [])) {
    if (!/^[a-f0-9]{48}\.(?:csv|prepared\.json|meta\.json|meta\.json\.[a-f0-9-]{36}\.tmp)$/.test(name)) continue;
    const file = path.join(root, name), stat = await fs.stat(file).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > TTL + 60000) await fs.rm(file, { force: true });
  }
}
async function previewFile(dataDir, input) {
  const dir = vendingsSourceDir(dataDir); await fs.mkdir(dir, { recursive: true });
  await cleanupPreviews(dir);
  const root = path.join(dir, '.vending-import'); await fs.mkdir(root, { recursive: true });
  const names = await fs.readdir(root);
  let pending=0;for(const name of names.filter(name=>name.endsWith('.meta.json'))){try{if(!JSON.parse(await fs.readFile(path.join(root,name),'utf8')).appliedAt)pending++;}catch(_){pending++;}}
  if (pending >= 8) throw error(503, 'Слишком много файлов ожидает подтверждения. Повторите позже.');
  const disk = await fs.statfs(root), stat = await fs.stat(input);
  if (disk.bavail * disk.bsize < stat.size * 4 + 128 * 1024 ** 2) throw error(507, 'Недостаточно места для проверки файла.');
  const token = crypto.randomBytes(24).toString('hex'), file = path.join(root, token + '.csv');
  try {
    await fs.copyFile(input, file);
    const previous = source(dir), payload = await prepared.prepareUpload(file, { cacheFile: path.join(root, token + '.prepared.json'), version: token, inspect: true });
    const report = { ...payload.importSummary, previousRows: null, deltaRows: null };
    // A prepared source supplies the comparison without reparsing the previous CSV on the main thread.
    if (previous) { const info = await prepared.ensurePreparedVendings(dir); report.previousRows = info.rows; report.deltaRows = report.rows - info.rows; }
    const meta = { token, checksum: await checksum(file), expiresAt: Date.now() + TTL, baseVersion: previous?.version || '', summary: report };
    await fs.writeFile(path.join(root, token + '.meta.json'), JSON.stringify(meta), { flag: 'wx', mode: 0o600 });
    return meta;
  } catch (failure) { await Promise.all(['.csv', '.prepared.json', '.meta.json'].map(ext => fs.rm(path.join(root, token + ext), { force: true }))); throw failure; }
}
async function listBackups(dataDir) {
  const root = path.join(vendingsSourceDir(dataDir), '.vending-backups'), result = [];
  for (const name of await fs.readdir(root).catch(() => [])) {
    if (!/^[a-f0-9]{48}\.json$/.test(name)) continue;
    try { const meta = JSON.parse(await fs.readFile(path.join(root, name), 'utf8')); result.push({ token: name.slice(0, -5), createdAt: meta.createdAt, bytes: meta.bytes }); } catch (_) {}
  }
  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
async function backupCurrent(dir) {
  const previous = source(dir); if (!previous) return;
  const root = path.join(dir, '.vending-backups'); await fs.mkdir(root, { recursive: true });
  const token = crypto.randomBytes(24).toString('hex');
  await fs.copyFile(previous.fullPath, path.join(root, token + '.csv'));
  await fs.writeFile(path.join(root, token + '.json'), JSON.stringify({ createdAt: new Date().toISOString(), bytes: previous.size }), { mode: 0o600 });
  for (const old of (await listBackups(dir)).slice(3)) await Promise.all(['.csv', '.json'].map(ext => fs.rm(path.join(root, old.token + ext), { force: true })));
}
async function replaceFile(dataDir, input, { expectedVersion, payload } = {}) {
  const dir = vendingsSourceDir(dataDir); await fs.mkdir(dir, { recursive: true });
  payload = payload || await prepared.prepareUpload(input);
  const release = await acquireFileLease(path.join(dir, '.vending-upload.lock'));
  const temporary = path.join(dir, '.vending-replace-' + crypto.randomUUID() + '.csv');
  try {
    if (expectedVersion !== undefined && expectedVersion !== (source(dir)?.version || '')) throw error(409, 'Файл уже изменён другим пользователем. Проверьте новый файл перед заменой.');
    const disk = await fs.statfs(dir), stat = await fs.stat(input), current = source(dir);
    if (disk.bavail * disk.bsize < stat.size + (current?.size || 0) + 128 * 1024 ** 2) throw error(507, 'Недостаточно места для безопасной замены.');
    await fs.copyFile(input, temporary); const handle = await fs.open(temporary, 'r+'); try { await handle.sync(); } finally { await handle.close(); }
    await backupCurrent(dir);
    await fs.rename(temporary, path.join(dir, BASE_VENDINGS_FILE));
    let result;
    try { result = await prepared.adoptPreparedUpload(dir, payload); }
    catch(failure){console.error('Vending cache adoption:',failure.code||failure.message);const current=source(dir);result={version:current.version,rows:payload.rows.length,ready:false,cachePending:true};}
    const journal = path.join(dir, '.vending-upload-history.jsonl');
    try {
      if ((await fs.stat(journal).catch(() => null))?.size > 1024 * 1024) await fs.rename(journal, journal + '.previous');
      await fs.appendFile(journal, JSON.stringify({ at: new Date().toISOString(), version: result.version, rows: result.rows, bytes: stat.size }) + '\n');
    } catch (failure) { console.error('Vending upload journal:', failure.code); }
    return result;
  } finally { await fs.rm(temporary, { force: true }).catch(failure=>console.error('Vending temporary cleanup:',failure.code)); await release().catch(failure=>console.error('Vending lease cleanup:',failure.code)); }
}
async function commitPreview(dataDir, token) {
  const dir=vendingsSourceDir(dataDir),{root,meta}=await readMeta(dir,token);
  const checked=await confirmation(dir,token);
  if(checked.applied){
    meta.appliedAt=meta.appliedAt||new Date().toISOString();await saveMeta(root,token,meta);
    await Promise.all(['.csv','.prepared.json'].map(ext=>fs.rm(path.join(root,token+ext),{force:true}).catch(()=>{})));
    return {...meta.result,version:checked.current.version,rows:meta.summary.rows,checksum:meta.checksum,alreadyApplied:true};
  }
  if(meta.appliedAt)throw error(409,'После этой загрузки файл уже заменён другой версией. Проверьте новый файл перед заменой.');
  const file=path.join(root,token+'.csv');
  if(await checksum(file)!==meta.checksum)throw error(400,'Проверенный файл изменился. Загрузите его повторно.');
  const payload=await prepared.prepareUpload(file,{cacheFile:path.join(root,token+'.prepared.json'),version:token});
  let result;
  try{result=await replaceFile(dir,file,{expectedVersion:meta.baseVersion,payload});}
  catch(failure){const actual=await confirmation(dir,token).catch(()=>null);if(!actual?.applied)throw failure;result={version:actual.current.version,rows:meta.summary.rows};}
  meta.appliedAt=new Date().toISOString();meta.result=result;
  await saveMeta(root,token,meta).catch(failure=>console.error('Vending confirmation receipt:',failure.code));
  await Promise.all(['.csv','.prepared.json'].map(ext=>fs.rm(path.join(root,token+ext),{force:true}).catch(()=>{})));
  return {...result,checksum:meta.checksum};
}
async function rollback(dataDir, token, expectedVersion) {
  if (!TOKEN.test(token || '') || typeof expectedVersion !== 'string') throw error(400, 'Выберите резервную версию файла.');
  const dir = vendingsSourceDir(dataDir);
  if (!(await listBackups(dir)).some(row => row.token === token)) throw error(404, 'Резервный файл не найден.');
  return replaceFile(dir, path.join(dir, '.vending-backups', token + '.csv'), { expectedVersion });
}
module.exports = { confirmation, currentFile, previewFile, commitPreview, replaceFile, listBackups, rollback, summary, cleanupPreviews };
