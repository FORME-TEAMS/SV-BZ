function go(path){ window.location.href = path; }
document.getElementById('mobileSlotsNrp')?.addEventListener('click',()=>go('/'));
document.getElementById('mobileScheduleNrp')?.addEventListener('click',()=>go('/schedule'));
document.getElementById('mobileSalaryNrp')?.addEventListener('click',()=>go('/salary'));
document.getElementById('mobileTasksNrp')?.addEventListener('click',()=>go('/tasks'));

document.getElementById('mobileMenuBtnNrp')?.addEventListener('click',()=>{
    document.getElementById('mobileSidebarNrp').classList.add('open');
    document.getElementById('mobileSidebarOverlayNrp').classList.add('open');
});
document.getElementById('closeSidebarNrp')?.addEventListener('click',()=>{
    document.getElementById('mobileSidebarNrp').classList.remove('open');
    document.getElementById('mobileSidebarOverlayNrp').classList.remove('open');
});


function setHidden(el, hidden){
    if (!el) return;
    const shouldHide = Boolean(hidden);
    el.classList.toggle('is-hidden', shouldHide);
    if (el.classList.contains('nrp-drawer') || el.classList.contains('nrp-modal-overlay')) {
        el.classList.toggle('open', !shouldHide);
    }
}

let lastNrpModalTrigger = null;
function rememberNrpTrigger(event){
    const target = event?.currentTarget;
    if (target && typeof target.focus === 'function') lastNrpModalTrigger = target;
}
function restoreNrpTriggerFocus(){
    if (lastNrpModalTrigger && typeof lastNrpModalTrigger.focus === 'function') {
        lastNrpModalTrigger.focus();
    }
}

function setUploadTab(tab) {
    const isSingle = tab === 'single';
    document.getElementById('uploadMassPanel')?.classList.toggle('active', !isSingle);
    document.getElementById('uploadSinglePanel')?.classList.toggle('active', isSingle);
    document.getElementById('uploadTabMass')?.classList.toggle('active', !isSingle);
    document.getElementById('uploadTabSingle')?.classList.toggle('active', isSingle);
    const massBtn = document.getElementById('uploadCreateBtn');
    const singleBtn = document.getElementById('addBtnDesktop');
    setHidden(massBtn, isSingle);
    setHidden(singleBtn, !isSingle);
}
function openUploadModal(){
    setUploadTab('mass');
    setHidden(document.getElementById('uploadModalCard'), false);
    setHidden(document.getElementById('uploadOverlay'), false);
}
function closeUploadModal(){
    setHidden(document.getElementById('uploadModalCard'), true);
    setHidden(document.getElementById('uploadOverlay'), true);
    restoreNrpTriggerFocus();
}
document.getElementById('openUploadModalBtn')?.addEventListener('click', (event) => {
    rememberNrpTrigger(event);
    openUploadModal();
});
document.getElementById('openUploadModalBtnMobile')?.addEventListener('click', (event) => {
    rememberNrpTrigger(event);
    openUploadModal();
});
document.getElementById('closeUploadModalBtn')?.addEventListener('click', closeUploadModal);
document.getElementById('uploadOverlay')?.addEventListener('click', closeUploadModal);
let activeTab = 'tracker';
let nrpPage = 1;

function readNrpStateFromUrl(){
  const state = window.UrlState?.read(['nq','nt','np']) || {};
  if (state.nt) activeTab = state.nt;
  const parsedPage = Number(state.np || 1);
  if (Number.isFinite(parsedPage) && parsedPage > 0) nrpPage = parsedPage;
  const q = state.nq || '';
  const desk = document.getElementById('searchDisplayDesktop');
  const mob = document.getElementById('searchDisplayMobile');
  if (desk) desk.value = q;
  if (mob) mob.value = q;
}

function writeNrpStateToUrl(query){
  window.UrlState?.write({nq: query || '', nt: activeTab, np: nrpPage});
}

const nrpPageSize = 200;
let nrpTotalPages = 1;
let nrpUserContext = { role: '', editorsAndAdmins: [] };
let nrpRecordsCache = [];
let nrpDataSourceLabel = 'актуальные данные';

async function apiJson(url, options = {}) {
  if (window.AppRuntime?.apiJson) return window.AppRuntime.apiJson(url, options);
  const method = options.method || 'GET';
  let body = options.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) {} }
  return apiClient.json(url, { method, body, headers: options.headers || {} });
}
async function updateNrpRecord(displayNumber, payload) {
    await apiJson(`/api/nrp/${encodeURIComponent(displayNumber)}`, {
        method: 'PUT',
        body: JSON.stringify(payload || {}),
        headers: { 'Content-Type': 'application/json' }
    });
}
async function withNrpAction(action, button = null) {
    try {
        await (window.AppRuntime?.withApiAction ? window.AppRuntime.withApiAction(action, { button, loadingText: 'Выполняем...' }) : action());
        return true;
    } catch (_) {
        return false;
    }
}
let uploadPreviewReady = false;
readNrpStateFromUrl();
document.querySelectorAll(`.nrp-tab-btn[data-tab="${activeTab}"]`).forEach((item) => item.classList.add('active'));

