const ROLE_LABELS = { admin: 'Администратор', manager: 'Менеджер', viewer: 'Только просмотр' };
let PERMISSION_LABELS = { slots: 'Слоты', heatmap: 'Теплокарта', nrp: 'NRP', salary: 'Зарплата', compensations: 'Компенсации', consumables: 'Расходники', csvExport: 'Выгрузка CSV', deleteRecords: 'Удаление записей' };
const ZONE_ROLE_LABELS = { engineer: 'Муверы/инженеры', courier: 'Курьеры' };
let roles = ['admin', 'manager', 'viewer'];
let permissions = Object.keys(PERMISSION_LABELS);
let rolePermissions = {};

function roleOptions(selected) {
  return roles.map((role) => `<option value="${role}" ${role === selected ? 'selected' : ''}>${ROLE_LABELS[role] || role}</option>`).join('');
}

function permissionCheckboxes(userPermissions = {}) {
  return `<div class="permissions-grid">${permissions.map((permission) => `
    <label><input type="checkbox" data-permission="${permission}" ${userPermissions[permission] ? 'checked' : ''}>${PERMISSION_LABELS[permission] || permission}</label>`).join('')}</div>`;
}

function collectPermissions(root) {
  return Object.fromEntries([...root.querySelectorAll('[data-permission]')].map((input) => [input.dataset.permission, input.checked]));
}

function setMessage(text, type = '') {
  const el = document.getElementById('settingsMessage');
  el.textContent = text || '';
  el.className = `settings-message ${type}`.trim();
}

async function apiJson(url, options = {}) {
  const method = options.method || 'GET';
  const body = options.body ? JSON.parse(options.body) : undefined;
  const headers = options.headers || {};
  return apiClient.json(url, { method, body, headers });
}

async function loadUsers() {
  try {
    const data = await apiJson('/api/settings/users');
    roles = data.roles || roles;
    permissions = data.permissions || permissions;
    if (Array.isArray(data.modules)) { PERMISSION_LABELS = Object.fromEntries(data.modules.map((m) => [m.key, m.label])); }
    rolePermissions = data.rolePermissions || rolePermissions;
    document.getElementById('newRole').innerHTML = roleOptions('manager');
    const rows = (data.users || []).map((user) => `
      <tr data-user-id="${user.id}" data-current-role="${user.role}" data-current-active="${user.isActive ? '1' : '0'}">
        <td><b>${escapeHtml(user.login)}</b><br><span class="role-pill">${ROLE_LABELS[user.role] || user.role}</span></td>
        <td><select data-role>${roleOptions(user.role)}</select></td>
        <td>${permissionCheckboxes(user.permissions || {})}</td>
        <td><select data-active><option value="1" ${user.isActive ? 'selected' : ''}>Активен</option><option value="0" ${!user.isActive ? 'selected' : ''}>Отключен</option></select></td>
        <td><input data-password type="password" placeholder="Оставить прежний" autocomplete="new-password"></td>
        <td><button class="settings-btn secondary" type="button" data-save>Сохранить</button></td>
      </tr>`).join('');
    document.getElementById('usersBody').innerHTML = rows || '<tr><td colspan="6">Пользователей нет</td></tr>';
    document.querySelectorAll('[data-save]').forEach((btn) => btn.addEventListener('click', saveUser));
  } catch (error) {
    document.getElementById('usersBody').innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`;
  }
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
}

document.getElementById('createUserForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  setMessage('');
  try {
    await apiJson('/api/settings/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        login: document.getElementById('newLogin').value,
        password: document.getElementById('newPassword').value,
        role: document.getElementById('newRole').value,
        permissions: rolePermissions[document.getElementById('newRole').value]
      })
    });
    event.target.reset();
    document.getElementById('newRole').value = 'manager';
    setMessage('Пользователь добавлен', 'ok');
    await loadUsers();
    await loadAudit();
  } catch (error) {
    setMessage(error.message, 'error');
  }
});

async function saveUser(event) {
  const row = event.currentTarget.closest('tr');
  const payload = {
    role: row.querySelector('[data-role]').value,
    isActive: row.querySelector('[data-active]').value === '1',
    permissions: collectPermissions(row)
  };
  const password = row.querySelector('[data-password]').value;
  if (password) payload.password = password;
  if (row.dataset.currentActive === '1' && !payload.isActive) {
    if (!(await AppUI.confirmDanger('Отключить пользователя?'))) return;
  }
  if (row.dataset.currentRole === 'admin' && payload.role !== 'admin') {
    if (!(await AppUI.confirmDanger('Изменить роль администратора?'))) return;
  }
  const doneLoading = AppUI.setLoading(event.currentTarget, 'Сохраняем...');
  try {
    await apiJson(`/api/settings/users/${row.dataset.userId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    setMessage('Изменения сохранены', 'ok');
    await loadUsers();
    await loadAudit();
  } catch (error) {
    setMessage(error.message, 'error');
  } finally {
    doneLoading();
  }
}


document.getElementById('changePasswordForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await apiJson('/api/me/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: document.getElementById('currentPassword').value,
        newPassword: document.getElementById('myNewPassword').value
      })
    });
    event.target.reset();
    setMessage('Пароль изменен', 'ok');
  } catch (error) {
    setMessage(error.message, 'error');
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

document.getElementById('salarySettingsForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const payload = Object.fromEntries(['courierRate','engineeringRate','moverRate','iotRate','moverFixedPay','moverFixedMin','moverFixedMax'].map((id) => [id, Number(document.getElementById(id).value)]));
    await apiJson('/api/settings/salary-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    setMessage('Ставки зарплаты сохранены', 'ok');
    await loadAudit();
  } catch (error) {
    setMessage(error.message, 'error');
  }
});


