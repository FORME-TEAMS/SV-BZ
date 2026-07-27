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
let nrpUserContext = { login: '', role: '', editorsAndAdmins: [], cityScope: [] };
let nrpCityMeta = { cityScopeLabel: 'Все города', cityFilter: '' };
let nrpRecordsCache = [];
const nrpSelectedForBulkDelete = new Set();
let nrpDataSourceLabel = 'актуальные данные';
const NRP_FILTER_EMPTY_HINT = 'Попробуйте сбросить фильтры или изменить вкладку';
const NRP_BULK_DELETE_TABS = new Set(['unprocessed', 'online', 'warehouse']);
const NRP_BULK_STATUS_LABELS = { new: 'Новые', warehouse: 'На складе' };

async function apiJson(url, options = {}) {
  if (window.AppRuntime?.apiJson) return window.AppRuntime.apiJson(url, options);
  const method = options.method || 'GET';
  let body = options.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) {} }
  return apiClient.json(url, { method, body, headers: options.headers || {} });
}
function nrpVersionFor(displayNumber) {
    const record = (nrpRecordsCache || []).find((item) => (item.displayNumber || '') === displayNumber);
    return record?.version || record?.updatedAt || '';
}
async function updateNrpRecord(displayNumber, payload) {
    const version = payload?.version || payload?.updatedAt || nrpVersionFor(displayNumber);
    const body = version ? { ...(payload || {}), version } : (payload || {});
    await apiJson(`/api/nrp/${encodeURIComponent(displayNumber)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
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
document.querySelectorAll('.nrp-tab-btn').forEach((item) => item.classList.remove('active'));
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
        nrpSelectedForBulkDelete.clear();
        nrpPage = 1;
        document.querySelectorAll('.nrp-tab-btn').forEach((item) => item.classList.remove('active'));
        document.querySelectorAll(`.nrp-tab-btn[data-tab="${activeTab}"]`).forEach((item) => item.classList.add('active'));
        renderTables();
    });
});

document.getElementById('nrpRetryBtn')?.addEventListener('click', () => renderTables());
['nrpBulkDeleteNewBtn', 'nrpBulkDeleteBtnMobile'].forEach((id) => document.getElementById(id)?.addEventListener('click', handleBulkDelete));
['nrpBulkWarehouseBtn', 'nrpBulkWarehouseBtnMobile'].forEach((id) => document.getElementById(id)?.addEventListener('click', (event) => handleBulkStatus(event, 'warehouse')));
['nrpBulkNewBtn', 'nrpBulkNewBtnMobile'].forEach((id) => document.getElementById(id)?.addEventListener('click', (event) => handleBulkStatus(event, 'new')));
['nrpBulkCreatedByBtn', 'nrpBulkCreatedByBtnMobile'].forEach((id) => document.getElementById(id)?.addEventListener('click', handleBulkCreatedBy));

function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, (m) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }[m]));
}

function cityScopeBadgeHtml(scopeLabel, cityFilter = '') {
    return `<span class="finance-city-scope-badge">Применённый cityScope: ${escapeHtml(scopeLabel)}${cityFilter ? ` · фильтр: ${escapeHtml(cityFilter)}` : ''}</span>`;
}

function renderNrpCityScopeStatus() {
    const html = cityScopeBadgeHtml(nrpCityMeta.cityScopeLabel || 'Все города', nrpCityMeta.cityFilter || '');
    ['nrpCityScopeStatusDesktop', 'nrpCityScopeStatusMobile'].forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.innerHTML = html;
    });
}

function renderNrpForbiddenCityMessage(city, error) {
    const cityLabel = city || nrpCityMeta.cityFilter || 'запрошенному городу';
    const text = `Нет доступа к городу NRP: ${cityLabel}. Выберите город из вашего cityScope или обратитесь к администратору.`;
    const details = error?.message && !String(error.message).includes(cityLabel) ? ` (${escapeHtml(error.message)})` : '';
    const html = `${cityScopeBadgeHtml(nrpCityMeta.cityScopeLabel || 'Все города', city || nrpCityMeta.cityFilter || '')} <span class="finance-empty-city-scope">${escapeHtml(text)}${details}</span>`;
    ['nrpCityScopeStatusDesktop', 'nrpCityScopeStatusMobile'].forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.innerHTML = html;
    });
    setTableStatus(text);
    return text;
}


function canEditCreatedBy(role) {
    return role === 'admin';
}

function canEditNrpRecord(record) {
    if (nrpUserContext.role === 'admin') return true;
    const login = String(nrpUserContext.login || '').trim();
    return Boolean(login && String(record?.createdBy || '').trim() === login);
}

function currentStatusLabel(record) {
    const map = {
        new: 'Новый', pending_tracker: 'Ждет трекер', tracker: 'С трекером', observed: 'Наблюдение', important: 'Важное', archived: 'Архив', warehouse: 'На складе', repair: 'Ремонт', done: 'Готово'
    };
    return map[statusOf(record)] || statusOf(record);
}

function buildActionsMenu(record) {
    const current = statusOf(record);
    const display = encodeURIComponent(record.displayNumber || '');
    const historyButton = `<button class="menu-btn history-row-btn" data-display="${display}">🕘 История</button>`;
    if (!canEditNrpRecord(record)) return `${historyButton}<span class="menu-hint">Редактирует владелец или админ</span>`;
    return `<button class="menu-btn edit-row-btn" data-display="${display}">✏️ Редактировать</button>
                        <button class="menu-btn important-row-btn" data-display="${display}" data-important="${current === 'important' ? '1' : '0'}">${current === 'important' ? '⭐ Снять важность' : '⭐ Важная'}</button>
                        <button class="menu-btn create-tracker-btn" data-display="${display}" data-create-tracker="${current === 'pending_tracker' ? '1' : '0'}">${current === 'pending_tracker' ? '↩️ В новые' : '🧾 Создать трекер'}</button>
                        <button class="menu-btn tracker-task-btn" data-display="${display}" data-tracker-task="${current === 'tracker' ? '1' : '0'}">${current === 'tracker' ? '↩️ В новые' : '✅ С трекером'}</button>
                        <button class="menu-btn observe-row-btn" data-display="${display}" data-observed="${current === 'observed' ? '1' : '0'}">${current === 'observed' ? '👁️ Снять наблюдение' : '👁️ Наблюдать'}</button>
                        <button class="menu-btn warehouse-row-btn" data-display="${display}" data-warehouse="${current === 'warehouse' ? '1' : '0'}">${current === 'warehouse' ? '↩️ В новые' : '🏬 На складе'}</button>
                        <button class="menu-btn archive-row-btn" data-display="${display}" data-archived="${current === 'archived' ? '1' : '0'}">${current === 'archived' ? '📤 Достать из архива' : '📥 В архив'}</button>${historyButton}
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
        const me = await apiJson('/api/me');
        nrpUserContext.login = me?.user?.login || '';
        nrpUserContext.role = me?.user?.role || '';
        nrpUserContext.cityScope = Array.isArray(me?.user?.cityScope) ? me.user.cityScope : [];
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


function fillNrpSingleCitySelect(cities = []) {
    const select = document.getElementById('nrpSingleCityDesktop');
    if (!select) return;
    const unique = [...new Set((cities || []).filter(Boolean))];
    const current = select.value;
    select.innerHTML = '<option value="">Город (по умолчанию Москва)</option>' + unique.map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`).join('');
    if (current && unique.includes(current)) select.value = current;
}

async function fillNrpCityFilters() {
    let cities = nrpUserContext.cityScope || [];
    if (nrpUserContext.role === 'admin') {
        try {
            const data = await apiJson('/api/settings/cities');
            cities = (data.cities || []).filter((city) => city.isActive !== false).map((city) => city.name);
        } catch (_) {}
    }
    const options = '<option value="">Все доступные города</option>' + [...new Set(cities)].map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`).join('');
    fillNrpSingleCitySelect([...new Set(cities)]);
    ['nrpCityFilterDesktop', 'nrpCityFilterMobile'].forEach((id) => {
        const select = document.getElementById(id);
        if (!select) return;
        const current = select.value;
        select.innerHTML = options;
        if (current) select.value = current;
    });
}



async function fillNrpPolygonFilters() {
    const city = currentNrpCityFilter();
    const params = new URLSearchParams();
    if (city) params.set('city', city);
    let polygons = [];
    try {
        const data = await apiJson(`/api/nrp/polygons?${params.toString()}`);
        polygons = Array.isArray(data.polygons) ? data.polygons : [];
    } catch (_) {}
    const options = '<option value="">Все полигоны</option>' + polygons.map((polygon) => `<option value="${escapeHtml(polygon)}">${escapeHtml(polygon)}</option>`).join('');
    ['nrpPolygonFilterDesktop', 'nrpPolygonFilterMobile'].forEach((id) => {
        const select = document.getElementById(id);
        if (!select) return;
        const current = select.value;
        select.innerHTML = options;
        if (current && polygons.includes(current)) select.value = current;
    });
}

function fillNrpBulkCreatedBySelects() {
    const options = '<option value="">Новый автор</option>' + (nrpUserContext.editorsAndAdmins || []).map((login) => `<option value="${escapeHtml(login)}">${escapeHtml(login)}</option>`).join('');
    ['nrpBulkCreatedByDesktop', 'nrpBulkCreatedByMobile'].forEach((id) => {
        const select = document.getElementById(id);
        if (select) select.innerHTML = options;
    });
}

async function fillNrpUserFilters() {
    let creators = [];
    try {
        const data = await apiJson('/api/nrp/creators');
        creators = Array.isArray(data.creators) ? data.creators : [];
    } catch (_) {}
    const options = '<option value="">Все пользователи</option>' + creators.map((login) => `<option value="${escapeHtml(login)}">${escapeHtml(login)}</option>`).join('');
    ['nrpUserFilterDesktop', 'nrpUserFilterMobile'].forEach((id) => {
        const select = document.getElementById(id);
        if (!select) return;
        const current = select.value;
        select.innerHTML = options;
        if (current && creators.includes(current)) select.value = current;
    });
    fillNrpBulkCreatedBySelects();
}

function setTableStatus(text){
    const status = document.getElementById('nrpTableStatus');
    if (status) status.textContent = text || '';
}
function setNrpLoadingState(isLoading){
    document.getElementById('nrpTable')?.classList.toggle('nrp-loading', Boolean(isLoading));
    document.getElementById('nrpTableDesktop')?.classList.toggle('nrp-loading', Boolean(isLoading));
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
function bulkSelectionCount() {
    return nrpSelectedForBulkDelete.size;
}

function updateBulkDeleteButtonVisibility() {
    const selectedCount = bulkSelectionCount();
    const canDelete = NRP_BULK_DELETE_TABS.has(activeTab);
    const deleteLabel = activeTab === 'online' ? 'Онлайн' : activeTab === 'warehouse' ? 'На складе' : 'Новые';
    const toolbarMobile = document.getElementById('nrpBulkToolbarMobile');
    if (toolbarMobile) toolbarMobile.hidden = selectedCount === 0;
    ['nrpBulkWarehouseBtn', 'nrpBulkWarehouseBtnMobile'].forEach((id) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.hidden = selectedCount === 0 || activeTab === 'warehouse';
        btn.disabled = selectedCount === 0;
        btn.textContent = `На склад${selectedCount ? `: ${selectedCount}` : ''}`;
    });
    ['nrpBulkNewBtn', 'nrpBulkNewBtnMobile'].forEach((id) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.hidden = selectedCount === 0 || activeTab === 'unprocessed';
        btn.disabled = selectedCount === 0;
        btn.textContent = `В новые${selectedCount ? `: ${selectedCount}` : ''}`;
    });
    ['nrpBulkDeleteNewBtn', 'nrpBulkDeleteBtnMobile'].forEach((id) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.hidden = !canDelete || selectedCount === 0;
        btn.disabled = !canDelete || selectedCount === 0;
        btn.textContent = `Удалить выбранные (${deleteLabel})${selectedCount ? `: ${selectedCount}` : ''}`;
    });
    const canBulkAuthor = nrpUserContext.role === 'admin' && selectedCount > 0;
    ['nrpBulkCreatedByDesktop', 'nrpBulkCreatedByMobile', 'nrpBulkCreatedByBtn', 'nrpBulkCreatedByBtnMobile'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.hidden = !canBulkAuthor;
        el.disabled = !canBulkAuthor;
    });
}

