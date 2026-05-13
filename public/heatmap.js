function markerColor(count){ return count>10?'#ef4444':count>5?'#f59e0b':'#22c55e'; }

function setHidden(element, hidden) {
  if (!element) return;
  element.classList.toggle('is-hidden', Boolean(hidden));
}

function setStatus(meta, text, type = '') {
  if (!meta) return;
  meta.textContent = text;
  meta.classList.remove('is-error', 'is-loading', 'is-success');
  if (type) meta.classList.add(`is-${type}`);
}

function fillFileOptions(select, filesMeta) {
  select.replaceChildren();
  if (!filesMeta.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Файлы не найдены';
    select.appendChild(option);
    return;
  }
  filesMeta.forEach((file) => {
    const option = document.createElement('option');
    option.value = file.name;
    option.textContent = file.displayDate || file.name;
    select.appendChild(option);
  });
}

function setControlsDisabled(disabled, controls) {
  controls.forEach((control) => { if (control) control.disabled = disabled; });
}

async function initHeatmap(){
  const fileSel=document.getElementById('fileSelect');
  const modeSel=document.getElementById('modeSelect');
  const meta=document.getElementById('meta');
  const saveBtn=document.getElementById('saveMapBtn');
  const resetBtn=document.getElementById('resetMapBtn');
  const retryBtn=document.getElementById('retryHeatmapBtn');
  const legend=document.getElementById('legendText');
  let map;

  async function loadFiles() {
    setHidden(retryBtn, true);
    setControlsDisabled(true, [fileSel, modeSel, saveBtn]);
    setStatus(meta, 'Загрузка списка файлов...', 'loading');
    try {
      const filesResp=await apiClient.get('/api/heatmap/files');
      const filesMeta=filesResp.meta||[];
      fillFileOptions(fileSel, filesMeta);
      const savedFile = localStorage.getItem('heatmap:file');
      if (savedFile && filesMeta.some((file) => file.name === savedFile)) fileSel.value = savedFile;
      const savedMode = localStorage.getItem('heatmap:mode');
      if (savedMode) modeSel.value = savedMode;
      setControlsDisabled(!filesMeta.length, [fileSel, modeSel, saveBtn]);
      if (!filesMeta.length) {
        setStatus(meta, 'Файлы операций не найдены', 'error');
        return;
      }
      await render();
    } catch (error) {
      setControlsDisabled(false, [fileSel, modeSel]);
      if (saveBtn) saveBtn.disabled = true;
      setHidden(retryBtn, false);
      setStatus(meta, error.message || 'Ошибка загрузки списка файлов', 'error');
    }
  }

  async function render(){
    setHidden(retryBtn, true);
    setControlsDisabled(true, [fileSel, modeSel, saveBtn]);
    setStatus(meta, 'Загрузка данных...', 'loading');
    try {
      const q=fileSel.value?`?file=${encodeURIComponent(fileSel.value)}`:'';
      const data=await apiClient.get(`/api/heatmap/operations${q}`);
      localStorage.setItem('heatmap:file', fileSel.value || '');
      localStorage.setItem('heatmap:mode', modeSel.value || 'points');
      setStatus(meta, `Файл: ${data.operationsFile}. Точек: ${data.matchedPoints}. Операций: ${data.totalOperations}. Пик по точке: ${data.maxCount || 0}`, 'success');
      const counts=data.points.map(p=>p.count).sort((a,b)=>a-b);
      const mid=counts.length?counts[Math.floor(counts.length/2)]:0;
      if(legend) legend.textContent=`min ${counts[0]||0} · median ${mid} · max ${counts[counts.length-1]||0}`;
      ymaps.ready(()=>{
        if(!map) map=new ymaps.Map('heatmapMap',{center:data.points.length?[data.points[0].lat,data.points[0].lon]:[55.75,37.61],zoom:10});
        map.geoObjects.removeAll();
        if(modeSel.value==='heat'){
          data.points.forEach(p=>map.geoObjects.add(new ymaps.Circle([[p.lat,p.lon],150+Math.min(500,p.count*35)],{}, {fillColor:'rgba(239,68,68,0.2)',strokeWidth:0})));
        }else{
          const clusterer = new ymaps.Clusterer({ preset: 'islands#invertedBlueClusterIcons', groupByCoordinates: false, clusterDisableClickZoom: false });
          const marks = data.points.map((p)=>new ymaps.Placemark([p.lat,p.lon],{hintContent:`${p.displayNumber}: ${p.count}`},{iconLayout:'default#imageWithContent',iconImageHref:'data:image/svg+xml;utf8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="7" fill="${markerColor(p.count)}" stroke="white" stroke-width="2"/></svg>`),iconImageSize:[20,20],iconImageOffset:[-10,-10]}));
          clusterer.add(marks);
          map.geoObjects.add(clusterer);
        }
      });
    } catch (error) {
      setHidden(retryBtn, false);
      setStatus(meta, error.message || 'Ошибка загрузки карты', 'error');
    } finally {
      setControlsDisabled(false, [fileSel, modeSel]);
      if (saveBtn) saveBtn.disabled = !fileSel.value;
    }
  }

  async function saveMapSnapshot(){
    if (!fileSel.value) return;
    const restoreLoading = window.AppUI?.setLoading ? window.AppUI.setLoading(saveBtn, 'Готовим скрин...') : () => {};
    try {
      const data=await apiClient.get(`/api/heatmap/operations?file=${encodeURIComponent(fileSel.value)}`);
      const canvas=document.createElement('canvas'); canvas.width=1200; canvas.height=800; const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff'; ctx.fillRect(0,0,1200,800);
      const lats=data.points.map(p=>p.lat), lons=data.points.map(p=>p.lon);
      const minLat=Math.min(...lats), maxLat=Math.max(...lats), minLon=Math.min(...lons), maxLon=Math.max(...lons);
      data.points.forEach((p)=>{ const x=((p.lon-minLon)/(maxLon-minLon||1))*1100+50; const y=((maxLat-p.lat)/(maxLat-minLat||1))*700+50; ctx.fillStyle=markerColor(p.count); ctx.beginPath(); ctx.arc(x,y,4,0,Math.PI*2); ctx.fill(); });
      const a=document.createElement('a'); a.href=canvas.toDataURL('image/png'); a.download='heatmap-points.png'; a.click();
    } catch (error) {
      setStatus(meta, error.message || 'Ошибка сохранения скрина', 'error');
    } finally {
      restoreLoading();
    }
  }

  fileSel.addEventListener('change', render);
  modeSel.addEventListener('change', render);
  if (saveBtn) saveBtn.addEventListener('click', saveMapSnapshot);
  if (resetBtn) resetBtn.addEventListener('click', () => location.reload());
  if (retryBtn) retryBtn.addEventListener('click', loadFiles);
  await loadFiles();
}

initHeatmap().catch((error)=>{
  setStatus(document.getElementById('meta'), error.message || 'Ошибка инициализации карты', 'error');
});
