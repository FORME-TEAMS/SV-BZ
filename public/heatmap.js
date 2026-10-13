function heatmapCityScopeBadgeHtml(scopeLabel, cityFilter = '') {
  const escape = (value) => String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
  return `<span class="finance-city-scope-badge">Применённые франшизы: ${escape(scopeLabel || 'Все франшизы')}${cityFilter ? ` · фильтр: ${escape(window.Franchisees.label(cityFilter))}` : ''}</span>`;
}

function renderHeatmapCityScopeStatus(data = {}) {
  const el = document.getElementById('heatmapCityScopeStatus');
  const exportEl = document.getElementById('heatmapExportCityScopeStatus');
  if (!el && !exportEl) return;
  const scopeLabel = data.cityScopeLabel || (Array.isArray(data.cityScope) && data.cityScope.length ? data.cityScope.join(', ') : (data.city || 'Все франшизы'));
  const filter = data.cityFilter || data.city || '';
  const badge = heatmapCityScopeBadgeHtml(scopeLabel, filter ? `preview: ${filter}` : 'preview: все доступные франшизы');
  const exportBadge = heatmapCityScopeBadgeHtml(scopeLabel, filter ? `export: ${filter}` : 'export: все доступные франшизы');
  if (el) el.innerHTML = badge;
  if (exportEl) exportEl.innerHTML = exportBadge;
}

function markerColor(count){ return count>10?'#ef4444':count>5?'#f59e0b':'#22c55e'; }

function markerPresetByRefillCount(count) {
  const value = Number(count || 0);
  if (value <= 0) return 'islands#redStretchyIcon';
  if (value <= 3) return 'islands#yellowStretchyIcon';
  return 'islands#greenStretchyIcon';
}
function markerOptionsByState(point) {
  if (point?.isEmpty) return { preset: 'islands#circleDotIcon', iconColor: '#ff0033', iconGlyph: '⚠', iconGlyphColor: '#ffffff' };
  if (point?.isFull) return { preset: 'islands#circleDotIcon', iconColor: '#ff69b4' };
  if (point?.needsUnload) return { preset: 'islands#circleDotIcon', iconColor: '#6f4e37' };
  if (point?.needsAttention) return { preset: 'islands#circleDotIcon', iconColor: '#0b3d91' };
  return { preset: markerPresetByRefillCount(point?.count || 0) };
}

function safeParseJson(raw, fallback = null) {
  try { return JSON.parse(raw); } catch (_) { return fallback; }
}

function formatDateTime(date = new Date()) {
  return date.toLocaleString('ru-RU');
}

function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

async function apiJson(url, options = {}) {
  if (window.AppRuntime?.apiJson) return window.AppRuntime.apiJson(url, options);
  return window.apiClient.json(url, options);
}

