(function () {
  const form = document.getElementById('vendingUploadForm'), button = document.getElementById('vendingUploadButton');
  const input = document.getElementById('vendingFile'), status = document.getElementById('vendingUploadStatus');
  const previewBox = document.getElementById('vendingPreview'), commit = document.getElementById('vendingCommit');
  const verifyButton=document.getElementById('vendingVerify'),storageKey='vending-pending-confirmation';
  const history = document.getElementById('vendingHistory');
  let busy = false, preview = null, version = '';
  function setBusy(value) { busy = value; button.disabled = value; commit.disabled = value; verifyButton.disabled=value; input.disabled = value; history.querySelectorAll('button').forEach(item => { item.disabled = value; }); }
  const date=value=>value?new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}):'—';
  function savePreview(value){try{if(value)localStorage.setItem(storageKey,JSON.stringify(value));else localStorage.removeItem(storageKey);}catch(_){} }
  function showPreview(){const s=preview.summary;document.getElementById('vendingPreviewText').textContent='Аппаратов: '+s.rows.toLocaleString('ru-RU')+'. Франшиз: '+s.franchises+'. Изменение количества: '+(s.deltaRows===null?'первый файл':(s.deltaRows>0?'+':'')+s.deltaRows)+'. Без координат: '+s.coordinatesMissing+'. Повторных аппаратов: '+s.duplicateStations+'. Неизвестных ID франшиз: '+s.unknownFranchiseeCount+'.';previewBox.hidden=false;}
  function applied(data){status.textContent='Замена подтверждена по содержимому: активный vending.csv совпадает с загруженным файлом. Аппаратов: '+data.rows.toLocaleString('ru-RU')+'. Активная версия от '+date(data.current.updatedAt)+'. SHA-256: '+data.checksum.slice(0,16)+'…';previewBox.hidden=true;form.reset();}
  async function verify(){
    if(!preview)return null;
    const data=await json('/api/public/vending/confirmation/'+encodeURIComponent(preview.token));
    if(data.applied)applied(data);
    else if(data.previouslyApplied){previewBox.hidden=true;status.textContent='Эта загрузка применялась '+date(data.appliedAt)+', но сейчас активен другой файл от '+date(data.current?.updatedAt)+'.';}
    else{status.textContent='Загруженный файл сейчас не активен. Дата текущего файла: '+date(data.current?.updatedAt)+'. Замена не подтверждена; результат проверки ниже не означает замену.';}
    return data;
  }
  async function json(url, options = {}) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 180000);
    try { const response = await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' }); const data = await response.json(); if (!response.ok) throw Error((data.error || 'Не удалось выполнить действие.')+(data.code?' Код: '+data.code+'.':'')+(data.requestId?' Номер запроса: '+data.requestId+'.':'')); return data; }
    finally { clearTimeout(timer); }
  }
  async function current() {
    try {
      const data = await json('/api/public/vending/status'); version = data.version;
      document.getElementById('vendingCurrent').textContent = data.available ? 'Активный файл: '+data.file+'. Обновлён '+date(data.updatedAt)+'. Размер: '+Math.round(data.bytes/1024).toLocaleString('ru-RU')+' КБ. Версия: '+data.version.slice(0,12)+'…' : 'Файл ещё не загружен.';
      const backups = await json('/api/public/vending/history').catch(()=>({items:[],unavailable:true})); history.replaceChildren();if(backups.unavailable)history.textContent='История резервных версий временно недоступна.';
      for (const item of backups.items) {
        const line = document.createElement('p'), restore = document.createElement('button'); restore.type = 'button'; restore.className = 'rf-btn';
        restore.textContent = 'Восстановить версию от ' + date(item.createdAt);
        restore.onclick = async () => {
          if (busy || !window.confirm('Заменить текущий файл этой резервной версией?')) return;
          setBusy(true);
          try { await json('/api/public/vending/rollback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: item.token, version }) }); status.textContent = 'Предыдущая версия восстановлена. Карты используют её данные.'; preview = null; savePreview(null);previewBox.hidden = true; await current(); }
          catch (error) { status.textContent = error.message; } finally { setBusy(false); }
        };
        line.appendChild(restore); history.appendChild(line);
      }
    } catch (_) { document.getElementById('vendingCurrent').textContent = 'Не удалось проверить текущий файл. Повторите проверку перед заменой.'; }
  }
  input.addEventListener('change', () => { preview = null;savePreview(null);previewBox.hidden = true;status.textContent=''; });
  form.addEventListener('submit', event => {
    event.preventDefault(); if (busy || !input.files?.length) return;
    if (input.files[0].size > 120 * 1024 * 1024) { status.textContent = 'Файл превышает 120 МБ.'; return; }
    preview = null;savePreview(null);previewBox.hidden = true;setBusy(true); status.textContent = 'Загружаем файл для проверки…';
    const body = new FormData(); body.append('file', input.files[0]);
    const xhr = new XMLHttpRequest(); xhr.open('POST', '/api/public/vending/preview'); xhr.timeout = 600000;
    let finishTask = window.SiteUpdate ? window.SiteUpdate.beginTask() : () => {};
    const finish = text => { status.textContent = text; setBusy(false); finishTask(); };
    xhr.upload.onprogress = e => { status.textContent = e.lengthComputable ? 'Загружено ' + Math.round(e.loaded / e.total * 100) + '%' : 'Загружаем файл…'; };
    xhr.upload.onload = () => { status.textContent = 'Проверяем файл. Текущие данные пока не меняются…'; };
    xhr.onload = () => {
      let data; try { data = JSON.parse(xhr.responseText); } catch (_) {}
      if (xhr.status >= 200 && xhr.status < 300 && data?.success) {
        preview = data.preview;savePreview(preview);showPreview();
        previewBox.hidden = false; finish('Файл проверен. Просмотрите результат и подтвердите замену.');
      } else finish(data?.error || 'Не удалось проверить файл. Текущий файл не заменён.');
    };
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => finish('Проверка не завершилась. Текущий файл не заменён; повторите загрузку.');
    xhr.send(body);
  });
  commit.onclick = async () => {
    if (busy || !preview) return; setBusy(true); const finishTask = window.SiteUpdate ? window.SiteUpdate.beginTask() : () => {};
    try {
      status.textContent='Подтверждаем замену и проверяем активный файл…';
      const result=await json('/api/public/vending/commit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:preview.token})});
      const checked=await verify();
      if(!checked?.applied)status.textContent='Сервер ответил на замену, но загруженный файл сейчас не активен. '+status.textContent;
      if(checked?.applied&&result.cachePending)status.textContent+=' Подготовка данных карт повторится при открытии карты.';
    } catch(error){
      const original=error.message;status.textContent=original+' Проверяем содержимое активного файла…';
      try{const checked=await verify();if(!checked?.applied&&!checked?.previouslyApplied)status.textContent=original+' '+status.textContent;}
      catch(_){status.textContent=original+' Результат замены пока неизвестен. Нажмите «Проверить фактическую замену»; повторно подтверждать замену пока не требуется.';}
    }
    finally { await current(); setBusy(false); finishTask(); }
  };
  verifyButton.onclick=async()=>{if(busy||!preview)return;setBusy(true);try{status.textContent='Сравниваем содержимое загруженного и активного файлов…';await verify();}catch(error){status.textContent=error.message+' Результат замены пока неизвестен.';}finally{await current();setBusy(false);}};
  try{const saved=JSON.parse(localStorage.getItem(storageKey)||'null');if(saved&&/^[a-f0-9]{48}$/.test(saved.token)&&saved.expiresAt>Date.now()&&Number.isFinite(saved.summary?.rows)){preview=saved;showPreview();}else savePreview(null);}catch(_){}
  if(preview){setBusy(true);current().then(verify).catch(()=>{status.textContent='Состояние предыдущей замены пока не подтверждено. Нажмите «Проверить фактическую замену».';}).finally(()=>setBusy(false));}else current();
})();
