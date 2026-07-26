(() => {
  const byId = (id) => document.getElementById(id);
  const apiJson = window.apiJson || (async (url) => { const res = await fetch(url, { cache: 'no-store' }); const json = await res.json(); if (!res.ok) throw new Error(json.error || 'Ошибка запроса'); return json; });
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  let map;

  function setStatus(text, type = '') {
    const el = byId('tasksMapStatus');
    if (!el) return;
    el.textContent = text;
    el.dataset.state = type;
  }
  function escapeHtml(value = '') { return String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[c])); }
  function isNeonTask(task) {
    return task?.severity === 'neon_red' || Number(task?.ageDays || 0) > 10;
  }
  function color(task) {
    if (isNeonTask(task)) return '#ff003c';
    if (task.color === 'green') return '#22c55e';
    if (task.color === 'yellow') return '#facc15';
    return '#ef4444';
  }
  function balloon(task) {
    return `<div class="polygon-stats-map-balloon"><b>${escapeHtml(task.displayNumber || task.stationId)}</b><span>${escapeHtml(task.placeName || task.address || 'Адрес не указан')}</span><dl><dt>Возраст</dt><dd>${fmt(task.ageDays)} дн.</dd><dt>Тип</dt><dd>${escapeHtml(task.taskType || '—')}</dd><dt>Статус</dt><dd>${escapeHtml(task.statusName || '—')}</dd><dt>Комментарий</dt><dd>${escapeHtml(task.comment || '—')}</dd></dl></div>`;
  }
  function fitTaskBounds(bounds) {
    if (!bounds.length) return;
    if (bounds.length === 1) {
      map.setCenter(bounds[0], 13, { checkZoomRange: true });
      return;
    }
    const result = map.setBounds(bounds, { checkZoomRange: true, zoomMargin: 40 });
    Promise.resolve(result).then(() => {
      if (map.getZoom && map.getZoom() < 10) map.setZoom(10, { checkZoomRange: true });
    });
  }

  function render(tasks = []) {
    const el = byId('tasksMap');
    if (!el || !window.ymaps) return;
    if (!map) {
      map = new ymaps.Map('tasksMap', { center: [55.75, 37.62], zoom: 10, controls: ['zoomControl', 'fullscreenControl'] });
    }
    const neonLayout = ymaps.templateLayoutFactory.createClass('<div class="tasks-map-neon-marker"></div>');
    map.geoObjects.removeAll();
    const bounds = [];
    tasks.forEach((task) => {
      const coords = [Number(task.lat), Number(task.lon)];
      if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return;
      bounds.push(coords);
      const options = isNeonTask(task)
        ? { iconLayout: neonLayout, iconShape: { type: 'Circle', coordinates: [0, 0], radius: 14 }, zIndex: 1000 }
        : { preset: 'islands#circleIcon', iconColor: color(task) };
      map.geoObjects.add(new ymaps.Placemark(coords, { balloonContent: balloon(task), hintContent: `${task.displayNumber || task.stationId}: ${task.ageDays} дн.` }, options));
    });
    fitTaskBounds(bounds);
  }
  async function loadFilters() {
    const meta = await apiJson('/api/polygon-stats/polygons?city=Москва');
    const citySelect = byId('tasksMapCity');
    if (citySelect && Array.isArray(meta.cities)) citySelect.innerHTML = meta.cities.map((city) => `<option value="${escapeHtml(city)}"${city === 'Москва' ? ' selected' : ''}>${escapeHtml(city)}</option>`).join('');
    await refreshPolygons();
  }
  async function refreshPolygons() {
    const city = byId('tasksMapCity')?.value || 'Москва';
    const meta = await apiJson(`/api/polygon-stats/polygons?city=${encodeURIComponent(city)}`);
    const polygonSelect = byId('tasksMapPolygon');
    if (!polygonSelect) return;
    const polygons = Array.isArray(meta.polygons) ? meta.polygons : [];
    const preferred = polygons.find((name) => name.toLowerCase().includes('катки')) || polygons[0] || '';
    polygonSelect.innerHTML = polygons.map((name) => `<option value="${escapeHtml(name)}"${name === preferred ? ' selected' : ''}>${escapeHtml(name.replace(/\.geojson$/i, ''))}</option>`).join('');
  }
  async function loadTasks() {
    const city = byId('tasksMapCity')?.value || 'Москва';
    const polygon = byId('tasksMapPolygon')?.value || '';
    const taskType = byId('tasksMapType')?.value || '';
    setStatus('Загружаем задачи...', 'loading');
    const params = new URLSearchParams({ city });
    if (polygon) params.set('polygon', polygon);
    if (taskType) params.set('taskType', taskType);
    const data = await apiJson(`/api/tasks-map/tasks?${params.toString()}`);
    render(Array.isArray(data.tasks) ? data.tasks : []);
    setStatus(`Готово: на карте ${fmt(data.count)}, status_name=created ${fmt(data.stats?.createdRows)} из ${fmt(data.stats?.sourceRows)} строк, 1 день: ${fmt(data.stats?.green)}, 2 дня: ${fmt(data.stats?.yellow)}, 3+ дня: ${fmt(data.stats?.red)}, файл: ${data.taskFile || 'task.csv'}, vendings: ${data.vendingsFile || '—'}`, 'success');
  }
  byId('tasksMapCity')?.addEventListener('change', () => refreshPolygons().then(loadTasks).catch((error) => setStatus(error.message, 'error')));
  byId('tasksMapPolygon')?.addEventListener('change', () => loadTasks().catch((error) => setStatus(error.message, 'error')));
  byId('tasksMapType')?.addEventListener('change', () => loadTasks().catch((error) => setStatus(error.message, 'error')));
  byId('tasksMapRefresh')?.addEventListener('click', () => loadTasks().catch((error) => setStatus(error.message, 'error')));
  if (window.ymaps) ymaps.ready(() => loadFilters().then(loadTasks).catch((error) => setStatus(error.message, 'error')));
})();
