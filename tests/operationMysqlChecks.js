const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { row, csv } = require('./fixtures/operationCsv');
const { normalizeRow } = require('../services/operationImportFormat');
module.exports = async function operationMysqlChecks(pool) {
  const imports = require('../services/operationImportService'), stats = require('../services/operationStatisticsService');
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'operation-mysql-')), previous = process.cwd(), M = '76663cd1-710b-490f-aabc-997660fee3f7', S = '77058ee0-dccc-4341-96bd-0d2f13951df4', owner = {role:'admin',login:'CI'}, prefix = 'ci-op-'+crypto.randomBytes(5).toString('hex');
  process.chdir(root);await fs.mkdir(imports.importDirectory(),{recursive:true});await fs.writeFile(path.join(root,'data/vending.csv'),'display_number,id,franchisee_id\n24769,vending-id,'+M+'\n');
  const values = [row(),row({task_id:'task-2',processed_fact:'8',priority:'low'}),row({task_id:'task-3',processed_fact:'3',priority:'medium'}),row({task_id:'task-4',task_type:'Диагностика аппарата',processed_fact:'',to_process_plan:'',resolution:'Требуется замена'}),row({task_id:'task-5',task_type:'Поиск зарядки',processed_fact:'',to_process_plan:''}),row({task_id:'task-6',task_type:'Загрузка аппарата',processed_fact:'0',to_process_plan:'3',last_status_name:'Прервана'})].map((value,index)=>({...value,task_id:prefix+'-'+index,full_name:prefix}));
  async function enqueue(source,key=crypto.randomUUID()) {
    const file = path.join(imports.importDirectory(),crypto.randomUUID()+'.csv');await fs.writeFile(file,source);
    return { result:await imports.enqueue({path:file,originalname:'operations.csv',size:source.length},key,owner),file,key };
  }
  async function run(source) {
    const item=await enqueue(source);await imports.runNext({pool});const job=await imports.jobs(item.result.job.id);
    assert.equal(job.state,'done',job.error||'import failed');return job;
  }
  try {
    const initial=await enqueue(csv(values)), duplicate=await enqueue(csv(values),initial.key);
    assert.equal(duplicate.result.retained,false);assert.equal(duplicate.result.job.id,initial.result.job.id);
    await imports.removeUnreferenced(duplicate.file);await assert.rejects(fs.stat(duplicate.file),{code:'ENOENT'});assert.ok(await fs.stat(initial.file));
    await imports.runNext({pool});let job=await imports.jobs(initial.result.job.id);assert.equal(job.state,'done',job.error||'first import');assert.equal(job.inserted,6);await assert.rejects(fs.stat(initial.file),{code:'ENOENT'});
    const query={from:'2026-10-12',to:'2026-10-12',dateBasis:'status',fio:prefix};
    let result=await stats.statistics(query,owner);assert.equal(result.summary.total,6);assert.equal(result.summary.completed,5);assert.equal(result.summary.aborted,1);assert.equal(result.summary.fact,18);assert.equal(result.days[0].counts.reduce((a,b)=>a+b,0),6);
    const multiple=await stats.statistics({...query,taskType:['Диагностика аппарата','Поиск зарядки'],pageSize:1},owner);
    assert.equal(multiple.summary.total,2);assert.equal(multiple.byType.length,2);assert.equal(multiple.items.length,1);assert.equal(multiple.days[0].counts.reduce((a,b)=>a+b,0),2);assert.equal(multiple.filters.taskTypes.length,2);
    assert.equal((await stats.statistics({...query,taskType:'Диагностика аппарата'},owner)).summary.total,1);
    assert.equal((await stats.statistics({...query,taskType:['Диагностика аппарата','Поиск зарядки']},{role:'manager',cityScope:[S]})).summary.total,0);
    assert.equal(result.items.find(item=>item.task_id===values[0].task_id).last_status_dttm,'2026-10-11T21:54:53.333073Z');
    assert.equal((await stats.statistics({...query,dateBasis:'completed'},owner)).summary.total,5);
    assert.equal((await stats.statistics({...query,dateBasis:'created',from:'2026-10-10',to:'2026-10-10'},owner)).summary.total,6);
    assert.equal((await stats.statistics(query,{role:'manager',cityScope:[M]})).summary.total,6);
    assert.equal((await stats.statistics(query,{role:'manager',cityScope:[S]})).summary.total,0);
    job=await run(csv(values));assert.equal(job.inserted,0);assert.equal(job.updated,0);assert.equal(job.unchanged,6);
    const updated=values.map((item,index)=>index===0?{...item,last_status_name:'Прервана',last_status_dttm:'2026-10-12T00:00:00.123456Z'}:item);
    job=await run(csv(updated));assert.equal(job.updated,1);assert.equal(job.unchanged,5);
    result=await stats.statistics(query,owner);assert.equal(result.summary.completed,4);assert.equal(result.summary.aborted,2);assert.equal(result.items.find(item=>item.task_id===values[0].task_id).completed_at,null);
    job=await run(csv(values));assert.equal(job.stale,1);assert.equal(job.unchanged,5);assert.equal((await stats.statistics(query,owner)).summary.completed,4);
    const bad=await enqueue(Buffer.from('task_id\nbad'));await imports.runNext({pool});job=await imports.jobs(bad.result.job.id);assert.equal(job.state,'failed');assert.match(job.error,/столбцы/);assert.equal((await stats.statistics(query,owner)).summary.total,6);
    // Resume a durable processing job with abandoned staging from a dead process.
    const restart=await enqueue(csv(updated));
    await pool.query("UPDATE operation_imports SET state = 'processing', processed_rows = 5 WHERE id = ?",[restart.result.job.id]);
    await pool.query(`INSERT INTO operation_import_rows (${imports.COLUMNS.join(',')},import_id) SELECT ${imports.COLUMNS.join(',')},? FROM operation_tasks WHERE task_id=?`,[restart.result.job.id,values[0].task_id]);
    await imports.runNext({pool});job=await imports.jobs(restart.result.job.id);assert.equal(job.state,'done',job.error);assert.equal(job.unchanged,6);
    // A merge error after writing business rows must roll back the entire import.
    const rollback=await enqueue(csv([row({task_id:prefix+'-rollback',full_name:prefix})]));
    const connection=await pool.getConnection();
    try {
      await imports.stageBatch(connection,rollback.result.job.id,[normalizeRow(row({task_id:prefix+'-rollback',full_name:prefix}),()=>M)],1);
      const originalQuery=connection.query.bind(connection);
      connection.query=async(sql,params)=>{const result=await originalQuery(sql,params);if(String(sql.sql||sql).startsWith('INSERT INTO operation_tasks'))throw Error('injected merge fault');return result;};
      await assert.rejects(imports.mergeStaged(connection,rollback.result.job.id),/injected/);connection.query=originalQuery;
      const [[count]]=await connection.query('SELECT COUNT(*) AS count FROM operation_tasks WHERE task_id=?',[prefix+'-rollback']);assert.equal(Number(count.count),0);
    }finally{connection.release();}
    await pool.query("UPDATE operation_imports SET state='failed' WHERE id=?",[rollback.result.job.id]);await pool.query('DELETE FROM operation_import_rows WHERE import_id=?',[rollback.result.job.id]);
    // Lost COMMIT acknowledgement: persisted done state is authoritative.
    const lost=await enqueue(csv(updated)), realAcquire=pool.getConnection.bind(pool);
    const wrapped={query:pool.query.bind(pool),getConnection:async()=>{
      const connection=await realAcquire(),query=connection.query.bind(connection),commit=connection.commit.bind(connection),release=connection.release.bind(connection);let lostCommit=false;
      connection.query=async(sql,params)=>{if(String(sql.sql||sql).includes("state = 'done'"))lostCommit=true;return query(sql,params);};
      connection.commit=async()=>{await commit();if(lostCommit){lostCommit=false;throw Error('lost commit acknowledgement');}};
      connection.release=()=>{connection.query=query;connection.commit=commit;connection.release=release;release();};return connection;
    }};
    await imports.runNext({pool:wrapped});job=await imports.jobs(lost.result.job.id);assert.equal(job.state,'done');assert.equal(job.unchanged,6);
    // Simulate a dead worker connection while another process recovers its durable job.
    const takeover=await enqueue(csv(updated));
    let oldReady,newReady,releaseOld,releaseNew;
    const oldEntered=new Promise(resolve=>oldReady=resolve),newEntered=new Promise(resolve=>newReady=resolve);
    const oldHold=new Promise(resolve=>releaseOld=resolve),newHold=new Promise(resolve=>releaseNew=resolve);
    const oldRun=imports.runNext({pool,prepare:async input=>{oldReady(input);return oldHold;}});
    const oldInput=await oldEntered;
    const [[held]]=await pool.query("SELECT IS_USED_LOCK('money_operation_import') AS owner");
    await pool.query('KILL CONNECTION '+Number(held.owner));
    const newRun=imports.runNext({pool,prepare:async input=>{newReady(input);await newHold;return require('../services/backgroundQueue').runBackground(path.resolve(__dirname,'../services/operationImportWorker.js'),input);}});
    const newInput=await newEntered;
    assert.notEqual(oldInput.output,newInput.output,'each processor owns its prepared file');
    await fs.writeFile(oldInput.output,'abandoned old output');
    try {
      releaseOld({uniqueRows:6});await oldRun;
      assert.equal((await imports.jobs(takeover.result.job.id)).state,'processing');assert.ok(await fs.stat(oldInput.file));await assert.rejects(fs.stat(oldInput.output),{code:'ENOENT'});
    }finally{releaseNew();await newRun;}
    assert.equal((await imports.jobs(takeover.result.job.id)).state,'done');
    // All imported codes are options, regardless of period or the derived legacy key.
    const cityPrefix=prefix+'-regions';
    await run(csv([
      row({task_id:cityPrefix+'-1',full_name:cityPrefix,region_code:' SoChI ',region_name:'',station_id:'unmatched'}),
      row({task_id:cityPrefix+'-2',full_name:cityPrefix,region_code:'sochi',region_name:'Сочи'}),
      row({task_id:cityPrefix+'-3',full_name:cityPrefix,region_code:'new_region',region_name:'Новый город'}),
      row({task_id:cityPrefix+'-4',full_name:cityPrefix,region_code:'',region_name:'Без кода'}),
      row({task_id:cityPrefix+'-5',full_name:cityPrefix,region_code:'sochi',region_name:'sochi'})
    ]));
    await pool.query('UPDATE operation_tasks SET region_key=? WHERE task_id=?',['wrong-legacy-key',cityPrefix+'-2']);
    const cities=(await stats.options(owner)).cities;
    assert.equal(cities.find(city=>city.value==='moscow').name,'Москва');assert.equal(cities.filter(city=>city.value==='sochi').length,1);assert.equal(Number(cities.find(city=>city.value==='sochi').total),3);assert.equal(cities.find(city=>city.value==='sochi').name,'Сочи');
    assert.equal(cities.find(city=>city.value==='new_region').name,'Новый город');
    const scopedCities=(await stats.options({role:'manager',cityScope:[S]})).cities;assert.ok(!scopedCities.some(city=>city.value==='new_region'));
    result=await stats.statistics({...query,fio:cityPrefix,city:' SoChI '},owner);assert.equal(result.summary.total,3);assert.equal(result.byCity.length,1);assert.equal(result.byCity[0].name,'Сочи');
    assert.equal((await stats.statistics({...query,fio:cityPrefix,city:'sochi'},{role:'manager',cityScope:[M]})).summary.total,2);
    assert.equal((await stats.statistics({...query,fio:cityPrefix,city:'без кода'},owner)).summary.total,1);
    console.log('Real MySQL operations: atomic import, deduplication, microseconds, status updates, stale protection, scoped statistics, rollback, restart and lost commit acknowledgement passed');
  }finally{process.chdir(previous);await fs.rm(root,{recursive:true,force:true});}
};
