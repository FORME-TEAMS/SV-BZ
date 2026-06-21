(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  const normalize = (value) => String(value || '').trim().toLowerCase();
  let currentReport = { items: [], touched: [], stats: {} };
  let dailyCheckCityMeta = { cityScopeLabel: 'Все города', cityFilter: '' };
  let visibleItems = [];

  function cityScopeBadgeHtml(scopeLabel, cityFilter = '') {
    return `<span class="finance-city-scope-badge">Применённый cityScope: ${escapeHtml(scopeLabel)}${cityFilter ? ` · фильтр: ${escapeHtml(cityFilter)}` : ''}</span>`;
  }

  function renderDailyCheckCityScopeStatus() {
    const scope = dailyCheckCityMeta.cityScopeLabel || 'Все города';
    const filter = dailyCheckCityMeta.cityFilter || selectedCity() || '';
    const badge = cityScopeBadgeHtml(scope, filter);
    const exportBadge = cityScopeBadgeHtml(scope, filter ? `report/export: ${filter}` : 'report/export: все доступные города');
    const status = byId('dailyCheckCityScopeStatus');
    const exportStatus = byId('dailyCheckExportCityScopeStatus');
    if (status) status.innerHTML = badge;
    if (exportStatus) exportStatus.innerHTML = exportBadge;
  }

  function setStatus(text, type = '') {
    const el = byId('dailyCheckStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function formatCoords(item) {
    const lat = Number(item?.lat);
    const lon = Number(item?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '—';
    return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
  }

  function selectedCity() { return byId('dailyCheckCity')?.value || ''; }

  function updateDailyCheckCityMeta(data = {}) {
    dailyCheckCityMeta = {
      cityScope: Array.isArray(data.cityScope) ? data.cityScope : (data.city ? [data.city] : []),
      cityScopeLabel: data.cityScopeLabel || data.city || 'Все города',
      cityFilter: data.cityFilter || data.city || selectedCity() || ''
    };
    renderDailyCheckCityScopeStatus();
  }

  function cityQuery() { return selectedCity() ? `city=${encodeURIComponent(selectedCity())}` : ''; }

  async function loadCities() {
    const select = byId('dailyCheckCity');
    if (!select) return;
    const data = await apiJson('/api/polygon-stats/polygons');
    updateDailyCheckCityMeta(data);
    const cities = Array.isArray(data.cities) && data.cities.length ? data.cities : [data.city || 'Москва'];
    select.innerHTML = cities.map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`).join('');
    select.value = data.city || cities[0] || '';
  }

  function selectedPolygons() {
    return Array.from(byId('dailyCheckPolygons')?.selectedOptions || []).map((option) => option.value).filter(Boolean);
  }

  function selectedViewPolygon() {
    return byId('dailyCheckViewPolygon')?.value || '';
  }

  function polygonName(polygon) {
    return typeof polygon === 'string' ? polygon : (polygon?.name || '');
  }

  function polygonLabel(polygon) {
    return String(polygonName(polygon)).replace(/\.geojson$/i, '');
  }

  function renderPolygons(polygons, selected) {
    const controlSelect = byId('dailyCheckPolygons');
    const viewSelect = byId('dailyCheckViewPolygon');
    const names = (polygons || []).map(polygonName).filter(Boolean);
    const selectedSet = new Set((selected || []).length ? selected : names);
    const options = (polygons || []).map((polygon) => {
      const name = polygonName(polygon);
      if (!name) return '';
      return `<option value="${escapeHtml(name)}" ${selectedSet.has(name) ? 'selected' : ''}>${escapeHtml(polygonLabel(polygon))}</option>`;
    }).join('');
    if (controlSelect) controlSelect.innerHTML = options;
    if (viewSelect) {
      const current = viewSelect.value;
      viewSelect.innerHTML = '<option value="">Все полигоны</option>' + options.replace(/ selected/g, '');
      viewSelect.value = current;
    }
  }

  function card(label, value, hint, tone = '') {
    return `<article class="daily-check-stat${tone ? ` is-${tone}` : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint || '')}</small></article>`;
  }

  function currentStats(report) {
    const stats = report.stats || {};
    const polygon = selectedViewPolygon();
    if (!polygon) return { stats, title: 'все полигоны', selectedCount: stats.selectedPolygons || selectedPolygons().length };
    const item = (stats.byPolygon || []).find((entry) => entry.polygon === polygon);
    if (!item) return { stats, title: polygonLabel(polygon), selectedCount: 1 };
    return {
      title: polygonLabel(polygon),
      selectedCount: 1,
      stats: {
        ...stats,
        totalInPolygons: item.total,
        pending: item.pending,
        withOperations: item.withOperations,
        added: item.added,
        removedByOperations: item.removedByOperations
      }
    };
  }

  function renderCards(report) {
    const { stats, title, selectedCount } = currentStats(report);
    const cards = byId('dailyCheckCards');
    if (!cards) return;
    cards.innerHTML = [
      card('Всего в полигонах', fmt(stats.totalInPolygons ?? (report.items || []).length), `выборка: ${title}`),
      card('Не трогали', fmt(stats.pending ?? (report.items || []).length), 'останутся в отчёте на 21:00', 'warning'),
      card('С операциями', fmt(stats.withOperations ?? stats.touched ?? (report.touched || []).length), 'есть в свежем operations_export', 'good'),
      card('Полигонов', fmt(selectedCount), selectedViewPolygon() ? 'просмотр одного полигона' : 'собираются все полигоны'),
      card('Вне полигонов', fmt(stats.outsidePolygons || 0), 'по координатам из vendings'),
      card('Файлы', report.operationsFile || report.vendingsFile || '—', `аппараты: ${report.vendingsFile || '—'}`)
    ].join('');
  }

  function renderPolygonSummary(report) {
    const wrap = byId('dailyCheckPolygonSummary');
    if (!wrap) return;
    const items = Array.isArray(report?.stats?.byPolygon) ? report.stats.byPolygon : [];
    if (!items.length) {
      wrap.innerHTML = '<p>Выберите полигоны и запустите сбор, чтобы увидеть разбивку.</p>';
      return;
    }
    const current = selectedViewPolygon();
    wrap.innerHTML = items.map((item) => `<article class="daily-check-polygon-chip${current === item.polygon ? ' is-active' : ''}" data-polygon="${escapeHtml(item.polygon)}"><b>${escapeHtml(polygonLabel(item.polygon))}</b><span>${fmt(item.pending)} без операций из ${fmt(item.total)}</span><small>${fmt(item.withOperations)} с операциями · +${fmt(item.added)} новых · −${fmt(item.removedByOperations)} удалено</small></article>`).join('');
  }

  function polygonReportItems(report) {
    const fromReport = Array.isArray(report?.polygons) ? report.polygons : [];
    if (fromReport.length) return fromReport;
    return (report?.stats?.byPolygon || []).map((item) => ({
      ...item,
      items: (report.items || []).filter((machine) => machine.polygon === item.polygon),
      touched: (report.touched || []).filter((machine) => machine.polygon === item.polygon)
    }));
  }

  function renderPolygonDetails(report) {
    const wrap = byId('dailyCheckPolygonDetails');
    if (!wrap) return;
    const current = selectedViewPolygon();
    const query = normalize(byId('dailyCheckSearch')?.value);
    const polygons = polygonReportItems(report).filter((item) => !current || item.polygon === current);
    if (!polygons.length) {
      wrap.innerHTML = '<p class="daily-check-polygon-empty">Нет данных по полигонам</p>';
      return;
    }
    wrap.innerHTML = polygons.map((polygon) => {
      const rows = (polygon.items || []).filter((item) => !query || [item.displayNumber, polygonLabel(item.polygon), item.placeName, item.address, item.name, item.status, formatCoords(item)].some((value) => normalize(value).includes(query)));
      const body = rows.length
        ? rows.map((item) => `<tr><td><b>${escapeHtml(item.displayNumber)}</b><small>${escapeHtml(item.status || '')}</small></td><td>${escapeHtml(item.placeName || item.name || '—')}</td><td>${escapeHtml(item.address || '—')}</td><td>${escapeHtml(formatCoords(item))}</td><td>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</td></tr>`).join('')
        : '<tr><td colspan="5">Нет аппаратов на пополнение без операций</td></tr>';
      return `<details class="daily-check-polygon-detail" ${current === polygon.polygon || rows.length ? 'open' : ''}><summary><b>${escapeHtml(polygonLabel(polygon.polygon))}</b><span>${fmt(polygon.pending)} без операций · ${fmt(polygon.withOperations)} с операциями · ${fmt(polygon.total)} всего на пополнение</span></summary><div class="daily-check-polygon-table-wrap"><table class="daily-check-polygon-table"><thead><tr><th>Аппарат</th><th>Локация</th><th>Адрес</th><th>Координаты</th><th>Свободно/всего</th></tr></thead><tbody>${body}</tbody></table></div></details>`;
    }).join('');
  }

  function renderTable() {
    const body = byId('dailyCheckTableBody');
    const counter = byId('dailyCheckVisibleCount');
    const query = normalize(byId('dailyCheckSearch')?.value);
    const viewPolygon = selectedViewPolygon();
    visibleItems = (currentReport.items || []).filter((item) => (!viewPolygon || item.polygon === viewPolygon) && (!query || [item.displayNumber, item.polygon, polygonLabel(item.polygon), item.placeName, item.address, item.name, item.status, formatCoords(item)].some((value) => normalize(value).includes(query))));
    if (counter) counter.textContent = `${fmt(visibleItems.length)} аппаратов`;
    if (!body) return;
    if (!visibleItems.length) {
      body.innerHTML = '<tr><td colspan="7">Нет аппаратов без взаимодействий</td></tr>';
      return;
    }
    body.innerHTML = visibleItems.map((item) => `<tr><td><b>${escapeHtml(item.displayNumber)}</b><small>${escapeHtml(item.status || '')}</small></td><td>${escapeHtml(polygonLabel(item.polygon))}</td><td>${escapeHtml(item.placeName || item.name || '—')}</td><td>${escapeHtml(item.address || '—')}</td><td>${escapeHtml(formatCoords(item))}</td><td>${escapeHtml(formatDate(item.firstSeen))}</td><td>${escapeHtml(formatDate(item.lastSeen))}</td></tr>`).join('');
  }

  function renderReport(report) {
    currentReport = report || { items: [], touched: [], stats: {} };
    renderCards(currentReport);
    renderPolygonSummary(currentReport);
    renderPolygonDetails(currentReport);
    renderTable();
  }

  async function loadConfig() {
    const qs = cityQuery();
    const data = await apiJson(`/api/daily-check/config${qs ? `?${qs}` : ''}`);
    updateDailyCheckCityMeta(data);
    renderPolygons(data.polygons || [], data.config?.selectedPolygons || []);
    const active = byId('dailyCheckActive');
    if (active) active.checked = data.config?.active !== false;
    return data;
  }

  async function loadReport() {
    const qs = cityQuery();
    const report = await apiJson(`/api/daily-check/report${qs ? `?${qs}` : ''}`);
    updateDailyCheckCityMeta(report);
    renderReport(report);
    setStatus(`Отчёт за ${report.date || 'сегодня'} обновлён`, 'success');
  }

  async function saveConfig() {
    setStatus('Сохраняем выбор...', 'loading');
    const result = await apiJson('/api/daily-check/config', { method: 'PUT', body: { city: selectedCity(), selectedPolygons: selectedPolygons(), active: byId('dailyCheckActive')?.checked !== false } });
    updateDailyCheckCityMeta(result);
    setStatus(`Сохранено полигонов: ${fmt(result.config?.selectedPolygons?.length || 0)}`, 'success');
  }

  async function collectNow() {
    setStatus('Собираем статистику сейчас...', 'loading');
    const data = await apiJson('/api/daily-check/collect', { method: 'POST', body: { city: selectedCity() } });
    updateDailyCheckCityMeta(data.result || data);
    renderReport(data.result);
    setStatus(`Сбор завершён: ожидают проверки ${fmt(data.result?.stats?.pending || 0)}`, 'success');
  }

  function exportCsv() {
    renderDailyCheckCityScopeStatus();
    const headers = ['applied_city_scope', 'applied_city_filter', 'Аппарат', 'Полигон', 'Локация', 'Адрес', 'Координаты', 'Широта', 'Долгота', 'Статус', 'Первое попадание', 'Последняя сверка'];
    const rows = visibleItems.map((item) => [dailyCheckCityMeta.cityScopeLabel, dailyCheckCityMeta.cityFilter, item.displayNumber, item.polygon, item.placeName || item.name || '', item.address || '', formatCoords(item), item.lat ?? '', item.lon ?? '', item.status || '', item.firstSeen || '', item.lastSeen || '']);
    const csv = [headers, ...rows].map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `daily-check-${currentReport.date || new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function init() {
    try {
      setStatus('Загружаем настройки...', 'loading');
      if (!byId('dailyCheckCity')?.options?.length) await loadCities();
      await loadConfig();
      await loadReport();
    } catch (error) {
      setStatus(error.message || 'Ошибка загрузки', 'error');
    }
  }

  byId('dailyCheckRefreshBtn')?.addEventListener('click', init);
  byId('dailyCheckCity')?.addEventListener('change', init);
  byId('dailyCheckSaveBtn')?.addEventListener('click', () => saveConfig().catch((error) => setStatus(error.message, 'error')));
  byId('dailyCheckCollectBtn')?.addEventListener('click', () => collectNow().catch((error) => setStatus(error.message, 'error')));
  byId('dailyCheckSearch')?.addEventListener('input', () => { renderCards(currentReport); renderPolygonSummary(currentReport); renderPolygonDetails(currentReport); renderTable(); });
  byId('dailyCheckViewPolygon')?.addEventListener('change', () => { renderCards(currentReport); renderPolygonSummary(currentReport); renderPolygonDetails(currentReport); renderTable(); });
  byId('dailyCheckPolygonSummary')?.addEventListener('click', (event) => {
    const chip = event.target.closest?.('.daily-check-polygon-chip');
    const select = byId('dailyCheckViewPolygon');
    if (!chip || !select) return;
    select.value = select.value === chip.dataset.polygon ? '' : chip.dataset.polygon;
    renderCards(currentReport);
    renderPolygonSummary(currentReport);
    renderPolygonDetails(currentReport);
    renderTable();
  });
  byId('dailyCheckExportBtn')?.addEventListener('click', exportCsv);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