async function withApiAction(action, opts = {}) {
  if (window.AppRuntime?.withApiAction) return window.AppRuntime.withApiAction(action, opts);
  return action();
}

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
function notify(message, type = 'info') {
  if (window.AppUI && typeof window.AppUI.notifyByType === 'function') return window.AppUI.notifyByType(message, type);
  if (type === 'error') console.error(message);
  else if (type === 'warning') console.warn(message);
  else console.log(message);
}
function withButtonLoading(button, loadingText, action) {
  if (!button) return action();
  const prevText = button.textContent;
  const prevDisabled = button.disabled;
  let tick = 0;
  button.disabled = true;
  const timer = setInterval(() => {
    tick = (tick + 1) % 4;
    button.textContent = `${loadingText}${'.'.repeat(tick)}`;
  }, 280);
  return Promise.resolve()
    .then(action)
    .finally(() => {
      clearInterval(timer);
      button.textContent = prevText;
      button.disabled = prevDisabled;
    });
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


function buildPointDetailsHtml(point) {
  return (point.details || []).map((d) => `<li>${d.date}: ${d.fio} — ${d.count}</li>`).join('') || '<li>Нет деталей</li>';
}

function buildBalloonContent(point) {
  const stateBits = [];
  if (point?.isEmpty) stateBits.push('⚠️ Полностью пустой');
  if (point?.isFull) stateBits.push('🩷 Полный (100%)');
  if (point?.needsAttention) stateBits.push('Есть задача на пополнение');
  if (point?.needsUnload) stateBits.push('Есть задача на разгрузку');
  const cellsText = Number.isFinite(point?.totalCells) && Number.isFinite(point?.freeCells)
    ? `<br/>Ячейки: ${point.freeCells} пустых из ${point.totalCells}`
    : '';
  return `<strong>Аппарат ${point.displayNumber}</strong><br/>Перезарядок: ${point.count}${cellsText}${stateBits.length ? `<br/>${stateBits.join(' · ')}` : ''}<br/><ul>${buildPointDetailsHtml(point)}</ul>`;
}


function formatHeatmapStatus(data, hiddenByMinCount = 0, minCountValue = '0') {
  const polygonText = data.selectedPolygon ? ` Полигон: ${data.selectedPolygon}.` : ' Полигон: все точки.';
  const coverageText = ` Точек в полигоне: ${data.matchedPoints}/${data.totalAvailablePoints || data.matchedPoints}.`;
  const minCountText = Number(minCountValue || 0) > 0 ? ` Фильтр: от ${minCountValue} (скрыто ${hiddenByMinCount}).` : '';
  const visibleOperations = Number(data.visibleOperations ?? (data.points || []).reduce((sum, point) => sum + Number(point.count || 0), 0));
  const availableOperations = Number(data.totalAvailableOperations ?? visibleOperations);
  const actionsText = data.selectedPolygon
    ? ` Действий в точках полигона: ${visibleOperations}/${availableOperations}.`
    : ` Действий в точках: ${visibleOperations}/${availableOperations}.`;
  const operationsText = ` Операций в файле: ${data.totalOperations}.`;
  const sourceText = data.vendingsFile ? ` Файл аппаратов: ${data.vendingsFile}.` : '';
  const cityStats = data.cityStats || {};
  const cityLabel = data.cityScopeLabel || (Array.isArray(data.cityScope) && data.cityScope.length ? data.cityScope.join(', ') : (data.city || 'Все франшизы'));
  const cityText = ` Применённые франшизы: ${cityLabel}; без франшизы: ${Number(cityStats.unknownCity || 0)}.`;
  return `Файл: ${data.operationsFile}.${sourceText}${polygonText}${coverageText}${actionsText}${minCountText}${operationsText}${cityText} Пик по точке: ${data.maxCount || 0}. Обновлено: ${formatDateTime()}.`;
}

function buildLegendDetails(counts, rawCount = counts.length, hiddenByMinCount = 0) {
  const min = counts[0] || 0;
  const median = counts.length ? counts[Math.floor(counts.length / 2)] : 0;
  const max = counts[counts.length - 1] || 0;
  const hiddenText = hiddenByMinCount > 0 ? `; скрыто фильтром: ${hiddenByMinCount}` : '';
  return `
    <span><b>Показано точек:</b> ${counts.length} из ${rawCount}${hiddenText}</span>
    <span><b>min ${min}</b> — минимум операций на одной отображаемой точке</span>
    <span><b>median ${median}</b> — медианное значение: у половины точек операций не больше этого числа</span>
    <span><b>max ${max}</b> — пик операций на одной точке</span>
    <span><span class="heatmap-dot heatmap-dot-low">●</span> низкая активность: 1–5 операций</span>
    <span><span class="heatmap-dot heatmap-dot-mid">●</span> средняя активность: 6–10 операций</span>
    <span><span class="heatmap-dot heatmap-dot-high">●</span> высокая активность: 11+ операций</span>
  `;
}

function buildGeoJsonDescription(point) {
  const byFio = new Map();
  (point.details || []).forEach((item) => {
    const fio = String(item.fio || 'Не указано').trim() || 'Не указано';
    byFio.set(fio, (byFio.get(fio) || 0) + Number(item.count || 0));
  });
  if (!byFio.size) return 'Нет данных';
  return Array.from(byFio.entries()).map(([fio, count]) => `${fio} - ${count}`).join('\n');
}


function isValidGeoJsonFeatureCollection(data) {
  if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) return false;
  return data.features.every((feature) => feature && feature.type === 'Feature' && feature.geometry && feature.geometry.type === 'Point' && Array.isArray(feature.geometry.coordinates) && feature.geometry.coordinates.length === 2 && feature.geometry.coordinates.every((n) => Number.isFinite(Number(n))));
}

