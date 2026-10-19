const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {Worker}=require('node:worker_threads');
const {row,csv}=require('./fixtures/operationCsv');
const {parseOperations}=require('../services/operationImportFormat');
const {prepare}=require('../services/operationImportPrepare');
const owner='76663cd1-710b-490f-aabc-997660fee3f7';
const checksum=buffer=>crypto.createHash('sha256').update(buffer).digest('hex');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'operation-stream-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,'data'));return root;}
test('streaming preparation matches established rows, deduplication, hashes and summaries across encodings',async t=>{
  const root=fixture(t);fs.writeFileSync(path.join(root,'data/vending.csv'),'display_number,id,franchisee_id\n24769,vending-id,'+owner+'\n');
  for(const delimiter of [',',';','\t']){
    const bytes=csv([row({last_status_name:'В работе',last_status_dttm:'2026-10-11T21:54:53.333072Z'}),row(),row({task_id:'task-2',last_status_name:'Прервана',processed_fact:'0',station_id:'unknown'})],delimiter);
    for(const source of [bytes,Buffer.concat([Buffer.from([239,187,191]),bytes]),Buffer.concat([Buffer.from([255,254]),Buffer.from(bytes.toString(),'utf16le')]),Buffer.concat([Buffer.from([254,255]),Buffer.from(bytes.toString(),'utf16le').swap16()]),require('iconv-lite').encode(bytes.toString(),'win1251')]){
      const input={file:path.join(root,'source.csv'),output:path.join(root,'prepared.jsonl'),dataDir:path.join(root,'data'),checksum:checksum(source)};fs.writeFileSync(input.file,source);
      const summary=await prepare(input), expected=parseOperations(source,id=>id==='24769'?owner:null);
      assert.deepEqual(fs.readFileSync(input.output,'utf8').trim().split('\n').map(JSON.parse),expected.rows);
      const {vendingSource,...rest}=summary;assert.deepEqual(rest,expected.summary);assert.ok(vendingSource);assert.equal(fs.existsSync(input.output+'.tmp'),false);
    }
  }
});
test('validation rejects bad late rows, too many records and damaged CSV without publishing output',async t=>{
  const root=fixture(t),input={file:path.join(root,'source.csv'),output:path.join(root,'rows.jsonl'),dataDir:path.join(root,'data')};
  for(const source of [csv([row(),row({task_id:'bad',utc_created_dttm:'not-a-date'})]),Buffer.concat([csv([row()]),Buffer.from('\n"unterminated')])]){
    fs.writeFileSync(input.file,source);input.checksum=checksum(source);await assert.rejects(prepare(input),error=>error.status===400);assert.equal(fs.existsSync(input.output),false);assert.equal(fs.existsSync(input.output+'.tmp'),false);
  }
  const source=csv([row(),row({task_id:'second'})]);fs.writeFileSync(input.file,source);input.checksum=checksum(source);await assert.rejects(prepare(input,{maxRows:1}),/до 1 строк/);
});
test('streaming records preserve quoted multiline text at chunk boundaries and bound oversized records',async t=>{
  const root=fixture(t),file=path.join(root,'chunks.csv');const {records,inspect}=require('../services/operationCsvStream');
  const value='"'+('x'.repeat(65534))+'""\r\ntext";end\r\nnext;row';fs.writeFileSync(file,value);
  const output=[];for await(const record of records(file,(await inspect(file)).encoding))output.push(record);
  assert.deepEqual(output,[value.slice(0,value.lastIndexOf('\r\n')), 'next;row']);
  fs.writeFileSync(file,'x'.repeat(1024*1024+1));await assert.rejects(async()=>{for await(const _ of records(file,'utf-8')){}},/1 048 576/);
});
test('100,000 operations and a large vending export complete in a worker with a 128 MiB heap', {timeout:120000},async t=>{
  const root=fixture(t),file=path.join(root,'large.csv'),vending=path.join(root,'data/vending.csv');
  const example=csv([row({task_id:'TASK_ID',full_name:'Courier',task_type:'Load',last_status_name:'done',region_name:'Moscow',location_name:'Location',resolution:'x'.repeat(160)})]).toString();
  const boundary=example.indexOf('\r\n'),header=example.slice(0,boundary+2),line=example.slice(boundary+2);
  const hash=crypto.createHash('sha256');const fd=fs.openSync(file,'w');
  function append(value){fs.writeSync(fd,value);hash.update(value);}
  append(header);for(let index=0;index<100000;index++)append(line.replace('TASK_ID','task-'+String(index).padStart(6,'0'))+'\n');fs.closeSync(fd);
  assert.ok(fs.statSync(file).size<=50*1024*1024);assert.ok(fs.statSync(file).size>30*1024*1024);
  const vd=fs.openSync(vending,'w');fs.writeSync(vd,'display_number,id,franchisee_id,apn_properties\n24769,vending-id,'+owner+',{}\n');
  const largeValue='"'+('x'.repeat(2048))+'"';for(let index=0;index<30000;index++)fs.writeSync(vd,(900000+index)+',other-'+index+','+owner+','+largeValue+'\n');fs.closeSync(vd);
  const output=path.join(root,'large.jsonl'),worker=new Worker(path.resolve(__dirname,'../services/operationImportWorker.js'),{workerData:{file,output,dataDir:path.join(root,'data'),checksum:hash.digest('hex')},resourceLimits:{maxOldGenerationSizeMb:128}});
  const result=await new Promise((resolve,reject)=>{let message;worker.on('message',value=>message=value);worker.on('error',reject);worker.on('exit',code=>code||!message?.result?reject(Error(message?.error||'Worker exit '+code)):resolve(message.result));});
  assert.equal(result.uniqueRows,100000);assert.equal(result.unmatchedStations,0);assert.equal(fs.existsSync(output+'.tmp'),false);
  let count=0;const reader=require('node:readline').createInterface({input:fs.createReadStream(output),crlfDelay:Infinity});
  for await(const line of reader){const item=JSON.parse(line);assert.equal(item.franchisee_id,owner);count++;}assert.equal(count,100000);
});
