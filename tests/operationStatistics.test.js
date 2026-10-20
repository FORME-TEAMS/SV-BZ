const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const express = require('express');
const { FIELDS, parseOperations, normalizeRow, timestamp, statusKind } = require('../services/operationImportFormat');
const { filtersFor, queryWhere, utcBoundary, normalizeItem } = require('../services/operationStatisticsService');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
const { row, csv } = require('./fixtures/operationCsv');

test('sample operations preserve all fields, microseconds, zero/blank facts and final status dates',()=>{
  const parsed=parseOperations(csv([
    row(),row({task_id:'task-2',processed_fact:'8',priority:'low'}),row({task_id:'task-3',processed_fact:'3',priority:'medium'}),
    row({task_id:'task-4',task_type:'Диагностика аппарата',processed_fact:'',to_process_plan:'',priority:'high',resolution:'Требуется замена'}),
    row({task_id:'task-5',task_type:'Поиск зарядки',processed_fact:'',priority:'high',resolution:'Зарядки нет в аппарате'}),
    row({task_id:'task-6',task_type:'Загрузка аппарата',processed_fact:'0',to_process_plan:'3',priority:'high',last_status_name:'Прервана'})
  ]),station=>station==='24769'?M:null);
  assert.equal(parsed.rows.length,6);assert.equal(parsed.summary.unmatchedStations,0);assert.equal(parsed.summary.statusFrom,'2026-10-12');assert.equal(parsed.summary.createdFrom,'2026-10-10');
  assert.equal(parsed.rows[0].completed_at,'2026-10-11 21:54:53.333073');
  assert.equal(parsed.rows[0].utc_created_dttm,'2026-10-10 02:28:53.946437');
  assert.equal(parsed.rows[3].processed_fact,null);assert.equal(parsed.rows[5].processed_fact,0);assert.equal(parsed.rows[5].completed_at,null);assert.equal(parsed.rows[5].status_kind,'aborted');
  assert.equal(parsed.rows[3].resolution,'Требуется замена');assert.equal(parsed.rows[0].location_name,'Кофе; "Гурме"\nЗал');assert.equal(parsed.rows[0].franchisee_id,M);
});
test('duplicate task IDs keep the freshest status and repeat imports have identical hashes',()=>{
  const old=row({last_status_name:'В работе',last_status_dttm:'2026-10-11T21:54:53.333072Z'}),fresh=row();
  for(const values of [[old,fresh],[fresh,old]]){const data=parseOperations(csv(values));assert.equal(data.rows.length,1);assert.equal(data.summary.duplicates,1);assert.equal(data.rows[0].status_kind,'completed');}
  assert.equal(parseOperations(csv([fresh])).rows[0].row_hash,parseOperations(csv([fresh])).rows[0].row_hash);
});
test('CSV, TSV, UTF-16, UTF-8 BOM and Windows-1251 imports work without positional assumptions',()=>{
  const source=csv([row()],'\t');
  for(const input of [source,Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),source]),Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(source.toString(),'utf16le')]),require('iconv-lite').encode(source.toString(),'win1251')]) assert.equal(parseOperations(input).rows[0].full_name,'Иван Тестов');
  const reordered=Buffer.from('task_type,task_id,full_name,region_name,region_code,last_status_dttm,last_status_name,utc_created_dttm\nТест,t-1,Тестов,Москва,moscow,2026-10-11T21:54:53Z,Выполнена,2026-10-10T02:28:53Z');
  assert.equal(parseOperations(reordered).rows[0].task_id,'t-1');
});
test('validation rejects a complete file with missing columns or bad rows, not silently partial data',()=>{
  assert.throws(()=>parseOperations(Buffer.from('task_id\nt-1')),/Отсутствуют столбцы/);
  for(const changes of [{task_id:''},{utc_created_dttm:'2026-02-30T01:00:00Z'},{utc_created_dttm:'2026-10-10 01:00'},{processed_fact:'-1'},{last_status_dttm:''},{region_code:'',region_name:''}]) assert.throws(()=>parseOperations(csv([row(),row({...changes,task_id:changes.task_id??'bad-2'})])),/Строка 3/);
  assert.throws(()=>parseOperations(csv([row(),row({task_id:'2'})]),null,{maxRows:1}),/до 1 строк/);
  assert.equal(timestamp('2026-10-12T00:54:53.333073+03:00','date'),'2026-10-11 21:54:53.333073');
  assert.equal(statusKind('Отменена'),'aborted');assert.equal(statusKind('В работе'),'other');
});
test('SQL filters use whitelist date columns, Moscow UTC boundaries and franchise IDs, escaping employee search wildcards',()=>{
  const filter=filtersFor({from:'2026-10-11',to:'2026-10-12',fio:'100%_=',city:'moscow',dateBasis:'created',status:'completed'},{role:'manager',cityScope:[M]});
  const where=queryWhere(filter);assert.match(where.sql,/franchisee_id IN/);assert.match(where.sql,/utc_created_dttm >=/);assert.deepEqual(where.params[0],[M]);assert.equal(where.params[1],'2026-10-10 21:00:00');assert.equal(where.params[2],'2026-10-12 21:00:00');assert.equal(where.params.at(-1),'%100=%=_==%');
  assert.equal(utcBoundary('2026-10-12'),'2026-10-11 21:00:00');
  for(const dateBasis of ['constructor','__proto__','bad;DROP'])assert.throws(()=>filtersFor({dateBasis},{role:'admin'}),/Неизвестная дата/);
  assert.throws(()=>filtersFor({page:-2},{role:'admin'}),/страница/);
  assert.equal(normalizeItem({utc_created_dttm:'2026-10-10T02:28:53.946437Z'}).utc_created_dttm,'2026-10-10T02:28:53.946437Z');
});
test('actual preparation worker verifies checksum, maps station ID from common vending and writes a canonical staging file',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'operation-worker-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'data'));fs.writeFileSync(path.join(root,'data/vending.csv'),'display_number,id,franchisee_id\n24769,vending-id,'+M+'\n');
  const file=path.join(root,'input.csv'),output=path.join(root,'rows.jsonl'),source=csv([row()]);fs.writeFileSync(file,source);
  const input={file,output,dataDir:path.join(root,'data'),checksum:crypto.createHash('sha256').update(source).digest('hex')};
  const result=await require('../services/backgroundQueue').runBackground(path.resolve(__dirname,'../services/operationImportWorker.js'),input);
  assert.equal(result.uniqueRows,1);assert.equal(result.unmatchedStations,0);const value=JSON.parse(fs.readFileSync(output,'utf8'));assert.equal(value.franchisee_id,M);assert.equal(value.completed_at,'2026-10-11 21:54:53.333073');
  await assert.rejects(require('../services/backgroundQueue').runBackground(path.resolve(__dirname,'../services/operationImportWorker.js'),{...input,checksum:'bad'}),/изменился/);
});
test('statistics/import paths require operationStats and are not publicly exempted',()=>{
  const access=require('../config/accessRoutes');
  for(const route of ['/operation-statistics','/operation-upload','/operation-statistics.html','/operation-upload.html','/api/operation-statistics/statistics','/api/operation-statistics/imports']){assert.equal(access.moduleForPath(route),'operationStats');assert.equal(access.isPublicPageAsset(route),false);assert.equal(access.isPublicApiPath(route),false);}
});
test('real HTTP upload is admin-only, durable job acceptance keeps the source, duplicate acceptance cleans the unused source',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'operation-api-')),previous=process.cwd(),imports=require('../services/operationImportService'),stats=require('../services/operationStatisticsService');
  const originals={readiness:imports.readiness,database:imports.database,enqueue:imports.enqueue,kickImportWorker:imports.kickImportWorker,removeUnreferenced:imports.removeUnreferenced};let role='viewer',retained=true,accepted=0,allowed=true;
  process.chdir(root);imports.database=async()=>({});imports.kickImportWorker=()=>{};imports.enqueue=async(file,key)=>{assert.equal(fs.readFileSync(file.path,'utf8'),csv([row()]).toString());assert.ok(key);accepted++;return{retained,job:{id:crypto.randomUUID(),state:'queued'}};};imports.removeUnreferenced=async file=>fs.promises.rm(file,{force:true});
  const app=express();app.use((req,_res,next)=>{req.authUser={role,login:'test',permissions:{operationStats:allowed}};next();});app.use('/api/operation-statistics',require('../routes/operationStatistics'));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));process.chdir(previous);Object.assign(imports,originals);fs.rmSync(root,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port+'/api/operation-statistics/imports';
  const body=()=>{const form=new FormData();form.append('file',new Blob([csv([row()])]),'operations.csv');form.append('requestKey',crypto.randomUUID());return form;};
  assert.equal((await fetch(base,{method:'POST',body:body()})).status,403);assert.equal(accepted,0);
  allowed=false;assert.equal((await fetch(base.replace('/imports','/statistics'))).status,403);allowed=true;
  role='admin';imports.readiness=async()=>({ready:true});assert.equal((await fetch(base+'/readiness')).status,200);
  imports.readiness=async()=>{throw Object.assign(new Error('missing table'),{code:'ER_NO_SUCH_TABLE'});};
  const unavailable=await fetch(base+'/readiness');assert.equal(unavailable.status,503);assert.match((await unavailable.json()).error,/026_operation_statistics/);assert.equal(accepted,0);
  imports.readiness=async()=>{throw Object.assign(new Error('full disk'),{code:'ENOSPC'});};
  const storage=await fetch(base+'/readiness');assert.equal(storage.status,503);const storageError=await storage.json();assert.equal(storageError.code,'IMPORT_STORAGE_UNAVAILABLE');assert.match(storageError.error,/ENOSPC/);
  imports.readiness=async()=>{throw Object.assign(new Error('denied'),{code:'EACCES',storageStage:'create_directory'});};
  const denied=await fetch(base+'/readiness');assert.equal(denied.status,503);const deniedError=await denied.json();assert.match(deniedError.error,/нет прав/);assert.match(deniedError.error,/создание папки/);assert.doesNotMatch(deniedError.error,/закончилось место/);
  assert.equal((await fetch(base,{method:'POST',body:body()})).status,202);assert.equal(fs.readdirSync(imports.importDirectory()).length,1);
  retained=false;assert.equal((await fetch(base,{method:'POST',body:body()})).status,202);
  await new Promise(resolve=>setTimeout(resolve,30));assert.equal(fs.readdirSync(imports.importDirectory()).length,1);
  const wrong=new FormData();wrong.append('file',new Blob(['data']),'operations.xlsx');assert.equal((await fetch(base,{method:'POST',body:wrong})).status,400);
  // Production restrictions: directory fsync and fsync of read-only file descriptors return EPERM.
  const storageService=require('../services/operationImportStorage'),open=fs.promises.open;
  fs.promises.open=async(file,...args)=>{const handle=await open(file,...args);if(file===imports.importDirectory()||args[0]==='r')handle.sync=async()=>{throw Object.assign(new Error('directory/read-only fsync forbidden'),{code:'EPERM',syscall:'fsync'});};return handle;};
  try{
    imports.readiness=async()=>{await storageService.probe();return{ready:true};};
    assert.equal((await fetch(base+'/readiness')).status,200);
    assert.equal((await fetch(base,{method:'POST',body:body()})).status,202);
  }finally{fs.promises.open=open;}
  imports.database=async()=>{throw Object.assign(new Error('DB offline'),{status:503});};assert.equal((await fetch(base,{method:'POST',body:body()})).status,503);
});

