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

test('unsupported directory fsync permits probes but file sync and actual storage errors stay mandatory',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'operation-fsync-')),previous=process.env.OPERATION_IMPORT_DIR,open=fs.open;
  process.env.OPERATION_IMPORT_DIR=root;
  let code='EPERM',target=root,closed=0;
  fs.open=async(file,...args)=>{
    const handle=await open(file,...args);
    if(file===target){handle.sync=async()=>{throw Object.assign(new Error('filesystem restriction'),{code,syscall:'fsync'});};const close=handle.close.bind(handle);handle.close=async()=>{closed++;await close();};}
    return handle;
  };
  try{
    for(const unsupported of ['EPERM','EINVAL','ENOTSUP','EOPNOTSUPP','ENOSYS']){
      code=unsupported;await storage.probe();assert.equal(await storage.syncDirectory(),false);assert.deepEqual(await fs.readdir(root),[]);
    }
    assert.equal(closed,10);
    for(const fatal of ['EIO','ENOSPC','EDQUOT','EACCES','EROFS']){
      code=fatal;await assert.rejects(storage.probe(),error=>error.code===fatal&&error.storageStage==='sync_directory');assert.deepEqual(await fs.readdir(root),[]);
    }
    const file=path.join(root,'source.csv');await fs.writeFile(file,'task_id\ntask');target=file;code='EPERM';
    await assert.rejects(storage.syncFile(file),error=>error.code==='EPERM'&&error.storageStage==='sync_file');
    target=root;fs.open=async(file,...args)=>{if(file.endsWith('.probe'))throw Object.assign(new Error('write forbidden'),{code:'EPERM'});return open(file,...args);};
    await assert.rejects(storage.probe(),error=>error.code==='EPERM'&&error.storageStage==='write_file');
  }finally{fs.open=open;if(previous===undefined)delete process.env.OPERATION_IMPORT_DIR;else process.env.OPERATION_IMPORT_DIR=previous;await fs.rm(root,{recursive:true,force:true});}
});

test('file sync uses a writable non-truncating descriptor when read-only fsync is forbidden',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'operation-readonly-fsync-')),previous=process.env.OPERATION_IMPORT_DIR,open=fs.open;
  process.env.OPERATION_IMPORT_DIR=root;
  const modes=[];let denyWritable=false;
  fs.open=async(file,mode,...args)=>{
    const handle=await open(file,mode,...args);
    if(file!==root){modes.push(mode);if(mode==='r'||(denyWritable&&mode==='r+'))handle.sync=async()=>{throw Object.assign(new Error('fsync requires writable handle'),{code:'EPERM',syscall:'fsync'});};}
    return handle;
  };
  try{
    const file=path.join(root,'uploaded.csv'),source='task_id\ntask-123\n';await fs.writeFile(file,source);
    await storage.syncFile(file);assert.equal(modes.at(-1),'r+');assert.equal(await fs.readFile(file,'utf8'),source);
    modes.length=0;await storage.probe();assert.deepEqual(modes,['wx','r+']);assert.deepEqual(await fs.readdir(root),['uploaded.csv']);
    await assert.rejects(storage.syncFile(path.join(root,'missing.csv')),error=>error.code==='ENOENT');assert.deepEqual(await fs.readdir(root),['uploaded.csv']);
    denyWritable=true;
    await assert.rejects(storage.syncFile(file),error=>error.code==='EPERM'&&error.storageStage==='sync_file');
    await assert.rejects(storage.probe(),error=>error.code==='EPERM'&&error.storageStage==='sync_file');assert.deepEqual(await fs.readdir(root),['uploaded.csv']);
  }finally{fs.open=open;if(previous===undefined)delete process.env.OPERATION_IMPORT_DIR;else process.env.OPERATION_IMPORT_DIR=previous;await fs.rm(root,{recursive:true,force:true});}
});
