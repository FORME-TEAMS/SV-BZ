const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const source=fs.readFileSync(require.resolve('../public/operation-upload.js'),'utf8');
const key=randomUUID();
function browser({ready={ok:true,status:200,data:{ready:true}},upload={status:503,data:{error:'Схема базы не обновлена. Примените миграцию 026_operation_statistics.sql.'}},lookups=[],saved=null}={}){
  const nodes=new Map(),timers=new Map(),store=new Map(saved?[['operation-import-attempt',saved]]:[]);let sent=0,looked=0,nextTimer=0;
  const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',innerHTML:'',hidden:true,files:[],events:{},addEventListener(event,fn){this.events[event]=fn;},removeAttribute(){},querySelectorAll(){return[];}});return nodes.get(id);};
  const api={async requestJson(url){if(url.endsWith('/readiness'))return ready;if(url.endsWith('/imports'))return {ok:true,data:{items:[]}};return lookups[looked++]||{ok:false,status:404,data:{error:'Загрузка не найдена'}};}};
  const window={ReportFormApi:api,crypto:{randomUUID:()=>key},addEventListener(){}};
  class XHR{open(){}send(){sent++;this.status=upload.status;this.responseText=JSON.stringify(upload.data);this.onload();}}
  const context={window,document:{getElementById:node,visibilityState:'visible',addEventListener(){}},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},XMLHttpRequest:XHR,FormData:class{append(){}},URLSearchParams,Uint8Array,setTimeout:fn=>{timers.set(++nextTimer,fn);return nextTimer;},clearTimeout:id=>timers.delete(id)};
  vm.runInNewContext(source,context);
  return{node,store,get sent(){return sent;},get looked(){return looked;},async flush(){await Promise.resolve();await Promise.resolve();},async submit(){node('operationsFile').files=[{size:42}];await node('operationUploadForm').events.submit({preventDefault(){}});},async tick(){const entry=timers.entries().next().value;assert.ok(entry,'expected scheduled status check');timers.delete(entry[0]);await entry[1]();}};
}
test('server failure survives subsequent missing confirmation and safely unlocks retry',async()=>{
  const b=browser();await b.submit();assert.equal(b.sent,1);
  for(let i=0;i<5;i++)await b.tick();
  assert.match(b.node('importMessage').textContent,/026_operation_statistics/);
  assert.match(b.node('importMessage').textContent,/тем же ключом/);
  assert.equal(b.node('uploadOperations').disabled,false);assert.equal(b.store.get('operation-import-attempt'),key);
});
test('readiness failure prevents transmitting the file and shows actionable server error',async()=>{
  const b=browser({ready:{ok:false,status:503,data:{error:'Нет места для файла',requestId:'request-7'}}});await b.submit();
  assert.equal(b.sent,0);assert.match(b.node('importMessage').textContent,/Нет места.*request-7/);assert.equal(b.node('uploadOperations').disabled,false);
});
test('lost acknowledgement waits for delayed acceptance instead of declaring failure on first 404',async()=>{
  const b=browser({upload:{status:0},lookups:[{ok:false,status:404},{ok:true,data:{id:randomUUID(),state:'queued',phase:'queued'}}]});await b.submit();
  assert.equal(b.node('uploadOperations').disabled,true);await b.tick();
  assert.match(b.node('importMessage').textContent,/Файл принят/);assert.equal(b.sent,1);
});
test('old persisted key on page open does not imply a current failed upload',async()=>{
  const b=browser({saved:key});await b.flush();assert.equal(b.sent,0);assert.equal(b.node('uploadOperations').disabled,false);
  assert.match(b.node('importMessage').textContent,/Сохранённый ключ/);assert.doesNotMatch(b.node('importMessage').textContent,/нажмите «Загрузить/);
});
test('proxy HTML or malformed successful response cannot masquerade as an accepted import',async()=>{
  const b=browser({upload:{status:200,data:{}}});await b.submit();assert.equal(b.node('uploadOperations').disabled,true);
  for(let i=0;i<5;i++)await b.tick();assert.match(b.node('importMessage').textContent,/некорректное подтверждение/);assert.equal(b.node('uploadOperations').disabled,false);
});
