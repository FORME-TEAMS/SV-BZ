const ROLE_LABELS = { admin: 'Администратор', manager: 'Менеджер', viewer: 'Только просмотр' };
let PERMISSION_LABELS = { slots: 'Слоты', heatmap: 'Теплокарта', nrp: 'NRP', salary: 'Зарплата', compensations: 'Компенсации', csvExport: 'Выгрузка CSV', deleteRecords: 'Удаление записей' };
const ZONE_ROLE_LABELS = { engineer: 'Муверы/инженеры', courier: 'Курьеры' };
let roles = ['admin', 'manager', 'viewer'];
let permissions = Object.keys(PERMISSION_LABELS);
let rolePermissions = {};
let cityOptions = [{ name: '76663cd1-710b-490f-aabc-997660fee3f7' }];
const byId = (id) => document.getElementById(id);

function roleOptions(selected) {
  return roles.map((role) => `<option value="${role}" ${role === selected ? 'selected' : ''}>${ROLE_LABELS[role] || role}</option>`).join('');
}

function permissionCheckboxes(userPermissions = {}) {
  if (window.AppSettingsPermissions?.renderPermissionCheckboxes) {
    return window.AppSettingsPermissions.renderPermissionCheckboxes(permissions, PERMISSION_LABELS, userPermissions);
  }
  return `<div class="permissions-grid">${permissions.map((permission) => `
    <label><input type="checkbox" data-permission="${permission}" ${userPermissions[permission] ? 'checked' : ''}>${PERMISSION_LABELS[permission] || permission}</label>`).join('')}</div>`;
}
function permissionBulkActions() {
  return `<div class="permissions-bulk-actions">
    <button type="button" class="settings-btn secondary" data-permissions-all aria-label="Отметить все права пользователя">Все права</button>
    <button type="button" class="settings-btn secondary" data-permissions-none aria-label="Снять все права пользователя">Снять всё</button>
  </div>`;
}

function collectPermissions(root) {
  return Object.fromEntries([...root.querySelectorAll('[data-permission]')].map((input) => [input.dataset.permission, input.checked]));
}

function selectedCityScope(select) {
  const values = [...(select?.selectedOptions || [])].map((option) => option.value).filter(Boolean);
  return values.includes('__all') ? [] : values;
}

function ensureRoleCityScope(_role, _cities = []) {
  return true;
}


function cityOptionsHtml(selected = []) {
  const selectedList = Array.isArray(selected) ? selected.filter(Boolean) : [];
  const chosen = new Set(selectedList);
  const allSelected = selectedList.length === 0;
  const allOption = `<option value="__all" ${allSelected ? 'selected' : ''}>Все франшизы</option>`;
  return allOption + cityOptions.map((city) => `<option value="${escapeHtml(city.name)}" ${!allSelected && chosen.has(city.name) ? 'selected' : ''}>${escapeHtml(window.Franchisees.label(city.name))}</option>`).join('');
}

function singleCityOptionsHtml(selected = '', includeAll = false) {
  const allOption = includeAll ? '<option value="">Все франшизы</option>' : '';
  return allOption + cityOptions.map((city) => `<option value="${escapeHtml(city.name)}" ${city.name === selected ? 'selected' : ''}>${escapeHtml(window.Franchisees.label(city.name))}</option>`).join('');
}


function renderCityScopeChips(cities = [], role = '') {
  const values = Array.isArray(cities) ? cities.filter(Boolean) : [];
  if (!values.length) return '<span class="settings-city-chip settings-city-chip-all">Все франшизы</span>';
  return values.map((city) => `<span class="settings-city-chip">${escapeHtml(window.Franchisees.label(city))}</span>`).join('');
}

function formatCityScope(cities = [], role = '') {
  if (Array.isArray(cities) && cities.length) return cities.map(window.Franchisees.label).join(', ');
  return 'Все франшизы';
}

function setMessage(text, type = '') {
  const el = byId('settingsMessage');
  if (!el) return;
  el.textContent = text || '';
  el.className = `settings-message ${type}`.trim();
}
function setAccessMessage(text, type = '') {
  const el = byId('settingsAccessMessage');
  if (!el) return;
  el.textContent = text || '';
  el.className = `settings-message ${type}`.trim();
}