async function handleBulkStatus(event, processingStatus) {
    const selected = [...nrpSelectedForBulkDelete];
    if (!selected.length) return;
    const label = NRP_BULK_STATUS_LABELS[processingStatus] || processingStatus;
    if (!(await AppUI.confirmDanger(`Перевести выбранные NRP в статус «${label}»: ${selected.length} шт.?`))) return;
    await withNrpAction(async () => {
        const result = await apiJson('/api/nrp/bulk/status', {
            method: 'POST',
            body: JSON.stringify({ displayNumbers: selected, processingStatus }),
            headers: { 'Content-Type': 'application/json' }
        });
        nrpSelectedForBulkDelete.clear();
        await renderTables();
        AppUI.notifyByType(`✅ Обновлено NRP: ${result.updated || 0}`, 'success');
    }, event.currentTarget);
}


async function handleBulkCreatedBy(event) {
    const selected = [...nrpSelectedForBulkDelete];
    const isMobile = event.currentTarget?.id === 'nrpBulkCreatedByBtnMobile';
    const select = document.getElementById(isMobile ? 'nrpBulkCreatedByMobile' : 'nrpBulkCreatedByDesktop') || document.getElementById('nrpBulkCreatedByDesktop') || document.getElementById('nrpBulkCreatedByMobile');
    const createdBy = select?.value || '';
    if (!selected.length || !createdBy) return;
    if (!(await AppUI.confirmDanger(`Сменить автора для выбранных NRP: ${selected.length} шт. на «${createdBy}»?`))) return;
    await withNrpAction(async () => {
        const result = await apiJson('/api/nrp/bulk/created-by', {
            method: 'POST',
            body: JSON.stringify({ displayNumbers: selected, createdBy }),
            headers: { 'Content-Type': 'application/json' }
        });
        nrpSelectedForBulkDelete.clear();
        await renderTables();
        AppUI.notifyByType(`✅ Автор обновлен у NRP: ${result.updated || 0}`, 'success');
    }, event.currentTarget);
}