window.renderTablesDebounced = (() => {
    let timer;
    return () => {
        clearTimeout(timer);
        timer = setTimeout(() => { renderTables(); }, 250);
    };
})();

document.querySelectorAll('.nrp-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-tab') || 'tracker';
        nrpPage = 1;
        document.querySelectorAll('.nrp-tab-btn').forEach((item) => item.classList.remove('active'));
        document.querySelectorAll(`.nrp-tab-btn[data-tab="${activeTab}"]`).forEach((item) => item.classList.add('active'));
        renderTables();
    });
});

document.getElementById('nrpRetryBtn')?.addEventListener('click', () => renderTables());

function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, (m) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }[m]));
}


function canEditCreatedBy(role) {
    return role === 'admin';
}

function currentStatusLabel(record) {
    const map = {
        new: 'Новый', pending_tracker: 'Ждет трекер', tracker: 'С трекером', observed: 'Наблюдение', important: 'Важное', archived: 'Архив', repair: 'Ремонт', done: 'Готово'
    };
    return map[statusOf(record)] || statusOf(record);
}

function buildActionsMenu(record) {
    const current = statusOf(record);
    const display = encodeURIComponent(record.displayNumber || '');
    return `<button class="menu-btn edit-row-btn" data-display="${display}">✏️ Редактировать</button>
                        <button class="menu-btn important-row-btn" data-display="${display}" data-important="${current === 'important' ? '1' : '0'}">${current === 'important' ? '⭐ Снять важность' : '⭐ Важная'}</button>
                        <button class="menu-btn create-tracker-btn" data-display="${display}" data-create-tracker="${current === 'pending_tracker' ? '1' : '0'}">${current === 'pending_tracker' ? '↩️ В новые' : '🧾 Создать трекер'}</button>
                        <button class="menu-btn tracker-task-btn" data-display="${display}" data-tracker-task="${current === 'tracker' ? '1' : '0'}">${current === 'tracker' ? '↩️ В новые' : '✅ С трекером'}</button>
                        <button class="menu-btn observe-row-btn" data-display="${display}" data-observed="${current === 'observed' ? '1' : '0'}">${current === 'observed' ? '👁️ Снять наблюдение' : '👁️ Наблюдать'}</button>
                        <button class="menu-btn archive-row-btn" data-display="${display}" data-archived="${current === 'archived' ? '1' : '0'}">${current === 'archived' ? '📤 Достать из архива' : '📥 В архив'}</button><button class="menu-btn history-row-btn" data-display="${display}">🕘 История</button>
                        <button class="menu-btn delete-row-btn" data-display="${display}">🗑️ Удалить строку</button>`;
}

function statusOf(record) {
    return record.processingStatus || (record.isObserved ? 'observed' : record.isImportant ? 'important' : record.isTrackerTask ? 'pending_tracker' : (record.tracker || '').trim() ? 'tracker' : 'new');
}

function isTrackerGroup(record) {
    return statusOf(record) === 'tracker';
}

function isUnprocessed(record) {
    return statusOf(record) === 'new';
}


async function loadNrpUserContext() {
    try {
        const me = await AppApi.getJson('/api/me');
        nrpUserContext.role = me?.user?.role || '';
        if (nrpUserContext.role !== 'admin') return;
        const settings = await apiJson('/api/settings/users');
        nrpUserContext.editorsAndAdmins = (settings.users || [])
            .filter((user) => user.isActive && (user.role === 'admin' || user.role === 'manager'))
            .map((user) => user.login)
            .sort((a, b) => a.localeCompare(b, 'ru'));
    } catch (_) {}
}

function fillEditCreatedBySelect(selectedLogin = '') {
    const select = document.getElementById('editCreatedBy');
    if (!select) return;
    const isAdmin = nrpUserContext.role === 'admin';
    setHidden(select, !isAdmin);
    if (!isAdmin) return;
    select.replaceChildren();
    nrpUserContext.editorsAndAdmins.forEach((login) => {
        const option = document.createElement('option');
        option.value = login;
        option.textContent = login;
        select.appendChild(option);
    });
    if (selectedLogin && nrpUserContext.editorsAndAdmins.includes(selectedLogin)) select.value = selectedLogin;
}


function setTableStatus(text){
    const status = document.getElementById('nrpTableStatus');
    if (status) status.textContent = text || '';
}
function updateNrpPaginationInfo() {
    const text = `${nrpPage}/${nrpTotalPages}`;
    const mobile = document.getElementById('nrpPageInfo');
    const desktop = document.getElementById('nrpPageInfoDesktop');
    if (mobile) mobile.textContent = text;
    if (desktop) desktop.textContent = text;
    const prevDisabled = nrpPage <= 1;
    const nextDisabled = nrpPage >= nrpTotalPages;
    document.getElementById('nrpPrevPage')?.toggleAttribute('disabled', prevDisabled);
    document.getElementById('nrpPrevPageDesktop')?.toggleAttribute('disabled', prevDisabled);
    document.getElementById('nrpNextPage')?.toggleAttribute('disabled', nextDisabled);
    document.getElementById('nrpNextPageDesktop')?.toggleAttribute('disabled', nextDisabled);
}