const apiJson = (url, options = {}) => AppRuntime.apiJson(url, options);
const withApiAction = (action, options = {}) => AppRuntime.withApiAction(action, options);

async function loadUsers() {
  try {
    const data = await apiJson('/api/settings/users');
    roles = data.roles || roles;
    permissions = data.permissions || permissions;
    if (Array.isArray(data.modules)) { PERMISSION_LABELS = Object.fromEntries(data.modules.map((m) => [m.key, m.label])); }
    rolePermissions = data.rolePermissions || rolePermissions;
    cityOptions = (data.cities || cityOptions).filter((city) => city.isActive !== false);
    document.getElementById('newRole').innerHTML = roleOptions('manager');
    document.getElementById('newCityScope').innerHTML = cityOptionsHtml([]);
    const zoneCity = document.getElementById('zoneCity');
    if (zoneCity) zoneCity.innerHTML = singleCityOptionsHtml('76663cd1-710b-490f-aabc-997660fee3f7');
    const zoneFilterCity = document.getElementById('zoneFilterCity');
    if (zoneFilterCity) zoneFilterCity.innerHTML = singleCityOptionsHtml(zoneFilterCity.value || '', true);
    const rowRenderer = window.AppSettingsUsersRenderer?.renderUserRow || renderUserRowFallback;
    const rows = (data.users || []).map((user) => rowRenderer(user, {
      ROLE_LABELS,
      roleOptions,
      cityOptionsHtml,
      formatCityScope,
      renderCityScopeChips,
      permissionCheckboxes,
      permissionBulkActions,
      escapeHtml
    })).join('');
    document.getElementById('usersBody').innerHTML = rows || '<tr><td colspan="7">Пользователей нет</td></tr>';
  } catch (error) {
    document.getElementById('usersBody').innerHTML = `<tr><td colspan="7">${escapeHtml(error.message)}</td></tr>`;
  }
}

function renderUserRowFallback(user, context = {}) {
  const ROLE_LABELS_LOCAL = context.ROLE_LABELS || ROLE_LABELS;
  const roleOptionsLocal = context.roleOptions || roleOptions;
  const cityOptionsHtmlLocal = context.cityOptionsHtml || cityOptionsHtml;
  const formatCityScopeLocal = context.formatCityScope || formatCityScope;
  const renderCityScopeChipsLocal = context.renderCityScopeChips || renderCityScopeChips;
  const permissionCheckboxesLocal = context.permissionCheckboxes || permissionCheckboxes;
  const permissionBulkActionsLocal = context.permissionBulkActions || permissionBulkActions;
  const escapeHtmlLocal = context.escapeHtml || escapeHtml;
  return `
      <tr data-user-id="${user.id}" data-current-role="${user.role}" data-current-active="${user.isActive ? '1' : '0'}">
        <td><b>${escapeHtmlLocal(user.login)}</b><br><span class="role-pill">${ROLE_LABELS_LOCAL[user.role] || user.role}</span></td>
        <td><select data-role>${roleOptionsLocal(user.role)}</select></td>
        <td><select data-city-scope multiple size="3" aria-label="Франшизы пользователя">${cityOptionsHtmlLocal(user.cityScope || [])}</select><div class="settings-city-chips" aria-label="Активный cityScope">${renderCityScopeChipsLocal(user.cityScope, user.role)}</div><span class="settings-subtitle">${escapeHtmlLocal(formatCityScopeLocal(user.cityScope, user.role))}</span></td>
        <td>${permissionCheckboxesLocal(user.permissions || {})}${permissionBulkActionsLocal()}</td>
        <td><select data-active><option value="1" ${user.isActive ? 'selected' : ''}>Активен</option><option value="0" ${!user.isActive ? 'selected' : ''}>Отключен</option></select></td>
        <td><input data-password type="password" placeholder="Оставить прежний" autocomplete="new-password"></td>
        <td><button class="settings-btn secondary" type="button" data-save>Сохранить</button></td>
      </tr>`;
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
}

