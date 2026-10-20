const crypto = require('node:crypto');
const multer = require('multer');
const { row,csv } = require('./operationCsv');
const { normalizeRow,parseOperations } = require('../../services/operationImportFormat');
const { filtersFor,normalizeItem,COLUMNS } = require('../../services/operationStatisticsService');
function install(app) {
  const now=Date.now(),values=[row({task_id:'browser-operation-1',full_name:'Тестов <курьер>',utc_created_dttm:new Date(now-3600000).toISOString(),utc_assigned_dttm:new Date(now-1800000).toISOString(),last_status_dttm:new Date(now).toISOString()}),row({task_id:'browser-operation-2',full_name:'Петров Тестовый',task_type:'Загрузка аппарата',last_status_name:'Прервана',processed_fact:'0',region_code:'spb',region_name:'Санкт-Петербург',utc_created_dttm:new Date(now-3600000).toISOString(),utc_assigned_dttm:new Date(now-1800000).toISOString(),last_status_dttm:new Date(now).toISOString()})];
  const items=values.map(value=>normalizeItem(normalizeRow(value)));
  app.get('/api/me',(_req,res)=>res.json({user:{role:'admin',login:'CI',cityScope:[],permissions:{operationStats:true}}}));
  app.get('/api/operation-statistics/options',(_req,res)=>res.json({cities:[{value:'moscow',name:'Москва'},{value:'spb',name:'Санкт-Петербург'}],types:[{value:'Выгрузка аппарата'},{value:'Загрузка аппарата'}],priorities:[{value:'negligible'}]}));
  app.get('/api/operation-statistics/statistics',(req,res)=>{
    const filters=filtersFor(req.query,{role:'admin'}),column=COLUMNS[filters.dateBasis];
    const selected=items.filter(item=>item[column]&&(!filters.city||item.region_key===filters.city)&&(!filters.taskTypes.length||filters.taskTypes.includes(item.task_type))&&(!filters.status||item.status_kind===filters.status)&&(!filters.fio||item.full_name.includes(filters.fio)));
    const count=list=>({total:list.length,completed:list.filter(item=>item.status_kind==='completed').length,aborted:list.filter(item=>item.status_kind==='aborted').length,other:0,fact:list.reduce((sum,item)=>sum+(item.processed_fact||0),0),plan:0});
    const byType=[...new Set(selected.map(item=>item.task_type))].map(name=>({name,...count(selected.filter(item=>item.task_type===name))}));
    const days=Array.from({length:filters.end-filters.start+1},(_,index)=>{const date=new Date((filters.start+index)*86400000).toISOString().slice(0,10);const rows=selected.filter(item=>new Date(Date.parse(item[column])+10800000).toISOString().slice(0,10)===date);return{date,counts:byType.map(type=>rows.filter(item=>item.task_type===type.name).length),completed:count(rows).completed,aborted:count(rows).aborted};});
    res.json({filters,summary:{...count(selected),employees:selected.length,unmatched:0,averageHours:1},byType,days,byCity:[...new Set(selected.map(item=>item.region_key))].map(value=>({value,name:selected.find(item=>item.region_key===value).region_name,...count(selected.filter(item=>item.region_key===value))})),byEmployee:selected.map(item=>({name:item.full_name,contractorId:item.contractor_id,...count([item]),averageHours:1})),items:selected,lastImport:{finished_at:new Date().toISOString()},timeZone:'Europe/Moscow'});
  });
  const jobs=new Map(),requests=new Map();
  app.post('/api/operation-statistics/imports',multer({storage:multer.memoryStorage()}).single('file'),(req,res)=>{
    const parsed=parseOperations(req.file.buffer),id=crypto.randomUUID();
    const job={id,state:'done',phase:'done',name:req.file.originalname,totalRows:parsed.rows.length,processedRows:parsed.rows.length,inserted:parsed.rows.length,updated:0,unchanged:0,stale:0,summary:parsed.summary,createdAt:new Date().toISOString()};jobs.set(id,job);requests.set(req.body.requestKey,job);
    res.status(202).json({...job,state:'queued',phase:'queued'});
  });
  app.get('/api/operation-statistics/imports',(_req,res)=>res.json({items:[...jobs.values()]}));
  app.get('/api/operation-statistics/imports/by-request/:key',(req,res)=>res.json(requests.get(req.params.key)));
  app.get('/api/operation-statistics/imports/readiness',(_req,res)=>res.json({ready:true}));
  app.get('/api/operation-statistics/imports/:id',(req,res)=>res.json(jobs.get(req.params.id)));
  return{source:csv(values)};
}
module.exports={install};
