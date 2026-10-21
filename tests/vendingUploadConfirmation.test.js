const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function browser({applied=false,commit='lost-applied',historyFails=false}={}){
  const nodes=new Map(),token='a'.repeat(48),store=new Map();let active=applied,unavailable=false,commits=0,resets=0;
  store.set('vending-pending-confirmation',JSON.stringify({token,expiresAt:Date.now()+600000,summary:{rows:113329,franchises:168,deltaRows:53,coordinatesMissing:0,duplicateStations:0,unknownFranchiseeCount:3}}));
  const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',hidden:false,disabled:false,events:{},querySelectorAll:()=>[],replaceChildren(){},appendChild(){},addEventListener(event,fn){this.events[event]=fn;},reset(){resets++;}});return nodes.get(id);};
  const fetch=async(url)=>{
    let data,ok=true;
    if(url.endsWith('/commit')){commits++;if(commit==='lost-applied'){active=true;throw Error('lost response');}if(commit==='unknown'){unavailable=true;throw Error('network');}ok=false;data={error:'Сервер запретил синхронизацию',code:'EPERM'};}
    else if(url.includes('/confirmation/')){if(unavailable)throw Error('unavailable');data={applied:active,rows:113329,checksum:'f'.repeat(64),current:{updatedAt:active?'2026-10-21T09:00:00Z':'2026-10-19T09:12:06Z'}};}
    else if(url.endsWith('/status'))data={available:true,file:'vending.csv',version:'f'.repeat(64),bytes:1000,updatedAt:active?'2026-10-21T09:00:00Z':'2026-10-19T09:12:06Z'};
    else if(url.endsWith('/history')){if(historyFails)throw Error('history unavailable');data={items:[]};}
    else throw Error('Unexpected URL '+url);
    return{ok,json:async()=>data};
  };
  const context={document:{getElementById:node,createElement:()=>({})},window:{confirm:()=>true},localStorage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},fetch,AbortController,setTimeout,clearTimeout,Date,console};
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/vending-upload.js'),'utf8'),context);
  return{node,get commits(){return commits;},get resets(){return resets;},async ready(){for(let i=0;i<40;i++)await Promise.resolve();}};
}
test('lost commit acknowledgement is resolved by content match without a second replacement',async()=>{
  const b=browser({historyFails:true});await b.ready();assert.match(b.node('vendingUploadStatus').textContent,/сейчас не активен/);assert.match(b.node('vendingCurrent').textContent,/Активный файл/);
  await b.node('vendingCommit').onclick();assert.equal(b.commits,1);assert.match(b.node('vendingUploadStatus').textContent,/Замена подтверждена по содержимому/);assert.equal(b.node('vendingPreview').hidden,true);assert.equal(b.resets,1);
});
test('pre-replacement failure is shown as inactive, never as a successful upload',async()=>{
  const b=browser({commit:'failed'});await b.ready();await b.node('vendingCommit').onclick();assert.match(b.node('vendingUploadStatus').textContent,/EPERM/);assert.match(b.node('vendingUploadStatus').textContent,/сейчас не активен/);assert.equal(b.resets,0);assert.equal(b.node('vendingPreview').hidden,false);
});
test('unavailable verification stays explicitly unknown and retains the preview',async()=>{
  const b=browser({commit:'unknown'});await b.ready();await b.node('vendingCommit').onclick();assert.match(b.node('vendingUploadStatus').textContent,/Результат замены пока неизвестен/);assert.equal(b.resets,0);assert.equal(b.node('vendingPreview').hidden,false);
});
test('reopening a page verifies the previous file without sending another commit',async()=>{
  const b=browser({applied:true});await b.ready();assert.equal(b.commits,0);assert.match(b.node('vendingUploadStatus').textContent,/совпадает с загруженным/);assert.equal(b.node('vendingPreview').hidden,true);
});
