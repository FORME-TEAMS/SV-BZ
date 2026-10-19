const fs = require('fs');
const crypto = require('crypto');
const { inspect, records } = require('./operationCsvStream');
const { detectDelimiter, parseDelimitedLine } = require('./csvService');
const { normalizeRow, stationKey, FIELDS, REQUIRED, fail } = require('./operationImportFormat');
function writeAll(handle, bytes) {
  let offset=0;
  while(offset<bytes.length){const written=fs.writeSync(handle,bytes,offset,bytes.length-offset);if(!written)throw Error('Не удалось записать подготовленный файл');offset+=written;}
}
async function stationIndex(dataDir, needed) {
  const stations = new Map(), conflicts = new Set();
  const vending = require('./vendingsFileService').pickLatestVendingsFile(dataDir);
  if (!vending) return { stations, vendingSource:null };
  try {
    const {encoding}=await inspect(vending.fullPath);
    let headers, delimiter, display, id, franchise;
    for await(const record of records(vending.fullPath,encoding)){
      if(!headers){delimiter=detectDelimiter(record);headers=parseDelimitedLine(record,delimiter).map(name=>name.replace(/^\uFEFF/,'').trim().toLowerCase());display=headers.indexOf('display_number');id=headers.indexOf('id');franchise=headers.indexOf('franchisee_id');if(franchise<0)break;continue;}
      const values=parseDelimitedLine(record,delimiter), owner=values[franchise];
      if(!/^[a-f0-9-]{36}$/i.test(owner))continue;
      for(const value of [values[display],values[id]]){
        const key=stationKey(value);if(!key||!needed.has(key))continue;
        if(stations.has(key)&&stations.get(key)!==owner)conflicts.add(key);else stations.set(key,owner);
      }
    }
    for(const key of conflicts)stations.delete(key);
    return {stations,vendingSource:{name:vending.name,mtimeMs:vending.mtimeMs}};
  }catch(_){return {stations:new Map(),vendingSource:{error:'Справочник vending не прочитан; франшизы не определены'}};}
}
async function prepare(input, {maxRows=100000}={}) {
  const {encoding}=await inspect(input.file,{checksum:input.checksum,maxBytes:50*1024*1024});
  const index=new Map(), needed=new Set(), errors=[];
  let headers,delimiter,sourceRows=0,duplicates=0,invalid=0,offset=0,outputHandle;
  const spool=input.output+'.tmp', handle=fs.openSync(spool,'wx+',0o600);
  try {
    for await(const record of records(input.file,encoding,{checksum:input.checksum})){
      if(!headers){
        delimiter=detectDelimiter(record);headers=parseDelimitedLine(record,delimiter).map(value=>value.replace(/^\uFEFF/,'').trim().toLowerCase());
        if(new Set(headers).size!==headers.length)throw fail('В файле повторяются заголовки столбцов');
        const missing=REQUIRED.filter(field=>!headers.includes(field));if(missing.length)throw fail('Отсутствуют столбцы: '+missing.join(', '));continue;
      }
      if(++sourceRows>maxRows)throw fail(`В одном файле допускается до ${maxRows} строк`);
      try{
        const values=parseDelimitedLine(record,delimiter);
        if(values.length!==headers.length)throw fail(`Количество ячеек ${values.length} вместо ${headers.length}`);
        const source=Object.fromEntries(headers.map((header,column)=>[header,values[column]]));
        const row=normalizeRow(source), previous=index.get(row.task_id);
        if(previous)duplicates++;
        if(!previous||row.source_version>=previous.version){
          const bytes=Buffer.from(JSON.stringify(row)+'\n');writeAll(handle,bytes);
          index.set(row.task_id,{version:row.source_version,offset,length:bytes.length});offset+=bytes.length;
          needed.add(stationKey(row.station_id));
        }
      }catch(error){if(error.status!==400)throw error;invalid++;if(errors.length<20)errors.push({row:sourceRows+1,message:error.message});}
    }
    if(!headers)throw fail('Файл пуст');
    if(invalid)throw fail(`Не удалось импортировать: ошибок в строках — ${invalid}. `+errors.map(error=>`Строка ${error.row}: ${error.message}`).join('; '));
    if(!index.size)throw fail('Нет строк с операциями');
    const {stations,vendingSource}=await stationIndex(input.dataDir,needed);
    const periods={}, bounds={}, day=value=>new Date(Date.parse(value.replace(' ','T')+'Z')+10800000).toISOString().slice(0,10);
    let unmatchedStations=0;
    outputHandle=fs.openSync(input.output,'w',0o600);
    for(const id of [...index.keys()].sort((a,b)=>a.localeCompare(b))){
      const entry=index.get(id), bytes=Buffer.allocUnsafe(entry.length);let read=0;
      while(read<bytes.length){const count=fs.readSync(handle,bytes,read,bytes.length-read,entry.offset+read);if(!count)throw Error('Подготовленный файл неполон');read+=count;}
      const row=JSON.parse(bytes.toString('utf8'));
      row.franchisee_id=stations.get(stationKey(row.station_id))||null;if(!row.franchisee_id)unmatchedStations++;
      delete row.row_hash;row.row_hash=crypto.createHash('sha256').update(JSON.stringify(row)).digest('hex');
      for(const [label,field] of [['created','utc_created_dttm'],['status','last_status_dttm'],['completed','completed_at']]){
        const value=row[field];if(!value)continue;const bound=bounds[label]||(bounds[label]={from:value,to:value});if(value<bound.from)bound.from=value;if(value>bound.to)bound.to=value;
      }
      writeAll(outputHandle,Buffer.from(JSON.stringify(row)+'\n'));
    }
    fs.fsyncSync(outputHandle);
    for(const [label,bound] of Object.entries(bounds)){periods[label+'From']=day(bound.from);periods[label+'To']=day(bound.to);}
    return {...periods,sourceRows,uniqueRows:index.size,duplicates,unmatchedStations,ignoredColumns:headers.filter(header=>!FIELDS.includes(header)),vendingSource};
  } finally {fs.closeSync(handle);if(outputHandle!==undefined)fs.closeSync(outputHandle);fs.rmSync(spool,{force:true});}
}
module.exports={prepare};