byId('createUserForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  setMessage('');
  try {
    await withApiAction(() => apiJson('/api/settings/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        login: byId('newLogin').value,
        password: byId('newPassword').value,
        role: byId('newRole').value,
        permissions: rolePermissions[byId('newRole').value],
        cityScope: (() => { const c = selectedCityScope(byId('newCityScope')); ensureRoleCityScope(byId('newRole').value, c); return c; })()
      })
    }), { button: event.submitter, loadingText: 'Добавляем...' });
    event.target.reset();
    byId('newRole').value = 'manager';
    byId('newCityScope').innerHTML = cityOptionsHtml([]);
    setMessage('Пользователь добавлен', 'ok');
    await loadUsers();
    await loadAudit();
  } catch (error) {
    setMessage(error.message, 'error');
  }
});

byId('newRole')?.addEventListener('change', () => {
  const role = byId('newRole')?.value || '';
  const citySelect = byId('newCityScope');
  if (!citySelect) return;
  citySelect.disabled = role === 'admin';
  if (role === 'manager' && !citySelect.options.length) {
    citySelect.innerHTML = cityOptionsHtml([]);
  }
});

async function saveUser(event) {
  const row = event.currentTarget.closest('tr');
  const payload = {
    role: row.querySelector('[data-role]').value,
    isActive: row.querySelector('[data-active]').value === '1',
    permissions: collectPermissions(row),
    cityScope: (() => { const c = selectedCityScope(row.querySelector('[data-city-scope]')); ensureRoleCityScope(row.querySelector('[data-role]').value, c); return c; })()
  };
  const password = row.querySelector('[data-password]').value;
  if (password) payload.password = password;
  if (row.dataset.currentActive === '1' && !payload.isActive) {
    if (!(await AppUI.confirmDanger('Отключить пользователя?'))) return;
  }
  if (row.dataset.currentRole === 'admin' && payload.role !== 'admin') {
    if (!(await AppUI.confirmDanger('Изменить роль администратора?'))) return;
  }
  try {
    await withApiAction(() => apiJson(`/api/settings/users/${row.dataset.userId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }), { button: event.currentTarget, loadingText: 'Сохраняем...' });
    setMessage('Изменения сохранены', 'ok');
    await loadUsers();
    await loadAudit();
  } catch (error) {
    setMessage(error.message, 'error');
  }
}


byId('changePasswordForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await withApiAction(() => apiJson('/api/me/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: byId('currentPassword').value,
        newPassword: byId('myNewPassword').value
      })
    }), { button: event.submitter, loadingText: 'Меняем...' });
    event.target.reset();
    setMessage('Пароль изменен', 'ok');
  } catch (error) {
    setMessage(error.message, 'error');
  }
});


function setPolygonCitiesMessage(text, type = '') {
  const el = byId('polygonCitiesMessage');
  if (!el) return;
  el.textContent = text || '';
  el.className = `settings-message ${type}`.trim();
}


function publicMapDiagnosticsLink(cityName = '') {
  const params = new URLSearchParams({ state: 'problem' });
  if (cityName) params.set('city', cityName);
  return `/api/polygon-stats/public-map/diagnostics?${params.toString()}`;
}

function setPolygonCitiesDiagnosticsMessage(text, type = '', cityName = '') {
  const el = byId('polygonCitiesMessage');
  if (!el) return;
  const href = publicMapDiagnosticsLink(cityName);
  el.innerHTML = `${escapeHtml(text || '')} <a class="settings-link" href="${escapeHtml(href)}" target="_blank" rel="noopener">Public map diagnostics</a>`;
  el.className = `settings-message ${type}`.trim();
}

function renderPolygonCityOptions(select, selected = '76663cd1-710b-490f-aabc-997660fee3f7') {
  if (!select) return;
  select.innerHTML = singleCityOptionsHtml(selected);
}

async function loadPolygonCities(selectedCity = '76663cd1-710b-490f-aabc-997660fee3f7') {
  const body = byId('polygonCitiesBody');
  if (!body) return;
  try {
    const [data, cityData] = await Promise.all([
      apiJson('/api/settings/polygon-cities'),
      apiJson('/api/settings/cities')
    ]);
    const assignSelect = byId('polygonAssignName');
    if (assignSelect) {
      const names = data.rootPolygons || [];
      assignSelect.innerHTML = names.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(window.Franchisees.label(name))}</option>`).join('');
      assignSelect.disabled = !names.length;
    }
    renderPolygonCityOptions(byId('polygonAssignCity'), selectedCity);
    renderPolygonCityOptions(byId('polygonCreateCity'), selectedCity);
    renderPolygonCityOptions(byId('polygonUploadCity'), selectedCity);
    const polygonByCity = new Map((data.cities || []).map((city) => [city.name, city]));
    const rows = (cityData.cities || data.cities || []).map((city) => {
      const polygonInfo = polygonByCity.get(city.name) || city;
      const isActive = city.isActive !== false;
      return `
      <tr>
        <td><b>${escapeHtml(city.label || window.Franchisees.label(city.name))}</b><br><span class="settings-subtitle">${escapeHtml(city.folderCode || city.code || '')}</span></td>
        <td><span class="role-pill">${isActive ? 'Активен' : 'Отключён'}</span></td>
        <td><code>${escapeHtml(polygonInfo.polygonsDir || city.polygonsDir || '')}</code></td>
        <td>${(polygonInfo.polygons || []).length ? polygonInfo.polygons.map((name) => `<span class="role-pill">${escapeHtml(name)}</span>`).join(' ') : '<span class="settings-subtitle">Пока нет полигонов</span>'}</td>
        <td><button class="settings-btn secondary app-mobile-action" type="button" data-diagnose-city="${escapeHtml(city.folderCode || city.key || city.name)}">Диагностика</button> <button class="settings-btn secondary app-mobile-action" type="button" data-toggle-city="${escapeHtml(city.folderCode || city.key || city.name)}" data-active="${isActive ? 'false' : 'true'}">${isActive ? 'Отключить' : 'Включить'}</button></td>
      </tr>`;
    }).join('');
    body.innerHTML = rows || '<tr><td colspan="5">Нет франшиз для полигонов</td></tr>';
    const unassigned = data.unassignedPolygons || [];
    setPolygonCitiesMessage(unassigned.length ? `Не привязаны к франшизам: ${unassigned.join(', ')}` : 'Все общие полигоны привязаны или находятся в папках франшиз', unassigned.length ? '' : 'ok');
  } catch (error) {
    body.innerHTML = `<tr><td colspan="3">${escapeHtml(error.message)}</td></tr>`;
    setPolygonCitiesMessage(error.message, 'error');
  }
}

