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
  let activeQuickView = '';
  let urlHydrated = false;
  let yandexPolygonStatsMap = null;
  let currentCity = '';
  let availableCities = [];
  let polygonStatsCityMeta = { cityScopeLabel: 'Все доступные франшизы', cityFilter: '' };
  const normalize = (value) => String(value || '').trim().toLowerCase();
  const polygonLabel = (value) => String(value || '').replace(/\.geojson$/i, '');
  function updatePolygonStatsCityMeta(data = {}) {
    polygonStatsCityMeta = {
      cityScope: Array.isArray(data.cityScope) ? data.cityScope : (data.city ? [data.city] : []),
      cityScopeLabel: data.cityScopeLabel || data.cityLabel || data.city || 'Все доступные франшизы',
      cityFilter: data.cityFilter || data.city || currentCity || ''
    };
  }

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

  function infoCard(label, value, lines, tone = '') {
    const toneClass = tone ? ` is-${tone}` : '';
    const body = (Array.isArray(lines) ? lines : [lines]).filter(Boolean).map((line) => `<small>${escapeHtml(line)}</small>`).join('');
    return `<article class="polygon-stat-card polygon-stat-info${toneClass}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>${body}</article>`;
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


  function chartTooltipText(row) {
    const stats = row?.stats || {};
    return [
      row?.snapshotDate || 'Срез',
      `Доступность: ${pct(stats.availabilityPercent)} (${fmt(stats.online)} ok / ${fmt(stats.availabilityTotal ?? stats.total)} всего)`,
      `Пустые: ${pct(stats.emptyPercent)} (${fmt(stats.empty)} шт.)`,
      `Полные: ${pct(stats.fullPercent)} (${fmt(stats.full)} шт.)`,
      `Не отвечают: ${fmt(stats.notResponding)}`,
      `Критичные: ${fmt(criticalCount(stats))}`
    ].join('\n');
  }

  function tooltipAttr(text) {
    return `data-tooltip="${escapeHtml(text)}" tabindex="0"`;
  }

  function isMetricWorse(metric, delta) {
    if (Math.abs(delta) < 0.01) return false;
    return METRIC_LIMITS[metric]?.direction === 'min' ? delta < 0 : delta > 0;
  }

  function sparklinePath(values, width = 220, height = 54, pad = 6, invert = false) {
    const nums = values.map((value) => Number(value || 0));
    if (!nums.length) return '';
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const range = max - min || 1;
    return nums.map((value, index) => {
      const x = nums.length <= 1 ? width / 2 : pad + (index * (width - pad * 2)) / (nums.length - 1);
      const ratio = (value - min) / range;
      const y = invert ? pad + ratio * (height - pad * 2) : height - pad - ratio * (height - pad * 2);
      return `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(' ');
  }

  function kpiSparkline(metric, className = 'is-blue') {
    const rows = currentHistory.slice(-14);
    if (rows.length < 2) return '<div class="polygon-kpi-spark is-empty">нет графика</div>';
    const values = rows.map((row) => metric === 'critical' ? criticalCount(row.stats || {}) : row.stats?.[metric] || 0);
    const path = sparklinePath(values);
    return `<svg class="polygon-kpi-spark ${className}" viewBox="0 0 220 54" aria-hidden="true"><path d="${path}"/></svg>`;
  }

  function dashboardMiniChart(title, value, hint, metric, className = 'is-blue', mode = 'line') {
    const rows = currentHistory.slice(-30);
    let body = '<div class="polygon-dashboard-empty-chart">История появится после срезов</div>';
    if (rows.length) {
      if (mode === 'bars') {
        const values = rows.map((row) => metric === 'critical' ? criticalCount(row.stats || {}) : Number(row.stats?.[metric] || 0));
        const max = Math.max(...values, 1);
        body = `<div class="polygon-dashboard-bars" role="img" aria-label="${escapeHtml(title)}">${rows.slice(-18).map((row) => {
          const raw = metric === 'critical' ? criticalCount(row.stats || {}) : Number(row.stats?.[metric] || 0);
          const h = Math.max(8, (raw / max) * 100);
          return `<i style="height:${h.toFixed(1)}%" ${tooltipAttr(chartTooltipText(row))}><span>${escapeHtml(row.snapshotDate || '')}: ${fmt(raw)}</span></i>`;
        }).join('')}</div>`;
      } else if (mode === 'combo') {
        const empty = sparklinePath(rows.map((row) => row.stats?.emptyPercent || 0), 320, 92, 10);
        const full = sparklinePath(rows.map((row) => row.stats?.fullPercent || 0), 320, 92, 10);
        const dots = rows.map((row, index) => {
          const x = rows.length <= 1 ? 160 : 10 + (index * 300) / (rows.length - 1);
          return `<circle cx="${x.toFixed(1)}" cy="46" r="9" class="polygon-dashboard-hit" ${tooltipAttr(chartTooltipText(row))}/>`;
        }).join('');
        body = `<svg class="polygon-dashboard-combo" viewBox="0 0 320 92" role="img" aria-label="${escapeHtml(title)}"><path class="is-empty" d="${empty}"/><path class="is-full" d="${full}"/>${dots}</svg>`;
      } else {
        const path = sparklinePath(rows.map((row) => row.stats?.[metric] || 0), 320, 92, 10);
        const hits = rows.map((row, index) => {
          const x = rows.length <= 1 ? 160 : 10 + (index * 300) / (rows.length - 1);
          return `<circle cx="${x.toFixed(1)}" cy="46" r="9" class="polygon-dashboard-hit" ${tooltipAttr(chartTooltipText(row))}/>`;
        }).join('');
        body = `<svg class="polygon-dashboard-line ${className}" viewBox="0 0 320 92" role="img" aria-label="${escapeHtml(title)}"><path d="${path}"/>${hits}</svg>`;
      }
    }
    return `<article class="polygon-dashboard-chart ${className}"><div><span>${escapeHtml(title)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint)}</small></div>${body}</article>`;
  }

  function operatorKpiCard(label, value, hint, tone = 'flat', chart = '') {
    return `<article class="polygon-stats-operator-card is-${tone}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint)}</small>${chart}</article>`;
  }

  function renderOperatorDashboard(data) {
    const el = byId('polygonStatsOperatorKpis');
    if (!el) return;
    const stats = data?.stats || {};
    const availability = metricDelta('availabilityPercent');
    const full = metricDelta('fullPercent');
    const empty = metricDelta('emptyPercent');
    el.innerHTML = [
      operatorKpiCard('Критичные аппараты', fmt(criticalCount(stats)), `пустые ${fmt(stats.empty)} · полные ${fmt(stats.full)} · не отвечают ${fmt(stats.notResponding)}`, criticalCount(stats) ? 'danger' : 'good', kpiSparkline('critical', 'is-danger')),
      operatorKpiCard('Падение доступности', availability.hasPrevious && availability.delta < -0.01 ? pct(Math.abs(availability.delta)) : 'нет', availability.hasPrevious ? `${availability.delta < 0 ? 'минус' : 'плюс'} ${pct(Math.abs(availability.delta))} к прошлому срезу` : 'нужен прошлый срез', isMetricWorse('availabilityPercent', availability.delta) ? 'danger' : 'good', kpiSparkline('availabilityPercent', 'is-blue')),
      operatorKpiCard('Рост полных', full.hasPrevious && full.delta > 0.01 ? pct(full.delta) : 'нет', full.hasPrevious ? `${full.delta > 0 ? 'плюс' : 'минус'} ${pct(Math.abs(full.delta))} к прошлому срезу` : 'нужен прошлый срез', isMetricWorse('fullPercent', full.delta) ? 'danger' : 'good', kpiSparkline('fullPercent', 'is-red')),
      operatorKpiCard('Рост пустых', empty.hasPrevious && empty.delta > 0.01 ? pct(empty.delta) : 'нет', empty.hasPrevious ? `${empty.delta > 0 ? 'плюс' : 'минус'} ${pct(Math.abs(empty.delta))} к прошлому срезу` : 'нужен прошлый срез', isMetricWorse('emptyPercent', empty.delta) ? 'danger' : 'good', kpiSparkline('emptyPercent', 'is-amber'))
    ].join('');
  }

  function renderDashboardCharts(data) {
    const el = byId('polygonStatsDashboardCharts');
    if (!el) return;
    const stats = data?.stats || {};
    el.innerHTML = [
      dashboardMiniChart('Доступность за месяц', pct(stats.availabilityPercent), `${fmt(stats.online)} ok / ${fmt(stats.availabilityTotal ?? stats.total)} всего`, 'availabilityPercent', 'is-blue', 'line'),
      dashboardMiniChart('Пустые и полные', `${pct(stats.emptyPercent)} / ${pct(stats.fullPercent)}`, `пустые ${fmt(stats.empty)} · полные ${fmt(stats.full)}`, 'emptyPercent', 'is-amber', 'combo'),
      dashboardMiniChart('Критичные аппараты', fmt(criticalCount(stats)), 'пустые + полные + не отвечают по дням', 'critical', criticalCount(stats) ? 'is-red' : 'is-green', 'bars')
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
      const tasks = stats.tasks || {};
      const taskText = Number(tasks.openTasks || 0) ? ` · задачи ${fmt(tasks.openTasks)} / ср. ${fmt(tasks.averageAgeDays)} дн.` : '';
      return `<button type="button" class="polygon-stats-mini-polygon is-${tone}${active ? ' is-active' : ''}" data-polygon="${escapeHtml(row.polygon || '')}"><b>${escapeHtml(polygonLabel(row.label || row.polygon))}</b><span>${fmt(critical)} критичных${taskText}</span><small>${pct(stats.availabilityPercent)} доступность · ${fmt(stats.total)} аппаратов</small><em>Пустые ${fmt(stats.empty)} · полные ${fmt(stats.full)}</em></button>`;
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
    const nrpSources = stats.notRespondingSources || {};
    const nrpScope = stats.nrpPolygonScope || {};
    const nrpInfo = stats.nrpInfo || {};
    const taskStats = stats.taskStats || {};
    const hasOpenTasks = Number(taskStats.openTasks || 0) > 0;
    const onlineInDbNumbers = Array.isArray(nrpInfo.onlineInDbNumbers) ? nrpInfo.onlineInDbNumbers : [];
    const nrpHint = `В базе на полигоне: ${fmt(nrpInfo.inDbOnPolygon ?? nrpScope.matchedSelectedPolygon ?? 0)}, >24ч: ${fmt(nrpInfo.offlineOver24h ?? nrpSources.over24WithoutNrp ?? 0)}, <24ч: ${fmt(nrpInfo.offlineUnder24h ?? nrpSources.hiddenUnder24WithoutNrp ?? 0)}`;
    const cards = byId('polygonStatsCards');
    const infoCards = byId('polygonStatsInfoCards');
    if (!cards) return;
    cards.innerHTML = [
      statCard('total', 'Всего аппаратов', fmt(stats.total), data.selectedPolygon ? polygonLabel(data.selectedPolygon) : 'Все полигоны'),
      statCard('tasks', 'Открытые задачи', taskStats.error ? '—' : fmt(taskStats.openTasks), taskStats.error || (hasOpenTasks ? `средний возраст ${fmt(taskStats.averageAgeDays)} дн.` : 'нет открытых задач'), taskStats.error || hasOpenTasks ? 'warning' : 'good'),
      statCard('availabilityPercent', 'Доступность', pct(stats.availabilityPercent), metricHint('availabilityPercent', `${fmt(stats.online)} ok / ${fmt(stats.availabilityTotal ?? stats.total)} всего`), metricTone('availabilityPercent', stats.availabilityPercent)),
      statCard('emptyPercent', 'Пустые', pct(stats.emptyPercent), metricHint('emptyPercent', `${fmt(stats.empty)} с запыленностью 0%`), metricTone('emptyPercent', stats.emptyPercent)),
      statCard('fullPercent', 'Полные', pct(stats.fullPercent), metricHint('fullPercent', `${fmt(stats.full)} с запыленностью 100%`), metricTone('fullPercent', stats.fullPercent)),
      statCard('excluded', 'Исключено', fmt((excluded.vendingType || 0) + (excluded.notResponding || 0) + (excluded.machinePrefix || 0) + (excluded.taxi || 0) + (excluded.webArena || 0) + (excluded.hiddenLocation || 0)), `VendingType: ${fmt(excluded.vendingType)}, not_responding: ${fmt(excluded.notResponding)}, ldx/LDX/nas_rus: ${fmt(excluded.machinePrefix)}, Такси: ${fmt(excluded.taxi)}, ВЭБ Арена из доступности: ${fmt(excluded.webArena)}, @: ${fmt(excluded.hiddenLocation)}. ${nrpHint}`),
      statCard('outsidePolygon', 'Вне полигона', fmt(excluded.outsidePolygon || 0), `Файл: ${data.vendingsFile || '—'}`)
    ].join('');
    if (!infoCards) return;
    infoCards.innerHTML = [
      infoCard('НРП из файла на полигоне', fmt(nrpInfo.totalNotRespondingOnPolygon ?? 0), [
        `В нашей базе (обработано): ${fmt(nrpInfo.inDbOnPolygon ?? 0)}; NRP not_responding в базе: ${fmt(nrpInfo.inDbNotResponding ?? nrpSources.inNrp ?? 0)}`,
        `>24ч не в сети: ${fmt(nrpInfo.offlineOver24h ?? 0)}, из них в базе: ${fmt(nrpInfo.offlineOver24hInDb ?? 0)}`,
        `<24ч не в сети: ${fmt(nrpInfo.offlineUnder24h ?? 0)}`,
        `В базе, но онлайн: ${fmt(nrpInfo.onlineInDb ?? 0)}${onlineInDbNumbers.length ? ` (${onlineInDbNumbers.slice(0, 12).join(', ')}${onlineInDbNumbers.length > 12 ? ', …' : ''})` : ''}`
      ], (nrpInfo.offlineOver24h || nrpInfo.inDbNotResponding) ? 'warning' : 'good'),
      infoCard('Скрыто прочее', fmt((excluded.vendingType || 0) + (excluded.machinePrefix || 0) + (excluded.taxi || 0) + (excluded.webArena || 0) + (excluded.hiddenLocation || 0)), [
        `Такси: ${fmt(excluded.taxi || 0)}, склад @/Hidden: ${fmt(excluded.hiddenLocation || 0)}`,
        `VendingType: ${fmt(excluded.vendingType || 0)}, ldx/LDX/nas_rus: ${fmt(excluded.machinePrefix || 0)}`,
        `ВЭБ Арена из доступности: ${fmt(excluded.webArena || 0)}, invalid coords: ${fmt(excluded.invalidCoordinates || 0)}`
      ])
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
      const tip = chartTooltipText(item);
      return `<g class="month-bars" ${tooltipAttr(tip)}><rect class="month-bar is-empty" x="${(x - barWidth - 1).toFixed(1)}" y="${(chartBottom - emptyHeight).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${emptyHeight.toFixed(1)}"><title>Пустые: ${pct(stats.emptyPercent)} · ${item.snapshotDate}</title></rect><rect class="month-bar is-full" x="${(x + 1).toFixed(1)}" y="${(chartBottom - fullHeight).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${fullHeight.toFixed(1)}"><title>Полные: ${pct(stats.fullPercent)} · ${item.snapshotDate}</title></rect></g>`;
    }).join('');
    const labels = rows.map((item, index) => index % Math.ceil(rows.length / 8 || 1) === 0 ? `<text x="${xFor(index).toFixed(1)}" y="${h - 10}" text-anchor="middle">${escapeHtml(String(item.snapshotDate || '').slice(5))}</text>` : '').join('');
    const yLabels = [100, 95, 90, 50, 0].map((value) => `<text class="axis-label" x="${left - 8}" y="${yFor(value) + 4}" text-anchor="end">${value}%</text>`).join('');
    const lines = CHART_METRICS.map((metric) => {
      const points = rows.map((item, index) => chartPoint(index, rows.length, item.stats?.[metric.key], w, h, left, right, top, bottom)).join(' ');
      const dots = rows.map((item, index) => {
        const [cx, cy] = chartPoint(index, rows.length, item.stats?.[metric.key], w, h, left, right, top, bottom).split(',');
        return `<circle class="month-dot ${metric.className}" cx="${cx}" cy="${cy}" r="4" fill="${metric.color}" ${tooltipAttr(`${metric.label}: ${pct(item.stats?.[metric.key])}\n${chartTooltipText(item)}`)}><title>${metric.label}: ${pct(item.stats?.[metric.key])} · ${item.snapshotDate}</title></circle>`;
      }).join('');
      return `<g class="month-line"><polyline class="${metric.className}" points="${points}" fill="none" stroke="${metric.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${dots}</g>`;
    }).join('');
    const hoverBands = rows.map((item, index) => `<rect class="month-hover-band" x="${(xFor(index) - step / 2).toFixed(1)}" y="${top}" width="${step.toFixed(1)}" height="${chartBottom - top}" ${tooltipAttr(chartTooltipText(item))}/>`).join('');
    el.innerHTML = `<svg class="polygon-stats-month-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Динамика процентов за месяц"><g class="grid"><line x1="${left}" x2="${w - right}" y1="${top}" y2="${top}"/><line x1="${left}" x2="${w - right}" y1="${(top + (chartBottom - top) / 2).toFixed(1)}" y2="${(top + (chartBottom - top) / 2).toFixed(1)}"/><line x1="${left}" x2="${w - right}" y1="${chartBottom}" y2="${chartBottom}"/></g><g class="axis">${yLabels}</g>${hoverBands}${bars}${lines}<g class="labels">${labels}</g></svg>`;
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

  function offlineHint(item) {
    const hours = Number(item.offlineHours);
    if (item.status !== 'not_responding' || !Number.isFinite(hours)) return '';
    return `не в сети ${hours.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ч`;
  }

  function machineState(item) {
    if (item.status === 'not_responding') return 'Не отвечает';
    if (item.isEmpty) return 'Пустой';
    if (item.isFull) return 'Полный';
    return 'Частично заполнен';
  }

  function isProblemMachine(item) {
    return Boolean(item.isEmpty || item.isFull || item.status === 'not_responding');
  }

  function machineMatchesFilter(item, filter) {
    if (filter === 'online') return item.status === 'ok';
    if (filter === 'offline') return item.status === 'not_responding' && item.isOfflineOver24h === true;
    if (filter === 'empty') return item.isEmpty;
    if (filter === 'full') return item.isFull;
    if (filter === 'problem') return isProblemMachine(item);
    if (filter === 'partial') return item.status !== 'not_responding' && !item.isEmpty && !item.isFull;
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

  function coordinatesOfGeometry(geometry) {
    const result = [];
    const walk = (value) => {
      if (!Array.isArray(value)) return;
      if (value.length >= 2 && Number.isFinite(Number(value[0])) && Number.isFinite(Number(value[1]))) {
        result.push([Number(value[0]), Number(value[1])]);
        return;
      }
      value.forEach(walk);
    };
    walk(geometry?.coordinates || []);
    return result;
  }

  function ringsOfGeometry(geometry) {
    if (!geometry) return [];
    if (geometry.type === 'Polygon') return geometry.coordinates || [];
    if (geometry.type === 'MultiPolygon') return (geometry.coordinates || []).flat();
    return [];
  }

  function mapTone(item) {
    if (item.status === 'not_responding') return 'offline';
    if (item.isFull) return 'full';
    if (item.isEmpty) return 'empty';
    return 'partial';
  }

  function mapMachinesForView() {
    const view = byId('polygonStatsMapView')?.value || 'problem';
    return currentMachines.filter((item) => {
      if (!Number.isFinite(Number(item.lat)) || !Number.isFinite(Number(item.lon))) return false;
      if (view === 'problem') return isProblemMachine(item);
      if (view === 'empty') return item.isEmpty;
      if (view === 'full') return item.isFull;
      if (view === 'partial') return item.status !== 'not_responding' && !item.isEmpty && !item.isFull;
      if (view === 'offline') return item.status === 'not_responding' && item.isOfflineOver24h === true;
      return true;
    });
  }

  function buildMapProjection(polygons, machines) {
    const points = [];
    polygons.forEach((polygon) => coordinatesOfGeometry(polygon.geometry).forEach((point) => points.push(point)));
    machines.forEach((item) => points.push([Number(item.lon), Number(item.lat)]));
    const fallback = { project: () => [480, 240], width: 960, height: 480 };
    if (!points.length) return fallback;
    let minLon = Math.min(...points.map((point) => point[0]));
    let maxLon = Math.max(...points.map((point) => point[0]));
    let minLat = Math.min(...points.map((point) => point[1]));
    let maxLat = Math.max(...points.map((point) => point[1]));
    if (minLon === maxLon) { minLon -= 0.01; maxLon += 0.01; }
    if (minLat === maxLat) { minLat -= 0.01; maxLat += 0.01; }
    const width = 960;
    const height = 480;
    const pad = 34;
    const project = (lon, lat) => {
      const x = pad + ((Number(lon) - minLon) / (maxLon - minLon)) * (width - pad * 2);
      const y = height - pad - ((Number(lat) - minLat) / (maxLat - minLat)) * (height - pad * 2);
      return [x, y];
    };
    return { project, width, height };
  }

  function yandexCoordsFromGeometry(geometry) {
    return coordinatesOfGeometry(geometry).map((point) => [Number(point[1]), Number(point[0])]);
  }

  function buildYandexPolygonObjects(geometry) {
    if (!geometry || !geometry.coordinates || typeof ymaps === 'undefined') return [];
    const toLatLon = (ring) => ring.map((coord) => [Number(coord[1]), Number(coord[0])]);
    const options = { fillColor: 'rgba(37,99,235,0.13)', strokeColor: '#2563eb', strokeWidth: 3, strokeOpacity: 0.9 };
    if (geometry.type === 'Polygon') return [new ymaps.Polygon((geometry.coordinates || []).map(toLatLon), {}, options)];
    if (geometry.type === 'MultiPolygon') return (geometry.coordinates || []).map((poly) => new ymaps.Polygon((poly || []).map(toLatLon), {}, options));
    return [];
  }

  function yandexMarkerColor(item) {
    const tone = mapTone(item);
    if (tone === 'empty') return '#facc15';
    if (tone === 'full') return '#ef4444';
    if (tone === 'offline') return '#1f2937';
    return '#22c55e';
  }

  function machineBalloonContent(item) {
    const coords = Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lon)) ? `${item.lat}, ${item.lon}` : '—';
    return `<div class="polygon-stats-map-balloon"><b>${escapeHtml(item.displayNumber || 'Аппарат')}</b><span>${escapeHtml(locationText(item) || 'Адрес не указан')}</span><dl><dt>Состояние</dt><dd>${escapeHtml(machineState(item))}</dd><dt>Координаты</dt><dd>${escapeHtml(coords)}</dd><dt>Ячейки</dt><dd>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</dd><dt>Статус</dt><dd>${escapeHtml(item.status || '—')}</dd></dl></div>`;
  }

  function renderMapDetails(item) {
    const el = byId('polygonStatsMapDetails');
    if (!el) return;
    if (!item) {
      el.innerHTML = '<b>Выберите аппарат</b><span>Кликните по точке на карте, чтобы увидеть номер, адрес, координаты и ячейки.</span>';
      return;
    }
    const coords = Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lon)) ? `${item.lat}, ${item.lon}` : '—';
    el.innerHTML = `<b>${escapeHtml(item.displayNumber || 'Аппарат')}</b><span>${escapeHtml(locationText(item) || 'Адрес не указан')}</span><dl><dt>Состояние</dt><dd>${escapeHtml(machineState(item))}</dd><dt>Координаты</dt><dd>${escapeHtml(coords)}</dd><dt>Ячейки</dt><dd>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</dd><dt>Статус</dt><dd>${escapeHtml(item.status || '—')}</dd></dl>`;
  }

  function renderMachineMap() {
    const el = byId('polygonStatsMap');
    if (!el) return;
    const counter = byId('polygonStatsMapCount');
    const polygons = Array.isArray(currentSummary?.mapPolygons) ? currentSummary.mapPolygons : [];
    const machines = mapMachinesForView();
    if (counter) counter.textContent = `${fmt(machines.length)} на карте`;
    renderMapDetails(null);
    if (typeof ymaps === 'undefined') {
      el.innerHTML = '<div class="polygon-stats-map-empty">Яндекс.Карты не загрузились. Проверьте подключение api-maps.yandex.ru.</div>';
      return;
    }
    ymaps.ready(() => {
      if (!yandexPolygonStatsMap) {
        yandexPolygonStatsMap = new ymaps.Map('polygonStatsMap', {
          center: [55.751244, 37.618423],
          zoom: 10,
          controls: ['zoomControl', 'fullscreenControl', 'typeSelector']
        }, { suppressMapOpenBlock: true, yandexMapDisablePoiInteractivity: true });
      }
      yandexPolygonStatsMap.geoObjects.removeAll();
      const boundsPoints = [];
      polygons.forEach((polygon) => {
        buildYandexPolygonObjects(polygon.geometry).forEach((polygonObject) => yandexPolygonStatsMap.geoObjects.add(polygonObject));
        yandexCoordsFromGeometry(polygon.geometry).forEach((point) => boundsPoints.push(point));
      });
      const marks = machines.map((item) => {
        boundsPoints.push([Number(item.lat), Number(item.lon)]);
        const mark = new ymaps.Placemark([Number(item.lat), Number(item.lon)], {
          hintContent: `Аппарат ${escapeHtml(item.displayNumber || '')}`,
          balloonContent: machineBalloonContent(item)
        }, {
          preset: 'islands#circleDotIcon',
          iconColor: yandexMarkerColor(item)
        });
        mark.events.add('click', () => renderMapDetails(item));
        return mark;
      });
      const useClusters = byId('polygonStatsClusterToggle')?.checked !== false;
      if (useClusters) {
        const clusterer = new ymaps.Clusterer({
          preset: 'islands#invertedBlueClusterIcons',
          groupByCoordinates: false,
          clusterDisableClickZoom: false,
          clusterOpenBalloonOnClick: true
        });
        clusterer.add(marks);
        yandexPolygonStatsMap.geoObjects.add(clusterer);
      } else {
        marks.forEach((mark) => yandexPolygonStatsMap.geoObjects.add(mark));
      }
      if (boundsPoints.length > 1) {
        yandexPolygonStatsMap.setBounds(ymaps.util.bounds.fromPoints(boundsPoints), { checkZoomRange: true, zoomMargin: 42 });
      } else if (boundsPoints.length === 1) {
        yandexPolygonStatsMap.setCenter(boundsPoints[0], 14, { checkZoomRange: true });
      }
    });
  }

  function updateUrlState() {
    if (!urlHydrated) return;
    const params = new URLSearchParams();
    const polygon = byId('polygonStatsSelect')?.value || '';
    const limit = byId('polygonStatsLimit')?.value || '30';
    const query = byId('polygonStatsSearch')?.value || '';
    const stateFilter = byId('polygonStatsStateFilter')?.value || 'all';
    const sortMode = byId('polygonStatsSort')?.value || 'displayNumber';
    const mapView = byId('polygonStatsMapView')?.value || 'problem';
    const cluster = byId('polygonStatsClusterToggle')?.checked !== false;
    if (polygon) params.set('polygon', polygon);
    if (limit !== '30') params.set('limit', limit);
    if (query) params.set('q', query);
    if (stateFilter !== 'all') params.set('state', stateFilter);
    if (sortMode !== 'displayNumber') params.set('sort', sortMode);
    if (problemOnly) params.set('problem', '1');
    if (activeQuickView) params.set('view', activeQuickView);
    const selectedCity = byId('polygonStatsCitySelect')?.value || currentCity || '';
    if (selectedCity) params.set('city', selectedCity);
    if (mapView !== 'problem') params.set('map', mapView);
    if (!cluster) params.set('cluster', '0');
    const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
    window.history.replaceState({}, '', next);
  }

  function hydrateControlsFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const setValue = (id, value) => {
      const el = byId(id);
      if (el && value !== null && value !== undefined) el.value = value;
    };
    currentCity = params.get('city') || currentCity || '';
    setValue('polygonStatsSelect', params.get('polygon') || '');
    setValue('polygonStatsLimit', params.get('limit') || '30');
    setValue('polygonStatsSearch', params.get('q') || '');
    setValue('polygonStatsStateFilter', params.get('state') || 'all');
    setValue('polygonStatsSort', params.get('sort') || 'displayNumber');
    setValue('polygonStatsMapView', params.get('map') || 'problem');
    const cluster = byId('polygonStatsClusterToggle');
    if (cluster) cluster.checked = params.get('cluster') !== '0';
    problemOnly = params.get('problem') === '1';
    activeQuickView = params.get('view') || '';
    urlHydrated = true;
  }

  function syncQuickViews() {
    document.querySelectorAll('.polygon-stats-view-chip[data-view]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.view === activeQuickView);
    });
  }

  function applyQuickView(view) {
    activeQuickView = view === 'reset' ? '' : view;
    const state = byId('polygonStatsStateFilter');
    const sort = byId('polygonStatsSort');
    if (view === 'red' || view === 'full') { if (state) state.value = 'full'; if (sort) sort.value = 'dustDesc'; problemOnly = false; }
    if (view === 'empty') { if (state) state.value = 'empty'; if (sort) sort.value = 'dustAsc'; problemOnly = false; }
    if (view === 'availability-drop') { if (state) state.value = 'offline'; if (sort) sort.value = 'status'; problemOnly = true; }
    if (view === 'reset') { if (state) state.value = 'all'; if (sort) sort.value = 'displayNumber'; problemOnly = false; const search = byId('polygonStatsSearch'); if (search) search.value = ''; }
    applyMachineFilters();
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
      const stateClass = item.status === 'not_responding' ? 'is-offline' : item.isEmpty ? 'is-empty' : item.isFull ? 'is-full' : 'is-partial';
      const coords = Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lon)) ? `${item.lat}, ${item.lon}` : '—';
      const statusHint = [item.status || '—', offlineHint(item)].filter(Boolean).join(' · ');
      return `<tr class="${rowClass}"><td><b>${escapeHtml(item.displayNumber)}</b><small>${escapeHtml(item.name || '')}</small></td><td>${escapeHtml(locationText(item) || '—')}</td><td><span class="polygon-machine-status ${stateClass}">${escapeHtml(state)}</span><small>${escapeHtml(statusHint)}</small></td><td>${fmt(item.freeCells)} / ${fmt(item.totalCells)}</td><td>${item.dustPercent === null ? '—' : pct(item.dustPercent)}</td><td>${escapeHtml(coords)}</td></tr>`;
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
    syncQuickViews();
    renderTable(visibleMachines);
    renderMachineMap();
    updateUrlState();
  }


  function selectedPolygonName() {
    const select = byId('polygonStatsSelect');
    if (!select || !select.value) return 'Все полигоны';
    return select.options[select.selectedIndex]?.textContent || polygonLabel(select.value);
  }

  function averageHistoryStats(rows) {
    const count = rows.length || 1;
    const average = (key) => Number((rows.reduce((sum, row) => sum + Number(row.stats?.[key] || 0), 0) / count).toFixed(2));
    const averageCountValue = (key) => Math.round(rows.reduce((sum, row) => sum + Number(row.stats?.[key] || 0), 0) / count);
    return {
      total: averageCountValue('total'),
      online: averageCountValue('online'),
      notResponding: averageCountValue('notResponding'),
      availabilityTotal: averageCountValue('availabilityTotal'),
      availabilityPercent: average('availabilityPercent'),
      empty: averageCountValue('empty'),
      emptyPercent: average('emptyPercent'),
      full: averageCountValue('full'),
      fullPercent: average('fullPercent'),
      critical: Math.round(rows.reduce((sum, row) => sum + criticalCount(row.stats || {}), 0) / count)
    };
  }

  function statsExportRow({ rowType, snapshotDate, polygonName, periodDays, stats = {}, vendingsFile = '' }) {
    return [
      periodDays,
      rowType,
      snapshotDate,
      polygonName,
      stats.total ?? 0,
      stats.online ?? 0,
      stats.notResponding ?? 0,
      stats.availabilityTotal ?? stats.total ?? 0,
      stats.availabilityPercent ?? 0,
      stats.empty ?? 0,
      stats.emptyPercent ?? 0,
      stats.full ?? 0,
      stats.fullPercent ?? 0,
      stats.critical ?? criticalCount(stats),
      vendingsFile
    ];
  }

  function exportStatsCsv() {
    const rows = currentHistory.slice(-Number(byId('polygonStatsLimit')?.value || 30));
    if (!rows.length) { setStatus('Нет ежедневных срезов для экспорта статистики', 'error'); return; }
    const periodDays = Number(byId('polygonStatsLimit')?.value || rows.length);
    const polygonName = selectedPolygonName();
    const header = ['applied_city_scope', 'applied_city_filter', 'Период дней', 'Тип строки', 'Дата', 'Полигон', 'Всего аппаратов', 'Онлайн', 'Не отвечают', 'Всего для доступности', 'Доступность %', 'Пустые', 'Пустые %', 'Полные', 'Полные %', 'Критичные', 'Файл vendings'];
    const body = rows.map((row) => [polygonStatsCityMeta.cityScopeLabel, polygonStatsCityMeta.cityFilter, ...statsExportRow({
      rowType: 'День',
      snapshotDate: row.snapshotDate || '',
      polygonName,
      periodDays,
      stats: row.stats || {},
      vendingsFile: row.vendingsFile || ''
    })]);
    body.push([polygonStatsCityMeta.cityScopeLabel, polygonStatsCityMeta.cityFilter, ...statsExportRow({
      rowType: `Среднее за ${rows.length} дней`,
      snapshotDate: 'Среднее',
      polygonName,
      periodDays,
      stats: averageHistoryStats(rows),
      vendingsFile: ''
    })]);
    const csv = [header, ...body].map((row) => row.map(csvCell).join(';')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `polygon-stats-${normalize(polygonName).replace(/[^a-zа-я0-9]+/gi, '-') || 'all'}-${periodDays}d-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatus(`Экспортирована статистика: ${polygonName}, ${rows.length} дней + средняя строка`, 'success');
  }

  function csvCell(value) {
    const raw = String(value ?? '');
    const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  async function copyVisibleNumbers() {
    const numbers = visibleMachines.map((item) => item.displayNumber).filter(Boolean).join('\n');
    if (!numbers) { setStatus('Нет аппаратов для копирования', 'error'); return; }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(numbers);
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = numbers;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    setStatus(`Скопировано номеров: ${fmt(visibleMachines.length)}`, 'success');
  }

  function exportVisibleCsv() {
    const rows = [['applied_city_scope', 'applied_city_filter', 'Широта', 'Долгота', 'Локация', 'Аппарат', 'Название', 'Статус', 'Свободные ячейки', 'Всего ячеек', 'Запыленность', 'Состояние']];
    visibleMachines.forEach((item) => rows.push([
      polygonStatsCityMeta.cityScopeLabel,
      polygonStatsCityMeta.cityFilter,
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


  function exportExcludedMachinesCsv() {
    const params = new URLSearchParams();
    const polygon = byId('polygonStatsSelect')?.value || '';
    if (polygon) params.set('polygon', polygon);
    const selectedCity = byId('polygonStatsCitySelect')?.value || currentCity || '';
    if (selectedCity) params.set('city', selectedCity);
    window.location.href = `/api/polygon-stats/excluded-machines/export.csv${params.toString() ? `?${params.toString()}` : ''}`;
    setStatus('Готовим выгрузку исключённых аппаратов в формате vendings...', 'success');
  }

  function renderSummary() {
    if (!currentSummary) return;
    renderOperatorDashboard(currentSummary);
    renderDashboardCharts(currentSummary);
    renderWorseningBlock();
    renderPolygonMiniCards(currentSummary);
    renderCards(currentSummary);
    renderLineChart();
    renderDonut(currentSummary);
    renderBars();
    renderWeeklyAverage();
    renderMonthlyAverage();
    renderMachineMap();
    applyMachineFilters();
    const stats = currentSummary.stats || {};
    setStatus(`Готово: ${fmt(stats.total)} аппаратов, франшиза ${window.Franchisees.label(currentSummary.cityLabel || currentSummary.city || currentCity) || 'Все доступные франшизы'}, файл ${currentSummary.vendingsFile || '—'}, сохранённых срезов: ${fmt(currentHistory.length)}`, 'success');
  }

  function cityQuery() {
    return currentCity ? `city=${encodeURIComponent(currentCity)}` : '';
  }

  async function loadPolygons() {
    const select = byId('polygonStatsSelect');
    if (!select) return;
    const query = cityQuery();
    const data = await apiJson(`/api/polygon-stats/polygons${query ? `?${query}` : ''}`);
    updatePolygonStatsCityMeta(data);
    currentCity = data.city || currentCity || '';
    availableCities = Array.isArray(data.cities) ? data.cities : [];
    const citySelect = byId('polygonStatsCitySelect');
    const cityField = byId('polygonStatsCityField');
    if (citySelect && cityField) {
      cityField.hidden = availableCities.length <= 1;
      citySelect.innerHTML = '<option value="">Все доступные франшизы</option>' + availableCities.map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(window.Franchisees.label(city))}</option>`).join('');
      citySelect.value = availableCities.includes(currentCity) ? currentCity : '';
      currentCity = citySelect.value;
    }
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
      const selectedCity = byId('polygonStatsCitySelect')?.value || currentCity || '';
    if (selectedCity) params.set('city', selectedCity);
      if (polygon) params.set('polygon', polygon);
      const historyParams = new URLSearchParams(params);
      historyParams.set('limit', limit);
      const historyPromise = apiJson(`/api/polygon-stats/history?${historyParams.toString()}`);
      const monthlyPromise = apiJson(`/api/polygon-stats/monthly-average${params.toString() ? `?${params.toString()}` : ''}`);
      const summary = await apiJson(`/api/polygon-stats/machines${params.toString() ? `?${params.toString()}` : ''}`);
      updatePolygonStatsCityMeta(summary);
      currentSummary = summary;
      currentHistory = [];
      currentMachines = Array.isArray(summary.machines) ? summary.machines : [];
      currentMonthlyAverage = null;
      renderSummary();
      monthlyPromise.then((monthly) => {
        currentMonthlyAverage = monthly || null;
        renderMonthlyAverage();
      }).catch((error) => {
        console.warn('Не удалось загрузить среднее за месяц:', error.message || error);
      });
      historyPromise.then((history) => {
        currentHistory = Array.isArray(history.history) ? history.history : [];
        renderSummary();
      }).catch((error) => {
        console.warn('Не удалось загрузить историю статистики полигонов:', error.message || error);
      });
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
      renderDashboardCharts({ stats: {} });
      renderWorseningBlock();
      renderPolygonMiniCards({ polygonBreakdown: [] });
      renderTable([]);
    }
  }


  function initChartTooltips() {
    if (document.getElementById('polygonStatsChartTooltip')) return;
    const tooltip = document.createElement('div');
    tooltip.id = 'polygonStatsChartTooltip';
    tooltip.className = 'polygon-stats-chart-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltip);
    const show = (target, event) => {
      const text = target?.getAttribute?.('data-tooltip');
      if (!text) return;
      tooltip.innerHTML = escapeHtml(text).replace(/\n/g, '<br>');
      tooltip.classList.add('is-visible');
      const x = event?.clientX ?? target.getBoundingClientRect().left;
      const y = event?.clientY ?? target.getBoundingClientRect().top;
      tooltip.style.left = `${Math.min(window.innerWidth - 24, x + 14)}px`;
      tooltip.style.top = `${Math.max(12, y + 14)}px`;
    };
    document.addEventListener('mousemove', (event) => show(event.target, event));
    document.addEventListener('focusin', (event) => show(event.target, { clientX: event.target.getBoundingClientRect().left, clientY: event.target.getBoundingClientRect().bottom }));
    document.addEventListener('mouseout', (event) => { if (event.target?.hasAttribute?.('data-tooltip')) tooltip.classList.remove('is-visible'); });
    document.addEventListener('focusout', (event) => { if (event.target?.hasAttribute?.('data-tooltip')) tooltip.classList.remove('is-visible'); });
  }

  async function initPolygonStats() {
    initChartTooltips();
    try {
      await loadPolygons();
      hydrateControlsFromUrl();
      await loadSummary();
    } catch (error) {
      setStatus(error.message || 'Не удалось загрузить список полигонов', 'error');
    }
    byId('polygonStatsCitySelect')?.addEventListener('change', async (event) => {
      currentCity = event.target.value || '';
      const polygonSelect = byId('polygonStatsSelect');
      if (polygonSelect) polygonSelect.value = '';
      await loadPolygons();
      loadSummary();
    });
    byId('polygonStatsSelect')?.addEventListener('change', () => { updateUrlState(); loadSummary(); });
    byId('polygonStatsLimit')?.addEventListener('change', () => { updateUrlState(); loadSummary(); });
    byId('polygonStatsRefreshBtn')?.addEventListener('click', loadSummary);
    byId('polygonStatsSearch')?.addEventListener('input', applyMachineFilters);
    byId('polygonStatsStateFilter')?.addEventListener('change', applyMachineFilters);
    byId('polygonStatsSort')?.addEventListener('change', applyMachineFilters);
    byId('polygonStatsProblemBtn')?.addEventListener('click', () => { problemOnly = !problemOnly; activeQuickView = problemOnly ? 'problem' : ''; applyMachineFilters(); });
    byId('polygonStatsExportBtn')?.addEventListener('click', exportVisibleCsv);
    byId('polygonStatsStatsExportBtn')?.addEventListener('click', exportStatsCsv);
    byId('polygonStatsExcludedExportBtn')?.addEventListener('click', exportExcludedMachinesCsv);
    byId('polygonStatsCopyBtn')?.addEventListener('click', () => { copyVisibleNumbers().catch((error) => setStatus(error.message || 'Не удалось скопировать номера', 'error')); });
    byId('polygonStatsMapView')?.addEventListener('change', () => { renderMachineMap(); updateUrlState(); });
    byId('polygonStatsClusterToggle')?.addEventListener('change', () => { renderMachineMap(); updateUrlState(); });
    document.querySelectorAll('.polygon-stats-view-chip[data-view]').forEach((button) => button.addEventListener('click', () => applyQuickView(button.dataset.view || '')));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPolygonStats); else initPolygonStats();
})();

