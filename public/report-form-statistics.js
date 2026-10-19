(function (global) {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const color = index => `hsl(${(index * 137.508 + 215) % 360},65%,43%)`;
  const dateLabel = date => date.slice(8, 10) + '.' + date.slice(5, 7) + '.' + date.slice(0, 4);
  let sequence = 0, controller, snapshot = null;
  const knownCategories = new Set();
  function preset() {
    if ($('period').value === 'custom') return;
    const end = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
    $('to').value = end;
    $('from').value = new Date(Date.parse(end + 'T00:00:00Z') - (Number($('period').value) - 1) * 86400000).toISOString().slice(0, 10);
  }
  function render(data, filters) {
    const { days, categories, total } = data;
    const peak = days.reduce((best, row) => row.total > best.total ? row : best, days[0]);
    const metrics = [['Всего отчётов', total, `${dateLabel(data.from)} — ${dateLabel(data.to)}`], ['В среднем за день', (total / days.length).toLocaleString('ru-RU', { maximumFractionDigits: 1 }), `${days.length} дн., включая дни без отправок`], ['Самый активный день', total ? peak.total : '—', total ? dateLabel(peak.date) : 'Отправок нет'], ['Категорий с отчётами', categories.length, 'За выбранный период']];
    $('summary').innerHTML = metrics.map(([name, value, hint]) => `<div class="rfs-metric">${esc(name)}<strong>${esc(value)}</strong><small>${esc(hint)}</small></div>`).join('');
    categories.forEach(row => knownCategories.add(row.name));
    const selected = $('category').value;
    $('category').innerHTML = '<option value="">Все категории</option>' + [...knownCategories].sort((a,b) => a.localeCompare(b,'ru')).map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
    $('category').value = selected;
    const width = Math.max(680, days.length * 34 + 80), height = 300, left = 50, bottom = 240, step = (width - left - 20) / days.length, max = Math.max(1, ...days.map(row => row.total));
    const tickStep = Math.max(1, Math.ceil(max / 4)), tickCount = Math.ceil(max / tickStep), ceiling = tickStep * tickCount;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-labelledby="dailyTitle dailyDescription"><title id="dailyTitle">Отправленные формы по дням и категориям</title><desc id="dailyDescription">Всего ${total} отчётов. Точные числа доступны в таблице ниже. Московское время.</desc>`;
    for (let tick = 0; tick <= tickCount; tick++) {
      const y = bottom - tick / tickCount * 208;
      svg += `<line x1="${left}" y1="${y}" x2="${width-20}" y2="${y}" stroke="#e0e6ed"/><text x="${left-8}" y="${y+4}" text-anchor="end" font-size="11" fill="#627087">${tick*tickStep}</text>`;
    }
    days.forEach((row, dayIndex) => {
      let y = bottom;
      row.counts.forEach((count, categoryIndex) => {
        if (!count) return;
        const barHeight = count / ceiling * 208; y -= barHeight;
        svg += `<rect x="${left+dayIndex*step+3}" y="${y}" width="${Math.max(1,step-6)}" height="${barHeight}" fill="${color(categoryIndex)}"><title>${esc(dateLabel(row.date))}: ${esc(categories[categoryIndex].name)} — ${count}; всего за день ${row.total}</title></rect>`;
      });
      if (days.length <= 31 || dayIndex % Math.ceil(days.length / 30) === 0 || dayIndex === days.length-1) svg += `<text x="${left+dayIndex*step+step/2}" y="${bottom+14}" transform="rotate(-45 ${left+dayIndex*step+step/2} ${bottom+14})" text-anchor="end" font-size="11" fill="#627087">${esc(row.date.slice(8)+'.'+row.date.slice(5,7))}</text>`;
    });
    $('dailyChart').innerHTML = total ? svg + '</svg>' : '<p class="rfs-empty">За выбранный период отправок нет.</p>';
    $('chartLegend').innerHTML = categories.map((row,index) => `<span><i class="rfs-swatch" style="background:${color(index)}"></i>${esc(row.name)}</span>`).join('');
    $('categoryChart').innerHTML = categories.length ? categories.map((row,index) => `<div class="rfs-category"><div class="rfs-category-label"><span>${esc(row.name)}</span><strong>${row.total} · ${(row.total/total*100).toFixed(1)}%</strong></div><div class="rfs-track"><div class="rfs-fill" style="width:${row.total/total*100}%;background:${color(index)}"></div></div></div>`).join('') : '<p class="rfs-empty">Нет данных по выбранным фильтрам.</p>';
    function dayLink(date) {
      const query = new URLSearchParams({ from: date, to: date, cat: filters.get('category') || '', cityFilter: filters.get('city') || '', status: filters.get('status') || '', deletedMode: filters.get('includeDeleted') || 'active' });
      return '/report-form-admin?' + query;
    }
    $('statisticsTable').innerHTML = `<caption>${dateLabel(data.from)} — ${dateLabel(data.to)} · UTC+3</caption><thead><tr><th scope="col">День</th>${categories.map(row => `<th scope="col">${esc(row.name)}</th>`).join('')}<th scope="col">Всего</th></tr></thead><tbody>${days.map(row => `<tr><th scope="row"><a href="${esc(dayLink(row.date))}">${dateLabel(row.date)}</a></th>${row.counts.map(count => `<td>${count}</td>`).join('')}<td><strong>${row.total}</strong></td></tr>`).join('')}</tbody><tfoot><tr><th scope="row">Итого</th>${categories.map(row => `<td>${row.total}</td>`).join('')}<td><strong>${total}</strong></td></tr></tfoot>`;
  }
  async function load() {
    const current = ++sequence;
    if (controller) controller.abort();
    controller = typeof AbortController === 'function' ? new AbortController() : null;
    snapshot = null; $('exportStats').disabled = true;
    $('statsResults').hidden = true; $('statsResults').setAttribute('aria-busy','true');
    $('statsMessage').className = ''; $('statsMessage').textContent = 'Загружаем статистику…';
    const params = new URLSearchParams();
    ['from','to','city','category','status','includeDeleted'].forEach(id => params.set(id,$(id).value));
    try {
      const result = await global.ReportFormApi.requestJson('/api/report-form/statistics?' + params, { signal: controller?.signal, timeout: 30000 });
      if (current !== sequence) return;
      if (!result.ok) throw Error(result.data?.error || `Не удалось загрузить статистику (${result.status}).`);
      render(result.data, params); snapshot = result.data;
      $('statsMessage').textContent = `${result.data.cityScopeLabel || 'Доступные города'} · Обновлено ${new Date().toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК`;
      $('statsResults').hidden = false; $('exportStats').disabled = false;
    } catch (error) {
      if (current !== sequence) return;
      $('statsMessage').className = 'rfs-error'; $('statsMessage').textContent = (error.message || 'Не удалось загрузить статистику.') + ' Нажмите «Показать», чтобы повторить.';
    } finally { if (current === sequence) $('statsResults').setAttribute('aria-busy','false'); }
  }
  function download() {
    if (!snapshot) return;
    const quote = value => '"' + String(value).replace(/^[=+@\-\t\r]/, "'$&").replace(/"/g, '""') + '"';
    const rows = [['День (МСК)', ...snapshot.categories.map(row => row.name), 'Всего'], ...snapshot.days.map(row => [row.date, ...row.counts, row.total]), ['Итого', ...snapshot.categories.map(row => row.total), snapshot.total]];
    const blob = new Blob(['\uFEFF' + rows.map(row => row.map(quote).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `form-statistics-${snapshot.from}-${snapshot.to}.csv`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $('statisticsFilters').addEventListener('submit', event => { event.preventDefault(); load(); });
  $('period').addEventListener('change', () => { preset(); load(); });
  ['from','to'].forEach(id => $(id).addEventListener('change', () => { $('period').value = 'custom'; }));
  $('exportStats').addEventListener('click', download);
  preset();
  global.ReportFormApi.requestJson('/api/report-form/cities').then(result => {
    if (!result.ok) return;
    $('city').innerHTML = '<option value="">Все доступные города</option>' + (result.data.cities || []).map(row => `<option value="${esc(row.name)}">${esc(row.name)}</option>`).join('');
  }).catch(() => {});
  load();
})(window);
