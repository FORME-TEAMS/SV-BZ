(function(){
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const fmt = (value) => Number(value || 0).toLocaleString('ru-RU');
  const pct = (value) => `${Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const METRIC_LIMITS = {
    availabilityPercent: { direction: 'min', danger: 93, warning: 94, good: 95, label: 'норма 93% / 94% / 95%', title: 'Доступность' },
    emptyPercent: { direction: 'max', danger: 1.2, warning: 1, good: 0.6, label: 'норма 1,20% / 1% / 0,60%', title: 'Пустые' },
    fullPercent: { direction: 'max', danger: 10, warning: 7, good: 5, label: 'норма 10% / 7% / 5%', title: 'Полные' }
  };
  const WEEKDAY_LABELS = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];
  const CHART_METRICS = [
    { key: 'availabilityPercent', label: 'Доступность', className: 'is-availability', color: '#2563eb' },
    { key: 'emptyPercent', label: 'Пустые', className: 'is-empty', color: '#f59e0b' },
    { key: 'fullPercent', label: 'Полные', className: 'is-full', color: '#dc2626' }
  ];
  let currentSummary = null;
  let currentHistory = [];
  let currentMonthlyAverage = null;
  let currentMachines = [];
  let visibleMachines = [];
  let problemOnly = false;
  const normalize = (value) => String(value || '').trim().toLowerCase();
  const polygonLabel = (value) => String(value || '').replace(/\.geojson$/i, '');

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

  function trendFor(metric) {
    if (currentHistory.length < 2) return { className: 'is-flat', icon: '—', text: 'нет прошлых срезов' };
    const last = currentHistory[currentHistory.length - 1]?.stats || {};
    const prev = currentHistory[currentHistory.length - 2]?.stats || {};
    const delta = Number(last[metric] || 0) - Number(prev[metric] || 0);
    if (Math.abs(delta) < 0.01) return { className: 'is-flat', icon: '→', text: 'без изменений' };
    const rises = delta > 0;
    const goodWhenUp = METRIC_LIMITS[metric]?.direction === 'min';
    const tone = rises === goodWhenUp ? 'good' : 'danger';
    return { className: `is-${tone}`, icon: rises ? '↗' : '↘', text: `${rises ? 'растёт' : 'падает'} на ${pct(Math.abs(delta))}` };
  }

  function statCard(metric, label, value, hint, tone = '') {
    const trend = trendFor(metric);
    const toneClass = tone ? ` is-${tone}` : '';
    return `<article class="polygon-stat-card${toneClass}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint || '')}</small><em class="polygon-trend ${trend.className}">${trend.icon} ${escapeHtml(trend.text)}</em></article>`;
  }

  function metricDelta(metric) {
    if (currentHistory.length < 2) return { delta: 0, hasPrevious: false };
    const last = currentHistory[currentHistory.length - 1]?.stats || {};
    const prev = currentHistory[currentHistory.length - 2]?.stats || {};
    return { delta: Number(last[metric] || 0) - Number(prev[metric] || 0), hasPrevious: true };
  }

  function criticalCount(stats = {}) {
    return Number(stats.empty || 0) + Number(stats.full || 0) + Number(stats.notResponding || 0);
  }

  function isMetricWorse(metric, delta) {
    if (Math.abs(delta) < 0.01) return false;
    return METRIC_LIMITS[metric]?.direction === 'min' ? delta < 0 : delta > 0;
  }

  function operatorKpiCard(label, value, hint, tone = 'flat') {
    return `<article class="polygon-stats-operator-card is-${tone}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint)}</small></article>`;
  }

  function renderOperatorDashboard(data) {
    const el = byId('polygonStatsOperatorKpis');
    if (!el) return;
    const stats = data?.stats || {};
    const availability = metricDelta('availabilityPercent');
    const full = metricDelta('fullPercent');
    const empty = metricDelta('emptyPercent');
    el.innerHTML = [
      operatorKpiCard('Критичные аппараты', fmt(criticalCount(stats)), `пустые ${fmt(stats.empty)} · полные ${fmt(stats.full)} · не отвечают ${fmt(stats.notResponding)}`, criticalCount(stats) ? 'danger' : 'good'),
      operatorKpiCard('Падение доступности', availability.hasPrevious && availability.delta < -0.01 ? pct(Math.abs(availability.delta)) : 'нет', availability.hasPrevious ? `${availability.delta < 0 ? 'минус' : 'плюс'} ${pct(Math.abs(availability.delta))} к прошлому срезу` : 'нужен прошлый срез', isMetricWorse('availabilityPercent', availability.delta) ? 'danger' : 'good'),
      operatorKpiCard('Рост полных', full.hasPrevious && full.delta > 0.01 ? pct(full.delta) : 'нет', full.hasPrevious ? `${full.delta > 0 ? 'плюс' : 'минус'} ${pct(Math.abs(full.delta))} к прошлому срезу` : 'нужен прошлый срез', isMetricWorse('fullPercent', full.delta) ? 'danger' : 'good'),
      operatorKpiCard('Рост пустых', empty.hasPrevious && empty.delta > 0.01 ? pct(empty.delta) : 'нет', empty.hasPrevious ? `${empty.delta > 0 ? 'плюс' : 'минус'} ${pct(Math.abs(empty.delta))} к прошлому срезу` : 'нужен прошлый срез', isMetricWorse('emptyPercent', empty.delta) ? 'danger' : 'good')
    ].join('');
  }

  function renderWorseningBlock() {
    const el = byId('polygonStatsWorseningList');
    if (!el) return;
    if (currentHistory.length < 2) {
      el.innerHTML = '<p class="polygon-stats-empty-note">Пока нет прошлого среза — ухудшения появятся после следующей ежедневной записи.</p>';
      return;
    }
    const rows = CHART_METRICS.map((metric) => {
      const { delta } = metricDelta(metric.key);
      const worse = isMetricWorse(metric.key, delta);
      return { ...metric, delta, worse };
    }).filter((item) => item.worse);
    if (!rows.length) {
      el.innerHTML = '<p class="polygon-stats-empty-note is-good">Ухудшений относительно прошлого дня нет — можно смотреть таблицу только при необходимости.</p>';
      return;
    }
    el.innerHTML = rows.map((item) => `<article class="is-danger"><b>${escapeHtml(item.label)}</b><span>${item.delta > 0 ? '+' : '−'}${pct(Math.abs(item.delta))}</span><small>${item.key === 'availabilityPercent' ? 'доступность снизилась' : `${escapeHtml(item.label.toLowerCase())} выросли`}</small></article>`).join('');
  }

  function renderPolygonMiniCards(data) {
    const el = byId('polygonStatsPolygonCards');
    if (!el) return;
    const rows = Array.isArray(data?.polygonBreakdown) ? data.polygonBreakdown : [];
    if (!rows.length) {
      el.innerHTML = '<p class="polygon-stats-empty-note">Нет сохранённых полигонов для мини-сводки.</p>';
      return;
    }
    el.innerHTML = rows.map((row) => {
      const stats = row.stats || {};
      const critical = criticalCount(stats);
      const tone = critical ? 'danger' : metricTone('availabilityPercent', stats.availabilityPercent);
      const active = String(row.polygon || '') === String(data.selectedPolygon || '');
      return `<button type="button" class="polygon-stats-mini-polygon is-${tone}${active ? ' is-active' : ''}" data-polygon="${escapeHtml(row.polygon || '')}"><b>${escapeHtml(polygonLabel(row.label || row.polygon))}</b><span>${fmt(critical)} критичных</span><small>${pct(stats.availabilityPercent)} доступность · ${fmt(stats.total)} аппаратов</small><em>Пустые ${fmt(stats.empty)} · полные ${fmt(stats.full)}</em></button>`;
    }).join('');
    el.querySelectorAll('[data-polygon]').forEach((button) => button.addEventListener('click', () => {
      const select = byId('polygonStatsSelect');
      if (!select) return;
      select.value = button.dataset.polygon || '';
      loadSummary();
    }));
  }

  function renderCards(data) {
    const stats = data.stats || {};
    const excluded = stats.excluded || {};
    const cards = byId('polygonStatsCards');
    if (!cards) return;
    cards.innerHTML = [
      statCard('total', 'Всего аппаратов', fmt(stats.total), data.selectedPolygon ? polygonLabel(data.selectedPolygon) : 'Все полигоны'),
      statCard('availabilityPercent', 'Доступность', pct(stats.availabilityPercent), metricHint('availabilityPercent', `${fmt(stats.online)} ok / ${fmt(stats.availabilityTotal ?? stats.total)} всего`), metricTone('availabilityPercent', stats.availabilityPercent)),
      statCard('emptyPercent', 'Пустые', pct(stats.emptyPercent), metricHint('emptyPercent', `${fmt(stats.empty)} с запыленностью 0%`), metricTone('emptyPercent', stats.emptyPercent)),
      statCard('fullPercent', 'Полные', pct(stats.fullPercent), metricHint('fullPercent', `${fmt(stats.full)} с запыленностью 100%`), metricTone('fullPercent', stats.fullPercent)),
      statCard('excluded', 'Исключено', fmt((excluded.vendingType || 0) + (excluded.notResponding || 0) + (excluded.machinePrefix || 0) + (excluded.taxi || 0) + (excluded.webArena || 0) + (excluded.hiddenLocation || 0)), `VendingType: ${fmt(excluded.vendingType)}, not_responding: ${fmt(excluded.notResponding)}, ldx/LDX/nas_rus: ${fmt(excluded.machinePrefix)}, Такси: ${fmt(excluded.taxi)}, ВЭБ Арена из доступности: ${fmt(excluded.webArena)}, @: ${fmt(excluded.hiddenLocation)}`),
      statCard('outsidePolygon', 'Вне полигона', fmt(excluded.outsidePolygon || 0), `Файл: ${data.vendingsFile || '—'}`)
    ].join('');
  }

  function chartPoint(index, total, value, width, height, left = 32, right = 24, top = 18, bottom = 34) {
    const usableWidth = width - left - right;
    const usableHeight = height - top - bottom;
    const x = total <= 1 ? left + usableWidth / 2 : left + (index * usableWidth) / (total - 1);
    const y = top + (100 - Number(value || 0)) * usableHeight / 100;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }

  function renderLineChart() {
    const el = byId('polygonStatsLineChart');
    const counter = byId('polygonStatsHistoryCount');
    const rows = currentHistory.slice(-30);
    if (counter) counter.textContent = `${fmt(rows.length)} из 30 дней`;
    if (!el) return;
    if (!rows.length) {
      el.innerHTML = '<div class="polygon-stats-empty">История появится после ежедневной записи статистики в 15:00.</div>';
      return;
    }
    const w = 960;
    const h = 220;
    const left = 32;
    const right = 24;
    const top = 18;
    const bottom = 34;
    const chartBottom = h - bottom;
    const usableWidth = w - left - right;
    const step = rows.length <= 1 ? usableWidth : usableWidth / rows.length;
    const barWidth = Math.max(8, Math.min(18, step * 0.34));
    const yFor = (value) => Number(chartPoint(0, 1, value, w, h, left, right, top, bottom).split(',')[1]);
    const xFor = (index) => rows.length <= 1 ? left + usableWidth / 2 : left + step * index + step / 2;
    const bars = rows.map((item, index) => {
      const stats = item.stats || {};
      const x = xFor(index);
      const emptyTop = yFor(stats.emptyPercent);
      const fullTop = yFor(stats.fullPercent);
      const emptyHeight = Math.max(2, chartBottom - emptyTop);
      const fullHeight = Math.max(2, chartBottom - fullTop);
      return `<g class="month-bars"><rect class="month-bar is-empty" x="${(x - barWidth - 1).toFixed(1)}" y="${(chartBottom - emptyHeight).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${emptyHeight.toFixed(1)}"><title>Пустые: ${pct(stats.emptyPercent)} · ${item.snapshotDate}</title></rect><rect class="month-bar is-full" x="${(x + 1).toFixed(1)}" y="${(chartBottom - fullHeight).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${fullHeight.toFixed(1)}"><title>Полные: ${pct(stats.fullPercent)} · ${item.snapshotDate}</title></rect></g>`;
    }).join('');
    const labels = rows.map((item, index) => index % Math.ceil(rows.length / 8 || 1) === 0 ? `<text x="${xFor(index).toFixed(1)}" y="${h - 10}" text-anchor="middle">${escapeHtml(String(item.snapshotDate || '').slice(5))}</text>` : '').join('');
    const lines = CHART_METRICS.map((metric) => {
      const points = rows.map((item, index) => chartPoint(index, rows.length, item.stats?.[metric.key], w, h, left, right, top, bottom)).join(' ');
      const dots = rows.map((item, index) => {
        const [cx, cy] = chartPoint(index, rows.length, item.stats?.[metric.key], w, h, left, right, top, bottom).split(',');
        return `<circle class="month-dot ${metric.className}" cx="${cx}" cy="${cy}" r="2.6" fill="${metric.color}"><title>${metric.label}: ${pct(item.stats?.[metric.key])} · ${item.snapshotDate}</title></circle>`;
      }).join('');
      return `<g class="month-line"><polyline class="${metric.className}" points="${points}" fill="none" stroke="${metric.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${dots}</g>`;
    }).join('');
    el.innerHTML = `<svg class="polygon-stats-month-chart" viewBox="0 0 ${w} ${h}" aria-hidden="true"><g class="grid"><line x1="${left}" x2="${w - right}" y1="${top}" y2="${top}"/><line x1="${left}" x2="${w - right}" y1="${(top + (chartBottom - top) / 2).toFixed(1)}" y2="${(top + (chartBottom - top) / 2).toFixed(1)}"/><line x1="${left}" x2="${w - right}" y1="${chartBottom}" y2="${chartBottom}"/></g>${bars}${lines}<g class="labels">${labels}</g></svg>`;
  }


  function weekdayLabel(snapshotDate) {
    const date = new Date(`${snapshotDate}T00:00:00`);
    if (Number.isNaN(date.getTime())) return '—';
    return WEEKDAY_LABELS[date.getDay()] || '—';
  }

  function averageMetric(rows, key) {
    if (!rows.length) return 0;
    const sum = rows.reduce((acc, row) => acc + Number(row.stats?.[key] || 0), 0);
    return Number((sum / rows.length).toFixed(2));
  }

  function averageCount(rows, key) {
    if (!rows.length) return 0;
    const sum = rows.reduce((acc, row) => acc + Number(row.stats?.[key] || 0), 0);
    return Math.round(sum / rows.length);
  }

  function weeklyDeltaClass(metric, current, average) {
    const delta = Number(current || 0) - Number(average || 0);
    if (Math.abs(delta) < 0.01) return { className: 'is-flat', text: 'как среднее' };
    const goodWhenUp = METRIC_LIMITS[metric]?.direction === 'min';
    const isGood = delta > 0 ? goodWhenUp : !goodWhenUp;
    return { className: isGood ? 'is-good' : 'is-danger', text: `${delta > 0 ? '+' : '−'}${pct(Math.abs(delta))} к среднему` };
  }

  function renderWeeklyAverage() {
    const el = byId('polygonStatsWeeklyAverage');
    const rangeEl = byId('polygonStatsWeeklyRange');
    if (!el) return;
    const rows = currentHistory.slice(-7);
    if (!rows.length) {
      if (rangeEl) rangeEl.textContent = 'нет срезов';
      el.innerHTML = '<div class="polygon-stats-empty">Нужно минимум несколько ежедневных срезов, чтобы показать среднее за 7 дней.</div>';
      return;
    }
    const first = rows[0];
    const last = rows[rows.length - 1];
    if (rangeEl) rangeEl.textContent = `${weekdayLabel(first.snapshotDate)} ${first.snapshotDate || '—'} — ${weekdayLabel(last.snapshotDate)} ${last.snapshotDate || '—'}`;
    const averages = {
      total: averageCount(rows, 'total'),
      availabilityPercent: averageMetric(rows, 'availabilityPercent'),
      emptyPercent: averageMetric(rows, 'emptyPercent'),
      fullPercent: averageMetric(rows, 'fullPercent')
    };
    const current = currentSummary?.stats || last.stats || {};
    const dayPills = rows.map((row) => {
      const stats = row.stats || {};
      return `<span><b>${weekdayLabel(row.snapshotDate)}</b><small>${escapeHtml(String(row.snapshotDate || '').slice(5))}</small><em>${pct(stats.availabilityPercent)}</em></span>`;
    }).join('');
    const metricCards = [
      ['availabilityPercent', 'Доступность', pct(averages.availabilityPercent), 'среднее online за 7 дней'],
      ['emptyPercent', 'Пустые', pct(averages.emptyPercent), 'средний процент пустых'],
      ['fullPercent', 'Полные', pct(averages.fullPercent), 'средний процент полных'],
      ['total', 'Аппараты', fmt(averages.total), 'среднее количество в срезе']
    ].map(([key, label, value, hint]) => {
      const delta = key === 'total'
        ? { className: 'is-flat', text: `${rows.length} из 7 срезов` }
        : weeklyDeltaClass(key, current[key], averages[key]);
      return `<article><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint)}</small><em class="polygon-trend ${delta.className}">${escapeHtml(delta.text)}</em></article>`;
    }).join('');
    el.innerHTML = `<div class="polygon-stats-week-days">${dayPills}</div><div class="polygon-stats-week-metrics">${metricCards}</div>`;
  }


  function renderMonthlyAverage() {
    const el = byId('polygonStatsMonthlyAverage');
    const rangeEl = byId('polygonStatsMonthlyRange');
    if (!el) return;
    const average = currentMonthlyAverage?.average;
    if (!average) {
      if (rangeEl) rangeEl.textContent = 'сформируется 1 числа';
      el.innerHTML = '<div class="polygon-stats-empty">Средний показатель за месяц появится после автоматического формирования 1 числа.</div>';
      return;
    }
    const stats = average.stats || {};
    if (rangeEl) rangeEl.textContent = `${currentMonthlyAverage.month || 'месяц'} · ${fmt(average.sampleCount)} срезов`;
    const cards = [
      ['availabilityPercent', 'Доступность', pct(stats.availabilityPercent), `${fmt(stats.online)} ok / ${fmt(stats.availabilityTotal)} всего`],
      ['emptyPercent', 'Пустые', pct(stats.emptyPercent), `${fmt(stats.empty)} в среднем`],
      ['fullPercent', 'Полные', pct(stats.fullPercent), `${fmt(stats.full)} в среднем`],
      ['total', 'Аппараты', fmt(stats.total), 'среднее количество за месяц']
    ].map(([key, label, value, hint]) => {
      const tone = key === 'total' ? '' : metricTone(key, stats[key]);
      return `<article class="${tone ? `is-${tone}` : ''}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint)}</small></article>`;
    }).join('');
    el.innerHTML = `<div class="polygon-stats-month-metrics">${cards}</div>`;
  }

  function renderDonut(data) {
    const el = byId('polygonStatsDonut');
    if (!el) return;
    const stats = data.stats || {};
    const total = Math.max(1, Number(stats.total || 0));
    const empty = Number(stats.empty || 0);
    const full = Number(stats.full || 0);
    const partial = Math.max(0, total - empty - full);
    const emptyDeg = empty / total * 360;
    const fullDeg = full / total * 360;
    el.innerHTML = `<div class="polygon-stats-donut" style="--empty:${emptyDeg}deg;--full:${fullDeg}deg"></div><div class="polygon-stats-donut-list"><span><i class="is-empty"></i>Пустые: <b>${fmt(empty)}</b></span><span><i class="is-full"></i>Полные: <b>${fmt(full)}</b></span><span><i class="is-partial"></i>Остальные: <b>${fmt(partial)}</b></span></div>`;
  }

  function renderBars() {
    const el = byId('polygonStatsBars');
    if (!el) return;
    if (!currentHistory.length) {
      el.innerHTML = '<div class="polygon-stats-empty">Пока нет сохранённых ежедневных срезов.</div>';
      return;
    }
    el.innerHTML = currentHistory.slice(-10).reverse().map((item) => {
      const stats = item.stats || {};
      return `<article><b>${escapeHtml(item.snapshotDate)}</b><div><span class="is-availability" style="width:${Math.min(100, Number(stats.availabilityPercent || 0))}%"></span></div><small>Доступность ${pct(stats.availabilityPercent)}</small><div><span class="is-empty" style="width:${Math.min(100, Number(stats.emptyPercent || 0))}%"></span></div><small>Пустые ${pct(stats.emptyPercent)}</small><div><span class="is-full" style="width:${Math.min(100, Number(stats.fullPercent || 0))}%"></span></div><small>Полные ${pct(stats.fullPercent)}</small></article>`;
    }).join('');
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

  function isProblemMachine(item) {
    return Boolean(item.isEmpty || item.isFull || item.status === 'not_responding');
  }

  function machineMatchesFilter(item, filter) {
    if (filter === 'online') return item.status === 'ok';
    if (filter === 'offline') return item.status === 'not_responding';
    if (filter === 'empty') return item.isEmpty;
    if (filter === 'full') return item.isFull;
    if (filter === 'problem') return isProblemMachine(item);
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
    table.innerHTML = `<thead><tr><th>Аппарат</th><th>Локация</th><th>Статус</th><th>Ячейки</th><th>Запыленность</th><th>Координаты</th></tr></thead><tbody>${machines.map((item) => {
      const state = machineState(item);
      const rowClass = [item.status === 'ok' ? 'is-online' : item.status === 'not_responding' ? 'is-offline' : '', item.isEmpty ? 'is-empty' : item.isFull ? 'is-full' : 'is-partial'].filter(Boolean).join(' ');
      const stateClass = item.isEmpty ? 'is-empty' : item.isFull ? 'is-full' : 'is-partial';
      const coords = Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lon)) ? `${item.lat}, ${item.lon}` : '—';
      return `<tr class="${rowClass}"><td><b>${escapeHtml(item.displayNumber)}</b><small>${escapeHtml(item.name || '')}</small></td><td>${escapeHtml(locationText(item) || '—')}</td><td><span class="polygon-machine-status ${stateClass}">${escapeHtml(state)}</span><small>${escapeHtml(item.status || '—')}</small></td><td>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</td><td>${item.dustPercent === null ? '—' : pct(item.dustPercent)}</td><td>${escapeHtml(coords)}</td></tr>`;
    }).join('')}</tbody>`;
  }

  function syncProblemButton() {
    const button = byId('polygonStatsProblemBtn');
    if (!button) return;
    button.classList.toggle('is-active', problemOnly);
    button.setAttribute('aria-pressed', problemOnly ? 'true' : 'false');
    button.textContent = problemOnly ? 'Показаны проблемные' : 'Показать проблемные';
  }

  function applyMachineFilters() {
    const query = normalize(byId('polygonStatsSearch')?.value || '');
    const stateFilter = byId('polygonStatsStateFilter')?.value || 'all';
    const sortMode = byId('polygonStatsSort')?.value || 'displayNumber';
    const filtered = currentMachines.filter((item) => {
      if (problemOnly && !isProblemMachine(item)) return false;
      if (!machineMatchesFilter(item, stateFilter)) return false;
      if (!query) return true;
      return [item.lat, item.lon, locationText(item), item.displayNumber, item.name, item.status, machineState(item)].some((field) => normalize(field).includes(query));
    });
    visibleMachines = sortMachines(filtered, sortMode);
    syncProblemButton();
    renderTable(visibleMachines);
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
    link.download = `polygon-stats-machines-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function renderSummary() {
    if (!currentSummary) return;
    renderOperatorDashboard(currentSummary);
    renderWorseningBlock();
    renderPolygonMiniCards(currentSummary);
    renderCards(currentSummary);
    renderLineChart();
    renderDonut(currentSummary);
    renderBars();
    renderWeeklyAverage();
    renderMonthlyAverage();
    applyMachineFilters();
    const stats = currentSummary.stats || {};
    setStatus(`Готово: ${fmt(stats.total)} аппаратов, файл ${currentSummary.vendingsFile || '—'}, сохранённых срезов: ${fmt(currentHistory.length)}`, 'success');
  }

  async function loadPolygons() {
    const select = byId('polygonStatsSelect');
    if (!select) return;
    const data = await apiJson('/api/polygon-stats/polygons');
    const current = select.value;
    select.innerHTML = '<option value="">Все полигоны</option>' + (data.polygons || []).map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(polygonLabel(name))}</option>`).join('');
    if (current) select.value = current;
  }

  async function loadSummary() {
    try {
      setStatus('Считаем статистику и загружаем историю...', 'loading');
      const polygon = byId('polygonStatsSelect')?.value || '';
      const limit = byId('polygonStatsLimit')?.value || '30';
      const params = new URLSearchParams();
      if (polygon) params.set('polygon', polygon);
      const historyParams = new URLSearchParams(params);
      historyParams.set('limit', limit);
      const [summary, history, machines, monthly] = await Promise.all([
        apiJson(`/api/polygon-stats/summary${params.toString() ? `?${params.toString()}` : ''}`),
        apiJson(`/api/polygon-stats/history?${historyParams.toString()}`),
        apiJson(`/api/polygon-stats/machines${params.toString() ? `?${params.toString()}` : ''}`),
        apiJson(`/api/polygon-stats/monthly-average${params.toString() ? `?${params.toString()}` : ''}`)
      ]);
      currentSummary = summary;
      currentHistory = Array.isArray(history.history) ? history.history : [];
      currentMachines = Array.isArray(machines.machines) ? machines.machines : [];
      currentMonthlyAverage = monthly || null;
      renderSummary();
    } catch (error) {
      setStatus(error.message || 'Не удалось загрузить статистику', 'error');
      currentSummary = null;
      currentHistory = [];
      currentMonthlyAverage = null;
      renderLineChart();
      renderBars();
      renderWeeklyAverage();
      renderMonthlyAverage();
      currentMachines = [];
      visibleMachines = [];
      renderOperatorDashboard({ stats: {} });
      renderWorseningBlock();
      renderPolygonMiniCards({ polygonBreakdown: [] });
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
    byId('polygonStatsLimit')?.addEventListener('change', loadSummary);
    byId('polygonStatsRefreshBtn')?.addEventListener('click', loadSummary);
    byId('polygonStatsSearch')?.addEventListener('input', applyMachineFilters);
    byId('polygonStatsStateFilter')?.addEventListener('change', applyMachineFilters);
    byId('polygonStatsSort')?.addEventListener('change', applyMachineFilters);
    byId('polygonStatsProblemBtn')?.addEventListener('click', () => { problemOnly = !problemOnly; applyMachineFilters(); });
    byId('polygonStatsExportBtn')?.addEventListener('click', exportVisibleCsv);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPolygonStats); else initPolygonStats();
})();
