
function readStateFromUrl(){
  const mapping = window.AdminUrlState?.DEFAULT_KEYS || ['q','cat','from','to','sortBy','sortOrder','pageSize','statsPeriod','statsSort','deletedMode'];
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
  ['q','cat','from','to'].forEach((id)=>{ const el=document.getElementById(id); if(el) el.value=''; });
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
  const keys = window.AdminUrlState?.DEFAULT_KEYS || ['q','cat','from','to','sortBy','sortOrder','pageSize','statsPeriod','statsSort','deletedMode'];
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
  el.style.background = isError ? '#c62828' : '#1f9d55';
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
    const done = (result)=>{ wrap.classList.remove('open'); yes.onclick=null; no.onclick=null; document.removeEventListener('keydown', onKey); resolve(result); };
    document.addEventListener('keydown', onKey);
    yes.onclick = ()=>done(true);
    no.onclick = ()=>done(false);
  });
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
let isSavingConfig = false;


function setRowsLoadingState(loading){
  isLoadingRows = loading;
  const loadBtnEl = document.getElementById('loadBtn');
  const prevBtn = document.getElementById('prevPage');
  const nextBtn = document.getElementById('nextPage');
  if (loadBtnEl) loadBtnEl.disabled = loading;
  if (prevBtn) prevBtn.disabled = loading || currentPage <= 1;
  if (nextBtn) nextBtn.disabled = loading || Boolean(setRowsLoadingState._isLastPage);
  if (loadBtnEl) loadBtnEl.textContent = loading ? 'Загрузка...' : 'Применить';
  const keys = window.AdminUrlState?.DEFAULT_KEYS || ['q','cat','from','to','sortBy','sortOrder','pageSize','statsPeriod','statsSort','deletedMode'];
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
  fio.value=(data.fioOptions||[]).join('\n');
  cats.value=(data.categoryOptions||[]).join('\n');
}

