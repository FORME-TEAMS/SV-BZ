(() => {
  const byId = (id) => document.getElementById(id);
  const apiJson = (url, options = {}) => window.apiClient?.json ? window.apiClient.json(url, options) : fetch(url, options).then(async (res) => { const json = await res.json(); if (!res.ok) throw new Error(json.error || 'Ошибка запроса'); return json; });
  const fmt = (value, digits = 0) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  const escapeHtml = (value = '') => String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[c]));

  function setStatus(text, type = '') {
    const el = byId('airPolygonStatsStatus');
    if (!el) return;
    el.textContent = text || '';
    el.dataset.state = type;
  }


  function summarize(rows = []) {
    const totalStations = rows.reduce((sum, row) => sum + Number(row.totalStations || 0), 0);
    const filledCells = rows.reduce((sum, row) => sum + Number(row.filledCells || 0), 0);
    const emptyCells = rows.reduce((sum, row) => sum + Number(row.emptyCells || 0), 0);
    const totalCells = filledCells + emptyCells;
    const hasCellData = rows.length > 0 && rows.every((row) => Number.isFinite(row.filledCells) && Number.isFinite(row.emptyCells));
    const offlineWeight = rows.reduce((sum, row) => sum + Number(row.offlineStations || 0), 0);
    const hasOfflineData = rows.every((row) => !row.offlineStations || Number.isFinite(row.averageOfflineDays));
    const offlineDays = offlineWeight
      ? (hasOfflineData ? rows.reduce((sum, row) => sum + Number(row.averageOfflineDays || 0) * Number(row.offlineStations || 0), 0) / offlineWeight : null)
      : 0;
    return {
      polygons: rows.length,
      totalStations,
      averageFillPercent: hasCellData ? (totalCells ? (filledCells / totalCells) * 100 : 0) : null,
      availabilityPercent: totalStations ? rows.reduce((sum, row) => sum + (Number(row.availabilityPercent || 0) / 100) * Number(row.totalStations || 0), 0) / totalStations * 100 : 0,
      filledCells: hasCellData ? filledCells : null,
      emptyCells: hasCellData ? emptyCells : null,
      averageOfflineDays: offlineDays,
    };
  }

  function renderSummary(rows = []) {
    const el = byId('airPolygonStatsSummary');
    if (!el) return;
    const summary = summarize(rows);
    const cards = [
      ['Полигонов AIR', fmt(summary.polygons), 'GeoJSON-файлы в выборке', 'is-good'],
      ['Станций', fmt(summary.totalStations), 'Всего внутри полигонов', 'is-good'],
      ['Заполненность', `${fmt(summary.averageFillPercent, 2)}%`, 'Заполненные / все ячейки', 'is-warning'],
      ['Доступность OK', `${fmt(summary.availabilityPercent, 2)}%`, 'Доля станций со статусом OK', 'is-good'],
      ['Заполненные ячейки', fmt(summary.filledCells), 'Суммарно по AIR', 'is-good'],
      ['Пустые ячейки', fmt(summary.emptyCells), 'Суммарно по AIR', 'is-warning'],
      ['Дней не в сети', fmt(summary.averageOfflineDays, 1), 'Среднее для not_responding', 'is-danger'],
    ];
    el.innerHTML = cards.map(([label, value, hint, tone]) => `<article class="polygon-stat-card ${tone}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint)}</small></article>`).join('');
  }

  function renderRows(rows = []) {
    const body = byId('airPolygonStatsBody');
    if (!body) return;
    body.innerHTML = rows.map((row) => `
      <tr>
        <td><b>${escapeHtml(row.polygon)}</b></td>
        <td>${escapeHtml(window.Franchisees.label(row.sourceCity) || '—')} · ${escapeHtml(row.vendingsFile || '—')}</td>
        <td>${fmt(row.totalStations)}</td>
        <td>${fmt(row.averageFillPercent, 2)}%</td>
        <td>${fmt(row.availabilityPercent, 2)}%</td>
        <td>${fmt(row.filledCells)}</td>
        <td>${fmt(row.emptyCells)}</td>
        <td>${fmt(row.averageOfflineDays, 1)}</td>
      </tr>`).join('') || '<tr><td colspan="8">Нет станций в выбранных AIR-полигонах</td></tr>';
  }

  async function loadPolygons() {
    const data = await apiJson('/api/air-polygon-stats/polygons');
    const select = byId('airPolygonStatsPolygon');
    if (!select) return;
    const polygons = Array.isArray(data.polygons) ? data.polygons : [];
    select.innerHTML = '<option value="">Все полигоны AIR</option>' + polygons.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name.replace(/\.geojson$/i, ''))}</option>`).join('');
  }

  async function loadStats() {
    const city = byId('airPolygonStatsCity')?.value || '76663cd1-710b-490f-aabc-997660fee3f7';
    const polygon = byId('airPolygonStatsPolygon')?.value || '';
    const params = new URLSearchParams({ city });
    if (polygon) params.set('polygon', polygon);
    setStatus('Загружаем статистику...', 'loading');
    const data = await apiJson(`/api/air-polygon-stats/summary?${params.toString()}`);
    const rows = Array.isArray(data.stats) ? data.stats : [];
    renderSummary(rows);
    renderRows(rows);
    setStatus(`Готово: ${fmt(data.count)} полигонов, файл: ${data.vendingsFile || '—'}`, 'success');
  }

  byId('airPolygonStatsRefresh')?.addEventListener('click', () => loadStats().catch((error) => setStatus(error.message, 'error')));
  byId('airPolygonStatsCity')?.addEventListener('change', () => loadStats().catch((error) => setStatus(error.message, 'error')));
  byId('airPolygonStatsPolygon')?.addEventListener('change', () => loadStats().catch((error) => setStatus(error.message, 'error')));
  document.addEventListener('DOMContentLoaded', () => loadPolygons().then(loadStats).catch((error) => setStatus(error.message, 'error')));
})();