function buildPolygonObjects(geometry) {
  if (!geometry || !geometry.coordinates) return [];
  const toLatLon = (ring) => ring.map((coord) => [Number(coord[1]), Number(coord[0])]);
  if (geometry.type === 'Polygon') return [new ymaps.Polygon((geometry.coordinates || []).map(toLatLon), {}, { fillColor: 'rgba(30,152,255,0.12)', strokeColor: '#1e98ff', strokeWidth: 2 })];
  if (geometry.type === 'MultiPolygon') return (geometry.coordinates || []).map((poly) => new ymaps.Polygon((poly || []).map(toLatLon), {}, { fillColor: 'rgba(30,152,255,0.12)', strokeColor: '#1e98ff', strokeWidth: 2 }));
  return [];
}

async function initHeatmap(){
  const citySel=document.getElementById('heatmapCitySelect');
  const fileSel=document.getElementById('fileSelect');
  const modeSel=document.getElementById('modeSelect');
  const polygonSel=document.getElementById('polygonSelect');
  const minCountSel=document.getElementById('minCountSelect');
  const taskFilterSel=document.getElementById('taskFilterSelect');
  const meta=document.getElementById('meta');
  const saveBtn=document.getElementById('saveMapBtn');
  const geoJsonBtn=document.getElementById('downloadGeoJsonBtn');
  const resetBtn=document.getElementById('resetMapBtn');
  const retryBtn=document.getElementById('retryHeatmapBtn');
  const operationsUploadInput=document.getElementById('operationsUploadInput');
  const vendingsUploadInput=document.getElementById('vendingsUploadInput');
  const uploadHeatmapFilesBtn=document.getElementById('uploadHeatmapFilesBtn');
  const legend=document.getElementById('legendText');
  let map;
  let lastSuccessData = null;
  let renderToken = 0;

  function cityQueryParams(params = new URLSearchParams()) {
    if (citySel?.value) params.set('city', citySel.value);
    return params;
  }

  async function loadCities() {
    if (!citySel) return;
    try {
      const data = await apiJson('/api/polygon-stats/polygons');
      const cities = Array.isArray(data.cities) && data.cities.length ? data.cities : [data.city || '76663cd1-710b-490f-aabc-997660fee3f7'];
      const saved = window.AppStorage?.get('heatmap:city', null) ?? localStorage.getItem('heatmap:city') ?? data.city ?? '';
      citySel.replaceChildren();
      cities.forEach((name) => { const option = document.createElement('option'); option.value = name; option.textContent = window.Franchisees.label(name); citySel.appendChild(option); });
      if (saved && cities.includes(saved)) citySel.value = saved;
    } catch (_) {
      citySel.innerHTML = '<option value="76663cd1-710b-490f-aabc-997660fee3f7">Бери Заряд МСК!</option>';
    }
  }

  function saveMapView() {
    if (!map) return;
    const view = { center: map.getCenter(), zoom: map.getZoom() };
    if (window.AppStorage) window.AppStorage.set('heatmap:view', view); else localStorage.setItem('heatmap:view', JSON.stringify(view));
  }

  function restoreMapView() {
    return window.AppStorage?.get('heatmap:view', null) || safeParseJson(localStorage.getItem('heatmap:view') || 'null', null);
  }

  async function loadFiles() {
    setHidden(retryBtn, true);
    setControlsDisabled(true, [fileSel, modeSel, polygonSel, minCountSel, taskFilterSel, saveBtn, geoJsonBtn]);
    setStatus(meta, 'Загрузка списка файлов...', 'loading');
    try {
      const filesParams = cityQueryParams();
      const filesResp=await apiJson(`/api/heatmap/files${filesParams.toString() ? `?${filesParams.toString()}` : ''}`);
      renderHeatmapCityScopeStatus(filesResp);
      const filesMeta=filesResp.meta||[];
      fillFileOptions(fileSel, filesMeta);
      const savedFile = (window.AppStorage?.get('heatmap:file', null) ?? localStorage.getItem('heatmap:file'));
      if (savedFile && filesMeta.some((file) => file.name === savedFile)) fileSel.value = savedFile;
      const savedMode = (window.AppStorage?.get('heatmap:mode', null) ?? localStorage.getItem('heatmap:mode'));
      if (savedMode) modeSel.value = savedMode;
      const polygonParams = cityQueryParams();
      const polygonsResp = await apiJson(`/api/heatmap/polygons${polygonParams.toString() ? `?${polygonParams.toString()}` : ''}`);
      const polygons = polygonsResp.polygons || [];
      if (polygonSel) {
        polygonSel.replaceChildren();
        const allOption = document.createElement('option');
        allOption.value = '';
        allOption.textContent = 'Все полигоны';
        polygonSel.appendChild(allOption);
        polygons.forEach((name) => { const option = document.createElement('option'); option.value = name; option.textContent = window.Franchisees.label(name); polygonSel.appendChild(option); });
        const savedPolygon = (window.AppStorage?.get('heatmap:polygon', null) ?? localStorage.getItem('heatmap:polygon'));
        if (savedPolygon && polygons.includes(savedPolygon)) polygonSel.value = savedPolygon;
      const savedMinCount = (window.AppStorage?.get('heatmap:minCount', null) ?? localStorage.getItem('heatmap:minCount'));
      if (savedMinCount && minCountSel) minCountSel.value = savedMinCount;
      const savedTaskFilter = (window.AppStorage?.get('heatmap:taskFilter', null) ?? localStorage.getItem('heatmap:taskFilter'));
      if (savedTaskFilter && taskFilterSel) taskFilterSel.value = savedTaskFilter;
      }
      setControlsDisabled(!filesMeta.length, [fileSel, modeSel, polygonSel, minCountSel, taskFilterSel, saveBtn, geoJsonBtn]);
      if (!filesMeta.length) {
        setStatus(meta, 'Файлы операций не найдены', 'error');
        return;
      }
      await render();
    } catch (error) {
      setControlsDisabled(false, [fileSel, modeSel, polygonSel, minCountSel, taskFilterSel]);
      if (saveBtn) saveBtn.disabled = true;
      if (geoJsonBtn) geoJsonBtn.disabled = true;
      setHidden(retryBtn, false);
      setStatus(meta, `${error.message || 'Ошибка загрузки списка файлов'}. Нажмите «Повторить загрузку».`, 'error');
    }
  }

  async function render(){
    setHidden(retryBtn, true);
    setControlsDisabled(true, [fileSel, modeSel, polygonSel, minCountSel, taskFilterSel, saveBtn, geoJsonBtn]);
    setStatus(meta, 'Загрузка данных...', 'loading');
    try {
      const params = cityQueryParams(new URLSearchParams());
      if (fileSel.value) params.set('file', fileSel.value);
      if (polygonSel?.value) params.set('polygon', polygonSel.value);
      const q = params.toString() ? `?${params.toString()}` : '';
      const token = ++renderToken;
      const data=await apiJson(`/api/heatmap/operations${q}`);
      if (token !== renderToken) return;
      renderHeatmapCityScopeStatus(data);
      if (window.AppStorage) window.AppStorage.set('heatmap:city', citySel?.value || ''); else localStorage.setItem('heatmap:city', citySel?.value || '');
      if (window.AppStorage) window.AppStorage.set('heatmap:file', fileSel.value || ''); else localStorage.setItem('heatmap:file', fileSel.value || '');
      if (window.AppStorage) window.AppStorage.set('heatmap:mode', modeSel.value || 'points'); else localStorage.setItem('heatmap:mode', modeSel.value || 'points');
      if (window.AppStorage) window.AppStorage.set('heatmap:polygon', polygonSel?.value || ''); else localStorage.setItem('heatmap:polygon', polygonSel?.value || '');
      if (window.AppStorage) window.AppStorage.set('heatmap:minCount', minCountSel?.value || '0'); else localStorage.setItem('heatmap:minCount', minCountSel?.value || '0');
      if (window.AppStorage) window.AppStorage.set('heatmap:taskFilter', taskFilterSel?.value || 'all'); else localStorage.setItem('heatmap:taskFilter', taskFilterSel?.value || 'all');
      const minCount = Number(minCountSel?.value || 0);
      const rawPoints = data.points || [];
      const taskFilter = taskFilterSel?.value || 'all';
      const taskFilteredPoints = rawPoints.filter((point) => {
        const fillPercent = Number(point?.fillPercent);
        if (taskFilter === 'refill') return Boolean(point.needsAttention);
        if (taskFilter === 'unload') return Boolean(point.needsUnload);
        if (taskFilter === 'empty') return Number.isFinite(fillPercent) ? fillPercent === 0 : Boolean(point.isEmpty);
        if (taskFilter === 'full') return Number.isFinite(fillPercent) ? fillPercent === 100 : Boolean(point.isFull);
        if (taskFilter === 'visited') return Number(point.count || 0) > 0;
        if (taskFilter === 'not_visited') return Number(point.count || 0) <= 0;
        return true;
      });
      const pointsMode = (modeSel?.value || 'points') === 'points';
      let visiblePoints = pointsMode ? taskFilteredPoints : taskFilteredPoints.filter((point) => point.count >= minCount);
      if (!pointsMode && taskFilteredPoints.length && !visiblePoints.length && minCount > 0) {
        if (minCountSel) minCountSel.value = '0';
        if (window.AppStorage) window.AppStorage.set('heatmap:minCount', '0'); else localStorage.setItem('heatmap:minCount', '0');
        visiblePoints = taskFilteredPoints;
        notify('⚠️ Фильтр скрыл все точки, фильтр сброшен', 'warning');
      }
      const hiddenByMinCount = pointsMode ? 0 : (taskFilteredPoints.length - visiblePoints.length);
      data.points = visiblePoints;
      if (window.AppStorage) window.AppStorage.set('heatmap:lastData', data); else localStorage.setItem('heatmap:lastData', JSON.stringify(data));
      lastSuccessData = data;
      const emptyPolygon = Boolean(data.selectedPolygon && data.matchedPoints === 0);
      const statusText = emptyPolygon
        ? `${formatHeatmapStatus(data, hiddenByMinCount, minCountSel?.value || '0')} По выбранному полигону аппараты не найдены.`
        : formatHeatmapStatus(data, hiddenByMinCount, minCountSel?.value || '0');
      setStatus(meta, statusText, emptyPolygon ? 'error' : 'success');
      const counts=data.points.map(p=>p.count).sort((a,b)=>a-b);
      if(legend) legend.innerHTML=buildLegendDetails(counts, rawPoints.length, hiddenByMinCount);
      ymaps.ready(()=>{
        if(!map) {
          const savedView = restoreMapView();
          const center = savedView?.center || (data.points.length ? [data.points[0].lat,data.points[0].lon] : [55.75,37.61]);
          const zoom = Number(savedView?.zoom || 10);
          map=new ymaps.Map('heatmapMap',{center,zoom});
          map.events.add('boundschange', saveMapView);
        }
        map.geoObjects.removeAll();
        const polygonGeometry = data.selectedPolygonGeometry || null;
        buildPolygonObjects(polygonGeometry).forEach((polygonObject) => map.geoObjects.add(polygonObject));
        if(modeSel.value==='heat'){
          data.points.forEach(p=>map.geoObjects.add(new ymaps.Circle([[p.lat,p.lon],150+Math.min(500,p.count*35)],{}, {fillColor:'rgba(239,68,68,0.2)',strokeWidth:0})));
        }else{
          const clusterer = new ymaps.Clusterer({ preset: 'islands#invertedBlueClusterIcons', groupByCoordinates: false, clusterDisableClickZoom: false });
          const marks = data.points.map((p)=>{
            const baseOptions = markerOptionsByState(p);
            const options = p?.isEmpty
              ? { ...baseOptions, iconImageSize: [34, 34] }
              : baseOptions;
            return new ymaps.Placemark([p.lat,p.lon],{hintContent:`Аппарат ${p.displayNumber}`,iconContent:String(p.count || 0),balloonContent:buildBalloonContent(p)},options);
          });
          clusterer.add(marks);
          map.geoObjects.add(clusterer);
        }
      });
    } catch (error) {
      setHidden(retryBtn, false);
      setStatus(meta, `${error.message || 'Ошибка загрузки карты'}. Попробуйте сменить файл или полигон.`, 'error');
      if (lastSuccessData) notify('ℹ️ Показаны последние успешно загруженные данные', 'info');
    } finally {
      setControlsDisabled(false, [fileSel, modeSel, polygonSel, minCountSel, taskFilterSel]);
      if (saveBtn) saveBtn.disabled = !fileSel.value || !(lastSuccessData?.points || []).length;
      if (geoJsonBtn) geoJsonBtn.disabled = !fileSel.value || !(lastSuccessData?.points || []).length;
    }
  }

  async function saveMapSnapshot(){
    if (!fileSel.value) return;
    const restoreLoading = window.AppUI?.setLoading ? window.AppUI.setLoading(saveBtn, 'Готовим скрин...') : () => {};
    try {
      const data=await withApiAction(() => apiJson(`/api/heatmap/operations?${cityQueryParams(new URLSearchParams({ file: fileSel.value })).toString()}`), { button: saveBtn, loadingText: 'Готовим скрин...' });
      const canvas=document.createElement('canvas'); canvas.width=1200; canvas.height=800; const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff'; ctx.fillRect(0,0,1200,800);
      const lats=data.points.map(p=>p.lat), lons=data.points.map(p=>p.lon);
      const minLat=Math.min(...lats), maxLat=Math.max(...lats), minLon=Math.min(...lons), maxLon=Math.max(...lons);
      data.points.forEach((p)=>{ const x=((p.lon-minLon)/(maxLon-minLon||1))*1100+50; const y=((maxLat-p.lat)/(maxLat-minLat||1))*700+50; ctx.fillStyle=markerColor(p.count); ctx.beginPath(); ctx.arc(x,y,4,0,Math.PI*2); ctx.fill(); });
      const a=document.createElement('a'); a.href=canvas.toDataURL('image/png'); a.download=`heatmap-points-${nowStamp()}.png`; a.click();
      notify('✅ Скриншот карты сохранен', 'success');
    } catch (error) {
      setStatus(meta, error.message || 'Ошибка сохранения скрина', 'error');
    } finally {
      restoreLoading();
    }
  }



  async function downloadGeoJson(){
    renderHeatmapCityScopeStatus(lastSuccessData || { cityScopeLabel: 'Все франшизы', city: citySel?.value || '' });
    if (!fileSel.value) return;
    await withApiAction(async () => {
    const mapData = (window.AppStorage?.get('heatmap:lastData', null) || safeParseJson(localStorage.getItem('heatmap:lastData') || 'null', null) || lastSuccessData);
    if (!mapData || !Array.isArray(mapData.points)) {
      setStatus(meta, 'Нет данных для экспорта GeoJSON', 'error');
      return;
    }
    if (!mapData.points.length) {
      setStatus(meta, 'Нет точек для экспорта в GeoJSON', 'error');
      return;
    }
    const geojson = {
      type: 'FeatureCollection',
      metadata: {
        name: mapData.selectedPolygon ? `Heatmap ${mapData.selectedPolygon}` : 'Heatmap export',
        creator: 'Yandex Map Constructor',
        generatedAt: formatDateTime(),
        operationsFile: mapData.operationsFile || '',
        cityScope: mapData.cityScopeLabel || (Array.isArray(mapData.cityScope) ? mapData.cityScope.join(', ') : ''),
        cityFilter: mapData.cityFilter || mapData.city || ''
      },
      features: mapData.points.map((point, index) => ({
        type: 'Feature',
        id: index,
        geometry: { coordinates: [point.lon, point.lat], type: 'Point' },
        properties: {
          description: buildGeoJsonDescription(point),
          iconCaption: String(point.displayNumber),
          'marker-color': '#1e98ff'
        }
      }))
    };
    if (!isValidGeoJsonFeatureCollection(geojson)) {
      setStatus(meta, 'Ошибка валидации GeoJSON: неверная структура экспорта', 'error');
      return;
    }
    const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const polygonSuffix = mapData.selectedPolygon ? `-${mapData.selectedPolygon.replace(/[^a-zA-Z0-9_-]+/g, '_')}` : '';
    a.download = `heatmap-${mapData.operationsFile.replace(/\.csv$/i, '')}${polygonSuffix}-${nowStamp()}.geojson`; 
    a.click();
    URL.revokeObjectURL(url);
    notify('✅ GeoJSON экспортирован', 'success');
  }, { button: geoJsonBtn, loadingText: 'Экспортируем...' });
  }

  fileSel.addEventListener('change', render);
  modeSel.addEventListener('change', render);
  minCountSel?.addEventListener('change', render);
  taskFilterSel?.addEventListener('change', render);
  citySel?.addEventListener('change', async () => { await loadFiles(); });
  polygonSel?.addEventListener('change', render);
  if (saveBtn) saveBtn.addEventListener('click', saveMapSnapshot);
  if (geoJsonBtn) geoJsonBtn.addEventListener('click', downloadGeoJson);
  if (uploadHeatmapFilesBtn) uploadHeatmapFilesBtn.addEventListener('click', async () => {
    const operationsFile = operationsUploadInput?.files?.[0];
    const vendingsFile = vendingsUploadInput?.files?.[0];
    if (!operationsFile && !vendingsFile) {
      notify('⚠️ Выберите хотя бы один файл: operations или vendings', 'warning');
      return;
    }
    try {
      await withButtonLoading(uploadHeatmapFilesBtn, 'Загружаем', async () => {
        await withApiAction(async () => {
          const form = new FormData();
          if (operationsFile) form.append('operations', operationsFile);
          if (vendingsFile) form.append('vendings', vendingsFile);
          if (citySel?.value) form.append('city', citySel.value);
          await apiJson('/api/heatmap/upload', { method: 'POST', body: form });
          notify('✅ Файлы обновлены', 'success');
          if (operationsUploadInput) operationsUploadInput.value = '';
          if (vendingsUploadInput) vendingsUploadInput.value = '';
          await loadFiles();
        }, { button: uploadHeatmapFilesBtn, loadingText: 'Загружаем...' });
      });
    } catch (error) {
      setStatus(meta, error?.message || 'Ошибка загрузки файлов', 'error');
      notify(`❌ ${error?.message || 'Ошибка загрузки файлов'}`, 'error');
    }
  });
  if (resetBtn) resetBtn.addEventListener('click', async () => {
    if (window.AppStorage) window.AppStorage.remove('heatmap:polygon'); else localStorage.removeItem('heatmap:polygon');
    if (polygonSel) polygonSel.value = '';
    if (modeSel) modeSel.value = 'points';
    if (minCountSel) minCountSel.value = '0';
    await render();
    notify('✅ Фильтры тепловой карты сброшены', 'success');
  });
  if (retryBtn) retryBtn.addEventListener('click', () => withApiAction(() => loadFiles(), { button: retryBtn, loadingText: 'Повторяем...' }));
  renderHeatmapCityScopeStatus({ cityScopeLabel: 'Все франшизы' });
  await loadCities();
  await loadFiles();
}

initHeatmap().catch((error)=>{
  setStatus(document.getElementById('meta'), error.message || 'Ошибка инициализации карты', 'error');
});

