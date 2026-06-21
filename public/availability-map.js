let availabilityMap = null;
let lastAvailabilityData = null;

function availabilityApiJson(url, options = {}) {
  if (window.AppRuntime?.apiJson) return window.AppRuntime.apiJson(url, options);
  return window.apiClient.json(url, options);
}

function setAvailabilityStatus(text, type = '') {
  const el = document.getElementById('availabilityStatus');
  if (!el) return;
  el.textContent = text || '';
  el.classList.remove('is-error', 'is-loading', 'is-success');
  if (type) el.classList.add(`is-${type}`);
}

function escapeAvailabilityHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
}

function availabilityCityScopeBadgeHtml(scopeLabel, cityFilter = '') {
  return `<span class="finance-city-scope-badge">Применённый cityScope: ${escapeAvailabilityHtml(scopeLabel || 'Все города')}${cityFilter ? ` · фильтр: ${escapeAvailabilityHtml(cityFilter)}` : ''}</span>`;
}

function renderAvailabilityCityScopeStatus(data = {}) {
  const el = document.getElementById('availabilityCityScopeStatus');
  const exportEl = document.getElementById('availabilityExportCityScopeStatus');
  if (!el && !exportEl) return;
  const scopeLabel = data.cityScopeLabel || (data.allCities ? 'Все доступные города' : (Array.isArray(data.cityScope) && data.cityScope.length ? data.cityScope.join(', ') : 'Все города'));
  const filter = data.cityFilter || data.selectedCity || '';
  const badge = availabilityCityScopeBadgeHtml(scopeLabel, filter ? `preview: ${filter}` : 'preview: все доступные города');
  const exportBadge = availabilityCityScopeBadgeHtml(scopeLabel, filter ? `export: ${filter}` : 'export: все доступные города');
  if (el) el.innerHTML = badge;
  if (exportEl) exportEl.innerHTML = exportBadge;
}

function statusRadius(point) {
  if (point.status === 'blue') return 520;
  if (point.status === 'red') return 460;
  if (point.status === 'yellow') return 380;
  return 320;
}

function statusOpacity(point) {
  if (point.status === 'blue') return 0.36;
  if (point.status === 'red') return 0.34;
  if (point.status === 'yellow') return 0.30;
  return 0.26;
}

function rgba(hex, opacity) {
  const value = String(hex || '#64748b').replace('#', '');
  const r = parseInt(value.slice(0, 2), 16) || 100;
  const g = parseInt(value.slice(2, 4), 16) || 116;
  const b = parseInt(value.slice(4, 6), 16) || 139;
  return `rgba(${r},${g},${b},${opacity})`;
}

function pointBalloon(point) {
  const title = point.title ? `<strong>${escapeAvailabilityHtml(point.title)}</strong><br>` : '';
  const fields = (point.displayFields || []).map((field) => `${escapeAvailabilityHtml(field.name)}: ${escapeAvailabilityHtml(field.value)}`).join('<br>');
  const fieldsHtml = fields ? `${fields}<br>` : '';
  const city = point.city ? `Город: ${escapeAvailabilityHtml(point.city)}<br>` : '';
  return `${title}<strong>${escapeAvailabilityHtml(point.label)}</strong><br>${fieldsHtml}${city}` +
    `Всего ячеек: ${point.totalCells}<br>` +
    `Пустых: ${point.emptyCells}<br>` +
    `Занятых: ${point.occupiedCells}<br>` +
    `Фактический SLA: ${point.actualSla}%<br>` +
    `Округлённый SLA: ${point.roundedSla}<br>` +
    `${escapeAvailabilityHtml(point.reason)}`;
}

function nowAvailabilityStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function isValidAvailabilityGeoJson(data) {
  return data && data.type === 'FeatureCollection' && Array.isArray(data.features) && data.features.every((feature) => feature?.type === 'Feature' && feature.geometry?.type === 'Point' && Array.isArray(feature.geometry.coordinates));
}