async function loadRows(){
  if (isLoadingRows) return;
  setRowsLoadingState(true);
  try {
  const stats = document.getElementById('catStats');
  t.innerHTML = "<tr><td colspan=\"9\"><div class=\"adm-loading\">Загрузка заявок...</div></td></tr>";
  if (stats) stats.innerHTML = "<div class=\"adm-loading\">Считаем статистику...</div>";
  const retryBtn = document.getElementById('retryLoad');
  if (retryBtn) retryBtn.style.display = 'none';

  writeStateToUrl();
  const pageSize = Number(document.getElementById('pageSize')?.value || 20);
  const offset = (currentPage - 1) * pageSize;
  const sortBy = document.getElementById('sortBy')?.value || 'createdAt';
  const sortOrder = document.getElementById('sortOrder')?.value || 'desc';
  const includeDeleted = document.getElementById('deletedMode')?.value || 'active';
  const p=new URLSearchParams({q:q.value,category:cat.value,from:from.value,to:to.value,limit:String(pageSize),offset:String(offset),sortBy,sortOrder,includeDeleted});
  const { ok, status, data: d } = await ReportFormApi.requestJson('/api/report-form/submissions?'+p);
  if (!ok) { setRowsLoadingState(false); throw new Error(d.error || `Ошибка загрузки заявок (${status})`); }
  const items = d.items || [];
  const total = Number(d.total || 0);
  const pageInfo = document.getElementById('pageInfo');
  const pageSizeSafe = Number(document.getElementById('pageSize')?.value || 20);
  const totalPages = Math.max(1, Math.ceil(total / pageSizeSafe));
  if (pageInfo) pageInfo.textContent = `Страница ${currentPage} / ${totalPages} · показано ${items.length} из ${total}`;
  if (currentPage > 1 && items.length === 0) {
    currentPage -= 1;
    setRowsLoadingState(false);
    return loadRows();
  }
  t.innerHTML='<tr><th>Дата</th><th>Город</th><th>ФИО</th><th>Аппарат</th><th>Категория</th><th>В сети</th><th>Описание</th><th>Фото</th><th></th></tr>'+(items.map(r=>`<tr><td>${esc(new Date(r.createdAt).toLocaleString('ru-RU'))}</td><td>${esc(r.city)}</td><td>${esc(r.fio)}</td><td>${esc(r.machineNumber)}</td><td>${esc(r.category)}</td><td>${esc(r.online)}</td><td>${esc(r.description)}</td><td class="adm-photos">${(r.photos||[]).map(p=>`<a href="#" class="photo-link" data-photo="${encodeURIComponent(p)}">Фото</a>`).join('')}</td><td><button class="adm-btn adm-btn-danger" data-del="${r.id}" type="button">Удалить</button></td></tr>`).join(''));
  if (!items.length) t.innerHTML += '<tr><td colspan="9"><div class="adm-empty">Нет данных по текущим фильтрам</div></td></tr>'; 
  renderCategoryStats(items);
  t.querySelectorAll('[data-del]').forEach(btn=>btn.onclick=()=>deleteSubmission(btn.dataset.del));
  const pageSizeSafe2 = Number(document.getElementById('pageSize')?.value || 20);
  setRowsLoadingState._isLastPage = items.length < pageSizeSafe2;
  setRowsLoadingState(false);
  } catch (error) {
    setRowsLoadingState(false);
    const retryBtn = document.getElementById('retryLoad');
    if (retryBtn) retryBtn.style.display = 'inline-flex';
    showToast(error?.message || 'Ошибка загрузки', true);
  }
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

function renderCategoryStats(items){
  items = filterByStatsPeriod(items);
  const container = document.getElementById('catStats');
  if (!container) return;
  if (!items.length) {
    container.innerHTML = '<div class="adm-empty">Нет данных для статистики</div>'; 
    return;
  }

  const totals = new Map();
  for (const row of items) {
    const key = String(row.category || 'Без категории').trim() || 'Без категории';
    totals.set(key, (totals.get(key) || 0) + 1);
  }

  const totalCount = items.length;
  const sortMode = document.getElementById('statsSort')?.value || 'count';
  const rows = [...totals.entries()].sort((a,b)=> sortMode === 'name' ? String(a[0]).localeCompare(String(b[0]), 'ru') : b[1]-a[1]);
  container.innerHTML = rows.map(([name,count])=>{
    const percent = totalCount ? (count/totalCount*100) : 0;
    const percentText = `${percent.toFixed(1)}%`;
    return `<div class="adm-stat-row" data-stat-cat="${encodeURIComponent(name)}"><div><div class="adm-stat-name">${esc(name)}</div><div class="adm-bar"><div class="adm-bar-fill" style="width:${percent.toFixed(2)}%"></div></div></div><div class="adm-stat-meta">${count} · ${percentText}</div></div>`;
  }).join('');

  container.querySelectorAll('[data-stat-cat]').forEach((row)=>{
    row.style.cursor = 'pointer';
    row.onclick = ()=>{
      const category = decodeURIComponent(row.dataset.statCat || '');
      const catFilter = document.getElementById('cat');
      if (catFilter) catFilter.value = category;
      loadRows();
    };
  });
}


loadBtn.onclick=()=>{ currentPage = 1; loadRows(); };
document.getElementById('statsPeriod')?.addEventListener('change', loadRows);
document.getElementById('statsSort')?.addEventListener('change', loadRows);
saveCfg.onclick=async()=>{
  if (isSavingConfig) return;
  isSavingConfig = true;
  saveCfg.disabled = true;
  const payload={
    fioOptions:fio.value.split(/\n+/).map(x=>x.trim()).filter(Boolean),
    categoryOptions:cats.value.split(/\n+/).map(x=>x.trim()).filter(Boolean)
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
};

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
photoClose.onclick = ()=> closePhotoModal();
photoModal.onclick = (e)=> { if (e.target === photoModal) closePhotoModal(); };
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
  const includeDeleted = document.getElementById('deletedMode')?.value || 'active';
  const url = `/api/report-form/export.csv?includeDeleted=${encodeURIComponent(includeDeleted)}`;
  window.open(url, '_blank');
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
  if (retryBtn) retryBtn.style.display = 'inline-flex';
});

