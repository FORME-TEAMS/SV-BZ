const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const storage=require('../services/operationImportStorage');

test('storage errors distinguish permissions, read-only mounts, disk space and account quota',()=>{
  for(const [code,expected] of [['EACCES',/нет прав/],['EPERM',/политикой/],['EROFS',/только чтение/],['ENOSPC',/inode/],['EDQUOT',/квота/]]){
    const error=Object.assign(new Error('private /absolute/path'),{code,storageStage:'write_file'});
    const result=storage.failure(error);assert.equal(result.code,'IMPORT_STORAGE_UNAVAILABLE');assert.match(result.message,expected);assert.ok(result.message.includes(code));assert.match(result.message,/запись файла/);assert.doesNotMatch(result.message,/absolute/);
  }
  assert.equal(storage.failure({code:'ER_NO_SUCH_TABLE'}),null);
});
test('configured persistent storage is shared by acceptance and readiness, probe leaves no file',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'operation-storage-')),previous=process.env.OPERATION_IMPORT_DIR;
  process.env.OPERATION_IMPORT_DIR=path.join(root,'private');
  try{
    assert.equal(require('../services/operationImportService').importDirectory(),storage.directory());
    await storage.probe();assert.deepEqual(await fs.readdir(storage.directory()),[]);
    const file=path.join(storage.directory(),'pending.csv');await fs.writeFile(file,'task_id\ntest');await storage.syncFile(file);await storage.syncDirectory();
    assert.equal(await fs.readFile(file,'utf8'),'task_id\ntest');
  }finally{if(previous===undefined)delete process.env.OPERATION_IMPORT_DIR;else process.env.OPERATION_IMPORT_DIR=previous;await fs.rm(root,{recursive:true,force:true});}
});
test('directory sync denial is reported separately from creating or writing a file and cleans the probe',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'operation-sync-')),previous=process.env.OPERATION_IMPORT_DIR,open=fs.open;
  process.env.OPERATION_IMPORT_DIR=root;
  fs.open=async(file,...args)=>{if(file===root)throw Object.assign(new Error('denied'),{code:'EPERM',syscall:'open',path:root});return open(file,...args);};
  try{
    await assert.rejects(storage.probe(),error=>{assert.equal(error.storageStage,'sync_directory');assert.match(storage.failure(error).message,/синхронизация папки/);return true;});
    assert.deepEqual(await fs.readdir(root),[]);
  }finally{fs.open=open;if(previous===undefined)delete process.env.OPERATION_IMPORT_DIR;else process.env.OPERATION_IMPORT_DIR=previous;await fs.rm(root,{recursive:true,force:true});}
});
