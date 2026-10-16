
function readStateFromUrl(){
  const mapping = window.AdminUrlState?.DEFAULT_KEYS || ['q','cat','cityFilter','status','from','to','sortBy','sortOrder','pageSize','statsPeriod','statsSort','deletedMode'];
  const state = window.AdminUrlState?.read(['page']) || {};
  mapping.forEach((id)=>{
    const el = document.getElementById(id);
    const v = state[id];
    if (el && v !== undefined) el.value = v;
  });
  const page = Number(state.page);
  currentPage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
}


function resetFilters(){
  ['q','cat','cityFilter','status','from','to'].forEach((id)=>{ const el=document.getElementById(id); if(el) el.value=''; });
  const sortBy = document.getElementById('sortBy'); if (sortBy) sortBy.value = 'createdAt';
  const sortOrder = document.getElementById('sortOrder'); if (sortOrder) sortOrder.value = 'desc';
  const pageSize = document.getElementById('pageSize'); if (pageSize) pageSize.value = '20';
  const statsPeriod = document.getElementById('statsPeriod'); if (statsPeriod) statsPeriod.value = 'all';
  const statsSort = document.getElementById('statsSort'); if (statsSort) statsSort.value = 'count';
  const deletedMode = document.getElementById('deletedMode'); if (deletedMode) deletedMode.value = 'active';
  currentPage = 1;
  writeStateToUrl();
  loadRows();
}

function writeStateToUrl(){
  const values = {};
  const keys = window.AdminUrlState?.DEFAULT_KEYS || ['q','cat','cityFilter','status','from','to','sortBy','sortOrder','pageSize','statsPeriod','statsSort','deletedMode'];
  keys.forEach((id)=>{
    const el = document.getElementById(id);
    values[id] = el ? el.value : '';
  });
  values.page = currentPage > 1 ? String(currentPage) : '';
  return window.AdminUrlState?.write ? window.AdminUrlState.write(values) : window.UrlState?.write(values);
}


function showToast(text, isError=false){
  toggleConfigError('');
  const el = document.getElementById('admToast');
  if(!el) return;
  el.textContent = text;
  el.classList.toggle('is-error', Boolean(isError));
  el.classList.toggle('is-success', !isError);
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(()=>el.classList.remove('show'), 2400);
}

function confirmAction(text){
  return new Promise((resolve)=>{
    const wrap = document.getElementById('admConfirm');
    const yes = document.getElementById('admConfirmYes');
    const no = document.getElementById('admConfirmNo');
    const txt = document.getElementById('admConfirmText');
    if (!wrap || !yes || !no || !txt) return resolve(false);
    txt.textContent = text;
    wrap.classList.add('open');
    const onKey = (e)=>{ if (e.key === 'Escape') done(false); };
    const onYes = ()=>done(true);
    const onNo = ()=>done(false);
    const done = (result)=>{
      wrap.classList.remove('open');
      yes.removeEventListener('click', onYes);
      no.removeEventListener('click', onNo);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };
    document.addEventListener('keydown', onKey);
    yes.addEventListener('click', onYes);
    no.addEventListener('click', onNo);
  });
}

function renderPlacementSurvey(row) {
  const survey = row.formListsSnapshot?.placementSurvey;
  if (!Array.isArray(survey?.responses) || !survey.responses.length) return '';
  const photos = survey.photos || {};
  const photoLinks = [['entrance', 'Фото 1: от входа'], ['station', 'Фото 2: наша станция'], ['competitor', 'Фото 3: конкурент']]
    .filter(([key]) => typeof photos[key] === 'string' && /^\/uploads\/report-form\/[^/]+$/.test(photos[key]))
    .map(([key, label]) => `<a href="#" class="photo-link" data-photo="${encodeURIComponent(photos[key])}">${label}</a>`).join(' · ');
  return `<details class="adm-placement-survey"><summary>Оценка размещения</summary><dl>${survey.responses.map(answer => `<dt>${esc(answer.label)}</dt><dd>${esc(answer.answerLabel)}</dd>`).join('')}</dl>${photoLinks ? `<div class="adm-photos">${photoLinks}</div>` : ''}${photos.competitorInStationPhoto === true ? '<p>Конкурент виден на фото 2</p>' : ''}</details>`;
}
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]))}