test('operation city filter uses export region_code and consistent Russian labels, independent of public form cities',()=>{
  const {regionCode,regionName,cityRows}=require('../services/operationRegions');
  assert.equal(regionCode(' SoChI '),'sochi');assert.equal(regionName('moscow','Москва и Московская область'),'Москва');assert.equal(regionName('spb','spb'),'Санкт-Петербург');
  assert.equal(regionName('new_region','Новый город'),'Новый город');assert.equal(regionName('unlisted',''),'unlisted');
  const values=cityRows([{value:'sochi',name:'sochi'},{value:'new_region',name:'Новый город'},{value:'moscow',name:'Москва и Московская область'}]);assert.deepEqual(values.map(row=>row.name),['Москва','Новый город','Сочи']);
  const filters=filtersFor({city:' SoChI '},{role:'admin'}),where=queryWhere(filters);assert.equal(filters.city,'sochi');assert.match(where.sql,/LOWER\(TRIM\(region_code\)\)/);assert.equal(where.params.at(-1),'sochi');
  const item=normalizeItem({region_code:'moscow',region_name:'Москва и Московская область'});assert.equal(item.region_name,'Москва и Московская область');assert.equal(item.region_display_name,'Москва');
});

test('multiple task types use a parameterized union, preserve literal commas and accept legacy single selection',()=>{
  for(const value of ['Выгрузка аппарата',['Выгрузка аппарата','Поиск зарядки','Выгрузка аппарата'],['Тип, с запятой','Тип & спецсимволы']]){
    const filters=filtersFor({taskType:value},{role:'admin'}),where=queryWhere(filters);
    assert.match(where.sql,/task_type IN \(\?\)/);assert.deepEqual(where.params.at(-1),[...new Set(Array.isArray(value)?value:[value])]);assert.doesNotMatch(where.sql,/Выгрузка|спецсимволы/);
  }
  assert.doesNotMatch(queryWhere(filtersFor({taskType:['',' ']},{role:'admin'})).sql,/task_type IN/);
  for(const value of [{x:1},['x'.repeat(256)],Array(1001).fill('x')])assert.throws(()=>filtersFor({taskType:value},{role:'admin'}),/список типов/);
});