function formatStats(data) {
  const stats = data.stats || {};
  const cityScope = data.allCities ? 'Все доступные города' : (Array.isArray(data.cityScope) && data.cityScope.length ? data.cityScope.join(', ') : 'Все города');
  const cityStats = data.cityStats || {};
  return `Файл: ${data.fileName || 'загруженный файл'}. Строк в файле: ${cityStats.totalRows || 0}. Объектов на карте: ${data.parsedPoints}. ` +
    `Ячеек: ${stats.totalCells || 0}; пустых: ${stats.emptyCells || 0}; занятых: ${stats.occupiedCells || 0}. ` +
    `SLA: ${stats.actualSla || 0}% / ${stats.roundedSla || 0}. ` +
    `Зелёных: ${stats.green || 0}, жёлтых: ${stats.yellow || 0}, синих: ${stats.blue || 0}, красных: ${stats.red || 0}. ` +
    `Города: ${cityScope}${Number(cityStats.filteredByCity || 0) ? `; пропущено по другим городам: ${cityStats.filteredByCity}` : ''}${Number(cityStats.unknownCity || 0) ? `; строк без города: ${cityStats.unknownCity}` : ''}.`;
}

function renderAvailabilityLegend(data) {
  const stats = data?.stats || {};
  const legend = document.getElementById('availabilityLegend');
  if (!legend) return;
  legend.innerHTML = `
    <span><span class="availability-dot availability-dot-green">●</span> полный: ${stats.green || 0}</span>
    <span><span class="availability-dot availability-dot-yellow">●</span> норма: ${stats.yellow || 0}</span>
    <span><span class="availability-dot availability-dot-blue">●</span> требуется пополнение: ${stats.blue || 0}</span>
    <span><span class="availability-dot availability-dot-red">●</span> нет правила / критично: ${stats.red || 0}</span>
    <span><b>Фактический SLA:</b> ${stats.actualSla || 0}%</span>
    <span><b>Округлённый SLA:</b> ${stats.roundedSla || 0}</span>`;
}

function buildPolygonObjects(geometry) {
  if (!geometry || !geometry.coordinates || typeof ymaps === 'undefined') return [];
  const toLatLon = (ring) => ring.map((coord) => [Number(coord[1]), Number(coord[0])]);
  if (geometry.type === 'Polygon') return [new ymaps.Polygon((geometry.coordinates || []).map(toLatLon), {}, { fillColor: 'rgba(30,152,255,0.10)', strokeColor: '#1e98ff', strokeWidth: 2 })];
  if (geometry.type === 'MultiPolygon') return (geometry.coordinates || []).map((poly) => new ymaps.Polygon((poly || []).map(toLatLon), {}, { fillColor: 'rgba(30,152,255,0.10)', strokeColor: '#1e98ff', strokeWidth: 2 }));
  return [];
}

function drawAvailabilityMap(data) {
  lastAvailabilityData = data;
  ymaps.ready(() => {
    if (!availabilityMap) {
      availabilityMap = new ymaps.Map('availabilityMap', { center: [55.751244, 37.618423], zoom: 10, controls: ['zoomControl', 'fullscreenControl'] });
    }
    availabilityMap.geoObjects.removeAll();
    buildPolygonObjects(data.selectedPolygonGeometry).forEach((polygon) => availabilityMap.geoObjects.add(polygon));
    const coords = [];
    (data.points || []).forEach((point) => {
      coords.push([point.lat, point.lon]);
      const circle = new ymaps.Circle(
        [[point.lat, point.lon], statusRadius(point)],
        { hintContent: point.label, balloonContent: pointBalloon(point) },
        { fillColor: rgba(point.color, statusOpacity(point)), strokeColor: rgba(point.color, 0.55), strokeWidth: 1, interactivityModel: 'default#transparent' }
      );
      availabilityMap.geoObjects.add(circle);
    });
    if (coords.length) {
      availabilityMap.setBounds(ymaps.util.bounds.fromPoints(coords), { checkZoomRange: true, zoomMargin: 36 });
    }
  });
  renderAvailabilityLegend(data);
  renderAvailabilityCityScopeStatus(data);
  const downloadBtn = document.getElementById('downloadAvailabilityGeoJsonBtn');
  if (downloadBtn) downloadBtn.disabled = !(data.points || []).length;
  setAvailabilityStatus(formatStats(data), 'success');
}