function bindEscClose(isOpen, onClose){
  document.addEventListener('keydown', (e)=>{
    if (e.key !== 'Escape') return;
    if (isOpen()) onClose();
  });
}

function toggleConfigError(text){
  const banner = document.getElementById('cfgError');
  const retryCfg = document.getElementById('retryCfg');
  if (banner) {
    banner.textContent = text || '';
    banner.hidden = !text;
  }
  if (retryCfg) retryCfg.hidden = !text;
}

let currentPage = 1;
let isLoadingRows = false;
let rowsRequestSequence = 0, rowsController = null;
let isSavingConfig = false;
const SUBMISSION_STATUSES = [
  { value: 'new', label: 'Новая' },
  { value: 'in_progress', label: 'В работе' },
  { value: 'done', label: 'Готово' },
  { value: 'rejected', label: 'Отклонена' },
];

function statusLabel(value){
  return (SUBMISSION_STATUSES.find((item)=>item.value===value) || SUBMISSION_STATUSES[0]).label;
}


function listFromTextarea(textarea) {
  return String(textarea?.value || '').split(/\n+/).map((item) => item.trim()).filter(Boolean);
}



function renderCityStatsInfo(cityStats = {}) {
  const el = document.getElementById('cityStatsInfo');
  if (!el) return;
  const counts = cityStats.visibleRowsByCity || {};
  const countItems = Object.entries(counts).map(([city, count]) => `<span class="adm-city-stat-chip">${esc(city)}: ${Number(count || 0)}</span>`).join('');
  const emptyFio = Array.isArray(cityStats.emptyFioCities) && cityStats.emptyFioCities.length
    ? `<span class="adm-city-stat-warning">Пустые ФИО: ${esc(cityStats.emptyFioCities.join(', '))}</span>`
    : '<span class="adm-city-stat-ok">ФИО заполнены по всем городам</span>';
  const unknownFio = Array.isArray(cityStats.unknownFioCities) && cityStats.unknownFioCities.length
    ? `<span class="adm-city-stat-warning">Неизвестные города ФИО: ${esc(cityStats.unknownFioCities.join(', '))}</span>`
    : '<span class="adm-city-stat-ok">Неизвестных городов ФИО нет</span>';
  const missingRows = Number(cityStats.missingCityRows || 0);
  const missingCityRows = missingRows > 0
    ? `<span class="adm-city-stat-warning">Заявки без города: ${missingRows}</span>`
    : '<span class="adm-city-stat-ok">Заявок без города нет</span>';
  el.innerHTML = `<div class="adm-city-stat-line"><strong>Города в текущей выдаче:</strong> ${countItems || '<span class="adm-city-stat-chip">нет строк</span>'}</div><div class="adm-city-stat-line">${emptyFio}</div><div class="adm-city-stat-line">${unknownFio}</div><div class="adm-city-stat-line">${missingCityRows}</div>`;
}

function renderCityScopeInfo(data = {}) {
  const el = document.getElementById('cityScopeInfo');
  if (!el) return;
  const scopeLabel = data.cityScopeLabel || (Array.isArray(data.cityScope) && data.cityScope.length ? data.cityScope.join(', ') : 'Все города');
  const cityFilter = data.cityFilter ? ` · фильтр: ${data.cityFilter}` : '';
  el.textContent = `Применённый cityScope: ${scopeLabel}${cityFilter}`;
}

function renderCityBadge(city) {
  return `<span class="adm-city-badge" title="Город заявки">${esc(city || 'Город не указан')}</span>`;
}

