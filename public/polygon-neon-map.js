(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  const STORAGE_KEY = 'polygonNeonMapNumbers';
  let map = null;
  let normalCollection = null;
  let neonCollection = null;
  let filtersLoaded = false;
  let neonNumbers = readNeonNumbers();

  function setStatus(text, type = '') {
    const el = byId('polygonNeonMapStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
  }
  function normalizeNumber(value = '') {
    return String(value || '').trim().replace(/\.0+$/, '').replace(/\D+/g, '').replace(/^0+(?=\d)/, '');
  }
  function readNeonNumbers() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]').map(normalizeNumber).filter(Boolean); }
    catch (_) { return []; }
  }
  function saveNeonNumbers() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(new Set(neonNumbers))));
  }
  function isNeonMachine(item) {
    return neonNumbers.includes(normalizeNumber(item.displayNumber));
  }
  function option(label, value, selected = false) {
    return `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  }
  function locationText(item) {
    return [item.placeName, item.address && !String(item.placeName || '').includes(item.address) ? item.address : ''].filter(Boolean).join(' · ');
  }
  function balloon(item) {
    const neonText = item.__neon ? '<dt>Подсветка</dt><dd>Красный неон</dd>' : '';
    return `<div class="polygon-stats-map-balloon"><b>${escapeHtml(item.displayNumber || 'Аппарат')}</b><span>${escapeHtml(locationText(item) || 'Адрес не указан')}</span><dl>${neonText}<dt>Ячейки</dt><dd>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</dd><dt>Статус</dt><dd>${escapeHtml(item.status || item.stateLabel || '—')}</dd><dt>Координаты</dt><dd>${escapeHtml(`${item.lat}, ${item.lon}`)}</dd></dl></div>`;
  }
  function defaultCity(cities = []) {
    const clean = (Array.isArray(cities) ? cities : []).map((city) => String(city || '').trim()).filter(Boolean);
    return clean.find((city) => city.toLowerCase() === 'москва') || clean[0] || 'Москва';
  }
  function defaultPolygon(polygons = []) {
    return polygons.find((name) => /катки/i.test(name)) || polygons[0] || '';
  }
  async function refreshPolygonsForCity(cityValue = '') {
    const city = cityValue || byId('polygonNeonMapCity')?.value || defaultCity();
    const polygonSelect = byId('polygonNeonMapPolygon');
    if (!polygonSelect) return;
    const meta = await apiJson(`/api/polygon-stats/polygons?city=${encodeURIComponent(city)}`);
    const polygons = Array.isArray(meta.polygons) ? meta.polygons : [];
    const preferred = defaultPolygon(polygons);
    polygonSelect.innerHTML = polygons.map((polygon) => option(polygon.replace(/\.geojson$/i, ''), polygon, polygon === preferred)).join('') || option('Катки', 'Катки');
  }
  async function loadFilters() {
    if (filtersLoaded) return;
    filtersLoaded = true;
    const meta = await apiJson('/api/polygon-stats/polygons');
    const cities = Array.isArray(meta.cities) ? meta.cities.map((city) => String(city || '').trim()).filter(Boolean) : [];
    const selectedCity = defaultCity(cities);
    const citySelect = byId('polygonNeonMapCity');
    if (citySelect) {
      citySelect.innerHTML = cities.map((city) => option(city, city, city === selectedCity)).join('') || option(selectedCity, selectedCity, true);
      citySelect.value = selectedCity;
    }
    await refreshPolygonsForCity(selectedCity);
  }
  function renderMap(machines = []) {
    const el = byId('polygonNeonMap');
    const enriched = machines.map((item) => ({ ...item, __neon: isNeonMachine(item) }));
    const neonCount = enriched.filter((item) => item.__neon).length;
    const count = byId('polygonNeonMapCount');
    if (count) count.textContent = `${fmt(enriched.length)} аппаратов · неон ${fmt(neonCount)}`;
    if (!el) return;
    if (typeof ymaps === 'undefined') {
      el.innerHTML = '<div class="polygon-stats-map-empty">Яндекс.Карты не загрузились</div>';
      return;
    }
    ymaps.ready(() => {
      if (!map) map = new ymaps.Map('polygonNeonMap', { center: [55.751244, 37.618423], zoom: 10, controls: ['zoomControl', 'fullscreenControl'] });
      if (normalCollection) map.geoObjects.remove(normalCollection);
      if (neonCollection) map.geoObjects.remove(neonCollection);
      const neonLayout = ymaps.templateLayoutFactory.createClass('<div class="polygon-neon-map-marker"></div>');
      normalCollection = new ymaps.GeoObjectCollection();
      neonCollection = new ymaps.GeoObjectCollection();
      enriched.forEach((item) => {
        const coords = [Number(item.lat), Number(item.lon)];
        if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return;
        const properties = { balloonContent: balloon(item), hintContent: `${item.displayNumber || 'Аппарат'}${item.__neon ? ' · красный неон' : ''}` };
        if (item.__neon) neonCollection.add(new ymaps.Placemark(coords, properties, { iconLayout: neonLayout, iconShape: { type: 'Circle', coordinates: [0, 0], radius: 18 }, zIndex: 1300 }));
        else normalCollection.add(new ymaps.Placemark(coords, properties, { preset: 'islands#circleDotIcon', iconColor: '#64748b' }));
      });
      map.geoObjects.add(normalCollection);
      map.geoObjects.add(neonCollection);
      if (enriched.length) map.setBounds(ymaps.util.bounds.fromPoints(enriched.map((item) => [Number(item.lat), Number(item.lon)])), { checkZoomRange: true, zoomMargin: 42 });
    });
  }
  async function loadMap() {
    await loadFilters();
    const city = byId('polygonNeonMapCity')?.value || '';
    const polygon = byId('polygonNeonMapPolygon')?.value || '';
    setStatus('Загружаем аппараты...', 'loading');
    const params = new URLSearchParams({ state: 'all' });
    if (city) params.set('city', city);
    if (polygon) params.set('polygon', polygon);
    const data = await apiJson(`/api/polygon-stats/public-map?${params.toString()}`);
    renderMap(Array.isArray(data.machines) ? data.machines : []);
    setStatus(`Готово: ${fmt(data.count)} аппаратов, неоновых номеров: ${fmt(neonNumbers.length)}, город: ${data.city || city || '—'}, полигон: ${data.selectedPolygon || polygon || '—'}`, 'success');
  }
  function addNeonNumber() {
    const input = byId('polygonNeonMapNumber');
    const number = normalizeNumber(input?.value || '');
    if (!number) return setStatus('Введите номер аппарата для неоновой подсветки', 'error');
    neonNumbers = Array.from(new Set([...neonNumbers, number]));
    saveNeonNumbers();
    if (input) input.value = '';
    loadMap().catch((error) => setStatus(error.message, 'error'));
  }
  function clearNeonNumbers() {
    neonNumbers = [];
    saveNeonNumbers();
    loadMap().catch((error) => setStatus(error.message, 'error'));
  }
  byId('polygonNeonMapCity')?.addEventListener('change', () => refreshPolygonsForCity().then(loadMap).catch((error) => setStatus(error.message, 'error')));
  byId('polygonNeonMapPolygon')?.addEventListener('change', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  byId('polygonNeonMapRefresh')?.addEventListener('click', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  byId('polygonNeonMapAdd')?.addEventListener('click', addNeonNumber);
  byId('polygonNeonMapNumber')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') addNeonNumber(); });
  byId('polygonNeonMapClear')?.addEventListener('click', clearNeonNumbers);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => loadMap().catch((error) => setStatus(error.message, 'error'))); else loadMap().catch((error) => setStatus(error.message, 'error'));
})();