async function buildAvailabilityMap() {
  const input = document.getElementById('availabilityFile');
  const file = input?.files?.[0];
  if (!file) {
    setAvailabilityStatus('Сначала прикрепите файл.', 'error');
    return;
  }
  const form = new FormData();
  form.append('file', file);
  const polygon = document.getElementById('availabilityPolygonSelect')?.value || '';
  const city = document.getElementById('availabilityCitySelect')?.value || '';
  if (polygon) form.append('polygon', polygon);
  if (city) form.append('city', city);
  if (document.getElementById('availabilityDebug')?.checked) form.append('debug', 'true');
  const button = document.getElementById('buildAvailabilityBtn');
  if (button) button.disabled = true;
  setAvailabilityStatus('Разбираем файл и строим цветовую карту...', 'loading');
  try {
    const data = await availabilityApiJson('/api/availability-map/preview', { method: 'POST', body: form, timeout: 120000 });
    if (!data.parsedPoints) {
      renderAvailabilityLegend({ stats: {} });
      const debugText = data?.debug?.skippedReasonStats
        ? ` (debug: ${Object.entries(data.debug.skippedReasonStats).map(([k, v]) => `${k}=${v}`).join(', ')})`
        : '';
      renderAvailabilityCityScopeStatus(data);
      setAvailabilityStatus(`Нет SLA-данных по выбранному городу${debugText}`, 'warning');
      const downloadBtn = document.getElementById('downloadAvailabilityGeoJsonBtn');
      if (downloadBtn) downloadBtn.disabled = true;
      if (availabilityMap) availabilityMap.geoObjects.removeAll();
      return;
    }
    drawAvailabilityMap(data);
  } catch (error) {
    setAvailabilityStatus(error.message || 'Не удалось построить карту', 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

function resetAvailabilityMap() {
  document.getElementById('availabilityFile').value = '';
  const polygonSelect = document.getElementById('availabilityPolygonSelect');
  if (polygonSelect) polygonSelect.value = '';
  const citySelect = document.getElementById('availabilityCitySelect');
  if (citySelect) citySelect.value = '';
  if (availabilityMap) availabilityMap.geoObjects.removeAll();
  lastAvailabilityData = null;
  renderAvailabilityLegend({ stats: {} });
  renderAvailabilityCityScopeStatus({ cityScopeLabel: 'Все доступные города' });
  const downloadBtn = document.getElementById('downloadAvailabilityGeoJsonBtn');
  if (downloadBtn) downloadBtn.disabled = true;
  setAvailabilityStatus('Прикрепите файл с координатами, количеством всех ячеек и пустых ячеек.');
}


async function loadAvailabilityCities() {
  const select = document.getElementById('availabilityCitySelect');
  if (!select) return;
  try {
    const data = await availabilityApiJson('/api/polygon-stats/polygons');
    const current = select.value;
    const options = (Array.isArray(data.cities) && data.cities.length ? data.cities : [data.city || 'Москва']).filter(Boolean);
    select.innerHTML = '<option value="">Все доступные города</option>' + options.map((name) => `<option value="${escapeAvailabilityHtml(name)}">${escapeAvailabilityHtml(name)}</option>`).join('');
    if (current) select.value = current;
    else if (options.length === 1) select.value = options[0];
    renderAvailabilityCityScopeStatus({ cityScope: select.value ? [select.value] : options, cityScopeLabel: select.value || 'Все доступные города', cityFilter: select.value });
  } catch (_) {
    try {
      const data = await availabilityApiJson('/api/settings/cities');
      const options = (data.cities || []).filter((city) => city?.active !== false).map((city) => city.name).filter(Boolean);
      select.innerHTML = '<option value="">Все доступные города</option>' + options.map((name) => `<option value="${escapeAvailabilityHtml(name)}">${escapeAvailabilityHtml(name)}</option>`).join('');
      if (options.length === 1) select.value = options[0];
      renderAvailabilityCityScopeStatus({ cityScope: select.value ? [select.value] : options, cityScopeLabel: select.value || 'Все доступные города', cityFilter: select.value });
    } catch (_) {}
  }
}

async function loadAvailabilityPolygons() {
  const select = document.getElementById('availabilityPolygonSelect');
  if (!select) return;
  try {
    const city = document.getElementById('availabilityCitySelect')?.value || '';
    if (!city) {
      select.innerHTML = '<option value="">Все полигоны</option>';
      select.disabled = true;
      return;
    }
    select.disabled = false;
    const qs = city ? `?city=${encodeURIComponent(city)}` : '';
    const data = await availabilityApiJson(`/api/availability-map/polygons${qs}`);
    const current = select.value;
    select.innerHTML = '<option value="">Все полигоны</option>' + (data.polygons || []).map((name) => `<option value="${escapeAvailabilityHtml(name)}">${escapeAvailabilityHtml(name)}</option>`).join('');
    if (current) select.value = current;
  } catch (_) {}
}

function downloadAvailabilityGeoJson() {
  renderAvailabilityCityScopeStatus(lastAvailabilityData || { cityScopeLabel: 'Все доступные города' });
  if (!lastAvailabilityData || !Array.isArray(lastAvailabilityData.points) || !lastAvailabilityData.points.length) {
    setAvailabilityStatus('Нет точек для экспорта в GeoJSON', 'error');
    return;
  }
  const geojson = {
    type: 'FeatureCollection',
    metadata: {
      name: lastAvailabilityData.selectedPolygon ? `Availability ${lastAvailabilityData.selectedPolygon}` : 'Availability export',
      generatedAt: new Date().toISOString(),
      fileName: lastAvailabilityData.fileName || '',
      cityScope: lastAvailabilityData.cityScopeLabel || (Array.isArray(lastAvailabilityData.cityScope) ? lastAvailabilityData.cityScope.join(', ') : ''),
      cityFilter: lastAvailabilityData.cityFilter || lastAvailabilityData.selectedCity || '',
      parsedPoints: lastAvailabilityData.parsedPoints || 0
    },
    features: lastAvailabilityData.points.map((point, index) => ({
      type: 'Feature',
      id: index,
      geometry: { type: 'Point', coordinates: [point.lon, point.lat] },
      properties: {
        title: point.title || '',
        city: point.city || '',
        status: point.status || '',
        label: point.label || '',
        totalCells: point.totalCells,
        emptyCells: point.emptyCells,
        occupiedCells: point.occupiedCells,
        actualSla: point.actualSla,
        roundedSla: point.roundedSla
      }
    }))
  };
  if (!isValidAvailabilityGeoJson(geojson)) {
    setAvailabilityStatus('Ошибка валидации GeoJSON: неверная структура экспорта', 'error');
    return;
  }
  const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/geo+json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const citySuffix = (lastAvailabilityData.cityFilter || lastAvailabilityData.selectedCity || 'all').replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '_');
  a.href = url;
  a.download = `availability-${citySuffix}-${nowAvailabilityStamp()}.geojson`;
  a.click();
  URL.revokeObjectURL(url);
  setAvailabilityStatus('GeoJSON экспортирован', 'success');
}

function initAvailabilityMap() {
  renderAvailabilityCityScopeStatus({ cityScopeLabel: 'Все доступные города' });
  loadAvailabilityCities().then(loadAvailabilityPolygons).catch(() => loadAvailabilityPolygons());
  document.getElementById('buildAvailabilityBtn')?.addEventListener('click', buildAvailabilityMap);
  document.getElementById('availabilityFile')?.addEventListener('change', buildAvailabilityMap);
  document.getElementById('availabilityPolygonSelect')?.addEventListener('change', () => { if (lastAvailabilityData || document.getElementById('availabilityFile')?.files?.[0]) buildAvailabilityMap(); });
  document.getElementById('availabilityCitySelect')?.addEventListener('change', async () => { await loadAvailabilityPolygons(); if (lastAvailabilityData || document.getElementById('availabilityFile')?.files?.[0]) buildAvailabilityMap(); });
  document.getElementById('resetAvailabilityBtn')?.addEventListener('click', resetAvailabilityMap);
  document.getElementById('downloadAvailabilityGeoJsonBtn')?.addEventListener('click', downloadAvailabilityGeoJson);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAvailabilityMap); else initAvailabilityMap();