function getNrpStatus(record) {
    if (statusOf(record) === 'observed') return { className: 'nrp-dot-observed', label: 'Наблюдение' };
    if (statusOf(record) === 'pending_tracker') return { className: 'nrp-dot-tracker-task', label: 'Ждет создания трекера' };
    if (statusOf(record) === 'tracker') return { className: 'nrp-dot-has-tracker', label: 'Есть трекер' };
    if (statusOf(record) === 'important' || statusOf(record) === 'new') return { className: 'nrp-dot-needs-action', label: 'Нужно действие' };
    return { className: 'nrp-dot-default', label: 'Обычная запись' };
}

function matchesNrpSearch(record, query) {
    if (!query) return true;
    const haystack = [
        record.displayNumber,
        record.placeName,
        record.address,
        record.reason,
        record.tracker,
        record.status,
        record.franchiseeName,
        record.b2b,
        record.createdBy
    ].map((value) => String(value || '').toLowerCase()).join(' ');
    return haystack.includes(query.toLowerCase());
}

function getTrackerDisplay(record) {
    const tracker = (record.tracker || '').trim();
    if (!tracker) return '';
    const label = `${tracker.substring(0, 50)}${tracker.length > 50 ? '...' : ''}`;
    const href = /^https?:\/\//i.test(tracker) ? tracker : `https://${tracker}`;
    return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="tracker-link">${escapeHtml(label)}</a>`;
}


function userColor(login) {
    const palette = ['#FFE08A', '#B8F7D4', '#BFD7FF', '#FFC6E0', '#D8C2FF', '#BDF4FF'];
    const text = String(login || 'unknown');
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    return palette[hash % palette.length];
}


function applyUserBadgeColors(root){
  (root || document).querySelectorAll('[data-user-color]').forEach((el)=>{
    el.style.background = el.dataset.userColor || '';
  });
}

function getUserBadge(record) {
    const login = record.createdBy || '—';
    const color = userColor(login);
    return `<span class="user-badge"><span class="user-badge-dot" data-user-color="${color}"></span>${escapeHtml(login)}</span>`;
}

async function renderTables() {
  const t1 = document.getElementById('nrpTable');
  const t2 = document.getElementById('nrpTableDesktop');
  if (t1) t1.innerHTML = '<tr><td colspan="9">Загрузка...</td></tr>';
  if (t2) t2.innerHTML = '<tr><td colspan="9">Загрузка...</td></tr>';
  setTableStatus('Загрузка данных...');
  try {
    const data = await AppApi.getJson('/api/nrp');
    nrpDataSourceLabel = 'актуальные данные';
    nrpRecordsCache = Array.isArray(data) ? data : (data.items || []);

    const query = (document.getElementById('searchDisplayDesktop')?.value || document.getElementById('searchDisplayMobile')?.value || '').trim();
    writeNrpStateToUrl(query);
    const tabMatches = {
        tracker: (r) => statusOf(r) === 'tracker',
        pending_tracker: (r) => statusOf(r) === 'pending_tracker',
        observed: (r) => statusOf(r) === 'observed',
        important: (r) => statusOf(r) === 'important',
        archived: (r) => statusOf(r) === 'archived',
        unprocessed: (r) => statusOf(r) === 'new'
    };
    Object.entries(tabMatches).forEach(([tab, matcher]) => {
        document.querySelectorAll(`[data-count="${tab}"]`).forEach((el) => { el.textContent = data.filter(matcher).length; });
    });
    const source = query ? data : data.filter(tabMatches[activeTab] || tabMatches.tracker);
    const filtered = source.filter((r) => matchesNrpSearch(r, query));
    nrpTotalPages = 1;
    updateNrpPaginationInfo();
    const withTracker = data.filter(tabMatches.tracker).length;

    const pendingTracker = data.filter(tabMatches.pending_tracker).length;
    const observedCount = data.filter(tabMatches.observed).length;
    const importantCount = data.filter(tabMatches.important).length;
    const archivedCount = data.filter(tabMatches.archived).length;
    const newCount = data.filter(tabMatches.unprocessed).length;
    const stats = document.getElementById('apStats');
    if (stats) stats.innerHTML = `<span>С трекером <b>${withTracker}</b></span><span>Ждут трекер <b>${pendingTracker}</b></span><span>Наблюдать <b>${observedCount}</b></span><span>Важные <b>${importantCount}</b></span><span>Архив <b>${archivedCount}</b></span><span>Новые <b>${newCount}</b></span>`;
    const mobileStats = document.getElementById('nrpMobileStats');
    if (mobileStats) mobileStats.innerHTML = `<div><span>С трекером</span><b>${withTracker}</b></div><div><span>Ждут</span><b>${pendingTracker}</b></div><div><span>Важные</span><b>${importantCount}</b></div>`;

    const rows = filtered.map(r => {
        const status = getNrpStatus(r);
        const trackerDisplay = getTrackerDisplay(r);
        const actionsHtml = buildActionsMenu(r);

        return `<tr>
            <td class="nrp-status-cell"><span class="nrp-status-dot ${status.className}" title="${escapeHtml(status.label)}"></span></td>
            <td>${escapeHtml(r.displayNumber)}</td>
            <td>${escapeHtml(r.placeName)}</td>
            <td>${escapeHtml(r.address)}</td>
            <td>${escapeHtml(r.reason)}</td>
            <td>${trackerDisplay}</td>
            <td>${getUserBadge(r)}</td>
            <td>
                <div class="actions-wrap">
                    <button type="button" class="action-btn menu-toggle-btn" data-display="${encodeURIComponent(r.displayNumber || '')}" title="Действия">
                        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                            <circle cx="12" cy="5" r="2"/>
                            <circle cx="12" cy="12" r="2"/>
                            <circle cx="12" cy="19" r="2"/>
                        </svg>
                    </button>
                    <div class="actions-menu">${actionsHtml}</div>
                </div>
            </td>
        </tr>`;
    }).join('');

    if (!filtered.length) {
      const empty = '<tr><td colspan="8">Нет данных по текущему фильтру. Попробуйте сбросить фильтры или изменить вкладку.</td></tr>';
      if (t1) t1.innerHTML = empty;
      if (t2) t2.innerHTML = empty;
      setTableStatus('Нет данных по текущему фильтру');
      updateNrpPaginationInfo();
      return;
    }

    const html = `<thead>
        <tr>
            <th></th>
            <th>Номер аппарата</th>
            <th>PlaceName</th>
            <th>Адрес</th>
            <th>Причина</th>
            <th>Трекер</th>
            <th>Добавил</th>
            <th>Действия</th>
        </tr>
    </thead>
    <tbody>${rows || '<tr><td colspan="8">Нет данных</td></tr>'}</tbody>`;

    const mobileRows = filtered.map((r, index) => {
        const status = getNrpStatus(r);
        const detailId = `nrp-mobile-detail-${index}`;
        const trackerDisplay = getTrackerDisplay(r) || '—';
        return `
        <tr class="mobile-main-row" data-detail-id="${detailId}">
            <td class="nrp-status-cell"><span class="nrp-status-dot ${status.className}" title="${escapeHtml(status.label)}"></span></td>
            <td>
                <div class="nrp-mobile-row-title">${escapeHtml(r.displayNumber)}<span>${escapeHtml(status.label)}</span></div>
                <div class="nrp-mobile-row-place">${escapeHtml(r.placeName) || '—'}</div>
            </td>
            <td><div class="nrp-mobile-row-address">${escapeHtml(r.address) || 'Адрес не указан'}</div><span class="mobile-expand-icon">▾</span></td>
        </tr>
        <tr class="mobile-detail-row" id="${detailId}">
            <td colspan="3" class="mobile-detail-content">
                <p><b>PlaceName:</b> ${escapeHtml(r.placeName) || '—'}</p>
                <p><b>Причина:</b> ${escapeHtml(r.reason) || '—'}</p>
                <p><b>Трекер:</b> ${trackerDisplay}</p>
                <p><b>Добавил:</b> ${getUserBadge(r)}</p>
                <div class="mobile-actions">
                    ${buildActionsMenu(r)}
                    <button class="menu-btn create-tracker-btn" data-display="${encodeURIComponent(r.displayNumber || '')}" data-create-tracker="${statusOf(r) === 'pending_tracker' ? '1' : '0'}">${statusOf(r) === 'pending_tracker' ? '↩️ В новые' : '🧾 Создать трекер'}</button>
                    <button class="menu-btn tracker-task-btn" data-display="${encodeURIComponent(r.displayNumber || '')}" data-tracker-task="${statusOf(r) === 'tracker' ? '1' : '0'}">${statusOf(r) === 'tracker' ? '↩️ В новые' : '✅ С трекером'}</button>
                    <button class="menu-btn observe-row-btn" data-display="${encodeURIComponent(r.displayNumber || '')}" data-observed="${statusOf(r) === 'observed' ? '1' : '0'}">${statusOf(r) === 'observed' ? '👁️ Снять наблюдение' : '👁️ Наблюдать'}</button>
                    <button class="menu-btn archive-row-btn" data-display="${encodeURIComponent(r.displayNumber || '')}" data-archived="${statusOf(r) === 'archived' ? '1' : '0'}">${statusOf(r) === 'archived' ? '📤 Достать из архива' : '📥 В архив'}</button><button class="menu-btn history-row-btn" data-display="${encodeURIComponent(r.displayNumber || '')}">🕘 История</button>
                    <button class="menu-btn delete-row-btn" data-display="${encodeURIComponent(r.displayNumber || '')}">🗑️ Удалить</button>
                </div>
            </td>
        </tr>`;
    }).join('');

    const mobileHtml = `<thead>
        <tr>
            <th></th>
            <th>Номер аппарата</th>
            <th>Адрес</th>
        </tr>
    </thead>
    <tbody>${mobileRows || '<tr><td colspan="3">Нет данных</td></tr>'}</tbody>`;

    if (t1) t1.innerHTML = mobileHtml;
    if (t2) t2.innerHTML = html;
    setTableStatus(`Показано записей: ${filtered.length}`);
    updateNrpPaginationInfo();

    // Привязываем обработчики кнопок
    attachActionHandlers();
    attachMobileRowToggleHandlers();
  } catch (e) {
    console.error('Error loading data:', e);
    const errorHtml = '<tbody><tr><td colspan="6">Ошибка загрузки данных</td></tr></tbody>';
    if (t1) t1.innerHTML = errorHtml;
    if (t2) t2.innerHTML = errorHtml;
    setTableStatus(`Ошибка загрузки: ${e?.message || 'неизвестно'}`);
    updateNrpPaginationInfo();
  }
}

function attachMobileRowToggleHandlers() {
    document.querySelectorAll('.mobile-main-row').forEach((row) => {
        row.addEventListener('click', () => {
            const detailId = row.getAttribute('data-detail-id');
            if (!detailId) return;
            const detailRow = document.getElementById(detailId);
            if (!detailRow) return;
            detailRow.classList.toggle('open');
        });
    });
}

function attachActionHandlers() {
    const actions = [
        ['.menu-toggle-btn', handleMenuToggle],
        ['.edit-row-btn', handleEdit],
        ['.important-row-btn', handleImportant],
        ['.create-tracker-btn', handleCreateTracker],
        ['.tracker-task-btn', handleTrackerTask],
        ['.observe-row-btn', handleObserve],
        ['.archive-row-btn', handleArchive],
        ['.history-row-btn', handleHistory],
        ['.delete-row-btn', handleDelete]
    ];
    actions.forEach(([selector, handler]) => {
        document.querySelectorAll(selector).forEach((btn) => {
            btn.removeEventListener('click', handler);
            btn.addEventListener('click', handler);
        });
    });
}

function eventDisplay(e) {
    return decodeURIComponent(e.currentTarget.getAttribute('data-display') || '');
}
function eventFlag(e, attr) {
    return e.currentTarget.getAttribute(attr) === '1';
}

function handleMenuToggle(e) {
    e.stopPropagation();
    document.querySelectorAll('.actions-menu').forEach(m => m.classList.remove('open'));
    const menu = e.currentTarget.closest('.actions-wrap')?.querySelector('.actions-menu');
    if (menu) menu.classList.toggle('open');
}

function handleEdit(e) {
    const display = eventDisplay(e);
    rememberNrpTrigger(e);
    editRow(display);
}

function handleImportant(e) {
    const display = eventDisplay(e);
    const isImportant = eventFlag(e, 'data-important');
    withNrpAction(() => markImportant(display, !isImportant), e.currentTarget);
}

function handleCreateTracker(e) {
    const display = eventDisplay(e);
    const active = eventFlag(e, 'data-create-tracker');
    withNrpAction(() => toggleCreateTracker(display, !active), e.currentTarget);
}

function handleTrackerTask(e) {
    const display = eventDisplay(e);
    const active = eventFlag(e, 'data-tracker-task');
    withNrpAction(() => toggleTrackerTask(display, !active), e.currentTarget);
}

function handleObserve(e) {
    const display = eventDisplay(e);
    const observed = eventFlag(e, 'data-observed');
    withNrpAction(() => toggleObserve(display, !observed), e.currentTarget);
}

async function handleArchive(e) {
    const display = eventDisplay(e);
    const archived = eventFlag(e, 'data-archived');
    await withNrpAction(() => toggleArchive(display, !archived), e.currentTarget);
}

async function handleHistory(e) {
    const display = eventDisplay(e);
    await withNrpAction(async () => {
        const data = await AppApi.getJson(`/api/nrp/${encodeURIComponent(display)}/history`);
        const lines = (data.logs || []).slice(0, 10).map((log) => `${new Date(log.createdAt).toLocaleString('ru-RU')} — ${log.createdBy || '—'} — ${log.action}`);
        AppUI.notify(lines.length ? lines.join(' • ') : 'История пуста', lines.length ? 'info' : 'warning', 7000);
    });
}

async function handleDelete(e) {
    const display = eventDisplay(e);
    if (!(await AppUI.confirmDanger(`Удалить запись ${display}?`))) return;
    await withNrpAction(() => deleteRow(display), e.currentTarget);
}

async function previewNrpUpload(inputId) {
    const input = document.getElementById(inputId);
    const file = input?.files?.[0];
    uploadPreviewReady = false;
    const previewEl = document.getElementById('uploadPreviewDesktop');
    if (!previewEl) return;
    if (!file) { setHidden(previewEl, true); return; }
    const form = new FormData();
    form.append('file', file);
    try {
        const response = await fetch('/api/nrp/upload/preview', { method: 'POST', body: form });
        const json = await response.json();
        if (!response.ok) throw new Error(json.error || `Ошибка проверки: ${response.status}`);
        uploadPreviewReady = !!json.success;
        previewEl.classList.toggle('error', !json.success);
        const columns = (json.columns || []).join(', ') || 'не распознаны';
        const missing = (json.missingHeaders || []).map((item) => item.title).join(', ');
        const rowErrors = (json.missingRows || []).map((item) => `строка ${item.row}: ${item.missingFields.join(', ')}`).join('; ');
        previewEl.innerHTML = `<b>Preview импорта</b><br>Найденные колонки: ${escapeHtml(columns)}<br>Будет добавлено: <b>${json.added || 0}</b>, пропущено дублей: <b>${json.skippedDuplicates || 0}</b>, строк в файле: <b>${json.uploaded || 0}</b>${missing ? `<br>Не хватает колонок: ${escapeHtml(missing)}` : ''}${rowErrors ? `<br>Ошибки строк: ${escapeHtml(rowErrors)}` : ''}<br>${json.success ? 'Проверьте цифры и нажмите «Создать слоты» для подтверждения.' : 'Исправьте файл перед загрузкой.'}`;
        setHidden(previewEl, false);
    } catch (error) {
        previewEl.classList.add('error');
        previewEl.textContent = error.message;
        setHidden(previewEl, false);
    }
}

async function uploadNrpWithInput(inputId) {

    const input = document.getElementById(inputId);
    const file = input?.files?.[0];
    if (!file) { AppUI.notify('Выберите файл для загрузки', 'warning'); return; }
    if (inputId === 'nrpFileDesktop' && !uploadPreviewReady) { AppUI.notify('Сначала дождитесь успешного preview файла', 'warning'); return; }
    const form = new FormData();
    form.append('file', file);

    const doneLoading = AppUI.setLoading(document.getElementById(inputId === 'nrpFileDesktop' ? 'uploadCreateBtn' : 'uploadBtnMobile'), 'Идет импорт...');
    try {
        const response = await fetch('/api/nrp/upload', { method: 'POST', body: form });
        if (!response.ok) throw new Error(`Ошибка загрузки: ${response.status}`);
        const json = await response.json();
        const info = `В файле: ${json.uploaded || 0}, добавлено новых: ${json.added || 0}, пропущено дублей: ${json.skippedDuplicates || 0}, всего: ${json.total || 0}`;
        const infoEl = document.getElementById(inputId === 'nrpFileDesktop' ? 'uploadInfoDesktop' : 'uploadInfo');
        if (infoEl) infoEl.textContent = info;
        uploadPreviewReady = false;
        const previewEl = document.getElementById('uploadPreviewDesktop');
        setHidden(previewEl, true);
        if (inputId === 'nrpFileDesktop') closeUploadModal();
        if (input) input.value = '';
        await renderTables();
    } catch (error) {
        console.error(error);
        AppUI.notify(error.message, 'error');
    } finally {
        doneLoading();
    }
}

function uploadNrpMobile() { uploadNrpWithInput('nrpFile'); }
function uploadNrpDesktop() { uploadNrpWithInput('nrpFileDesktop'); }

async function syncFromMaster() {
    try {
        const response = await fetch('/api/nrp/sync-master', { method: 'POST' });
        const json = await response.json();
        if (!response.ok) throw new Error(json.error || 'Ошибка синхронизации');
        AppUI.notify(`Синхронизация завершена. Обновлено: ${json.updated}, пропущено: ${json.skipped}`, 'success');
        await renderTables();
    } catch (error) {
        AppUI.notify(error.message, 'error');
    }
}

function bindReasonSelect(selectId, otherId) {
    const select = document.getElementById(selectId);
    const other = document.getElementById(otherId);
    if (!select || !other) return;
    const toggle = () => {
        setHidden(other, select.value !== 'Другое');
        if (select.value !== 'Другое') other.value = '';
    };
    select.addEventListener('change', toggle);
    toggle();
}

async function addManual(isDesktop = false) {
    const prefix = isDesktop ? 'Desktop' : '';
    const displayNumber = document.getElementById(`displayNumber${prefix}`).value;
    if (!displayNumber) {
        AppUI.notify('Номер аппарата обязателен', 'warning');
        return;
    }

    const reason = document.getElementById(`reason${prefix}`).value;
    const reasonOther = document.getElementById(`reasonOther${prefix}`).value;
    const finalReason = reason === 'Другое' ? reasonOther : reason;
    const trackerValue = document.getElementById(`tracker${prefix}`)?.value || '';
    const selectedStatusValue = document.getElementById(`nrpStatus${prefix}`)?.value || 'new';
    const selectedStatus = trackerValue.trim() ? 'tracker' : selectedStatusValue;

    await apiJson('/api/nrp', {
        method: 'POST',
        body: JSON.stringify({
            placeName: document.getElementById(`placeName${prefix}`).value,
            displayNumber: displayNumber,
            address: document.getElementById(`address${prefix}`).value,
            reason: finalReason,
            tracker: trackerValue,
            status: selectedStatus,
            processingStatus: selectedStatus,
            isTrackerTask: selectedStatus === 'pending_tracker',
            isObserved: selectedStatus === 'observed',
            isImportant: selectedStatus === 'important'
        }),
        headers: { 'Content-Type': 'application/json' }
    });

    // Очищаем поля
    document.getElementById(`placeName${prefix}`).value = '';
    document.getElementById(`displayNumber${prefix}`).value = '';
    document.getElementById(`address${prefix}`).value = '';
    const trackerInput = document.getElementById(`tracker${prefix}`);
    if (trackerInput) trackerInput.value = '';
    document.getElementById(`reason${prefix}`).value = '';
    document.getElementById(`reasonOther${prefix}`).value = '';
    const statusInput = document.getElementById(`nrpStatus${prefix}`);
    if (statusInput) statusInput.value = 'new';
    if (isDesktop) closeUploadModal();

    await renderTables();
}

function currentNrpSearchQuery() {
    return (document.getElementById('searchDisplayDesktop')?.value || document.getElementById('searchDisplayMobile')?.value || '').trim();
}


async function refreshStorageSourceHint() {
    try {
        const data = await apiJson('/api/nrp/source');
        const source = (data && data.source) ? String(data.source) : 'unknown';
        const hint = source === 'mysql' ? 'MySQL' : 'JSON fallback';
        document.getElementById('downloadBtnDesktop')?.setAttribute('title', `Источник данных: ${hint}`);
        document.getElementById('downloadBtnMobile')?.setAttribute('title', `Источник данных: ${hint}`);
        const badgeText = `Источник: ${hint}`;
        const bd = document.getElementById('nrpSourceBadgeDesktop'); if (bd) bd.textContent = badgeText;
        const bm = document.getElementById('nrpSourceBadgeMobile'); if (bm) bm.textContent = badgeText;
    } catch (_) {}
}

function downloadNrp() {
    const doneLoading = AppUI.setLoading(document.getElementById('downloadBtnDesktop') || document.getElementById('downloadBtnMobile'), 'Формируем CSV...');
    setTimeout(doneLoading, 1200);
    const params = new URLSearchParams();
    const query = currentNrpSearchQuery();
    if (query) params.set('q', query);
    window.location.href = `/api/nrp/download?${params.toString()}`;
}

async function editRow(displayNumber) {
    const fromCache = (nrpRecordsCache || []).find((r) => (r.displayNumber || '') === displayNumber);
    let row = fromCache;
    if (!row) {
        const payload = await AppApi.getJson('/api/nrp');
        nrpDataSourceLabel = 'перезагружено из API';
        const items = Array.isArray(payload) ? payload : (payload.items || []);
        nrpRecordsCache = items;
        row = items.find((r) => (r.displayNumber || '') === displayNumber);
    }
    if (!row) {
        AppUI.notify(`Запись ${displayNumber} не найдена`, 'warning');
        return;
    }

    setHidden(document.getElementById('editFormCard'), false);
    const overlay = document.getElementById('editOverlay');
    setHidden(overlay, false);

    document.getElementById('editDisplayNumber').value = row.displayNumber || '';
    document.getElementById('editPlaceName').value = row.placeName || '';
    document.getElementById('editAddress').value = row.address || '';
    document.getElementById('editReason').value = row.reason || '';
    document.getElementById('editTracker').value = row.tracker || '';
    fillEditCreatedBySelect(row.createdBy || '');
    const statusEl = document.getElementById('editCurrentStatus');
    if (statusEl) statusEl.textContent = `Статус: ${currentStatusLabel(row)}`;
    const sourceEl = document.getElementById('editDataSource');
    if (sourceEl) sourceEl.textContent = `Источник: ${nrpDataSourceLabel}`;
}

async function saveEditForm() {
    const displayNumber = document.getElementById('editDisplayNumber').value;
    const placeName = document.getElementById('editPlaceName').value;
    const address = document.getElementById('editAddress').value;
    const reason = document.getElementById('editReason').value;
    const tracker = document.getElementById('editTracker').value;
    const createdBySelect = document.getElementById('editCreatedBy');
    const payload = { placeName, address, reason, tracker };
    if (canEditCreatedBy(nrpUserContext.role) && createdBySelect && !createdBySelect.classList.contains('is-hidden')) payload.createdBy = createdBySelect.value;
    if (!placeName.trim() || !address.trim()) {
        AppUI.notify('Заполните обязательные поля: Название и Адрес', 'warning');
        return;
    }

    setEditFormDisabled(true);
    try {
        const ok = await withNrpAction(() => updateNrpRecord(displayNumber, payload), document.getElementById('saveEditBtn'));
        if (!ok) return;
        cancelEditForm();
        await renderTables();
        AppUI.notifyByType('✅ Изменения сохранены', 'success');
    } finally {
        setEditFormDisabled(false);
    }
}


function setEditFormDisabled(disabled) {
    ['editPlaceName', 'editAddress', 'editReason', 'editReasonOther', 'editTracker', 'editCreatedBy', 'saveEditBtn', 'cancelEditBtn', 'cancelEditBtnTop'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.disabled = Boolean(disabled);
    });
}

function cancelEditForm() {
    setHidden(document.getElementById('editFormCard'), true);
    const overlay = document.getElementById('editOverlay');
    setHidden(overlay, true);
    restoreNrpTriggerFocus();
}

async function markImportant(displayNumber, value) {
    await updateNrpRecord(displayNumber, { processingStatus: value ? 'important' : 'new' });
    await renderTables();
}

async function toggleCreateTracker(displayNumber, value) {
    await updateNrpRecord(displayNumber, { processingStatus: value ? 'pending_tracker' : 'new' });
    await renderTables();
}

async function toggleTrackerTask(displayNumber, value) {
    await updateNrpRecord(displayNumber, { processingStatus: value ? 'tracker' : 'new' });
    await renderTables();
}

async function toggleObserve(displayNumber, value) {
    await updateNrpRecord(displayNumber, { processingStatus: value ? 'observed' : 'new' });
    await renderTables();
}

async function toggleArchive(displayNumber, value) {
    await updateNrpRecord(displayNumber, { processingStatus: value ? 'archived' : 'new' });
    await renderTables();
}

async function deleteRow(displayNumber) {
    await AppApi.request(`/api/nrp/${encodeURIComponent(displayNumber)}`, { method: 'DELETE' });
    await renderTables();
}

// Закрытие меню при клике вне
document.addEventListener('click', () => {
    document.querySelectorAll('.actions-menu').forEach(m => m.classList.remove('open'));
});

// Инициализация
document.getElementById('uploadBtnMobile')?.addEventListener('click', uploadNrpMobile);
document.getElementById('downloadBtnMobile')?.addEventListener('click', downloadNrp);
document.getElementById('addBtnMobile')?.addEventListener('click', (event) => withNrpAction(() => addManual(false), event.currentTarget));
document.getElementById('uploadTabMass')?.addEventListener('click', () => setUploadTab('mass'));
document.getElementById('uploadTabSingle')?.addEventListener('click', () => setUploadTab('single'));
document.getElementById('uploadBtnDesktop')?.addEventListener('click', () => document.getElementById('nrpFileDesktop')?.click());
document.getElementById('nrpFileDesktop')?.addEventListener('change', () => previewNrpUpload('nrpFileDesktop'));
document.getElementById('uploadCreateBtn')?.addEventListener('click', uploadNrpDesktop);
document.getElementById('downloadBtnDesktop')?.addEventListener('click', downloadNrp);
document.getElementById('nrpPrevPage')?.addEventListener('click', async () => { if (nrpPage > 1) { nrpPage -= 1; await renderTables(); } });
document.getElementById('nrpNextPage')?.addEventListener('click', async () => { if (nrpPage < nrpTotalPages) { nrpPage += 1; await renderTables(); } });
document.getElementById('nrpPrevPageDesktop')?.addEventListener('click', async () => { if (nrpPage > 1) { nrpPage -= 1; await renderTables(); } });
document.getElementById('nrpNextPageDesktop')?.addEventListener('click', async () => { if (nrpPage < nrpTotalPages) { nrpPage += 1; await renderTables(); } });
refreshStorageSourceHint();
document.getElementById('syncMasterBtnDesktop')?.addEventListener('click', () => syncFromMaster());
document.getElementById('addBtnDesktop')?.addEventListener('click', (event) => withNrpAction(() => addManual(true), event.currentTarget));
document.getElementById('saveEditBtn')?.addEventListener('click', (event) => withNrpAction(saveEditForm, event.currentTarget));
document.getElementById('cancelEditBtn')?.addEventListener('click', cancelEditForm);
document.getElementById('cancelEditBtnTop')?.addEventListener('click', cancelEditForm);
document.getElementById('editOverlay')?.addEventListener('click', cancelEditForm);
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.getElementById('uploadModalCard')?.classList.contains('open')) closeUploadModal();
    if (document.getElementById('editFormCard')?.classList.contains('open')) cancelEditForm();
});

bindReasonSelect('reason', 'reasonOther');
bindReasonSelect('reasonDesktop', 'reasonOtherDesktop');
bindReasonSelect('editReason', 'editReasonOther');

// Загружаем данные
loadNrpUserContext().finally(() => renderTables());
async function onRepairClick(e) {
    const displayNumber = decodeURIComponent(e.currentTarget.getAttribute('data-display') || '');
    const value = e.currentTarget.getAttribute('data-repair') !== '1';
    await fetch(`/api/nrp/${encodeURIComponent(displayNumber)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ processingStatus: value ? 'repair' : 'new', reason: value ? 'Закрылось на ремонт' : '' })
    });
    await renderTables();
}



document.getElementById('searchDisplayDesktop')?.addEventListener('input', ()=>window.renderTablesDebounced?.());
document.getElementById('searchDisplayMobile')?.addEventListener('input', ()=>window.renderTablesDebounced?.());