async function handleBulkDelete(event) {
    if (!NRP_BULK_DELETE_TABS.has(activeTab)) return;
    const selected = [...nrpSelectedForBulkDelete];
    if (!selected.length) return;
    const sectionName = activeTab === 'online' ? 'Онлайн' : activeTab === 'warehouse' ? 'На складе' : 'Новые';
    if (!(await AppUI.confirmDanger(`Удалить выбранные записи из раздела «${sectionName}»: ${selected.length} шт.?`))) return;
    await withNrpAction(async () => {
        for (const display of selected) {
            await apiJson(`/api/nrp/${encodeURIComponent(display)}`, { method: 'DELETE' });
        }
        nrpSelectedForBulkDelete.clear();
        await renderTables();
        AppUI.notifyByType(`✅ Удалено записей: ${selected.length}`, 'success');
    }, event.currentTarget);
}

function getNrpStatus(record) {
    if (record.onlineStatus === 'ok') return { className: 'nrp-dot-has-tracker', label: 'Онлайн по свежему vendings*.csv' };
    if (statusOf(record) === 'observed') return { className: 'nrp-dot-observed', label: 'Наблюдение' };
    if (statusOf(record) === 'pending_tracker') return { className: 'nrp-dot-tracker-task', label: 'Ждет создания трекера' };
    if (statusOf(record) === 'tracker') return { className: 'nrp-dot-has-tracker', label: 'Есть трекер' };
    if (statusOf(record) === 'warehouse') return { className: 'nrp-dot-warehouse', label: 'На складе' };
    if (statusOf(record) === 'important' || statusOf(record) === 'new') return { className: 'nrp-dot-needs-action', label: 'Нужно действие' };
    return { className: 'nrp-dot-default', label: 'Обычная запись' };
}

