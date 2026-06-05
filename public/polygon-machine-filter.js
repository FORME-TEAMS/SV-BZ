(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  const polygonLabel = (value) => String(value || '').replace(/\.geojson$/i, '');
  let currentResult = { machines: [], polygons: [] };

  function setStatus(text, type = '') {
    const el = byId('polygonMachineFilterStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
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
    return `<article class="daily-check-stat${tone ? ` is-${tone}` : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint || '')}</small></article>`;
  }
  function renderCards(result) {
    const wrap = byId('polygonMachineFilterCards');
    if (!wrap) return;
    wrap.innerHTML = [
      card('В файле', fmt(result.uploadedCount), 'номеров в колонке A'),
      card('В полигонах', fmt(result.matchedCount), `vendings: ${result.vendingsFile || '—'}`, 'good'),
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
    byId('polygonMachineFilterExportBtn').disabled = !machines.length;
    if (!body) return;
    if (!machines.length) {
      body.innerHTML = '<tr><td colspan="6">Совпадений внутри выбранных полигонов нет</td></tr>';
      return;
    }
    body.innerHTML = machines.map((item) => `<tr><td><b>${escapeHtml(item.displayNumber)}</b></td><td>${escapeHtml(polygonLabel(item.polygon))}</td><td>${escapeHtml(item.placeName || item.name || '—')}</td><td>${escapeHtml(item.address || '—')}</td><td>${escapeHtml(formatCoords(item))}</td><td>${escapeHtml(item.status || '—')}</td></tr>`).join('');
  }
  function renderResult(result) {
    currentResult = result || { machines: [], polygons: [] };
    renderCards(currentResult);
    renderBreakdown(currentResult);
    renderTable(currentResult);
  }
  async function loadPolygons() {
    const data = await apiJson('/api/polygon-machine-filter/polygons');
    renderPolygons(data.polygons || []);
    setStatus('Выберите полигоны и приложите файл с номерами', 'success');
  }
  async function runFilter() {
    const file = byId('polygonMachineFilterFile')?.files?.[0];
    const polygons = selectedPolygons();
    if (!polygons.length) throw new Error('Выберите хотя бы один полигон');
    if (!file) throw new Error('Прикрепите CSV/TXT файл с номерами в колонке A');
    const form = new FormData();
    polygons.forEach((polygon) => form.append('polygons', polygon));
    form.append('file', file);
    setStatus('Сверяем номера с vendings и полигонами...', 'loading');
    const result = await apiJson('/api/polygon-machine-filter/filter', { method: 'POST', body: form, timeout: 120000 });
    renderResult(result);
    setStatus(`Готово: внутри полигонов ${fmt(result.matchedCount)} из ${fmt(result.uploadedCount)}`, 'success');
  }
  function csvCell(value) { return `"${String(value ?? '').replace(/"/g, '""')}"`; }
  function exportCsv() {
    const headers = ['Аппарат', 'Полигон', 'Локация', 'Адрес', 'Координаты', 'Широта', 'Долгота', 'Статус'];
    const rows = (currentResult.machines || []).map((item) => [item.displayNumber, item.polygon, item.placeName || item.name || '', item.address || '', formatCoords(item), item.lat ?? '', item.lon ?? '', item.status || '']);
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `polygon-machine-filter-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  byId('polygonMachineFilterRunBtn')?.addEventListener('click', () => runFilter().catch((error) => setStatus(error.message, 'error')));
  byId('polygonMachineFilterExportBtn')?.addEventListener('click', exportCsv);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => loadPolygons().catch((error) => setStatus(error.message, 'error'))); else loadPolygons().catch((error) => setStatus(error.message, 'error'));
})();