byId('polygonCitiesBody')?.addEventListener('click', async (event) => {
  const diagnosticsButton = event.target.closest('[data-diagnose-city]');
  if (diagnosticsButton) {
    setPolygonCitiesMessage('');
    try {
      const key = diagnosticsButton.dataset.diagnoseCity;
      const diagnostics = await withApiAction(() => apiJson(`/api/settings/cities/${encodeURIComponent(key)}/diagnostics`), { button: diagnosticsButton, loadingText: 'Проверяем...' });
      const warnings = diagnostics.warnings || [];
      const files = diagnostics.files || {};
      const message = warnings.length
        ? `Диагностика ${window.Franchisees.label(diagnostics.city?.name || key)}: ${warnings.join('; ')}`
        : `Диагностика ${window.Franchisees.label(diagnostics.city?.name || key)}: OK · полигонов ${files.polygonsCount || 0} · vendings ${files.vendingsExists ? 'найден' : 'не найден'}`;
      setPolygonCitiesDiagnosticsMessage(message, warnings.length ? '' : 'ok', diagnostics.city?.name || key);
    } catch (error) {
      setPolygonCitiesMessage(error.message, 'error');
    }
    return;
  }
  const button = event.target.closest('[data-toggle-city]');
  if (!button) return;
  setPolygonCitiesMessage('');
  try {
    const key = button.dataset.toggleCity;
    const isActive = button.dataset.active === 'true';
    await withApiAction(() => apiJson(`/api/settings/cities/${encodeURIComponent(key)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive })
    }), { button, loadingText: isActive ? 'Включаем...' : 'Отключаем...' });
    setPolygonCitiesMessage(isActive ? 'Франшиза включён' : 'Франшиза отключён', 'ok');
    await loadUsers();
    await loadPolygonCities();
    await loadAudit();
  } catch (error) {
    setPolygonCitiesMessage(error.message, 'error');
  }
});


byId('cityCreateForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  setPolygonCitiesMessage('');
  try {
    const aliases = String(byId('cityCreateAliases')?.value || '').split(',').map((item) => item.trim()).filter(Boolean);
    const result = await withApiAction(() => apiJson('/api/settings/cities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: byId('cityCreateName').value, key: byId('cityCreateKey').value, aliases })
    }), { button: event.submitter, loadingText: 'Добавляем...' });
    cityOptions = (result.cities || cityOptions).filter((city) => city.isActive !== false);
    byId('cityCreateName').value = '';
    byId('cityCreateKey').value = '';
    byId('cityCreateAliases').value = '';
    byId('newCityScope').innerHTML = cityOptionsHtml([]);
    setPolygonCitiesMessage('Франшиза добавлен и доступен по всему сайту', 'ok');
    await loadPolygonCities(result.city?.name || '76663cd1-710b-490f-aabc-997660fee3f7');
    await loadZones();
    await loadAudit();
  } catch (error) {
    setPolygonCitiesMessage(error.message, 'error');
  }
});

byId('polygonAssignForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  setPolygonCitiesMessage('');
  try {
    await withApiAction(() => apiJson('/api/settings/polygon-cities/assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ polygon: byId('polygonAssignName').value, city: byId('polygonAssignCity').value })
    }), { button: event.submitter, loadingText: 'Привязываем...' });
    setPolygonCitiesMessage('Полигон привязан к франшизе', 'ok');
    await loadPolygonCities(byId('polygonAssignCity')?.value || '76663cd1-710b-490f-aabc-997660fee3f7');
    await loadAudit();
  } catch (error) {
    setPolygonCitiesMessage(error.message, 'error');
  }
});

byId('polygonCreateForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  setPolygonCitiesMessage('');
  try {
    await withApiAction(() => apiJson('/api/settings/polygon-cities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: byId('polygonCreateName').value, city: byId('polygonCreateCity').value, geojson: byId('polygonCreateGeojson').value })
    }), { button: event.submitter, loadingText: 'Добавляем...' });
    byId('polygonCreateName').value = '';
    byId('polygonCreateGeojson').value = '';
    setPolygonCitiesMessage('Полигон добавлен в папку франшизы', 'ok');
    await loadPolygonCities(byId('polygonCreateCity')?.value || '76663cd1-710b-490f-aabc-997660fee3f7');
    await loadAudit();
  } catch (error) {
    setPolygonCitiesMessage(error.message, 'error');
  }
});

byId('polygonUploadForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  setPolygonCitiesMessage('');
  try {
    const file = byId('polygonUploadFile')?.files?.[0];
    if (!file) throw new Error('Выберите GeoJSON файл');
    const form = new FormData();
    form.append('geojsonFile', file);
    form.append('name', byId('polygonUploadName')?.value || file.name);
    form.append('city', byId('polygonUploadCity')?.value || '');
    await withApiAction(() => apiJson('/api/settings/polygon-cities/upload', { method: 'POST', body: form }), { button: event.submitter, loadingText: 'Загружаем...' });
    byId('polygonUploadFile').value = '';
    byId('polygonUploadName').value = '';
    setPolygonCitiesMessage('GeoJSON загружен в папку франшизы', 'ok');
    await loadPolygonCities(byId('polygonUploadCity')?.value || '76663cd1-710b-490f-aabc-997660fee3f7');
    await loadAudit();
  } catch (error) {
    setPolygonCitiesMessage(error.message, 'error');
  }
});


async function loadSalarySettings() {
  const data = await apiJson('/api/settings/salary-settings');
  const settings = data.settings || {};
  ['courierRate','engineeringRate','moverRate','iotRate','moverFixedPay','moverFixedMin','moverFixedMax'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = settings[id] ?? '';
  });
}

byId('salarySettingsForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const payload = Object.fromEntries(['courierRate','engineeringRate','moverRate','iotRate','moverFixedPay','moverFixedMin','moverFixedMax'].map((id) => [id, Number(byId(id).value)]));
    await withApiAction(() => apiJson('/api/settings/salary-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }), { button: event.submitter, loadingText: 'Сохраняем...' });
    setMessage('Ставки зарплаты сохранены', 'ok');
    await loadAudit();
  } catch (error) {
    setMessage(error.message, 'error');
  }
});


function setZonesMessage(text, type = '') {
  const el = byId('zonesMessage');
  el.textContent = text || '';
  el.className = `settings-message ${type}`.trim();
}

async function loadZones() {
  try {
    const role = document.getElementById('zoneFilterRole').value;
    const city = document.getElementById('zoneFilterCity')?.value || '';
    const params = new URLSearchParams({ roleType: role && role !== 'all' ? role : 'all' });
    if (city) params.set('city', city);
    const zones = await apiJson(`/api/bookings/schedule/zones?${params.toString()}`);
    const rows = (zones || []).map((zone) => `
      <tr data-zone-id="${zone.id}">
        <td><b>${escapeHtml(zone.name)}</b><br><span class="settings-subtitle">${escapeHtml(zone.shortName || zone.name)}</span></td>
        <td><span class="zone-role-pill">${ZONE_ROLE_LABELS[zone.roleType] || zone.roleType}</span></td>
        <td>${escapeHtml(window.Franchisees.label(zone.city || '76663cd1-710b-490f-aabc-997660fee3f7'))}</td>
        <td>${Number.isInteger(Number(zone.id)) ? `<button class="settings-danger-btn" type="button" data-delete-zone>Удалить</button>` : '<span class="settings-subtitle">Базовая зона</span>'}</td>
      </tr>`).join('');
    document.getElementById('zonesBody').innerHTML = rows || '<tr><td colspan="4">Зон пока нет</td></tr>';
  } catch (error) {
    document.getElementById('zonesBody').innerHTML = `<tr><td colspan="4">${escapeHtml(error.message)}</td></tr>`;
  }
}

byId('zoneFilterRole')?.addEventListener('change', loadZones);
byId('zoneFilterCity')?.addEventListener('change', loadZones);

byId('zoneForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  setZonesMessage('');
  try {
    await withApiAction(() => apiJson('/api/bookings/schedule/zones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: document.getElementById('zoneName').value, roleType: document.getElementById('zoneRole').value, city: document.getElementById('zoneCity').value })
    }), { button: event.submitter, loadingText: 'Добавляем...' });
    document.getElementById('zoneName').value = '';
    setZonesMessage('Зона добавлена', 'ok');
    await loadZones();
    await loadAudit();
  } catch (error) {
    setZonesMessage(error.message, 'error');
  }
});

async function deleteZone(event) {
  const row = event.currentTarget.closest('tr');
  if (!(await AppUI.confirmDanger('Удалить зону из расписания?'))) return;
  try {
    await withApiAction(() => apiJson(`/api/bookings/schedule/zones/${row.dataset.zoneId}`, { method: 'DELETE' }), { button: event.currentTarget, loadingText: 'Удаляем...' });
    setZonesMessage('Зона удалена', 'ok');
    await loadZones();
    await loadAudit();
  } catch (error) {
    setZonesMessage(error.message, 'error');
  }
}

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (e) { return value; }
}

function formatChanges(value) {
  const changes = parseMaybeJson(value);
  if (!Array.isArray(changes) || !changes.length) return '—';
  return changes.slice(0, 4).map((change) => `${escapeHtml(change.field)}: ${escapeHtml(change.from ?? '—')} → ${escapeHtml(change.to ?? '—')}`).join('<br>');
}

async function loadAudit() {
  try {
    const data = await apiJson('/api/settings/audit?limit=50');
    const rows = (data.logs || []).map((log) => `
      <tr><td>${escapeHtml(new Date(log.createdAt).toLocaleString('ru-RU'))}</td><td>${escapeHtml(log.createdBy)}</td><td>${escapeHtml(log.entityType)}</td><td>${escapeHtml(log.action)}</td><td>${escapeHtml(log.entityId)}</td><td class="audit-details">${formatChanges(log.changes)}</td></tr>`).join('');
    document.getElementById('auditBody').innerHTML = rows || '<tr><td colspan="6">Пока нет действий</td></tr>';
  } catch (error) {
    document.getElementById('auditBody').innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`;
  }
}


byId('usersBody')?.addEventListener('click', (event) => {
  const allBtn = event.target.closest('[data-permissions-all]');
  if (allBtn) {
    const row = allBtn.closest('tr');
    row?.querySelectorAll('[data-permission]')?.forEach((input) => { input.checked = true; });
    return;
  }
  const noneBtn = event.target.closest('[data-permissions-none]');
  if (noneBtn) {
    const row = noneBtn.closest('tr');
    row?.querySelectorAll('[data-permission]')?.forEach((input) => { input.checked = false; });
    return;
  }
  const button = event.target.closest('[data-save]');
  if (button) saveUser({ currentTarget: button });
});

byId('usersBody')?.addEventListener('change', (event) => {
  const roleSelect = event.target.closest('[data-role]');
  if (!roleSelect) return;
  const row = roleSelect.closest('tr');
  const cityScopeSelect = row?.querySelector('[data-city-scope]');
  if (!cityScopeSelect) return;
  const role = roleSelect.value;
  cityScopeSelect.disabled = role === 'admin';
  if (role === 'manager' && !cityScopeSelect.options.length) {
    cityScopeSelect.innerHTML = cityOptionsHtml([]);
  }
});

byId('zonesBody')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-delete-zone]');
  if (button) deleteZone({ currentTarget: button });
});


