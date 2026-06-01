(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  const pct = (value) => `${Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const normalize = (value) => String(value || '').trim().toLowerCase();
  let currentMachines = [];
  let visibleMachines = [];
  const METRIC_LIMITS = {
    availabilityPercent: { direction: 'min', danger: 93, warning: 94, good: 95, label: 'норма 93% / 94% / 95%' },
    emptyPercent: { direction: 'max', danger: 1.2, warning: 1, good: 0.6, label: 'норма 1,20% / 1% / 0,60%' },
    fullPercent: { direction: 'max', danger: 10, warning: 7, good: 5, label: 'норма 10% / 7% / 5%' }
  };

  function setStatus(text, type = '') {
    const el = byId('polygonStatsStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
  }

  function metricTone(metric, value) {
    const limits = METRIC_LIMITS[metric];
    const current = Number(value || 0);
    if (!limits) return '';
    if (limits.direction === 'min') {
      if (current < limits.danger) return 'danger';
      if (current < limits.good) return 'warning';
      return 'good';
    }
    if (current > limits.danger) return 'danger';
    if (current > limits.good) return 'warning';
    return 'good';
  }

  function metricHint(metric, baseHint) {
    const limits = METRIC_LIMITS[metric];
    return [baseHint, limits?.label].filter(Boolean).join(' · ');
  }

  function statCard(label, value, hint, tone = '') {
    const toneClass = tone ? ` is-${tone}` : '';
    return `<article class="polygon-stat-card${toneClass}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint || '')}</small></article>`;
  }

  function normalizeVendingType(value) {
    return normalize(value).replace(/[\s.()[\]{}\-]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  }

  function isExcludedVendingType(item) {
    const type = normalizeVendingType(item?.vendingType);
    return type === 'ldx' || type === 'nas_rus' || type === 'nasrus';
  }

  function isExcludedStatus(item) {
    return normalize(item?.status) === 'not_responding';
  }

  function renderSummary(data) {
    const stats = data.stats || {};
    const excluded = stats.excluded || {};
    const cards = byId('polygonStatsCards');
    if (cards) {
      cards.innerHTML = [
        statCard('Всего аппаратов', fmt(stats.total), data.selectedPolygon || 'Все полигоны'),
        statCard('Доступность', pct(stats.availabilityPercent), metricHint('availabilityPercent', `${fmt(stats.online)} ok / ${fmt(stats.availabilityTotal ?? stats.total)} всего`), metricTone('availabilityPercent', stats.availabilityPercent)),
        statCard('Пустые', pct(stats.emptyPercent), metricHint('emptyPercent', `${fmt(stats.empty)} с запыленностью 0%`), metricTone('emptyPercent', stats.emptyPercent)),
        statCard('Полные', pct(stats.fullPercent), metricHint('fullPercent', `${fmt(stats.full)} с запыленностью 100%`), metricTone('fullPercent', stats.fullPercent)),
        statCard('Исключено', fmt((excluded.vendingType || 0) + (excluded.notResponding || 0) + (excluded.machinePrefix || 0) + (excluded.hiddenLocation || 0)), `VendingType: ${fmt(excluded.vendingType)}, not_responding: ${fmt(excluded.notResponding)}, ldx/LDX/nas_rus: ${fmt(excluded.machinePrefix)}, @: ${fmt(excluded.hiddenLocation)}`),
        statCard('Вне полигона', fmt(excluded.outsidePolygon || 0), `Файл: ${data.vendingsFile || '—'}`)
      ].join('');
    }
    currentMachines = Array.isArray(data.machines) ? data.machines.filter((item) => !isExcludedVendingType(item) && !isExcludedStatus(item)) : [];
    applyMachineFilters();
    const limitNote = data.listLimit?.applied ? ` · показаны первые ${fmt(data.listLimit.returned)} из ${fmt(data.listLimit.total)} без выбранного полигона` : '';
    setStatus(`Готово: ${fmt(stats.total)} аппаратов, файл ${data.vendingsFile || '—'}${limitNote}`, 'success');
  }

  function locationText(item) {
    const parts = [item.placeName || ''];
    if (item.address && !normalize(item.placeName).includes(normalize(item.address))) parts.push(item.address);
    return parts.filter(Boolean).join(' · ');
  }

  function machineState(item) {
    if (item.isEmpty) return 'Пустой';
    if (item.isFull) return 'Полный';
    return 'Частично заполнен';
  }

  function machineMatchesFilter(item, filter) {
    if (filter === 'online') return item.status === 'ok';
    if (filter === 'offline') return item.status === 'not_responding';
    if (filter === 'empty') return item.isEmpty;
    if (filter === 'full') return item.isFull;
    if (filter === 'partial') return !item.isEmpty && !item.isFull;
    return true;
  }

  function sortMachines(machines, sortMode) {
    const copy = [...machines];
    const dust = (item) => Number.isFinite(Number(item.dustPercent)) ? Number(item.dustPercent) : -1;
    if (sortMode === 'dustDesc') return copy.sort((a, b) => dust(b) - dust(a));
    if (sortMode === 'dustAsc') return copy.sort((a, b) => dust(a) - dust(b));
    if (sortMode === 'status') return copy.sort((a, b) => normalize(a.status).localeCompare(normalize(b.status), 'ru'));
    return copy.sort((a, b) => normalize(a.displayNumber).localeCompare(normalize(b.displayNumber), 'ru', { numeric: true }));
  }

  function applyMachineFilters() {
    const query = normalize(byId('polygonStatsSearch')?.value || '');
    const stateFilter = byId('polygonStatsStateFilter')?.value || 'all';
    const sortMode = byId('polygonStatsSort')?.value || 'displayNumber';
    const filtered = currentMachines.filter((item) => {
      if (!machineMatchesFilter(item, stateFilter)) return false;
      if (!query) return true;
      return [item.lat, item.lon, locationText(item), item.displayNumber, item.name, item.status, machineState(item)].some((field) => normalize(field).includes(query));
    });
    visibleMachines = sortMachines(filtered, sortMode);
    renderTable(visibleMachines);
  }

  function setVisibleCount(count) {
    const counter = byId('polygonStatsVisibleCount');
    if (counter) counter.textContent = `${fmt(count)} из ${fmt(currentMachines.length)} аппаратов`;
  }

  function renderTable(machines) {
    const table = byId('polygonStatsTable');
    if (!table) return;
    setVisibleCount(machines.length);
    if (!machines.length) {
      table.innerHTML = '<tbody><tr><td>По выбранному полигону аппараты не найдены</td></tr></tbody>';
      return;
    }
    table.innerHTML = `<thead><tr><th>Широта</th><th>Долгота</th><th>Локация</th><th>Аппарат</th><th>Название</th><th>Статус</th><th>Свободные ячейки</th><th>Всего ячеек</th><th>Запыленность</th><th>Состояние</th></tr></thead><tbody>${machines.map((item) => {
      const state = machineState(item);
      const rowClass = item.status === 'ok' ? 'is-online' : item.status === 'not_responding' ? 'is-offline' : '';
      return `<tr class="${rowClass}"><td>${Number.isFinite(Number(item.lat)) ? item.lat : '—'}</td><td>${Number.isFinite(Number(item.lon)) ? item.lon : '—'}</td><td>${escapeHtml(locationText(item) || '—')}</td><td>${escapeHtml(item.displayNumber)}</td><td>${escapeHtml(item.name || '')}</td><td>${escapeHtml(item.status || '—')}</td><td>${fmt(item.freeCells)}</td><td>${fmt(item.totalCells)}</td><td>${item.dustPercent === null ? '—' : pct(item.dustPercent)}</td><td>${state}</td></tr>`;
    }).join('')}</tbody>`;
  }

  function csvCell(value) {
    const raw = String(value ?? '');
    const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  function exportVisibleCsv() {
    const rows = [['Широта', 'Долгота', 'Локация', 'Аппарат', 'Название', 'Статус', 'Свободные ячейки', 'Всего ячеек', 'Запыленность', 'Состояние']];
    visibleMachines.forEach((item) => rows.push([
      item.lat ?? '',
      item.lon ?? '',
      locationText(item),
      item.displayNumber,
      item.name || '',
      item.status || '',
      item.freeCells ?? '',
      item.totalCells ?? '',
      item.dustPercent === null ? '' : item.dustPercent,
      machineState(item)
    ]));
    const csv = rows.map((row) => row.map(csvCell).join(';')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `polygon-stats-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function loadPolygons() {
    const select = byId('polygonStatsSelect');
    if (!select) return;
    const data = await apiJson('/api/polygon-stats/polygons');
    const current = select.value;
    select.innerHTML = '<option value="">Все полигоны</option>' + (data.polygons || []).map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    if (current) select.value = current;
  }

  async function loadSummary() {
    try {
      setStatus('Считаем статистику по vendings.csv...', 'loading');
      const polygon = byId('polygonStatsSelect')?.value || '';
      const params = new URLSearchParams();
      if (polygon) params.set('polygon', polygon);
      const data = await apiJson(`/api/polygon-stats/summary${params.toString() ? `?${params.toString()}` : ''}`);
      renderSummary(data);
    } catch (error) {
      setStatus(error.message || 'Не удалось загрузить статистику', 'error');
      currentMachines = [];
      visibleMachines = [];
      renderTable([]);
    }
  }

  async function initPolygonStats() {
    try {
      await loadPolygons();
      await loadSummary();
    } catch (error) {
      setStatus(error.message || 'Не удалось загрузить список полигонов', 'error');
    }
    byId('polygonStatsSelect')?.addEventListener('change', loadSummary);
    byId('polygonStatsRefreshBtn')?.addEventListener('click', loadSummary);
    byId('polygonStatsSearch')?.addEventListener('input', applyMachineFilters);
    byId('polygonStatsStateFilter')?.addEventListener('change', applyMachineFilters);
    byId('polygonStatsSort')?.addEventListener('change', applyMachineFilters);
    byId('polygonStatsExportBtn')?.addEventListener('click', exportVisibleCsv);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPolygonStats); else initPolygonStats();
})();