function renderFioCityEditors(cityOptions = [], fioByCity = {}, legacyFio = []) {
  const host = document.getElementById('fioCityEditors');
  if (!host) return;
  const cities = (Array.isArray(cityOptions) && cityOptions.length ? cityOptions : ['Москва', 'Санкт-Петербург'])
    .map((city) => String(city || '').trim())
    .filter(Boolean);
  host.innerHTML = cities.map((city) => {
    const values = Array.isArray(fioByCity[city]) ? fioByCity[city] : [];
    const seededValues = values.length ? values : (city === 'Москва' ? legacyFio : []);
    const emptyWarning = seededValues.length ? '' : '<div class="adm-city-fio-warning">Список пуст: публичная форма не даст выбрать ФИО для этого города.</div>';
    return `<label class="adm-city-fio-editor"><span class="adm-city-fio-title">${esc(city)}</span><textarea data-fio-city="${esc(city)}" rows="8" placeholder="ФИО ${esc(city)}, по одному в строке">${esc(seededValues.join('\n'))}</textarea>${emptyWarning}</label>`;
  }).join('');
}

function collectFioOptionsByCity() {
  const result = {};
  document.querySelectorAll('[data-fio-city]').forEach((textarea) => {
    result[textarea.dataset.fioCity || ''] = listFromTextarea(textarea);
  });
  return result;
}

function statusOptions(selected){
  return SUBMISSION_STATUSES.map((item)=>`<option value="${item.value}" ${item.value===selected?'selected':''}>${esc(item.label)}</option>`).join('');
}


function setRowsLoadingState(loading){
  isLoadingRows = loading;
  const loadBtnEl = document.getElementById('loadBtn');
  const prevBtn = document.getElementById('prevPage');
  const nextBtn = document.getElementById('nextPage');
  if (loadBtnEl) loadBtnEl.disabled = loading;
  if (prevBtn) prevBtn.disabled = loading || currentPage <= 1;
  if (nextBtn) nextBtn.disabled = loading || Boolean(setRowsLoadingState._isLastPage);
  if (loadBtnEl) loadBtnEl.textContent = loading ? 'Загрузка...' : 'Применить';
  const keys = window.AdminUrlState?.DEFAULT_KEYS || ['q','cat','cityFilter','status','from','to','sortBy','sortOrder','pageSize','statsPeriod','statsSort','deletedMode'];
  keys.forEach((id)=>{
    const el = document.getElementById(id);
    if (el) el.disabled = loading;
  });
}

async function loadCfg(){
  const { ok, status, data } = await ReportFormApi.requestJson('/api/report-form/config');
  if (!ok) throw new Error(data.error || `Ошибка загрузки конфигурации (${status})`);
  toggleConfigError('');
  cat.innerHTML='<option value="">Все категории</option>'+(data.categoryOptions||[]).map(v=>`<option>${esc(v)}</option>`).join('');
  const fioByCity = data.fioOptionsByCity || {};
  renderFioCityEditors(data.cityOptions || [], fioByCity, data.fioOptions || []);
  cats.value=(data.categoryOptions||[]).join('\n');
  const offlineReasons = document.getElementById('offlineReasons');
  if (offlineReasons) offlineReasons.value = (data.offlineReasonOptions || []).join('\n');
  const categoryRules = document.getElementById('categoryRules');
  if (categoryRules) categoryRules.value = JSON.stringify(data.categoryRules || {}, null, 2);
  const formDisabled = document.getElementById('formDisabled');
  if (formDisabled) formDisabled.checked = Boolean(data.isDisabled);
  const maintenance = data.maintenance || {};
  const maintenanceTitle = document.getElementById('maintenanceTitle');
  const maintenanceMessage = document.getElementById('maintenanceMessage');
  const maintenanceUntil = document.getElementById('maintenanceUntil');
  if (maintenanceTitle) maintenanceTitle.value = maintenance.title || '';
  if (maintenanceMessage) maintenanceMessage.value = maintenance.message || '';
  if (maintenanceUntil) maintenanceUntil.value = maintenance.until ? String(maintenance.until).slice(0, 16) : '';
  const citySelect = document.getElementById('cityFilter');
  if (citySelect) {
    const [cityData, meData] = await Promise.all([
      ReportFormApi.requestJson('/api/report-form/cities'),
      ReportFormApi.requestJson('/api/me')
    ]);
    const allowedScope = Array.isArray(cityData.data?.cityScope) ? cityData.data.cityScope : [];
    const cities = cityData.ok ? (cityData.data.cities || []) : [];
    const current = citySelect.value;
    const options = cities
      .filter((city)=>city.isActive!==false)
      .filter((city)=>!allowedScope.length || allowedScope.includes(city.name))
      .map((city)=>`<option value="${esc(city.name)}">${esc(city.name)}</option>`)
      .join('');
    citySelect.innerHTML = '<option value="">Все доступные города</option>' + options;
    if (current) citySelect.value = current;
  }
}