let markerLayers = [];


function setCompensationSettingsMessage(text, type = '') {
  const el = byId('compensationSettingsMessage');
  if (!el) return;
  el.textContent = text || '';
  el.className = `settings-message ${type}`.trim();
}

function parseLines(value = '') {
  const seen = new Set();
  const result = [];
  String(value || '').split(/\r?\n/).forEach((line) => {
    const text = line.trim().replace(/\s+/g, ' ');
    const key = text.toLowerCase();
    if (!text || seen.has(key)) return;
    seen.add(key);
    result.push(text);
  });
  return result;
}

async function loadCompensationSettings() {
  const textarea = byId('compAdjustmentReasons');
  if (!textarea) return;
  try {
    const data = await apiJson('/api/settings/compensations');
    textarea.value = (Array.isArray(data.adjustmentReasons) ? data.adjustmentReasons : []).join('\n');
  } catch (error) {
    setCompensationSettingsMessage(error.message, 'error');
  }
}

byId('compensationSettingsForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const adjustmentReasons = parseLines(byId('compAdjustmentReasons')?.value || '');
  try {
    const data = await withApiAction(() => apiJson('/api/settings/compensations', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adjustmentReasons })
    }), { button: event.submitter, loadingText: 'Сохраняем...' });
    byId('compAdjustmentReasons').value = (data.adjustmentReasons || adjustmentReasons).join('\n');
    setCompensationSettingsMessage('Причины корректировок сохранены', 'ok');
    await loadAudit();
  } catch (error) {
    setCompensationSettingsMessage(error.message, 'error');
  }
});

