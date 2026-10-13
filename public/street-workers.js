(function(){
  const api = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  let streetWorkersCityMeta = { cityScopeLabel: '76663cd1-710b-490f-aabc-997660fee3f7', cityFilter: '76663cd1-710b-490f-aabc-997660fee3f7' };

  function cityLabel(data = streetWorkersCityMeta) { return data.cityScopeLabel || data.cityFilter || '76663cd1-710b-490f-aabc-997660fee3f7'; }
  async function loadStreetWorkerCities() {
    const select = byId('streetWorkersCity');
    if (!select) return;
    let cities = ['76663cd1-710b-490f-aabc-997660fee3f7'];
    try {
      const me = await api('/api/me');
      const user = me?.user || {};
      cities = Array.isArray(user.cityScope) && user.cityScope.length ? user.cityScope : cities;
      if (user.role === 'admin' && !(Array.isArray(user.cityScope) && user.cityScope.length)) {
        const cityData = await api('/api/franchisees').then((data) => ({ cities: data.franchisees.map((row) => ({ ...row, name: row.id })) }));
        cities = (cityData.cities || []).filter((city) => city.isActive !== false).map((city) => city.name);
      }
    } catch (_) {}
    const selected = select.value || '76663cd1-710b-490f-aabc-997660fee3f7';
    select.innerHTML = [...new Set(cities)].map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(window.Franchisees.label(city))}</option>`).join('');
    select.value = cities.includes(selected) ? selected : (cities[0] || '76663cd1-710b-490f-aabc-997660fee3f7');
  }
  function statusClass(kind) { return kind === 'online' ? 'is-online' : kind === 'offline' ? 'is-offline' : kind === 'missing' ? 'is-missing' : 'is-unknown'; }
  function setStatus(text, type = '') {
    const el = byId('streetWorkersStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `heatmap-status finance-city-scope-muted ${type ? `is-${type}` : ''}`.trim();
  }
  function updateCityMeta(data = {}) {
    streetWorkersCityMeta = {
      cityScope: data.cityScope || streetWorkersCityMeta.cityScope || ['76663cd1-710b-490f-aabc-997660fee3f7'],
      cityScopeLabel: data.cityScopeLabel || data.cityFilter || streetWorkersCityMeta.cityScopeLabel || '76663cd1-710b-490f-aabc-997660fee3f7',
      cityFilter: data.cityFilter || streetWorkersCityMeta.cityFilter || '76663cd1-710b-490f-aabc-997660fee3f7'
    };
    const badge = byId('streetWorkersCityBadge');
    if (badge) badge.textContent = cityLabel();
  }
  function statCard(label, value, tone = '') { return `<div class="street-workers-stat ${tone}"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>`; }
  function renderStats(data) {
    const stats = data.stats || {};
    const host = byId('streetWorkersStats');
    if (!host) return;
    host.innerHTML = [
      statCard('Всего', stats.total || 0),
      statCard('В сети', stats.online || 0, 'is-online'),
      statCard('Нет в сети', stats.offline || 0, 'is-offline'),
      statCard('Нет в vendings', stats.missing || 0, 'is-missing'),
      statCard('Файл', data.vendingsFile || 'не найден')
    ].join('');
  }
  function renderMachine(machine) {
    const coords = machine.lat && machine.lon ? `${machine.lat}, ${machine.lon}` : 'координаты не указаны';
    const cells = Number.isFinite(machine.freeCells) && Number.isFinite(machine.totalCells) ? `${machine.freeCells}/${machine.totalCells} свободно` : 'ячейки —';
    return `<article class="street-workers-card ${statusClass(machine.statusKind)}">
      <div class="street-workers-card-top"><div><div class="street-workers-number">#${escapeHtml(machine.displayNumber)}</div><h3>${escapeHtml(machine.placeName || 'Название не найдено')}</h3></div><span>${escapeHtml(machine.statusLabel)}</span></div>
      <p>${escapeHtml(machine.address || 'Адрес не найден в vendings')}</p>
      <div class="street-workers-card-meta"><span>${escapeHtml(cells)}</span><span>${escapeHtml(coords)}</span></div>
      ${machine.statusKind === 'offline' ? `<div class="street-workers-offline-duration">Не в сети: ${escapeHtml(machine.offlineDurationLabel || 'неизвестно')}${machine.offlineSince ? ` · с ${escapeHtml(machine.offlineSince)}` : ''}</div>` : ''}
      <div class="street-workers-card-meta"><span>Источник: ${escapeHtml(machine.source || '—')}</span><span>Добавил: ${escapeHtml(machine.createdBy || '—')}</span></div>
      <div class="street-workers-raw-status">vendings status: ${escapeHtml(machine.status || '—')}</div>
      <button class="street-workers-remove" type="button" data-display-number="${escapeHtml(machine.displayNumber)}">Удалить из списка</button>
    </article>`;
  }
  function renderMachines(data) {
    const grid = byId('streetWorkersGrid');
    if (!grid) return;
    const machines = data.machines || [];
    grid.innerHTML = machines.length ? machines.map(renderMachine).join('') : '<div class="street-workers-empty">В выбранной франшизе список уличников пуст.</div>';
  }
  async function loadStreetWorkers() {
    const city = byId('streetWorkersCity')?.value || '76663cd1-710b-490f-aabc-997660fee3f7';
    setStatus('Загружаем список уличников...', 'loading');
    const data = await api(`/api/street-workers/machines?city=${encodeURIComponent(city)}`);
    updateCityMeta(data);
    renderStats(data);
    renderMachines(data);
    setStatus(`Франшиза: ${cityLabel(data)} · аппаратов: ${data.stats?.total || 0} · источник: ${data.vendingsFile || 'vendings не найден'}`, 'success');
  }
  function exportStreetWorkersCsv() {
    const city = byId('streetWorkersCity')?.value || '76663cd1-710b-490f-aabc-997660fee3f7';
    window.location.href = `/api/street-workers/machines/export.csv?city=${encodeURIComponent(city)}`;
  }
  async function removeMachine(displayNumber) {
    const city = byId('streetWorkersCity')?.value || '76663cd1-710b-490f-aabc-997660fee3f7';
    if (!displayNumber) return;
    setStatus(`Удаляем аппарат #${displayNumber}...`, 'loading');
    const data = await api(`/api/street-workers/machines/${encodeURIComponent(displayNumber)}?city=${encodeURIComponent(city)}`, { method: 'DELETE' });
    updateCityMeta(data);
    renderStats(data);
    renderMachines(data);
    setStatus(`Удалён аппарат #${displayNumber} · франшиза: ${cityLabel(data)}`, 'success');
  }
  async function addMachine() {
    const city = byId('streetWorkersCity')?.value || '76663cd1-710b-490f-aabc-997660fee3f7';
    const input = byId('streetWorkersDisplayNumber');
    const displayNumber = input?.value || '';
    if (!displayNumber.trim()) throw new Error('Укажите номер аппарата');
    setStatus('Сохраняем аппарат в базе...', 'loading');
    const data = await api('/api/street-workers/machines', { method: 'POST', body: { city, displayNumber } });
    if (input) input.value = '';
    updateCityMeta(data);
    renderStats(data);
    renderMachines(data);
    setStatus(`Добавлен аппарат #${data.added} · франшиза: ${cityLabel(data)}`, 'success');
  }

  byId('streetWorkersRefresh')?.addEventListener('click', () => loadStreetWorkers().catch((error) => setStatus(error.message, 'error')));
  byId('streetWorkersAdd')?.addEventListener('click', () => addMachine().catch((error) => setStatus(error.message, 'error')));
  byId('streetWorkersExport')?.addEventListener('click', exportStreetWorkersCsv);
  byId('streetWorkersGrid')?.addEventListener('click', (event) => {
    const button = event.target.closest?.('.street-workers-remove');
    if (button) removeMachine(button.dataset.displayNumber).catch((error) => setStatus(error.message, 'error'));
  });
  byId('streetWorkersCity')?.addEventListener('change', () => loadStreetWorkers().catch((error) => setStatus(error.message, 'error')));
  async function initStreetWorkers() {
    await loadStreetWorkerCities();
    await loadStreetWorkers();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => initStreetWorkers().catch((error) => setStatus(error.message, 'error'))); else initStreetWorkers().catch((error) => setStatus(error.message, 'error')); 
})();