async function loadRows(){
  const sequence = ++rowsRequestSequence;
  if (rowsController) rowsController.abort();
  rowsController = typeof AbortController === 'function' ? new AbortController() : null;
  setRowsLoadingState(true);
  try {
  const stats = document.getElementById('catStats');
  t.innerHTML = "<tr><td colspan=\"10\"><div class=\"adm-loading\">Загрузка заявок...</div></td></tr>";
  if (stats) stats.innerHTML = "<div class=\"adm-loading\">Считаем статистику...</div>";
  const retryBtn = document.getElementById('retryLoad');
  if (retryBtn) retryBtn.hidden = true;

  writeStateToUrl();
  const pageSize = Number(document.getElementById('pageSize')?.value || 20);
  const offset = (currentPage - 1) * pageSize;
  const sortBy = document.getElementById('sortBy')?.value || 'createdAt';
  const sortOrder = document.getElementById('sortOrder')?.value || 'desc';
  const includeDeleted = document.getElementById('deletedMode')?.value || 'active';
  const statusFilter = document.getElementById('status')?.value || '';
  const cityFilter = document.getElementById('cityFilter')?.value || '';
  const searchQuery = window.SharedSearch?.normalizeSearchText(q.value) || q.value;
  const p=new URLSearchParams({q:searchQuery,category:cat.value,city:cityFilter,status:statusFilter,from:from.value,to:to.value,limit:String(pageSize),offset:String(offset),sortBy,sortOrder,includeDeleted});
  p.set('statsPeriod', document.getElementById('statsPeriod')?.value || 'all');
  const { ok, status, data: d } = await ReportFormApi.requestJson('/api/report-form/submissions?'+p, { signal: rowsController?.signal });
  if (sequence !== rowsRequestSequence) return;
  if (!ok) { setRowsLoadingState(false); throw new Error(d.error || `Ошибка загрузки заявок (${status})`); }
  const items = d.items || [];
  const total = Number(d.total || 0);
  renderCityScopeInfo(d);
  renderCityStatsInfo(d.cityStats || {});
  const pageInfo = document.getElementById('pageInfo');
  const pageSizeSafe = Number(document.getElementById('pageSize')?.value || 20);
  const totalPages = Math.max(1, Math.ceil(total / pageSizeSafe));
  if (pageInfo) pageInfo.textContent = `Страница ${currentPage} / ${totalPages} · показано ${items.length} из ${total}`;
  if (currentPage > 1 && items.length === 0) {
    currentPage -= 1;
    setRowsLoadingState(false);
    return loadRows();
  }
  t.innerHTML='<tr><th>Дата</th><th>Статус</th><th>Ответственный</th><th>Заметка</th><th>Город</th><th>ФИО</th><th>Аппарат</th><th>Категория</th><th>В сети</th><th>Описание</th><th>Фото</th><th></th></tr>'+(items.map(r=>`<tr><td>${esc(new Date(r.createdAt).toLocaleString('ru-RU'))}</td><td><select class="adm-select" data-status-id="${r.id}" data-previous-status="${r.status || 'new'}" aria-label="Статус заявки">${statusOptions(r.status || 'new')}</select></td><td>${esc(r.assignee || '—')}</td><td>${esc(r.adminNote || '')}</td><td>${renderCityBadge(r.city)}</td><td>${esc(r.fio)}</td><td>${esc(r.machineNumber)}</td><td>${esc(r.category)}</td><td>${esc(r.online)}</td><td>${esc(r.description)}${renderPlacementSurvey(r)}</td><td class="adm-photos">${(r.photos||[]).map(p=>`<a href="#" class="photo-link" data-photo="${encodeURIComponent(p)}"><img src="${esc(p)}/preview" alt="Фото" loading="lazy" decoding="async" width="100" height="75" style="object-fit:cover;border-radius:8px"></a>`).join('')}</td><td><button class="adm-btn adm-btn-light" data-details="${r.id}" data-assignee="${esc(r.assignee || '')}" data-note="${esc(r.adminNote || '')}" type="button">Детали</button><button class="adm-btn adm-btn-danger" data-del="${r.id}" type="button">Удалить</button></td></tr>`).join(''));
  if (!items.length) t.innerHTML += `<tr><td colspan="12"><div class="adm-empty">${cityFilter ? `Нет данных по городу ${esc(cityFilter)} и текущим фильтрам` : 'Нет данных по доступным городам и текущим фильтрам'}</div></td></tr>`;
  renderCategoryStats(items, d.categoryCounts);
  t.querySelectorAll('[data-del]').forEach(btn=>btn.addEventListener('click', ()=>deleteSubmission(btn.dataset.del)));
  t.querySelectorAll('[data-details]').forEach(btn=>btn.addEventListener('click', ()=>updateSubmissionDetails(btn.dataset.details, btn.dataset.assignee || '', btn.dataset.note || '')));
  t.querySelectorAll('[data-status-id]').forEach(select=>select.addEventListener('change', ()=>updateSubmissionStatus(select.dataset.statusId, select.value, select)));
  const pageSizeSafe2 = Number(document.getElementById('pageSize')?.value || 20);
  setRowsLoadingState._isLastPage = items.length < pageSizeSafe2;
  setRowsLoadingState(false);
  } catch (error) {
    if (sequence !== rowsRequestSequence) return;
    setRowsLoadingState(false);
    const retryBtn = document.getElementById('retryLoad');
    if (retryBtn) retryBtn.hidden = false;
    showToast(error?.message || 'Ошибка загрузки', true);
  }
}



