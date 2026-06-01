(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  const normalize = (value) => String(value || '').trim().toLowerCase();
  let currentReport = { items: [], touched: [], stats: {} };
  let visibleItems = [];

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

  function selectedPolygons() {
    return Array.from(byId('dailyCheckPolygons')?.selectedOptions || []).map((option) => option.value).filter(Boolean);
  }

  function renderPolygons(polygons, selected) {
    const select = byId('dailyCheckPolygons');
    if (!select) return;
    const selectedSet = new Set(selected || []);
    select.innerHTML = (polygons || []).map((polygon) => `<option value="${escapeHtml(polygon.name)}" ${selectedSet.has(polygon.name) ? 'selected' : ''}>${escapeHtml(polygon.name)}</option>`).join('');
  }

  function card(label, value, hint, tone = '') {
    return `<article class="daily-check-stat${tone ? ` is-${tone}` : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint || '')}</small></article>`;
  }

  function renderCards(report) {
    const stats = report.stats || {};
    const cards = byId('dailyCheckCards');
    if (!cards) return;
    cards.innerHTML = [
      card('Не трогали', fmt(stats.pending ?? (report.items || []).length), 'останутся в отчёте на 21:00', 'warning'),
      card('Удалено по операциям', fmt(stats.touched ?? (report.touched || []).length), 'по аппаратам была активность', 'good'),
      card('Полигонов', fmt(stats.selectedPolygons || selectedPolygons().length), 'активная выборка'),
      card('Файл аппаратов', report.vendingsFile || '—', 'самый свежий vendings_map_export_ru*.csv'),
      card('Файл операций', report.operationsFile || '—', 'самый свежий operations_export_*.csv')
    ].join('');
  }

  function renderTable() {
    const body = byId('dailyCheckTableBody');
    const counter = byId('dailyCheckVisibleCount');
    const query = normalize(byId('dailyCheckSearch')?.value);
    visibleItems = (currentReport.items || []).filter((item) => !query || [item.displayNumber, item.polygon, item.placeName, item.address, item.name, item.status].some((value) => normalize(value).includes(query)));
    if (counter) counter.textContent = `${fmt(visibleItems.length)} аппаратов`;
    if (!body) return;
    if (!visibleItems.length) {
      body.innerHTML = '<tr><td colspan="6">Нет аппаратов без взаимодействий</td></tr>';
      return;
    }
    body.innerHTML = visibleItems.map((item) => `<tr><td><b>${escapeHtml(item.displayNumber)}</b><small>${escapeHtml(item.status || '')}</small></td><td>${escapeHtml(item.polygon)}</td><td>${escapeHtml(item.placeName || item.name || '—')}</td><td>${escapeHtml(item.address || '—')}</td><td>${escapeHtml(formatDate(item.firstSeen))}</td><td>${escapeHtml(formatDate(item.lastSeen))}</td></tr>`).join('');
  }

  function renderReport(report) {
    currentReport = report || { items: [], touched: [], stats: {} };
    renderCards(currentReport);
    renderTable();
  }

  async function loadConfig() {
    const data = await apiJson('/api/daily-check/config');
    renderPolygons(data.polygons || [], data.config?.selectedPolygons || []);
    const active = byId('dailyCheckActive');
    if (active) active.checked = data.config?.active !== false;
    return data;
  }

  async function loadReport() {
    const report = await apiJson('/api/daily-check/report');
    renderReport(report);
    setStatus(`Отчёт за ${report.date || 'сегодня'} обновлён`, 'success');
  }

  async function saveConfig() {
    setStatus('Сохраняем выбор...', 'loading');
    const result = await apiJson('/api/daily-check/config', { method: 'PUT', body: { selectedPolygons: selectedPolygons(), active: byId('dailyCheckActive')?.checked !== false } });
    setStatus(`Сохранено полигонов: ${fmt(result.config?.selectedPolygons?.length || 0)}`, 'success');
  }

  async function collectNow() {
    setStatus('Собираем статистику сейчас...', 'loading');
    const data = await apiJson('/api/daily-check/collect', { method: 'POST' });
    renderReport(data.result);
    setStatus(`Сбор завершён: ожидают проверки ${fmt(data.result?.stats?.pending || 0)}`, 'success');
  }

  function exportCsv() {
    const headers = ['Аппарат', 'Полигон', 'Локация', 'Адрес', 'Статус', 'Первое попадание', 'Последняя сверка'];
    const rows = visibleItems.map((item) => [item.displayNumber, item.polygon, item.placeName || item.name || '', item.address || '', item.status || '', item.firstSeen || '', item.lastSeen || '']);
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
      await loadConfig();
      await loadReport();
    } catch (error) {
      setStatus(error.message || 'Ошибка загрузки', 'error');
    }
  }

  byId('dailyCheckRefreshBtn')?.addEventListener('click', init);
  byId('dailyCheckSaveBtn')?.addEventListener('click', () => saveConfig().catch((error) => setStatus(error.message, 'error')));
  byId('dailyCheckCollectBtn')?.addEventListener('click', () => collectNow().catch((error) => setStatus(error.message, 'error')));
  byId('dailyCheckSearch')?.addEventListener('input', renderTable);
  byId('dailyCheckExportBtn')?.addEventListener('click', exportCsv);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
