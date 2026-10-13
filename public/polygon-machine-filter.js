(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  const polygonLabel = (value) => String(value || '').replace(/\.geojson$/i, '');
  let currentResult = { machines: [], polygons: [], filteredCsv: '' };
  let polygonMachineFilterCityMeta = { cityScopeLabel: 'Все франшизы', cityFilter: '' };

  function setStatus(text, type = '') {
    const el = byId('polygonMachineFilterStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
  }
  function selectedCity() { return byId('polygonMachineFilterCity')?.value || ''; }
  function updatePolygonMachineFilterCityMeta(data = {}) {
    polygonMachineFilterCityMeta = {
      cityScope: Array.isArray(data.cityScope) ? data.cityScope : (data.city ? [data.city] : []),
      cityScopeLabel: data.cityScopeLabel || data.city || 'Все франшизы',
      cityFilter: data.cityFilter || data.city || selectedCity() || ''
    };
  }

  async function loadCities() {
    const select = byId('polygonMachineFilterCity');
    if (!select) return;
    try {
      const data = await apiJson('/api/polygon-stats/polygons');
      updatePolygonMachineFilterCityMeta(data);
      const cities = Array.isArray(data.cities) && data.cities.length ? data.cities : [data.city || '76663cd1-710b-490f-aabc-997660fee3f7'];
      select.innerHTML = cities.map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(window.Franchisees.label(city))}</option>`).join('');
      select.value = data.city || cities[0] || '';
    } catch (_) {
      select.innerHTML = '<option value="76663cd1-710b-490f-aabc-997660fee3f7">Бери Заряд МСК!</option>';
    }
  }

  function selectedPolygons() {
    return Array.from(byId('polygonMachineFilterPolygons')?.selectedOptions || []).map((option) => option.value).filter(Boolean);
  }
  function formatCoords(item) {
    const lat = Number(item?.lat);
    const lon = Number(item?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '—';
    return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
  }
  function renderPolygons(polygons) {
    const select = byId('polygonMachineFilterPolygons');
    if (!select) return;
    select.innerHTML = (polygons || []).map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(polygonLabel(name))}</option>`).join('');
  }
  function card(label, value, hint, tone = '') {
    return `<article class="polygon-machine-filter-stat${tone ? ` is-${tone}` : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint || '')}</small></article>`;
  }
  function renderCards(result) {
    const wrap = byId('polygonMachineFilterCards');
    if (!wrap) return;
    wrap.innerHTML = [
      card('В файле', fmt(result.uploadedCount), `уникальных station_id, строк: ${fmt(result.uploadedRowsCount)}`),
      card('В полигонах', fmt(result.matchedCount), `строк к выгрузке без дублей: ${fmt(result.filteredRowsCount)}`, 'good'),
      card('Вне полигонов', fmt(result.outsidePolygonCount), 'по координатам vendings'),
      card('Нет в vendings', fmt(result.missingInVendingsCount), 'номера из файла не найдены'),
      card('Без координат', fmt(result.invalidCoordinatesCount), 'нельзя определить полигон', 'warning')
    ].join('');
  }
  function renderBreakdown(result) {
    const wrap = byId('polygonMachineFilterBreakdown');
    if (!wrap) return;
    const polygons = result.polygons || [];
    if (!polygons.length) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = polygons.map((polygon) => `<article class="polygon-machine-filter-chip"><b>${escapeHtml(polygonLabel(polygon.polygon))}</b><span>${fmt(polygon.total)} аппаратов</span></article>`).join('');
  }
  function renderTable(result) {
    const body = byId('polygonMachineFilterTableBody');
    const count = byId('polygonMachineFilterCount');
    const machines = result.machines || [];
    if (count) count.textContent = `${fmt(machines.length)} аппаратов`;
    byId('polygonMachineFilterExportBtn').disabled = !currentResult.filteredCsv;
    if (!body) return;
    if (!machines.length) {
      body.innerHTML = '<tr><td colspan="6">Совпадений внутри выбранных полигонов нет</td></tr>';
      return;
    }
    body.innerHTML = machines.map((item) => `<tr><td><b>${escapeHtml(item.displayNumber)}</b></td><td>${escapeHtml(polygonLabel(item.polygon))}</td><td>${escapeHtml(item.placeName || item.name || '—')}</td><td>${escapeHtml(item.address || '—')}</td><td>${escapeHtml(formatCoords(item))}</td><td>${escapeHtml(item.status || '—')}</td></tr>`).join('');
  }
  function renderResult(result) {
    updatePolygonMachineFilterCityMeta(result || {});
    currentResult = result || { machines: [], polygons: [] };
    renderCards(currentResult);
    renderBreakdown(currentResult);
    renderTable(currentResult);
  }
  async function loadPolygons() {
    const city = selectedCity();
    const data = await apiJson(`/api/polygon-machine-filter/polygons${city ? `?city=${encodeURIComponent(city)}` : ''}`);
    updatePolygonMachineFilterCityMeta(data);
    renderPolygons(data.polygons || []);
    setStatus('Выберите полигоны и приложите CSV со station_id в колонке B', 'success');
  }
  async function runFilter() {
    const file = byId('polygonMachineFilterFile')?.files?.[0];
    const polygons = selectedPolygons();
    if (!polygons.length) throw new Error('Выберите хотя бы один полигон');
    if (!file) throw new Error('Прикрепите CSV файл со столбцом B station_id');
    const form = new FormData();
    polygons.forEach((polygon) => form.append('polygons', polygon));
    if (selectedCity()) form.append('city', selectedCity());
    form.append('file', file);
    setStatus('Сверяем station_id с vendings и полигонами...', 'loading');
    const result = await apiJson('/api/polygon-machine-filter/filter', { method: 'POST', body: form, timeout: 120000 });
    renderResult(result);
    exportCsv();
    setStatus(`Готово: скачан CSV 1 в 1, франшиза ${polygonMachineFilterCityMeta.cityScopeLabel}, оставлено строк: ${fmt(result.filteredRowsCount)}`, 'success');
  }
  function exportCsv() {
    const csv = currentResult.filteredCsv || '';
    if (!csv) { setStatus('Нет CSV для скачивания — сначала выполните фильтр', 'error'); return; }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = currentResult.originalFileName || `polygon-machine-filter-${(polygonMachineFilterCityMeta.cityFilter || 'all').replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '_')}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  byId('polygonMachineFilterRunBtn')?.addEventListener('click', () => runFilter().catch((error) => setStatus(error.message, 'error')));
  byId('polygonMachineFilterExportBtn')?.addEventListener('click', exportCsv);
  const init = () => loadCities().then(loadPolygons).catch((error) => setStatus(error.message, 'error'));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  byId('polygonMachineFilterCity')?.addEventListener('change', () => loadPolygons().catch((error) => setStatus(error.message, 'error')));
})();