async function updateSubmissionStatus(id, status, select){
  const previous = select?.dataset.previousStatus || '';
  if (select) select.disabled = true;
  const { ok, data } = await ReportFormApi.requestJson(`/api/report-form/submissions/${id}/status`, { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ status }) });
  if(!ok){
    if (select && previous) select.value = previous;
    showToast('Не удалось обновить статус: ' + (data.error || 'Ошибка запроса'), true);
  } else {
    if (select) select.dataset.previousStatus = status;
    showToast(`Статус заявки: ${statusLabel(status)}`);
  }
  if (select) select.disabled = false;
}


async function updateSubmissionDetails(id, currentAssignee = '', currentNote = ''){
  const assignee = window.prompt('Ответственный / Telegram @tag', currentAssignee) ?? currentAssignee;
  const adminNote = window.prompt('Внутренняя заметка', currentNote) ?? currentNote;
  const mentionReason = window.prompt('Причина призыва в Telegram (оставьте пустым, чтобы не отправлять)', '') || '';
  const { ok, data } = await ReportFormApi.requestJson(`/api/report-form/submissions/${id}/details`, { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ assignee, adminNote, mentionReason }) });
  if(!ok){ showToast('Не удалось сохранить детали: ' + (data.error || 'Ошибка запроса'), true); return; }
  const notification = data.notification || {};
  const suffix = mentionReason ? (notification.sent ? ' и призыв отправлен в Telegram' : notification.skipped ? ' (Telegram не настроен)' : ' (Telegram не отправлен)') : '';
  showToast(`Детали заявки сохранены${suffix}`);
  await loadRows();
}

