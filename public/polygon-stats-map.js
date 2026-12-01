(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const YANDEX_MAPS_URL = 'https://api-maps.yandex.ru/2.1.77/?apikey=af322294-4703-4231-9453-02793a8f897c&lang=ru_RU&csp=true';
  let yandexMapsPromise = null;
  function ensureYandexMaps(timeoutMs = 20000) {
    if (window.ymaps) return Promise.resolve(window.ymaps);
    if (yandexMapsPromise) return yandexMapsPromise;
    yandexMapsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        script.onload = null;
        script.onerror = null;
        if (error) {
          if (script.parentNode) script.parentNode.removeChild(script);
          reject(error);
        } else if (window.ymaps) resolve(window.ymaps);
        else reject(new Error('Скрипт Яндекс.Карт загрузился, но API не инициализировалось.'));
      };
      const timeout = setTimeout(() => finish(new Error('Не удалось загрузить api-maps.yandex.ru за 20 секунд. Возможны ограничения мобильного оператора, DNS или сетевого фильтра. Попробуйте Wi-Fi или другую сеть.')), timeoutMs);
      script.async = true;
      script.src = YANDEX_MAPS_URL;
      script.onload = () => finish();
      script.onerror = () => finish(new Error('Браузер не смог подключиться к api-maps.yandex.ru. Возможны ограничения мобильного оператора, DNS или сетевого фильтра. Попробуйте Wi-Fi или другую сеть.'));
      document.head.appendChild(script);
    }).catch((error) => {
      yandexMapsPromise = null;
      throw error;
    });
    return yandexMapsPromise;
  }
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const fmt = (value) => value === null || value === undefined || !Number.isFinite(Number(value)) ? '—' : Number(value).toLocaleString('ru-RU');
  let publicMap = null;
  let publicClusterer = null;
  let filtersPromise = null;
  let requestSequence = 0;
  let markerLayers = [];
  let loadedSourceVersion = '';
  let checkingSourceVersion = false;
  let lastMapLoadedAt = 0;
  const fixedFranchiseeId = document.body?.dataset?.franchiseeId || '';
  const fixedFranchiseeName = document.body?.dataset?.franchiseeName || '';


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
    if (item.state === 'offline') return `Не в сети${typeof item.offlineHours === 'number' && Number.isFinite(item.offlineHours) ? ` ${Number(item.offlineHours).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ч` : ''}${item.isLocationClosedNow ? ' · заведение закрыто' : ''}`;
    if (item.state === 'full') return 'Полный';
    if (item.state === 'empty') return 'Пустой';
    return item.status || '—';
  }
  function locationText(item) {
    return [item.placeName, item.address && !String(item.placeName || '').includes(item.address) ? item.address : ''].filter(Boolean).join(' · ');
  }
  function offlineSinceText(item) {
    const time = Date.parse(item.offlineSince || '');
    return item.status === 'not_responding' && Number.isFinite(time)
      ? new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short' }).format(time)
      : '';
  }
  function balloon(item) {
    return `<div class="polygon-stats-map-balloon"><b>${escapeHtml(item.displayNumber || 'Аппарат')}</b><span>${escapeHtml(locationText(item) || 'Адрес не указан')}</span><dl><dt>Состояние</dt><dd>${escapeHtml(stateText(item))}</dd>${offlineSinceText(item) ? `<dt>Нет связи с (МСК)</dt><dd>${escapeHtml(offlineSinceText(item))}</dd>` : ''}<dt>Приоритет</dt><dd>${escapeHtml(item.priorityLabel || 'Не указан')}</dd><dt>Ячейки</dt><dd>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</dd>${item.workingHours ? `<dt>Время работы</dt><dd>${escapeHtml(item.workingHours)}${item.isLocationClosedNow ? ' · закрыто' : ''}</dd>` : ''}<dt>Координаты</dt><dd>${escapeHtml(`${item.lat}, ${item.lon}`)}</dd></dl></div>`;
  }
  function option(label, value, selected = false) {
    return `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  }

  function renderStateOptions(layers = []) {
    const select = byId('publicPolygonMapState');
    if (!select) return;
    const current = select.value || 'nrp';
    const hours = thresholdHours();
    const base = [
      { label: `НРП > ${hours}ч`, value: 'nrp' },
      { label: `Не в сети > ${hours}ч без НРП в базе`, value: 'offline' },
      ...layers.map((layer) => ({ label: layer.label, value: layer.id })),
      { label: 'Полные', value: 'full' },
      { label: 'Пустые', value: 'empty' },
      { label: 'Проблемные', value: 'problem' },
      { label: 'Частично заполненные', value: 'partial' },
      { label: 'Все', value: 'all' },
    ];
    select.innerHTML = base.map((item) => option(item.label, item.value, item.value === current)).join('');
    if (!base.some((item) => item.value === current)) select.value = 'nrp';
  }
  function thresholdHours() {
    return ['high', 'medium'].includes(byId('publicPolygonMapPriority')?.value) ? 3 : 24;
  }
  function updatePriorityControls() {
    const selected = Boolean(byId('publicPolygonMapPriority')?.value);
    const field = byId('publicPolygonMapStateField');
    if (field) field.hidden = !selected;
    const state = byId('publicPolygonMapState');
    if (state) state.disabled = !selected;
    const refresh = byId('publicPolygonMapRefresh');
    if (refresh) refresh.disabled = !selected;
    renderStateOptions(markerLayers);
    const hours = thresholdHours();
    const hint = byId('publicPolygonMapPriorityHint');
    if (hint) hint.textContent = selected
      ? `НРП: аппараты не в сети более ${hours} часов, включая НРП в базе. Выберите состояние.`
      : 'Сначала выберите приоритет.';
    const legend = byId('publicPolygonMapOfflineLegend');
    if (legend) legend.textContent = `Не в сети > ${hours}ч`;
  }
  async function loadMarkerLayers() {
    const data = await apiJson('/api/polygon-stats/marker-layers').catch(() => ({ layers: [] }));
    markerLayers = Array.isArray(data.layers) ? data.layers : [];
    renderStateOptions(markerLayers);
  }

  function defaultCity(cities = []) {
    const cleanCities = (Array.isArray(cities) ? cities : []).map((city) => String(city || '').trim()).filter(Boolean);
    return cleanCities.find((city) => city === '76663cd1-710b-490f-aabc-997660fee3f7') || cleanCities[0] || '76663cd1-710b-490f-aabc-997660fee3f7';
  }
  function isDefaultPolygonForCity(polygon, city) {
    const name = String(polygon || '').toLowerCase();
    return city === '76663cd1-710b-490f-aabc-997660fee3f7' ? /катки/i.test(name) : /корецкий/i.test(name);
  }
  function renderPolygonOptions(polygons = [], city = '') {
    return polygons.map((polygon) => option(polygon.replace(/\.geojson$/i, ''), polygon, isDefaultPolygonForCity(polygon, city))).join('') || option('Все аппараты франшизы', '');
  }
  async function loadFilters() {
    if (filtersPromise) return filtersPromise;
    filtersPromise = loadFilterOptions().catch((error) => { filtersPromise = null; throw error; });
    return filtersPromise;
  }
  async function loadFilterOptions() {
    const citySelect = byId('publicPolygonMapCity');
    await loadMarkerLayers();
    if (fixedFranchiseeId) {
      if (citySelect) {
        citySelect.innerHTML = option(fixedFranchiseeName || window.Franchisees.label(fixedFranchiseeId), fixedFranchiseeId, true);
        citySelect.value = fixedFranchiseeId; citySelect.disabled = true;
      }
      const priority = byId('publicPolygonMapPriority');
      if (priority) priority.value = 'all';
      const state = byId('publicPolygonMapState');
      if (state) state.value = 'nrp';
      const intro = byId('publicPolygonMapIntro');
      if (intro) intro.textContent = 'Франшиза выбрана по адресу карты. Автоматически показаны НРП более 24 часов с приоритетом «Все». Выберите другой приоритет или состояние при необходимости.';
      await refreshPolygonsForCity(fixedFranchiseeId);
      return;
    }
    const meta = await apiJson('/api/polygon-stats/polygons');
    const cities = Array.isArray(meta.cities) ? meta.cities.map((city) => String(city || '').trim()).filter(Boolean) : [];
    const selectedCity = defaultCity(cities);
    if (citySelect) {
      citySelect.innerHTML = cities.map((city) => option(window.Franchisees.label(city), city, city === selectedCity)).join('') || option(window.Franchisees.label(selectedCity), selectedCity, true);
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
    polygonSelect.innerHTML = fixedFranchiseeId ? option('Все аппараты франшизы', '', true) + polygons.map(polygon => option(polygon.replace(/\.geojson$/i, ''), polygon)).join('') : renderPolygonOptions(polygons, city);
    if (fixedFranchiseeId) polygonSelect.value = '';
    polygonSelect.disabled = polygons.length === 0;
  }
  const markerEntries = new Map();
  let attachedMarkers = new Set();
  let renderedScope = '';
  function renderMap(machines = [], sequence = requestSequence, scope = '') {
    const el = byId('publicPolygonMap');
    if (!el) return;
    if (typeof ymaps === 'undefined') {
      const detail = 'API Яндекс.Карт недоступно в текущей сети. Проверьте доступ к api-maps.yandex.ru и *.maps.yandex.net, DNS, VPN и сетевые фильтры.';
      el.innerHTML = '<div class="polygon-stats-map-empty"><div class="polygon-stats-map-empty-message"><strong>Не удалось загрузить Яндекс.Карты</strong><p>' + escapeHtml(detail) + '</p><p>Попробуйте Wi-Fi или другую мобильную сеть.</p></div></div>';
      const error = new Error(detail);
      error.code = 'YANDEX_MAPS_UNAVAILABLE';
      throw error;
    }
    return new Promise((resolve, reject) => ymaps.ready(async () => {
      try {
        if (sequence !== requestSequence) return resolve();
        const count = byId('publicPolygonMapCount');
        if (!publicMap) publicMap = new ymaps.Map('publicPolygonMap', { center: [55.76, 37.64], zoom: 10, controls: ['zoomControl', 'fullscreenControl'] });
        if (!publicClusterer) {
          publicClusterer = new ymaps.Clusterer({ preset: 'islands#blueClusterIcons', groupByCoordinates: false, clusterDisableClickZoom: false });
          publicMap.geoObjects.add(publicClusterer);
        }
        const desired = new Set(), additions = [];
        for (let offset = 0; offset < machines.length; offset += 250) {
          if (sequence !== requestSequence) return resolve();
          machines.slice(offset, offset + 250).forEach(item => {
            const key = String(item.franchiseeId || '') + ':' + String(item.id || item.displayNumber);
            desired.add(key);
            let entry = markerEntries.get(key);
            const signature = JSON.stringify(item);
            if (!entry) {
              const mark = new ymaps.Placemark([Number(item.lat), Number(item.lon)], { hintContent: `${item.displayNumber} · ${stateText(item)}` }, { preset: 'islands#circleDotIcon', iconColor: mapTone(item), openBalloonOnClick: false });
              entry = { mark, item, signature }; markerEntries.set(key, entry);
              mark.events.add('click', () => {
                mark.properties.set('balloonContent', balloon(entry.item));
                mark.balloon.open();
              });
            } else if (entry.signature !== signature) {
              const position = entry.mark.geometry.getCoordinates();
              if (position[0] !== Number(item.lat) || position[1] !== Number(item.lon)) entry.mark.geometry.setCoordinates([Number(item.lat), Number(item.lon)]);
              entry.item = item; entry.signature = signature;
              entry.mark.properties.set('hintContent', `${item.displayNumber} · ${stateText(item)}`);
              entry.mark.options.set('iconColor', mapTone(item));
              if (entry.mark.balloon.isOpen()) entry.mark.properties.set('balloonContent', balloon(item));
            }
            if (!attachedMarkers.has(key)) additions.push(entry.mark);
          });
          if (count) count.textContent = `Готовим точки: ${fmt(desired.size)} из ${fmt(machines.length)}`;
          await new Promise(next => setTimeout(next, 0));
        }
        if (sequence !== requestSequence) return resolve();
        const removals = [...attachedMarkers].filter(key => !desired.has(key)).map(key => markerEntries.get(key).mark);
        if (removals.length) publicClusterer.remove(removals);
        if (additions.length) publicClusterer.add(additions);
        attachedMarkers = desired;
        for (const key of markerEntries.keys()) if (markerEntries.size > Math.max(20000, desired.size) && !desired.has(key)) markerEntries.delete(key);
        if (machines.length && (!renderedScope || scope !== renderedScope)) publicMap.setBounds(ymaps.util.bounds.fromPoints(machines.map(item => [Number(item.lat), Number(item.lon)])), { checkZoomRange: true, zoomMargin: 42 });
        renderedScope = scope || 'default';
        if (count) count.textContent = `${fmt(machines.length)} аппаратов`;
        resolve();
      } catch (error) { reject(error); }
    }));
  }

  let activeMapController = null;
  async function loadMap() {
    if (activeMapController) activeMapController.abort();
    activeMapController = typeof AbortController === 'function' ? new AbortController() : null;
    const signal = activeMapController?.signal;
    const sequence = ++requestSequence;
    await loadFilters();
    if (sequence !== requestSequence) return;
    updatePriorityControls();
    const priority = byId('publicPolygonMapPriority')?.value || '';
    if (!priority) {
      const mapElement = byId('publicPolygonMap');
      if (mapElement) mapElement.innerHTML = '<div class="polygon-stats-map-empty">Выберите приоритет, чтобы загрузить карту.</div>';
      setStatus('Выберите приоритет, затем состояние аппаратов.');
      return;
    }
    const state = byId('publicPolygonMapState')?.value || 'nrp';
    const city = byId('publicPolygonMapCity')?.value || '';
    const polygon = byId('publicPolygonMapPolygon')?.value || '';
    setStatus('Загружаем аппараты. Новый файл подготавливается один раз...', 'loading');
    const params = new URLSearchParams({ state, priority });
    if (city) params.set('city', city);
    if (polygon) params.set('polygon', polygon);
    else if (fixedFranchiseeId) params.set('scope', 'franchise');
    let data;
    try {
      [data] = await Promise.all([
        apiJson(`/api/polygon-stats/public-map?${params.toString()}`, { timeout: 180000, signal }),
        ensureYandexMaps()
      ]);
    } catch (error) {
      if (sequence !== requestSequence || error.name === 'AbortError') return;
      if (/api-maps\.yandex\.ru|Яндекс.Карт/i.test(error.message || '')) {
        const mapElement = byId('publicPolygonMap');
        if (mapElement) mapElement.innerHTML = '<div class="polygon-stats-map-empty"><div class="polygon-stats-map-empty-message"><strong>Яндекс.Карты недоступны в этой сети</strong><p>' + escapeHtml(error.message) + '</p><p>Проверьте мобильного оператора или откройте страницу через Wi-Fi.</p></div></div>';
        error.code = 'YANDEX_MAPS_UNAVAILABLE';
      }
      throw error;
    }
    if (sequence !== requestSequence) return;
    loadedSourceVersion = data.sourceVersion || '';
    const freshness = byId('publicMapFreshness'), updated = data.sourceUpdatedAt ? new Date(data.sourceUpdatedAt) : null;
    if (freshness) freshness.textContent = `Проверено: ${new Date().toLocaleString('ru-RU')}${updated && Number.isFinite(updated.getTime()) ? ` · Источник обновлён: ${updated.toLocaleString('ru-RU')}${Date.now() - updated.getTime() > 24 * 3600000 ? ' · Источник не обновлялся более суток' : ''}` : ''}`;
    lastMapLoadedAt = Date.now();
    setStatus('Готовим точки карты...', 'loading');
    await renderMap(Array.isArray(data.machines) ? data.machines : [], sequence, city + ':' + polygon);
    if (sequence !== requestSequence) return;
    const cacheText = data.cache ? `, кэш: ${data.cache.hit ? 'да' : 'обновлён'} (${fmt(data.cache.ageSeconds || 0)} сек.)` : '';
    const selectedStateLabel = byId('publicPolygonMapState')?.selectedOptions?.[0]?.textContent || data.mapInfo?.layerLabel || '';
    const isMarkerState = Boolean(data.mapInfo?.layer || markerLayers.some((layer) => layer.id === state));
    const filterText = state === 'nrp' ? `НРП >${thresholdHours()}ч` : state === 'offline' ? `аппаратов >${thresholdHours()}ч без НРП в базе` : (isMarkerState ? `точек «${selectedStateLabel}»` : 'аппаратов');
    const hiddenText = isMarkerState
      ? `исходных: ${fmt(data.mapInfo?.sourceRows ?? data.stats?.total ?? 0)}, после дублей: ${fmt(data.mapInfo?.afterDuplicates ?? 0)}, убрано по заявкам: ${fmt(data.mapInfo?.removedByReportForm || 0)}, дублей: ${fmt(data.mapInfo?.removedDuplicates || 0)}`
      : `скрыто НРП в базе: ${fmt(data.mapInfo?.hiddenInNrp || 0)}, не превышают ${thresholdHours()}ч: ${fmt(data.mapInfo?.offlineUnderThreshold || 0)}, без времени отключения: ${fmt(data.mapInfo?.offlineUnknownDuration || 0)}`;
    setStatus(`Готово: ${fmt(data.count)} ${filterText}, франшиза: ${window.Franchisees.label(data.city || city) || '—'}, полигон: ${data.selectedPolygon || 'вся франшиза'}, файл: ${data.vendingsFile || 'vendings.csv'}, ${hiddenText}${cacheText}`, 'success');
  }
  async function checkVendingVersion() {
    if (checkingSourceVersion || !loadedSourceVersion || document.hidden || !byId('publicPolygonMapPriority')?.value) return;
    checkingSourceVersion = true;
    try {
      const source = await apiJson('/api/public/vending/status', { timeout: 5000, cache: 'no-store' });
      if ((source.version && source.version !== loadedSourceVersion) || Date.now() - lastMapLoadedAt >= 60000) await loadMap();
    } catch (_) { const freshness = byId('publicMapFreshness'); if (freshness && lastMapLoadedAt) freshness.textContent = `Нет подтверждения обновления. Показаны данные последней успешной загрузки: ${new Date(lastMapLoadedAt).toLocaleString('ru-RU')}`; }
    finally { checkingSourceVersion = false; }
  }
  if (typeof setInterval === 'function') setInterval(checkVendingVersion, 30000);
  document.addEventListener?.('visibilitychange', checkVendingVersion);
  window.addEventListener?.('focus', checkVendingVersion);
  updatePriorityControls();
  byId('publicPolygonMapPriority')?.addEventListener('change', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  byId('publicPolygonMapState')?.addEventListener('change', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  byId('publicPolygonMapPolygon')?.addEventListener('change', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  byId('publicPolygonMapCity')?.addEventListener('change', () => refreshPolygonsForCity().then(loadMap).catch((error) => setStatus(error.message, 'error')));
  byId('publicPolygonMapRefresh')?.addEventListener('click', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => loadMap().catch((error) => setStatus(error.message, 'error'))); else loadMap().catch((error) => setStatus(error.message, 'error'));
})();

