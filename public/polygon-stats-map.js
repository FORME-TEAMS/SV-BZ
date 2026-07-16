(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  let publicMap = null;
  let publicClusterer = null;
  let publicNeonCollection = null;
  let filtersLoaded = false;
  let markerLayers = [];
  const NEON_STORAGE_KEY = 'polygonNeonMapNumbers';

  function setStatus(text, type = '') {
    const el = byId('publicPolygonMapStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
  }
  function mapTone(item) {
    if (item.color) return item.color;
    if (item.state === 'vobler') return '#7c3aed';
    if (item.state === 'sim') return '#0891b2';
    if (item.state === 'offline' && item.isLocationClosedNow) return '#f97316';
    if (item.state === 'offline') return '#6b7280';
    if (item.state === 'full') return '#dc2626';
    if (item.state === 'empty') return '#f59e0b';
    return '#2563eb';
  }
  function stateText(item) {
    if (item.stateLabel) return item.stateLabel;
    if (item.state === 'vobler') return 'Воблер';
    if (item.state === 'sim') return 'Замена СИМ';
    if (item.state === 'offline') return `Не в сети${Number.isFinite(Number(item.offlineHours)) ? ` ${Number(item.offlineHours).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ч` : ''}${item.isLocationClosedNow ? ' · заведение закрыто' : ''}`;
    if (item.state === 'full') return 'Полный';
    if (item.state === 'empty') return 'Пустой';
    return item.status || '—';
  }
  function locationText(item) {
    return [item.placeName, item.address && !String(item.placeName || '').includes(item.address) ? item.address : ''].filter(Boolean).join(' · ');
  }
  function normalizeNumber(value = '') {
    return String(value || '').trim().replace(/\.0+$/, '').replace(/\D+/g, '').replace(/^0+(?=\d)/, '');
  }
  function normalizeColor(value = '#ef123d') {
    const color = String(value || '').trim();
    return /^#[0-9a-f]{6}$/i.test(color) ? color : '#ef123d';
  }
  function readNeonItems() {
    try {
      return JSON.parse(localStorage.getItem(NEON_STORAGE_KEY) || '[]')
        .map((item) => (typeof item === 'string' || typeof item === 'number'
          ? { number: normalizeNumber(item), color: '#ef123d' }
          : { number: normalizeNumber(item?.number || item?.displayNumber), color: normalizeColor(item?.color) }))
        .filter((item) => item.number);
    } catch (_) {
      return [];
    }
  }
  function neonConfigFor(item, neonItems) {
    const number = normalizeNumber(item.displayNumber);
    return neonItems.find((entry) => entry.number === number) || null;
  }
  function balloon(item) {
    const neonRow = item.__neon ? `<dt>Подсветка</dt><dd>${escapeHtml(item.__neon.color)}</dd>` : '';
    return `<div class="polygon-stats-map-balloon"><b>${escapeHtml(item.displayNumber || 'Аппарат')}</b><span>${escapeHtml(locationText(item) || 'Адрес не указан')}</span><dl><dt>Состояние</dt><dd>${escapeHtml(stateText(item))}</dd>${neonRow}<dt>Ячейки</dt><dd>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</dd>${item.workingHours ? `<dt>Время работы</dt><dd>${escapeHtml(item.workingHours)}${item.isLocationClosedNow ? ' · закрыто' : ''}</dd>` : ''}<dt>Координаты</dt><dd>${escapeHtml(`${item.lat}, ${item.lon}`)}</dd></dl></div>`;
  }
  function option(label, value, selected = false) {
    return `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  }

  function renderStateOptions(layers = []) {
    const select = byId('publicPolygonMapState');
    if (!select) return;
    const current = select.value || 'offline';
    const base = [
      { label: 'Не в сети > 24ч без NRP', value: 'offline' },
      ...layers.map((layer) => ({ label: layer.label, value: layer.id })),
      { label: 'Полные', value: 'full' },
      { label: 'Пустые', value: 'empty' },
      { label: 'Проблемные', value: 'problem' },
      { label: 'Частично заполненные', value: 'partial' },
      { label: 'Все', value: 'all' },
    ];
    select.innerHTML = base.map((item) => option(item.label, item.value, item.value === current)).join('');
    if (!base.some((item) => item.value === current)) select.value = 'offline';
  }
  async function loadMarkerLayers() {
    const data = await apiJson('/api/polygon-stats/marker-layers').catch(() => ({ layers: [] }));
    markerLayers = Array.isArray(data.layers) ? data.layers : [];
    renderStateOptions(markerLayers);
  }

  function defaultCity(cities = []) {
    const cleanCities = (Array.isArray(cities) ? cities : []).map((city) => String(city || '').trim()).filter(Boolean);
    return cleanCities.find((city) => city.toLowerCase() === 'москва') || cleanCities[0] || 'Москва';
  }
  function isDefaultPolygonForCity(polygon, city) {
    const name = String(polygon || '').toLowerCase();
    return String(city || '').toLowerCase() === 'москва' ? /катки/i.test(name) : /корецкий/i.test(name);
  }
  function renderPolygonOptions(polygons = [], city = '') {
    const fallback = String(city || '').toLowerCase() === 'москва' ? 'Катки' : 'Корецкий';
    return polygons.map((polygon) => option(polygon.replace(/\.geojson$/i, ''), polygon, isDefaultPolygonForCity(polygon, city))).join('') || option(fallback, '');
  }
  async function loadFilters() {
    if (filtersLoaded) return;
    filtersLoaded = true;
    const citySelect = byId('publicPolygonMapCity');
    await loadMarkerLayers();
    const meta = await apiJson('/api/polygon-stats/polygons');
    const cities = Array.isArray(meta.cities) ? meta.cities.map((city) => String(city || '').trim()).filter(Boolean) : [];
    const selectedCity = defaultCity(cities);
    if (citySelect) {
      citySelect.innerHTML = cities.map((city) => option(city, city, city === selectedCity)).join('') || option(selectedCity, selectedCity, true);
      citySelect.value = selectedCity;
    }
    await refreshPolygonsForCity(selectedCity);
  }
  async function refreshPolygonsForCity(cityValue = '') {
    const city = cityValue || byId('publicPolygonMapCity')?.value || defaultCity();
    const polygonSelect = byId('publicPolygonMapPolygon');
    if (!polygonSelect) return;
    const meta = await apiJson(`/api/polygon-stats/polygons?city=${encodeURIComponent(city)}`);
    const polygons = Array.isArray(meta.polygons) ? meta.polygons : [];
    polygonSelect.innerHTML = renderPolygonOptions(polygons, city);
  }
  function renderMap(machines) {
    const el = byId('publicPolygonMap');
    const count = byId('publicPolygonMapCount');
    const neonItems = readNeonItems();
    const enriched = (machines || []).map((item) => ({ ...item, __neon: neonConfigFor(item, neonItems) }));
    const neonCount = enriched.filter((item) => item.__neon).length;
    if (count) count.textContent = `${fmt(enriched.length)} аппаратов${neonCount ? ` · подсвечено ${fmt(neonCount)}` : ''}`;
    if (!el) return;
    if (typeof ymaps === 'undefined') {
      el.innerHTML = '<div class="polygon-stats-map-empty">Яндекс.Карты не загрузились</div>';
      return;
    }
    ymaps.ready(() => {
      if (!publicMap) {
        publicMap = new ymaps.Map('publicPolygonMap', { center: [55.751244, 37.618423], zoom: 10, controls: ['zoomControl', 'fullscreenControl'] });
      }
      if (publicClusterer) publicMap.geoObjects.remove(publicClusterer);
      if (publicNeonCollection) publicMap.geoObjects.remove(publicNeonCollection);
      const marks = [];
      publicNeonCollection = new ymaps.GeoObjectCollection();
      enriched.forEach((item) => {
        const coords = [Number(item.lat), Number(item.lon)];
        if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return;
        const properties = { balloonContent: balloon(item), hintContent: `${item.displayNumber} · ${item.__neon ? 'подсветка' : stateText(item)}` };
        if (item.__neon) {
          const color = normalizeColor(item.__neon.color);
          const neonLayout = ymaps.templateLayoutFactory.createClass(`<div class="polygon-neon-map-marker" style="--polygon-neon-color:${color}"></div>`);
          publicNeonCollection.add(new ymaps.Placemark(coords, properties, { iconLayout: neonLayout, iconShape: { type: 'Circle', coordinates: [0, 0], radius: 18 }, zIndex: 1300 }));
          return;
        }
        marks.push(new ymaps.Placemark(coords, properties, { preset: 'islands#circleDotIcon', iconColor: mapTone(item) }));
      });
      publicClusterer = new ymaps.Clusterer({ preset: 'islands#blueClusterIcons', groupByCoordinates: false, clusterDisableClickZoom: false });
      publicClusterer.add(marks);
      publicMap.geoObjects.add(publicClusterer);
      publicMap.geoObjects.add(publicNeonCollection);
      if (enriched.length) publicMap.setBounds(ymaps.util.bounds.fromPoints(enriched.map((item) => [Number(item.lat), Number(item.lon)])), { checkZoomRange: true, zoomMargin: 42 });
    });
  }
  async function loadMap() {
    await loadFilters();
    const state = byId('publicPolygonMapState')?.value || 'offline';
    const city = byId('publicPolygonMapCity')?.value || '';
    const polygon = byId('publicPolygonMapPolygon')?.value || '';
    setStatus('Загружаем аппараты...', 'loading');
    const params = new URLSearchParams({ state });
    if (city) params.set('city', city);
    if (polygon) params.set('polygon', polygon);
    const data = await apiJson(`/api/polygon-stats/public-map?${params.toString()}`);
    renderMap(Array.isArray(data.machines) ? data.machines : []);
    const cacheText = data.cache ? `, кэш: ${data.cache.hit ? 'да' : 'обновлён'} (${fmt(data.cache.ageSeconds || 0)} сек.)` : '';
    const selectedStateLabel = byId('publicPolygonMapState')?.selectedOptions?.[0]?.textContent || data.mapInfo?.layerLabel || '';
    const isMarkerState = Boolean(data.mapInfo?.layer || markerLayers.some((layer) => layer.id === state));
    const filterText = state === 'offline' ? 'аппаратов >24ч без NRP' : (isMarkerState ? `точек «${selectedStateLabel}»` : 'аппаратов');
    const hiddenText = isMarkerState
      ? `исходных: ${fmt(data.mapInfo?.sourceRows ?? data.stats?.total ?? 0)}, после дублей: ${fmt(data.mapInfo?.afterDuplicates ?? 0)}, убрано по заявкам: ${fmt(data.mapInfo?.removedByReportForm || 0)}, дублей: ${fmt(data.mapInfo?.removedDuplicates || 0)}`
      : `скрыто NRP: ${fmt(data.mapInfo?.hiddenInNrp ?? data.excludedNrpCount)}, <24ч: ${fmt(data.mapInfo?.offlineUnder24h || 0)}`;
    setStatus(`Готово: ${fmt(data.count)} ${filterText}, город: ${data.city || city || '—'}, полигон: ${data.selectedPolygon || 'Корецкий'}, файл: ${data.vendingsFile || 'vendings.csv'}, ${hiddenText}${cacheText}`, 'success');
  }
  byId('publicPolygonMapState')?.addEventListener('change', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  byId('publicPolygonMapPolygon')?.addEventListener('change', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  byId('publicPolygonMapCity')?.addEventListener('change', () => refreshPolygonsForCity().then(loadMap).catch((error) => setStatus(error.message, 'error')));
  byId('publicPolygonMapRefresh')?.addEventListener('click', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => loadMap().catch((error) => setStatus(error.message, 'error'))); else loadMap().catch((error) => setStatus(error.message, 'error'));
})();