function setMarkerLayersMessage(text, type = '') {
  const el = byId('markerLayersMessage');
  if (!el) return;
  el.textContent = text || '';
  el.className = `settings-message ${type}`.trim();
}

function markerLayerId(label = '') {
  return String(label || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || `layer-${Date.now()}`;
}

function markerLayerRows() {
  return markerLayers.map((layer, index) => `
    <tr data-marker-layer-index="${index}">
      <td><input data-marker-field="enabled" type="checkbox" ${layer.enabled !== false ? 'checked' : ''} aria-label="Фильтр включён"></td>
      <td><input data-marker-field="label" value="${escapeHtml(layer.label || '')}" required></td>
      <td><input data-marker-field="fileName" value="${escapeHtml(layer.fileName || '')}" required></td>
      <td><input data-marker-field="categoryPattern" value="${escapeHtml(layer.categoryPattern || '')}" placeholder="${escapeHtml(layer.label || '')}"></td>
      <td><input data-marker-field="donePattern" value="${escapeHtml(layer.donePattern || '')}" placeholder="необязательно"></td>
      <td><input data-marker-field="color" type="color" value="${escapeHtml(layer.color || '#2563eb')}"></td>
      <td>${['vobler', 'sim'].includes(layer.id) ? '<span class="settings-subtitle">Базовый</span>' : '<button class="settings-danger-btn" type="button" data-delete-marker-layer>Удалить</button>'}</td>
    </tr>`).join('') || '<tr><td colspan="7">Фильтры ещё не добавлены</td></tr>';
}

function renderMarkerLayers() {
  const body = byId('markerLayersBody');
  if (!body) return;
  body.innerHTML = markerLayerRows() + (markerLayers.length ? '<tr><td colspan="7"><button class="settings-btn" type="button" id="saveMarkerLayersBtn">Сохранить фильтры</button></td></tr>' : '');
}

async function saveMarkerLayers(button) {
  const rows = [...(byId('markerLayersBody')?.querySelectorAll('tr[data-marker-layer-index]') || [])];
  const layers = rows.map((row, fallbackIndex) => {
    const previous = markerLayers[Number(row.dataset.markerLayerIndex)] || {};
    const value = (field) => row.querySelector(`[data-marker-field="${field}"]`)?.value || '';
    const checked = (field) => row.querySelector(`[data-marker-field="${field}"]`)?.checked === true;
    return {
      ...previous,
      id: previous.id || markerLayerId(value('label') || previous.label),
      label: value('label'),
      fileName: value('fileName'),
      categoryPattern: value('categoryPattern') || value('label'),
      donePattern: value('donePattern'),
      color: value('color') || '#2563eb',
      enabled: checked('enabled'),
    };
  });
  const data = await withApiAction(() => apiJson('/api/settings/polygon-map-layers', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ layers })
  }), { button, loadingText: 'Сохраняем...' });
  markerLayers = Array.isArray(data.layers) ? data.layers : layers;
  renderMarkerLayers();
  setMarkerLayersMessage('Фильтры карты сохранены', 'ok');
  await loadAudit();
}