function setZonesMessage(text, type = '') {
  const el = document.getElementById('zonesMessage');
  el.textContent = text || '';
  el.className = `settings-message ${type}`.trim();
}

async function loadZones() {
  try {
    const role = document.getElementById('zoneFilterRole').value;
    const query = role && role !== 'all' ? `?roleType=${encodeURIComponent(role)}` : '?roleType=all';
    const zones = await apiJson(`/api/bookings/schedule/zones${query}`);
    const rows = (zones || []).map((zone) => `
      <tr data-zone-id="${zone.id}">
        <td><b>${escapeHtml(zone.name)}</b><br><span class="settings-subtitle">${escapeHtml(zone.shortName || zone.name)}</span></td>
        <td><span class="zone-role-pill">${ZONE_ROLE_LABELS[zone.roleType] || zone.roleType}</span></td>
        <td>${Number.isInteger(Number(zone.id)) ? `<button class="settings-danger-btn" type="button" data-delete-zone>Удалить</button>` : '<span class="settings-subtitle">Базовая зона</span>'}</td>
      </tr>`).join('');
    document.getElementById('zonesBody').innerHTML = rows || '<tr><td colspan="3">Зон пока нет</td></tr>';
    document.querySelectorAll('[data-delete-zone]').forEach((btn) => btn.addEventListener('click', deleteZone));
  } catch (error) {
    document.getElementById('zonesBody').innerHTML = `<tr><td colspan="3">${escapeHtml(error.message)}</td></tr>`;
  }
}

document.getElementById('zoneFilterRole').addEventListener('change', loadZones);

document.getElementById('zoneForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  setZonesMessage('');
  try {
    await apiJson('/api/bookings/schedule/zones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: document.getElementById('zoneName').value, roleType: document.getElementById('zoneRole').value })
    });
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
  const doneLoading = AppUI.setLoading(event.currentTarget, 'Удаляем...');
  try {
    await apiJson(`/api/bookings/schedule/zones/${row.dataset.zoneId}`, { method: 'DELETE' });
    setZonesMessage('Зона удалена', 'ok');
    await loadZones();
    await loadAudit();
  } catch (error) {
    setZonesMessage(error.message, 'error');
  } finally {
    doneLoading();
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

async function initSettingsPage() {
  await loadUsers();
  await loadSalarySettings();
  await loadZones();
  await loadAudit();
}

initSettingsPage();