async function deleteSubmission(id){
  if (isLoadingRows) return;
  if(!(await confirmAction('Удалить заявку?'))) return;
  const { ok, data } = await ReportFormApi.requestJson(`/api/report-form/submissions/${id}`, { method:'DELETE' });
  if(!ok){ showToast('Не удалось удалить: ' + (data.error || 'Ошибка запроса'), true); return; }
  await loadRows();
}

function filterByStatsPeriod(items){
  const period = document.getElementById('statsPeriod')?.value || 'all';
  if (period === 'all') return items;
  const days = Number(period);
  if (!Number.isFinite(days) || days <= 0) return items;
  const border = new Date();
  border.setHours(0,0,0,0);
  border.setDate(border.getDate() - days + 1);
  return items.filter((row)=> new Date(row.createdAt) >= border);
}

function renderCategoryStats(items, aggregateCounts){
  const container = document.getElementById('catStats');
  if (!container) return;
  const totals = new Map();
  if (aggregateCounts) {
    for (const [name, count] of Object.entries(aggregateCounts)) totals.set(name, Number(count));
  } else {
    for (const row of filterByStatsPeriod(items)) {
      const key = String(row.category || 'Без категории').trim() || 'Без категории';
      totals.set(key, (totals.get(key) || 0) + 1);
    }
  }
  const totalCount = [...totals.values()].reduce((sum, value) => sum + value, 0);
  if (!totalCount) { container.innerHTML = '<div class="adm-empty">Нет данных для статистики</div>'; return; }
  const sortMode = document.getElementById('statsSort')?.value || 'count';
  const rows = [...totals.entries()].sort((a,b)=> sortMode === 'name' ? String(a[0]).localeCompare(String(b[0]), 'ru') : b[1]-a[1]);
  container.innerHTML = rows.map(([name,count])=>{
    const percent = totalCount ? (count/totalCount*100) : 0;
    const percentText = `${percent.toFixed(1)}%`;
    return `<div class="adm-stat-row" data-stat-cat="${encodeURIComponent(name)}"><div><div class="adm-stat-name">${esc(name)}</div><div class="adm-bar"><div class="adm-bar-fill" data-width="${percent.toFixed(2)}"></div></div></div><div class="adm-stat-meta">${count} · ${percentText}</div></div>`;
  }).join('');

  container.querySelectorAll('.adm-bar-fill[data-width]').forEach((fill)=>{
    fill.style.width = `${Number(fill.dataset.width || 0).toFixed(2)}%`;
  });
  container.querySelectorAll('[data-stat-cat]').forEach((row)=>{
    row.classList.add('is-clickable');
    row.addEventListener('click', ()=>{
      const category = decodeURIComponent(row.dataset.statCat || '');
      const catFilter = document.getElementById('cat');
      if (catFilter) catFilter.value = category;
      loadRows();
    });
  });
}