async function loadMarkerLayers() {
  const body = byId('markerLayersBody');
  if (!body) return;
  try {
    const data = await apiJson('/api/settings/polygon-map-layers');
    markerLayers = Array.isArray(data.layers) ? data.layers : [];
    renderMarkerLayers();
  } catch (error) {
    body.innerHTML = `<tr><td colspan="7">${escapeHtml(error.message)}</td></tr>`;
  }
}

byId('markerLayerForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const label = byId('markerLayerLabel').value.trim();
  const fileName = byId('markerLayerFileName').value.trim();
  if (!label || !fileName) return;
  markerLayers.push({
    id: markerLayerId(label),
    label,
    fileName,
    categoryPattern: byId('markerLayerCategoryPattern').value.trim() || label,
    donePattern: byId('markerLayerDonePattern').value.trim(),
    color: byId('markerLayerColor').value || '#2563eb',
    enabled: true,
  });
  renderMarkerLayers();
  event.currentTarget.reset();
  byId('markerLayerColor').value = '#2563eb';
  await saveMarkerLayers(event.submitter);
});

byId('markerLayersBody')?.addEventListener('click', async (event) => {
  const deleteButton = event.target.closest('[data-delete-marker-layer]');
  if (deleteButton) {
    const row = deleteButton.closest('tr[data-marker-layer-index]');
    markerLayers.splice(Number(row.dataset.markerLayerIndex), 1);
    renderMarkerLayers();
    await saveMarkerLayers(deleteButton);
    return;
  }
  const saveButton = event.target.closest('#saveMarkerLayersBtn');
  if (saveButton) await saveMarkerLayers(saveButton);
});

async function initSettingsPage() {
  const me = await apiJson('/api/me').catch(() => ({ user: null }));
  const role = me?.user?.role || '';
  const isAdmin = role === 'admin';
  document.querySelectorAll('[data-admin-only]').forEach((el) => {
    el.hidden = !isAdmin;
  });
  if (!isAdmin) {
    setAccessMessage('Доступны только личные настройки (смена пароля). Для управления пользователями нужен администратор.', 'ok');
    return;
  }
  setAccessMessage('');
  await loadUsers();
  await loadPolygonCities();
  await loadMarkerLayers();
  await loadCompensationSettings();
  await loadSalarySettings();
  await loadZones();
  await loadAudit();
}

initSettingsPage();

