(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  let publicMap = null;
  let publicClusterer = null;

  function setStatus(text, type = '') {
    const el = byId('publicPolygonMapStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
  }
  function mapTone(item) {
    if (item.state === 'offline') return '#6b7280';
    if (item.state === 'full') return '#dc2626';
    if (item.state === 'empty') return '#f59e0b';
    return '#2563eb';
  }
  function stateText(item) {
    if (item.state === 'offline') return `Не в сети${Number.isFinite(Number(item.offlineHours)) ? ` ${Number(item.offlineHours).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ч` : ''}`;
    if (item.state === 'full') return 'Полный';
    if (item.state === 'empty') return 'Пустой';
    return item.status || '—';
  }
  function locationText(item) {
    return [item.placeName, item.address && !String(item.placeName || '').includes(item.address) ? item.address : ''].filter(Boolean).join(' · ');
  }
  function balloon(item) {
    return `<div class="polygon-stats-map-balloon"><b>${escapeHtml(item.displayNumber || 'Аппарат')}</b><span>${escapeHtml(locationText(item) || 'Адрес не указан')}</span><dl><dt>Состояние</dt><dd>${escapeHtml(stateText(item))}</dd><dt>Ячейки</dt><dd>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</dd><dt>Координаты</dt><dd>${escapeHtml(`${item.lat}, ${item.lon}`)}</dd></dl></div>`;
  }
  function renderMap(machines) {
    const el = byId('publicPolygonMap');
    const count = byId('publicPolygonMapCount');
    if (count) count.textContent = `${fmt(machines.length)} аппаратов`;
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
      const marks = machines.map((item) => new ymaps.Placemark([Number(item.lat), Number(item.lon)], { balloonContent: balloon(item), hintContent: `${item.displayNumber} · ${stateText(item)}` }, { preset: 'islands#circleDotIcon', iconColor: mapTone(item) }));
      publicClusterer = new ymaps.Clusterer({ preset: 'islands#blueClusterIcons', groupByCoordinates: false, clusterDisableClickZoom: false });
      publicClusterer.add(marks);
      publicMap.geoObjects.add(publicClusterer);
      if (marks.length) publicMap.setBounds(ymaps.util.bounds.fromPoints(machines.map((item) => [Number(item.lat), Number(item.lon)])), { checkZoomRange: true, zoomMargin: 42 });
    });
  }
  async function loadMap() {
    const state = byId('publicPolygonMapState')?.value || 'offline';
    setStatus('Загружаем аппараты и проверяем NRP...', 'loading');
    const data = await apiJson(`/api/polygon-stats/public-map?state=${encodeURIComponent(state)}`);
    renderMap(Array.isArray(data.machines) ? data.machines : []);
    const cacheText = data.cache ? `, кэш: ${data.cache.hit ? 'да' : 'обновлён'} (${fmt(data.cache.ageSeconds || 0)} сек.)` : '';
    setStatus(`Готово: ${fmt(data.count)} аппаратов >24ч без NRP, полигон: ${data.selectedPolygon || 'Корецкий'}, файл: ${data.vendingsFile || 'vendings.csv'}, скрыто NRP: ${fmt(data.mapInfo?.hiddenInNrp ?? data.excludedNrpCount)}, <24ч: ${fmt(data.mapInfo?.offlineUnder24h || 0)}${cacheText}`, 'success');
  }
  byId('publicPolygonMapState')?.addEventListener('change', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  byId('publicPolygonMapRefresh')?.addEventListener('click', () => loadMap().catch((error) => setStatus(error.message, 'error')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => loadMap().catch((error) => setStatus(error.message, 'error'))); else loadMap().catch((error) => setStatus(error.message, 'error'));
})();
