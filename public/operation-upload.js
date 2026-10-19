(function(global){
  'use strict';
  const $=id=>document.getElementById(id), api=global.ReportFormApi, storageKey='operation-import-attempt';
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const date=value=>value?new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}):'—';
  const labels={queued:'В очереди',processing:'Обрабатывается',done:'Готово',failed:'Ошибка'};
  let requestKey, jobId, pollTimer, busy=false, sending=false, polls=0, pollSequence=0, missingPolls=0, recovering=false, uploadError='';
  function savedKey(value){try{if(value)localStorage.setItem(storageKey,value);else localStorage.removeItem(storageKey);}catch(_){} }
  function newKey(){if(global.crypto?.randomUUID)return global.crypto.randomUUID();if(!global.crypto?.getRandomValues)throw Error('Обновите браузер для безопасной загрузки файла.');return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(c^global.crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));}
  function message(text,error=false){$('importMessage').textContent=text;$('importMessage').className=error?'rfs-error':'';}
  function controls(value){busy=value;$('uploadOperations').disabled=value;$('operationsFile').disabled=value;}
  function validJob(job){return job&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(job.id)&&['queued','processing','done','failed'].includes(job.state);}
  function reason(result,fallback){return (result.data?.error||fallback)+(result.data?.requestId?' Код запроса: '+result.data.requestId:'');}
  function render(job){
    recovering=false;missingPolls=0;uploadError='';
    jobId=job.id;$('checkImportAgain').hidden=true;
    const summary=job.summary||{},progress=$('importProgress');progress.hidden=false;
    if(job.state==='queued'||job.phase==='parsing'){progress.removeAttribute('value');}
    else progress.value=job.state==='done'?100:Math.min(95,(job.processedRows/Math.max(1,job.totalRows))*90);
    const phase={queued:'Файл принят, ожидает обработки',parsing:'Проверяем файл и сопоставляем аппараты',writing:'Подготавливаем записи в базе',merging:'Сохраняем операции и обновляем статистику'};
    if(job.state==='done'){
      const basis=summary.statusFrom?'status':'created', to=summary[basis+'To'], first=summary[basis+'From'];
      const from=to&&first?new Date(Math.max(Date.parse(first+'T00:00:00Z'),Date.parse(to+'T00:00:00Z')-365*86400000)).toISOString().slice(0,10):null;
      const statisticsUrl=from&&to?'/operation-statistics?'+new URLSearchParams({from,to,dateBasis:basis}):'/operation-statistics';
      progress.value=100;message('Импорт завершён. Статистика обновлена.');controls(false);savedKey(null);requestKey=null;
      $('importResult').innerHTML=`<div class="op-success"><strong>${esc(job.name)}</strong><dl><dt>Строк в файле</dt><dd>${summary.sourceRows??job.totalRows}</dd><dt>Уникальных задач</dt><dd>${job.totalRows}</dd><dt>Добавлено</dt><dd>${job.inserted}</dd><dt>Обновлено</dt><dd>${job.updated}</dd><dt>Без изменений</dt><dd>${job.unchanged}</dd><dt>Старых версий пропущено</dt><dd>${job.stale}</dd><dt>Повторов внутри файла</dt><dd>${summary.duplicates||0}</dd></dl><a href="${esc(statisticsUrl)}">Открыть статистику этого периода →</a></div>${summary.unmatchedStations?`<p class="op-warning">Не сопоставлено с франшизой по vending: ${summary.unmatchedStations}. Эти задачи сохранены и видны пользователям без ограничения франшиз. Проверьте общий vending и station_id.</p>`:''}${summary.ignoredColumns?.length?`<p>Дополнительные столбцы не используются: ${esc(summary.ignoredColumns.join(', '))}</p>`:''}`;
    }else if(job.state==='failed'){
      message(job.error||'Не удалось обработать файл. Проверьте формат и загрузите заново.',true);controls(false);progress.hidden=true;savedKey(null);requestKey=null;
      $('importResult').textContent='Номер загрузки: '+job.id;
    }else{
      controls(true);message((phase[job.phase]||'Обрабатываем файл')+(job.totalRows?`: ${job.processedRows} из ${job.totalRows}`:'')+'. Номер загрузки: '+job.id);
      $('importResult').textContent='После подтверждения приёма сервер продолжает обработку, даже если закрыть страницу.';
      schedule();
    }
  }
  function schedule(){clearTimeout(pollTimer);if(document.visibilityState==='hidden')return;pollTimer=setTimeout(check,2000);}
  async function history(){
    const result=await api.requestJson('/api/operation-statistics/imports');
    if(!result.ok||!Array.isArray(result.data?.items)){$('operationImports').innerHTML='<tbody><tr><td>'+esc(result.data?.error||'Не удалось загрузить историю')+'</td></tr></tbody>';return;}
    $('operationImports').innerHTML='<thead><tr><th>Принят, МСК</th><th>Файл</th><th>Состояние</th><th>Задач</th><th>Добавлено / обновлено</th><th>Подробности</th></tr></thead><tbody>'+result.data.items.map(job=>`<tr><td>${esc(date(job.createdAt))}</td><td>${esc(job.name)}</td><td>${labels[job.state]||esc(job.state)}</td><td>${job.totalRows}</td><td>${job.inserted} / ${job.updated}</td><td><button type="button" class="op-link" data-job="${esc(job.id)}">Открыть</button></td></tr>`).join('')+'</tbody>';
    $('operationImports').querySelectorAll('[data-job]').forEach(button=>button.addEventListener('click',()=>{if(sending)return;jobId=button.dataset.job;polls=0;check();}));
  }
  async function check(){
    if(!jobId&&!requestKey)return;
    clearTimeout(pollTimer);
    const sequence=++pollSequence;
    const url=jobId?'/api/operation-statistics/imports/'+encodeURIComponent(jobId):'/api/operation-statistics/imports/by-request/'+encodeURIComponent(requestKey);
    const result=await api.requestJson(url,{timeout:15000});
    if(sequence!==pollSequence)return;
    if(result.ok&&validJob(result.data)){polls=0;render(result.data);if(['done','failed'].includes(result.data.state))history();return;}
    if(result.status===404&&!jobId){
      if(recovering&&++missingPolls<6){message((uploadError?uploadError+' ':'')+'Проверяем, успел ли сервер принять файл…',true);schedule();return;}
      controls(false);recovering=false;
      message((uploadError?uploadError+' ':'')+($('operationsFile').files?.length?'Приём файла пока не подтверждён. Нажмите «Загрузить и обработать» для безопасного повтора с тем же ключом.':'Сохранённый ключ не связан с принятой загрузкой. Выберите файл для отправки; последние загрузки показаны ниже.'),true);
      $('checkImportAgain').hidden=false;return;
    }
    message(reason(result,'Не удалось получить состояние обработки; повторяем проверку.')+' Номер загрузки: '+(jobId||requestKey),true);
    if(++polls<15)schedule();else{$('checkImportAgain').hidden=false;message('Проверки приостановлены. Нажмите «Проверить обработку». Повторно загружать файл не требуется.',true);}
  }
  function upload(body){return new Promise(resolve=>{
    const xhr=new XMLHttpRequest();let finished=false;
    function done(result){if(finished)return;finished=true;resolve(result);}
    xhr.onload=()=>{let data;try{data=JSON.parse(xhr.responseText);}catch(_){data={};}done({ok:xhr.status>=200&&xhr.status<300,status:xhr.status,data});};
    xhr.onerror=xhr.ontimeout=xhr.onabort=()=>done({ok:false,status:0,data:{}});
    try{xhr.open('POST','/api/operation-statistics/imports');xhr.timeout=180000;
      if(xhr.upload)xhr.upload.onprogress=event=>{if(event.lengthComputable){$('importProgress').value=Math.floor(event.loaded/event.total*100);message(event.loaded===event.total?'Файл передан. Проверяем его приём сервером…':'Передаём файл: '+Math.floor(event.loaded/event.total*100)+'%');}};
      xhr.send(body);
    }catch(_){done({ok:false,status:0,data:{}});}
  });}
  $('operationsFile').addEventListener('change',()=>{if(busy)return;++pollSequence;clearTimeout(pollTimer);jobId=null;requestKey=null;savedKey(null);$('importResult').textContent='';$('checkImportAgain').hidden=true;recovering=false;uploadError='';message('');});
  $('operationUploadForm').addEventListener('submit',async event=>{
    event.preventDefault();if(busy||sending)return;
    const file=$('operationsFile').files?.[0];if(!file)return;
    if(file.size>50*1024*1024||!file.size){message('Выберите непустой файл не больше 50 МБ.',true);return;}
    try{requestKey=requestKey||newKey();}catch(error){message(error.message,true);return;}
    ++pollSequence;controls(true);sending=true;jobId=null;polls=0;missingPolls=0;recovering=false;uploadError='';$('checkImportAgain').hidden=true;$('importResult').textContent='';$('importProgress').hidden=false;$('importProgress').value=0;message('Проверяем готовность сервера…');
    const finish=global.SiteUpdate?global.SiteUpdate.beginTask():()=>{};
    try{
      const ready=await api.requestJson('/api/operation-statistics/imports/readiness',{timeout:15000});
      if(!ready.ok||ready.data?.ready!==true){controls(false);message(reason(ready,'Не удалось проверить готовность сервера. Файл не отправлен; повторите попытку.'),true);$('importProgress').hidden=true;return;}
      savedKey(requestKey);message('Передаём файл…');
      const body=new FormData();body.append('file',file);body.append('requestKey',requestKey);
      const result=await upload(body);
      if(result.ok&&validJob(result.data)){render(result.data);history();}
      else if(!result.status||result.status>=500||result.ok){
        uploadError=reason(result,result.ok?'Сервер вернул некорректное подтверждение.':'Ответ о приёме файла не получен.');
        recovering=true;message(uploadError+' Проверяем загрузку по её ключу…',true);await check();
      }
      else{controls(false);message(result.data.error||'Не удалось загрузить файл.',true);}
    }catch(error){controls(false);message('Не удалось завершить отправку. Повторите с тем же выбранным файлом или проверьте историю загрузок.',true);$('checkImportAgain').hidden=false;}finally{sending=false;finish();}
  });
  $('checkImportAgain').addEventListener('click',()=>{polls=0;check();});$('refreshImports').addEventListener('click',history);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&busy&&!sending){polls=0;check();}});
  global.addEventListener('online',()=>{if(busy&&!sending){polls=0;check();}});
  try{requestKey=localStorage.getItem(storageKey);}catch(_){}if(requestKey){controls(true);check();}history();
})(window);
