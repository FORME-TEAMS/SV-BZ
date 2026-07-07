(() => {
  const byId = (id) => document.getElementById(id);
  const apiJson = (url, options = {}) => window.apiClient?.json ? window.apiClient.json(url, options) : fetch(url, options).then(async (res) => { const json = await res.json(); if (!res.ok) throw new Error(json.error || 'Ошибка запроса'); return json; });
  const fmt = (value, digits = 0) => Number(value || 0).toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const escapeHtml = (value = '') => String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' }[c]));

  function setStatus(text, type = '') {
    const el = byId('airPolygonStatsStatus');
    if (!el) return;
    el.textContent = text || '';
    el.dataset.state = type;
  }

  function renderRows(rows = []) {
    const body = byId('airPolygonStatsBody');
    if (!body) return;
    body.innerHTML = rows.map((row) => `
      <tr>
        <td><b>${escapeHtml(row.polygon)}</b></td>
        <td>${fmt(row.totalStations)}</td>
        <td>${fmt(row.averageFillPercent, 2)}%</td>
        <td>${fmt(row.availabilityPercent, 2)}%</td>
        <td>${fmt(row.filledCells)}</td>
        <td>${fmt(row.emptyCells)}</td>
        <td>${fmt(row.averageOfflineDays, 1)}</td>
      </tr>`).join('') || '<tr><td colspan="7">Нет станций в выбранных AIR-полигонах</td></tr>';
  }

  async function loadPolygons() {
    const data = await apiJson('/api/air-polygon-stats/polygons');
    const select = byId('airPolygonStatsPolygon');
    if (!select) return;
    const polygons = Array.isArray(data.polygons) ? data.polygons : [];
    select.innerHTML = '<option value="">Все полигоны AIR</option>' + polygons.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name.replace(/\.geojson$/i, ''))}</option>`).join('');
  }

  async function loadStats() {
    const city = byId('airPolygonStatsCity')?.value || 'Москва';
    const polygon = byId('airPolygonStatsPolygon')?.value || '';
    const params = new URLSearchParams({ city });
    if (polygon) params.set('polygon', polygon);
    setStatus('Загружаем статистику...', 'loading');
    const data = await apiJson(`/api/air-polygon-stats/summary?${params.toString()}`);
    renderRows(Array.isArray(data.stats) ? data.stats : []);
    setStatus(`Готово: ${fmt(data.count)} полигонов, файл: ${data.vendingsFile || '—'}`, 'success');
  }

  byId('airPolygonStatsRefresh')?.addEventListener('click', () => loadStats().catch((error) => setStatus(error.message, 'error')));
  byId('airPolygonStatsCity')?.addEventListener('change', () => loadStats().catch((error) => setStatus(error.message, 'error')));
  byId('airPolygonStatsPolygon')?.addEventListener('change', () => loadStats().catch((error) => setStatus(error.message, 'error')));
  document.addEventListener('DOMContentLoaded', () => loadPolygons().then(loadStats).catch((error) => setStatus(error.message, 'error')));
})();