loadBtn.addEventListener('click', ()=>{ currentPage = 1; loadRows(); });
document.getElementById('statsPeriod')?.addEventListener('change', loadRows);
document.getElementById('statsSort')?.addEventListener('change', loadRows);
saveCfg.addEventListener('click', async()=>{
  if (isSavingConfig) return;
  isSavingConfig = true;
  saveCfg.disabled = true;
  let parsedCategoryRules = {};
  try { parsedCategoryRules = JSON.parse(document.getElementById('categoryRules')?.value || '{}'); }
  catch (_error) { showToast('Правила категорий должны быть валидным JSON', true); isSavingConfig = false; saveCfg.disabled = false; return; }
  const payload={
    fioOptionsByCity: collectFioOptionsByCity(),
    categoryOptions: listFromTextarea(cats),
    offlineReasonOptions: listFromTextarea(document.getElementById('offlineReasons')),
    categoryRules: parsedCategoryRules,
    maintenance: { title: document.getElementById('maintenanceTitle')?.value || '', message: document.getElementById('maintenanceMessage')?.value || '', until: document.getElementById('maintenanceUntil')?.value || '' },
    isDisabled: Boolean(document.getElementById('formDisabled')?.checked)
  };
  const { ok, data } = await ReportFormApi.requestJson('/api/report-form/config',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if (!ok) {
    showToast('Не удалось сохранить: ' + (data.error || 'Ошибка запроса'), true);
    isSavingConfig = false;
    saveCfg.disabled = false;
    return;
  }
  await loadCfg();
  showToast('Сохранено в БД');
  isSavingConfig = false;
  saveCfg.disabled = false;
});

let lastPhotoTrigger = null;
document.addEventListener('click', (e)=>{
  const link = e.target.closest('.photo-link');
  if (link) {
    e.preventDefault();
    lastPhotoTrigger = e.target;
    photoPreview.src = decodeURIComponent(link.dataset.photo || "");
    photoModal.classList.add('open');
  }
});
function closePhotoModal(){ photoModal.classList.remove('open'); if (lastPhotoTrigger && typeof lastPhotoTrigger.focus === "function") lastPhotoTrigger.focus(); }
photoClose.addEventListener('click', closePhotoModal);
photoModal.addEventListener('click', (e)=> { if (e.target === photoModal) closePhotoModal(); });
bindEscClose(()=>photoModal.classList.contains('open'), closePhotoModal);
bindEscClose(()=>document.getElementById('admConfirm')?.classList.contains('open'), ()=>document.getElementById('admConfirm')?.classList.remove('open'));

document.getElementById('prevPage')?.addEventListener('click', ()=>{ if (currentPage > 1) { currentPage -= 1; loadRows(); } });
document.getElementById('nextPage')?.addEventListener('click', ()=>{ currentPage += 1; loadRows(); });
['pageSize','sortBy','sortOrder','deletedMode'].forEach((id)=>document.getElementById(id)?.addEventListener('change', ()=>{ currentPage = 1; loadRows(); }));

document.getElementById('retryLoad')?.addEventListener('click', ()=>loadRows());
document.getElementById('retryCfg')?.addEventListener('click', async ()=>{
  try {
    await loadCfg();
    showToast('Настройки успешно загружены');
  } catch (e) {
    toggleConfigError(e?.message || 'Не удалось загрузить настройки формы');
    showToast(e?.message || 'Не удалось загрузить настройки формы', true);
  }
});

document.getElementById('csvBtn')?.addEventListener('click', ()=>{
  const params = new URLSearchParams({
    q: window.SharedSearch?.normalizeSearchText(q.value) || q.value || '',
    category: cat.value || '',
    city: document.getElementById('cityFilter')?.value || '',
    status: document.getElementById('status')?.value || '',
    from: from.value || '',
    to: to.value || '',
    includeDeleted: document.getElementById('deletedMode')?.value || 'active',
  });
  window.open(`/api/report-form/export.csv?${params.toString()}`, '_blank');
});

document.getElementById('resetFilters')?.addEventListener('click', resetFilters);

const debouncedLoad = (()=>{ let t; return ()=>{ clearTimeout(t); t=setTimeout(()=>{ currentPage = 1; loadRows(); }, 300); }; })();
document.getElementById('q')?.addEventListener('input', debouncedLoad);

readStateFromUrl();

loadCfg().then(loadRows).catch((e)=>{
  setRowsLoadingState(false);
  const message = e?.message || 'Не удалось загрузить конфигурацию';
  toggleConfigError(message);
  showToast(message, true);
  const retryBtn = document.getElementById('retryLoad');
  if (retryBtn) retryBtn.hidden = false;
});