function matchesNrpSearch(record, query) {
    if (!query) return true;
    const fields = [
        record.displayNumber,
        record.placeName,
        record.address,
        record.reason,
        record.tracker,
        record.status,
        record.franchiseeName,
        record.b2b,
        record.createdBy,
        record.city,
        record.dataSource
    ];
    if (window.SharedSearch?.matchesAnyField(query, fields)) return true;
    const haystack = fields.map((value) => String(value || '').toLowerCase()).join(' ');
    return haystack.includes(query.toLowerCase());
}

function getTrackerDisplay(record) {
    const tracker = (record.tracker || '').trim();
    if (!tracker) return '';
    const label = `${tracker.substring(0, 50)}${tracker.length > 50 ? '...' : ''}`;
    const href = /^https?:\/\//i.test(tracker) ? tracker : `https://${tracker}`;
    return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="tracker-link">${escapeHtml(label)}</a>`;
}


function userColorIndex(login) {
    const text = String(login || 'unknown');
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    return hash % 6;
}


function applyUserBadgeColors(root){
  (root || document).querySelectorAll('[data-user-color-index]').forEach((el)=>{
    el.classList.add(`user-color-${el.dataset.userColorIndex || 0}`);
  });
}

function getUserBadge(record) {
    const login = record.createdBy || '—';
    const colorIndex = userColorIndex(login);
    return `<span class="user-badge"><span class="user-badge-dot user-color-${colorIndex}" data-user-color-index="${colorIndex}"></span>${escapeHtml(login)}</span>`;
}

async function renderTables() {
  const t1 = document.getElementById('nrpTable');
  const t2 = document.getElementById('nrpTableDesktop');
  if (t1) t1.innerHTML = '<tr><td colspan="9">Загрузка...</td></tr>';
  if (t2) t2.innerHTML = '<tr><td colspan="9">Загрузка...</td></tr>';
  setTableStatus('Загрузка данных...');
  setNrpLoadingState(true);
  try {
    const query = window.SharedSearch?.normalizeSearchText(document.getElementById('searchDisplayDesktop')?.value || document.getElementById('searchDisplayMobile')?.value || '') || (document.getElementById('searchDisplayDesktop')?.value || document.getElementById('searchDisplayMobile')?.value || '').trim();
    writeNrpStateToUrl(query);
    const city = currentNrpCityFilter();
    const params = new URLSearchParams({ page: String(nrpPage), size: String(nrpPageSize), tab: activeTab, q: query });
    if (city) params.set('city', city);
    const userFilter = currentNrpUserFilter();
    if (userFilter) params.set('createdBy', userFilter);
    const categoryFilter = activeTab === 'online' ? '' : currentNrpCategoryFilter();
    if (categoryFilter) params.set('category', categoryFilter);
    const polygonFilter = currentNrpPolygonFilter();
    if (polygonFilter) params.set('polygon', polygonFilter);
    const data = await apiJson(`/api/nrp?${params.toString()}`);
    nrpDataSourceLabel = data.source ? `источник: ${data.source}` : 'актуальные данные';
    nrpCityMeta = { cityScope: Array.isArray(data.cityScope) ? data.cityScope : [], cityScopeLabel: data.cityScopeLabel || 'Все города', cityFilter: data.cityFilter || city };
    renderNrpCityScopeStatus();
    nrpRecordsCache = data.items || [];
    nrpPage = data.page || nrpPage;
    nrpTotalPages = data.pages || 1;

    const counts = data.counts || {};
    Object.entries(counts).forEach(([tab, count]) => {
        document.querySelectorAll(`[data-count="${tab}"]`).forEach((el) => { el.textContent = count; });
    });
    const filtered = nrpRecordsCache;
    updateNrpPaginationInfo();
    const withTracker = counts.tracker || 0;

    const pendingTracker = counts.pending_tracker || 0;
    const observedCount = counts.observed || 0;
    const importantCount = counts.important || 0;
    const archivedCount = counts.archived || 0;
    const warehouseCount = counts.warehouse || 0;
    const newCount = counts.unprocessed || 0;
    const onlineCount = counts.online || 0;
    const stats = document.getElementById('apStats');
    if (stats) stats.innerHTML = `<span>С трекером <b>${withTracker}</b></span><span>Ждут трекер <b>${pendingTracker}</b></span><span>Наблюдать <b>${observedCount}</b></span><span>Важные <b>${importantCount}</b></span><span>Архив <b>${archivedCount}</b></span><span>На складе <b>${warehouseCount}</b></span><span>Новые <b>${newCount}</b></span><span>Онлайн <b>${onlineCount}</b></span>`;
    const mobileStats = document.getElementById('nrpMobileStats');
    if (mobileStats) mobileStats.innerHTML = `<div><span>С трекером</span><b>${withTracker}</b></div><div><span>Ждут</span><b>${pendingTracker}</b></div><div><span>Склад</span><b>${warehouseCount}</b></div>`;

    const canBulkSelectTab = true;
    const tableColumnCount = activeTab === 'online' ? 10 : 9;
    const rows = filtered.map(r => {
        const status = getNrpStatus(r);
        const trackerDisplay = getTrackerDisplay(r);
        const actionsHtml = buildActionsMenu(r);
        const canBulkSelect = canEditNrpRecord(r);
        const checkCell = canBulkSelect ? `<input type="checkbox" class="nrp-bulk-checkbox" data-display="${escapeHtml(r.displayNumber)}" ${nrpSelectedForBulkDelete.has(r.displayNumber) ? 'checked' : ''}>` : '';

        return `<tr>
            <td>${checkCell}</td>
            <td class="nrp-status-cell"><span class="nrp-status-dot ${status.className}" title="${escapeHtml(status.label)}"></span></td>
            <td>${escapeHtml(r.displayNumber)}</td>
            <td>${escapeHtml(r.placeName)}</td>
            <td>${escapeHtml(r.address)}<br><span class="menu-hint">${escapeHtml(r.city || 'Москва')}</span></td>
            ${activeTab === 'online' ? '<td><span class="nrp-online-status-badge">OK</span></td>' : ''}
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
      const empty = `<tr><td colspan="${tableColumnCount}">${activeTab === 'online' ? 'В списке NRP нет аппаратов со статусом OK в свежем vendings*.csv' : 'Нет записей'}</td></tr>`;
      if (t1) t1.innerHTML = empty;
      if (t2) t2.innerHTML = empty;
      setTableStatus(`По выбранным фильтрам записи не найдены для города: ${nrpCityMeta.cityFilter || 'все доступные города'}`);
      updateNrpPaginationInfo();
      updateBulkDeleteButtonVisibility();
      attachActionHandlers();
      return;
    }

    const html = `<thead>
        <tr>
            <th>${canBulkSelectTab ? '<input type="checkbox" id="nrpBulkSelectAll">' : ''}</th>
            <th></th>
            <th>Номер аппарата</th>
            <th>PlaceName</th>
            <th>Адрес</th>
            ${activeTab === 'online' ? '<th>Статус vendings</th>' : ''}
            <th>Причина</th>
            <th>Трекер</th>
            <th>Добавил</th>
            <th>Действия</th>
        </tr>
    </thead>
    <tbody>${rows || `<tr><td colspan="${tableColumnCount}">Нет данных</td></tr>`}</tbody>`;

    const mobileRows = filtered.map((r, index) => {
        const status = getNrpStatus(r);
        const detailId = `nrp-mobile-detail-${index}`;
        const trackerDisplay = getTrackerDisplay(r) || '—';
        const mobileBulkSelect = canEditNrpRecord(r) ? `<label class="menu-hint"><input type="checkbox" class="nrp-bulk-checkbox" data-display="${escapeHtml(r.displayNumber)}" ${nrpSelectedForBulkDelete.has(r.displayNumber) ? 'checked' : ''}> Выбрать</label>` : '';
        return `
        <tr class="mobile-main-row" data-detail-id="${detailId}">
            <td class="nrp-status-cell"><span class="nrp-status-dot ${status.className}" title="${escapeHtml(status.label)}"></span></td>
            <td>
                <div class="nrp-mobile-row-title">${escapeHtml(r.displayNumber)}<span>${escapeHtml(status.label)}</span></div>
                <div class="nrp-mobile-row-place">${escapeHtml(r.placeName) || '—'} · ${escapeHtml(r.city || 'Москва')}</div>
            </td>
            <td><div class="nrp-mobile-row-address">${escapeHtml(r.address) || 'Адрес не указан'}</div><span class="mobile-expand-icon">▾</span></td>
        </tr>
        <tr class="mobile-detail-row" id="${detailId}">
            <td colspan="3" class="mobile-detail-content">
                <p><b>PlaceName:</b> ${escapeHtml(r.placeName) || '—'}</p>
                <p><b>Город:</b> ${escapeHtml(r.city || 'Москва')}</p>
                ${activeTab === 'online' ? '<p><b>Статус vendings:</b> <span class="nrp-online-status-badge">OK</span></p>' : ''}
                <p><b>Причина:</b> ${escapeHtml(r.reason) || '—'}</p>
                <p><b>Трекер:</b> ${trackerDisplay}</p>
                <p><b>Добавил:</b> ${getUserBadge(r)}</p>
                ${mobileBulkSelect}
                <div class="mobile-actions">
                    ${buildActionsMenu(r)}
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
    const onlineChecked = activeTab === 'online' ? ` · проверено в NRP: ${Number(data.onlineChecked || 0)}` : '';
    setTableStatus(`Показано записей: ${filtered.length} из ${data.total || filtered.length}${onlineChecked}`);
    updateNrpPaginationInfo();
    updateBulkDeleteButtonVisibility();

    // Привязываем обработчики кнопок
    attachActionHandlers();
    attachMobileRowToggleHandlers();
    attachBulkDeleteHandlers(filtered, canBulkSelectTab);
  } catch (e) {
    console.error('Error loading data:', e);
    const city = currentNrpCityFilter();
    const isForbiddenCity = /нет доступа|forbidden|403/i.test(String(e?.message || ''));
    const message = isForbiddenCity ? renderNrpForbiddenCityMessage(city, e) : `Ошибка загрузки: ${e?.message || 'неизвестно'}`;
    const errorHtml = `<tbody><tr><td colspan="9"><span class="${isForbiddenCity ? 'finance-empty-city-scope' : ''}">${escapeHtml(isForbiddenCity ? message : 'Ошибка загрузки данных')}</span></td></tr></tbody>`;
    if (t1) t1.innerHTML = errorHtml;
    if (t2) t2.innerHTML = errorHtml;
    if (!isForbiddenCity) setTableStatus(message);
    updateNrpPaginationInfo();
  } finally {
    setNrpLoadingState(false);
    updateBulkDeleteButtonVisibility();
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
function attachBulkDeleteHandlers(filtered, canBulkSelectTab) {
    document.querySelectorAll('.nrp-bulk-checkbox').forEach((el) => {
        el.addEventListener('change', () => {
            const display = el.getAttribute('data-display') || '';
            if (!display) return;
            if (el.checked) nrpSelectedForBulkDelete.add(display);
            else nrpSelectedForBulkDelete.delete(display);
            renderTables();
        });
    });
    const selectAll = document.getElementById('nrpBulkSelectAll');
    if (!selectAll || !canBulkSelectTab) return;
    const editable = filtered.filter((item) => canEditNrpRecord(item)).map((item) => item.displayNumber);
    selectAll.checked = editable.length > 0 && editable.every((display) => nrpSelectedForBulkDelete.has(display));
    selectAll.addEventListener('change', () => {
        if (selectAll.checked) editable.forEach((display) => nrpSelectedForBulkDelete.add(display));
        else editable.forEach((display) => nrpSelectedForBulkDelete.delete(display));
        renderTables();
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
        ['.warehouse-row-btn', handleWarehouse],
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

function closeNrpActionsMenus() {
    document.querySelectorAll('.actions-menu').forEach((menu) => {
        menu.classList.remove('open');
        menu.closest('.actions-wrap')?.classList.remove('menu-open');
        menu.style.removeProperty('--nrp-menu-left');
        menu.style.removeProperty('--nrp-menu-top');
        menu.style.removeProperty('--nrp-menu-max-height');
    });
}

function positionNrpActionsMenu(button, menu) {
    const rect = button.getBoundingClientRect();
    menu.classList.add('open');
    menu.style.visibility = 'hidden';
    const width = Math.max(menu.offsetWidth || 0, 220);
    const height = menu.offsetHeight || 0;
    const gap = 8;
    const margin = 12;
    const left = Math.max(margin, Math.min(window.innerWidth - width - margin, rect.right - width));
    let top = rect.bottom + gap;
    if (top + height > window.innerHeight - margin) top = Math.max(margin, rect.top - height - gap);
    const maxHeight = Math.max(140, window.innerHeight - top - margin);
    menu.style.setProperty('--nrp-menu-left', `${left}px`);
    menu.style.setProperty('--nrp-menu-top', `${top}px`);
    menu.style.setProperty('--nrp-menu-max-height', `${maxHeight}px`);
    menu.style.visibility = '';
}

function handleMenuToggle(e) {
    e.stopPropagation();
    const button = e.currentTarget;
    const wrap = button.closest('.actions-wrap');
    const menu = wrap?.querySelector('.actions-menu');
    const shouldOpen = !menu?.classList.contains('open');
    closeNrpActionsMenus();
    if (menu && shouldOpen) {
        wrap?.classList.add('menu-open');
        positionNrpActionsMenu(button, menu);
    }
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

async function handleWarehouse(e) {
    const display = eventDisplay(e);
    const warehouse = eventFlag(e, 'data-warehouse');
    await withNrpAction(() => toggleWarehouse(display, !warehouse), e.currentTarget);
}

async function handleArchive(e) {
    const display = eventDisplay(e);
    const archived = eventFlag(e, 'data-archived');
    await withNrpAction(() => toggleArchive(display, !archived), e.currentTarget);
}

async function handleHistory(e) {
    const display = eventDisplay(e);
    await withNrpAction(async () => {
        const data = await apiJson(`/api/nrp/${encodeURIComponent(display)}/history`);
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
        const json = await apiJson('/api/nrp/upload/preview', { method: 'POST', body: form });
        uploadPreviewReady = !!json.success;
        previewEl.classList.toggle('error', !json.success);
        const columns = (json.columns || []).join(', ') || 'не распознаны';
        const missing = (json.missingHeaders || []).map((item) => item.title).join(', ');
        const rowErrors = (json.missingRows || []).map((item) => `строка ${item.row}: ${item.missingFields.join(', ')}`).join('; ');
        const cityWarnings = json.cityWarnings || {};
        const unknownRows = (cityWarnings.unknownRows || []).map((item) => `строка ${item.row}: ${item.city}`).join('; ');
        const forbiddenRows = (cityWarnings.forbiddenRows || []).map((item) => `строка ${item.row}: ${item.city}`).join('; ');
        const cityWarningText = [
            Number(cityWarnings.unknownCity || 0) ? `Неизвестный город: <b>${cityWarnings.unknownCity}</b>${unknownRows ? ` (${escapeHtml(unknownRows)})` : ''}` : '',
            Number(cityWarnings.forbiddenCity || 0) ? `Недоступный город: <b>${cityWarnings.forbiddenCity}</b>${forbiddenRows ? ` (${escapeHtml(forbiddenRows)})` : ''}` : ''
        ].filter(Boolean).map((line) => `<br>Предупреждение: ${line}`).join('');
        previewEl.innerHTML = `<b>Preview импорта</b><br>Найденные колонки: ${escapeHtml(columns)}<br>Будет добавлено: <b>${json.added || 0}</b>, пропущено дублей: <b>${json.skippedDuplicates || 0}</b>, строк в файле: <b>${json.uploaded || 0}</b>${missing ? `<br>Не хватает колонок: ${escapeHtml(missing)}` : ''}${rowErrors ? `<br>Ошибки строк: ${escapeHtml(rowErrors)}` : ''}${cityWarningText}<br>${json.success ? 'Проверьте цифры и нажмите «Создать слоты» для подтверждения.' : 'Исправьте файл перед загрузкой.'}`;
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
        const json = await apiJson('/api/nrp/upload', { method: 'POST', body: form });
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


const nrpVendingLookupTimers = new Map();

function normalizeNrpDisplayNumber(value = '') {
    return String(value || '').replace(/\s+/g, '').replace(/^#/, '').replace(/\.0+$/, '');
}

function nrpVendingAutofillElements(prefix = '') {
    return {
        display: document.getElementById(`displayNumber${prefix}`),
        place: document.getElementById(`placeName${prefix}`),
        address: document.getElementById(`address${prefix}`),
        city: document.getElementById(`nrpSingleCity${prefix}`)
    };
}

function setAutofilledValue(input, value) {
    if (!input || !value) return false;
    if (input.value.trim() && input.dataset.nrpVendingAutofilled !== '1') return false;
    input.value = value;
    input.dataset.nrpVendingAutofilled = '1';
    return true;
}

async function autofillNrpVending(prefix = '') {
    const { display, place, address, city } = nrpVendingAutofillElements(prefix);
    if (!display) return null;
    const displayNumber = normalizeNrpDisplayNumber(display.value);
    if (!displayNumber || !/^\d+$/.test(displayNumber)) return null;
    const cityValue = city?.value || 'Москва';
    const lookupKey = `${displayNumber}|${cityValue}`;
    if (display.dataset.nrpVendingLookupKey === lookupKey) return null;
    display.dataset.nrpVendingLookupKey = lookupKey;

    const params = new URLSearchParams();
    if (cityValue) params.set('city', cityValue);
    try {
        const suffix = params.toString() ? `?${params.toString()}` : '';
        const data = await apiJson(`/api/nrp/vending/${encodeURIComponent(displayNumber)}${suffix}`);
        const placeFilled = setAutofilledValue(place, data.placeName || '');
        const addressFilled = setAutofilledValue(address, data.address || '');
        if (placeFilled || addressFilled) AppUI.notifyByType('Данные аппарата подтянуты из vendings', 'success');
        return data;
    } catch (error) {
        delete display.dataset.nrpVendingLookupKey;
        return null;
    }
}

function scheduleNrpVendingAutofill(prefix = '') {
    clearTimeout(nrpVendingLookupTimers.get(prefix));
    nrpVendingLookupTimers.set(prefix, setTimeout(() => autofillNrpVending(prefix), 500));
}

function bindNrpVendingAutofill(prefix = '') {
    const { display, place, address, city } = nrpVendingAutofillElements(prefix);
    if (!display) return;
    display.addEventListener('input', () => {
        delete display.dataset.nrpVendingLookupKey;
        scheduleNrpVendingAutofill(prefix);
    });
    display.addEventListener('blur', () => autofillNrpVending(prefix));
    city?.addEventListener('change', () => {
        delete display.dataset.nrpVendingLookupKey;
        autofillNrpVending(prefix);
    });
    [place, address].forEach((input) => input?.addEventListener('input', () => { input.dataset.nrpVendingAutofilled = '0'; }));
}

function showOnlineTab() {
    activeTab = 'online';
    nrpSelectedForBulkDelete.clear();
    nrpPage = 1;
    document.querySelectorAll('.nrp-tab-btn').forEach((item) => item.classList.remove('active'));
    document.querySelectorAll('.nrp-tab-btn[data-tab="online"]').forEach((item) => item.classList.add('active'));
    renderTables();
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
    const displayNumberRaw = document.getElementById(`displayNumber${prefix}`).value;
    const displayNumber = String(displayNumberRaw || '').replace(/\s+/g, '').replace(/^#/, '');
    if (!displayNumber) {
        AppUI.notify('Номер аппарата обязателен', 'warning');
        return;
    }

    if (!/^\d+$/.test(displayNumber)) {
        AppUI.notify('Номер аппарата должен содержать только цифры', 'warning');
        return;
    }

    await autofillNrpVending(prefix);
    const placeName = document.getElementById(`placeName${prefix}`).value;
    const address = document.getElementById(`address${prefix}`).value;
    if (!placeName.trim() || !address.trim()) {
        AppUI.notify('Название точки и адрес обязательны', 'warning');
        return;
    }

    const reason = document.getElementById(`reason${prefix}`).value;
    const reasonOther = document.getElementById(`reasonOther${prefix}`).value;
    const finalReason = reason === 'Другое' ? reasonOther : reason;
    const trackerValue = document.getElementById(`tracker${prefix}`)?.value || '';
    const cityValue = document.getElementById(`nrpSingleCity${prefix}`)?.value || '';
    const selectedStatusValue = document.getElementById(`nrpStatus${prefix}`)?.value || 'new';
    const selectedStatus = trackerValue.trim() ? 'tracker' : selectedStatusValue;

    await apiJson('/api/nrp', {
        method: 'POST',
        body: JSON.stringify({
            placeName,
            displayNumber,
            address,
            reason: finalReason,
            tracker: trackerValue,
            status: selectedStatus,
            processingStatus: selectedStatus,
            isTrackerTask: selectedStatus === 'pending_tracker',
            isObserved: selectedStatus === 'observed',
            isImportant: selectedStatus === 'important',
            city: cityValue || undefined
        }),
        headers: { 'Content-Type': 'application/json' }
    });

    // Очищаем поля
    document.getElementById(`placeName${prefix}`).value = '';
    document.getElementById(`displayNumber${prefix}`).value = '';
    document.getElementById(`address${prefix}`).value = '';
    const trackerInput = document.getElementById(`tracker${prefix}`);
    if (trackerInput) trackerInput.value = '';
    const cityInput = document.getElementById(`nrpSingleCity${prefix}`);
    if (cityInput) cityInput.value = '';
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

function currentNrpCityFilter() {
    return (document.getElementById('nrpCityFilterDesktop')?.value || document.getElementById('nrpCityFilterMobile')?.value || '').trim();
}
function currentNrpUserFilter() {
    return (document.getElementById('nrpUserFilterDesktop')?.value || document.getElementById('nrpUserFilterMobile')?.value || '').trim();
}
function currentNrpCategoryFilter() {
    return (document.getElementById('nrpCategoryFilterDesktop')?.value || '').trim();
}
function currentNrpPolygonFilter() {
    return (document.getElementById('nrpPolygonFilterDesktop')?.value || document.getElementById('nrpPolygonFilterMobile')?.value || '').trim();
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
    const params = new URLSearchParams({ tab: 'all' });
    renderNrpCityScopeStatus();
    window.location.href = `/api/nrp/download?${params.toString()}`;
}

async function editRow(displayNumber) {
    const payload = await apiJson(`/api/nrp?${new URLSearchParams({ page: '1', size: String(nrpPageSize), tab: 'all', q: displayNumber }).toString()}`);
    nrpDataSourceLabel = 'перезагружено из API';
    const items = payload.items || [];
    const row = items.find((r) => (r.displayNumber || '') === displayNumber);
    if (row) {
        nrpRecordsCache = (nrpRecordsCache || []).map((item) => (item.displayNumber || '') === displayNumber ? row : item);
        if (!nrpRecordsCache.some((item) => (item.displayNumber || '') === displayNumber)) nrpRecordsCache.push(row);
    }
    if (!row) {
        AppUI.notify(`Запись ${displayNumber} не найдена`, 'warning');
        return;
    }
    if (!canEditNrpRecord(row)) {
        AppUI.notify('Редактировать может только владелец записи или администратор', 'warning');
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

async function toggleWarehouse(displayNumber, value) {
    await updateNrpRecord(displayNumber, { processingStatus: value ? 'warehouse' : 'new' });
    await renderTables();
}

async function toggleArchive(displayNumber, value) {
    await updateNrpRecord(displayNumber, { processingStatus: value ? 'archived' : 'new' });
    await renderTables();
}

async function deleteRow(displayNumber) {
    await apiJson(`/api/nrp/${encodeURIComponent(displayNumber)}`, { method: 'DELETE' });
    await renderTables();
}

// Закрытие меню при клике вне
document.addEventListener('click', closeNrpActionsMenus);
window.addEventListener('resize', closeNrpActionsMenus);
window.addEventListener('scroll', closeNrpActionsMenus, true);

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
document.getElementById('checkOnlineBtnDesktop')?.addEventListener('click', showOnlineTab);
document.getElementById('checkOnlineBtnMobile')?.addEventListener('click', showOnlineTab);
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
bindNrpVendingAutofill('');
bindNrpVendingAutofill('Desktop');

// Загружаем данные
loadNrpUserContext().then(async () => { await fillNrpCityFilters(); await fillNrpPolygonFilters(); await fillNrpUserFilters(); }).finally(() => renderTables());
async function onRepairClick(e) {
    const displayNumber = decodeURIComponent(e.currentTarget.getAttribute('data-display') || '');
    const value = e.currentTarget.getAttribute('data-repair') !== '1';
    await updateNrpRecord(displayNumber, { processingStatus: value ? 'repair' : 'new', reason: value ? 'Закрылось на ремонт' : '' });
    await renderTables();
}



document.getElementById('searchDisplayDesktop')?.addEventListener('input', ()=>window.renderTablesDebounced?.());
document.getElementById('searchDisplayMobile')?.addEventListener('input', ()=>window.renderTablesDebounced?.());
document.getElementById('nrpCityFilterDesktop')?.addEventListener('change', async () => { nrpPage = 1; await fillNrpPolygonFilters(); renderTables(); });
document.getElementById('nrpCityFilterMobile')?.addEventListener('change', async () => { nrpPage = 1; await fillNrpPolygonFilters(); renderTables(); });
document.getElementById('nrpUserFilterDesktop')?.addEventListener('change', () => { nrpPage = 1; renderTables(); });
document.getElementById('nrpUserFilterMobile')?.addEventListener('change', () => { nrpPage = 1; renderTables(); });
document.getElementById('nrpCategoryFilterDesktop')?.addEventListener('change', () => { nrpPage = 1; renderTables(); });

document.getElementById('nrpPolygonFilterDesktop')?.addEventListener('change', () => { nrpPage = 1; renderTables(); });
document.getElementById('nrpPolygonFilterMobile')?.addEventListener('change', () => { nrpPage = 1; renderTables(); });
