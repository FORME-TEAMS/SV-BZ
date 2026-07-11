const app = document.getElementById('scheduleApp');
const state = { data: null, loading: false, pendingStatus: null, csvSource: null, selectedDate: null, expandedWorkers: new Set(), cityOptions: ['Москва'] };

async function apiJson(url, options = {}) {
  const method = options.method || 'GET';
  const body = options.body ? JSON.parse(options.body) : undefined;
  const headers = options.headers || {};
  return apiClient.json(url, { method, body, headers });
}

const { todayIso, addDaysIso, mondayOf, daysUntilWeekEnd, formatDay, dayName, escapeHtml, roleLabel, getSlotVisualState } = window.ScheduleUtils;

function readScheduleStateFromUrl(){
  const params = new URLSearchParams(window.location.search || '');
  const role = params.get('role') === 'courier' ? 'courier' : 'engineer';
  const start = /^\d{4}-\d{2}-\d{2}$/.test(params.get('start') || '') ? params.get('start') : mondayOf(todayIso());
  const city = params.get('city') || '';
  return { role, start, city };
}

function writeScheduleStateToUrl(role, start, city = ''){
  const params = new URLSearchParams(window.location.search || '');
  params.set('role', role);
  params.set('start', start);
  if (city) params.set('city', city); else params.delete('city');
  const next = `${window.location.pathname}?${params.toString()}`;
  window.history.replaceState(null, '', next);
}

function renderShell(){
  const initialState = readScheduleStateFromUrl();
  app.innerHTML = `
    <section class="schedule-hero">
      <div class="schedule-hero-content">
        <div>
          <div class="schedule-kicker">◷ Расписание по слотам</div>
          <h1 class="schedule-title">Кто работает, кто выходной и где стоят слоты</h1>
          <p class="schedule-subtitle">Сетка показывает ФИО по строкам и дни по колонкам. Если слот проставлен — видно зону и время, если слота нет — день отмечен как выходной.</p>
        </div>
      </div>
    </section>
    <section class="schedule-controls schedule-mobile-actions app-mobile-actions app-mobile-filter-grid app-mobile-sticky" aria-label="Фильтры и действия расписания">
      <div class="schedule-field"><label for="scheduleSearch">Поиск ФИО или полигона</label><input id="scheduleSearch" placeholder="Введите ФИО или название полигона"></div>
      <div class="schedule-field"><label for="scheduleRole">Тип слотов</label><select id="scheduleRole"><option value="engineer" ${initialState.role === 'engineer' ? 'selected' : ''}>Муверы/инженеры</option><option value="courier" ${initialState.role === 'courier' ? 'selected' : ''}>Курьеры</option></select></div>
      <div class="schedule-field"><label for="scheduleCity">Город</label><select id="scheduleCity" data-initial-city="${escapeHtml(initialState.city)}"><option value="">Все доступные города</option></select></div>
      <div class="schedule-field"><label for="scheduleStart">Начало периода</label><input id="scheduleStart" type="date" value="${initialState.start}"></div>
      <button class="schedule-btn" id="scheduleRefresh" type="button">Обновить</button>
      <button class="schedule-btn" id="openWorkerModal" type="button">Добавить работника</button>
    </section>
    <section class="schedule-stats">
      <div class="schedule-stat"><div class="schedule-stat-label">Исполнителей</div><div class="schedule-stat-value" data-stat="performers">—</div><div class="schedule-stat-note">из базы работников</div></div>
      <div class="schedule-stat"><div class="schedule-stat-label">Слотов за неделю</div><div class="schedule-stat-value" data-stat="slots">—</div><div class="schedule-stat-note">по выбранному типу зон</div></div>
      <div class="schedule-stat"><div class="schedule-stat-label">Работают в первый день</div><div class="schedule-stat-value" data-stat="working">—</div><div class="schedule-stat-note">слот проставлен</div></div>
      <div class="schedule-stat"><div class="schedule-stat-label">Без слота в первый день</div><div class="schedule-stat-value" data-stat="off">—</div><div class="schedule-stat-note">выходной / нет графика</div></div>
    </section>
    <div class="schedule-source" id="scheduleSourceStatus" role="status" aria-live="polite">Источник CSV: проверяем...</div>
    <div class="schedule-alerts" id="scheduleAlerts" role="status" aria-live="polite" hidden></div>
    <button class="schedule-source-retry" id="scheduleSourceRefresh" type="button" hidden>Повторить загрузку источника</button>
    <div class="schedule-mobile-summary" id="scheduleMobileSummary" role="status" aria-live="polite">Загрузка...</div>
    <div class="schedule-mobile-week app-mobile-rail app-mobile-chip-rail" id="scheduleMobileWeek" aria-label="Дни недели" role="tablist"></div>
    <div class="skeleton-wrap" id="scheduleSkeleton" hidden><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>
    <div class="schedule-mobile-list" id="scheduleMobileList" aria-live="polite"></div>
    <section class="schedule-main">
      <div class="schedule-card">
        <div class="schedule-card-head"><div><h2>Недельная сетка</h2><div class="schedule-muted" id="scheduleCaption">Загрузка...</div></div></div>
        <div class="schedule-error" id="scheduleError" role="alert"></div>
        <div class="schedule-table-scroll"><table class="schedule-table" id="scheduleTable"></table></div>
      </div>
      <aside class="schedule-card">
        <div class="schedule-card-head"><div><h2>Свободные зоны</h2><div class="schedule-muted">С сегодня до конца недели</div></div></div>
        <div id="zonesPanel"><div class="schedule-empty">Загрузка зон...</div></div>
      </aside>
    </section>
    <div class="schedule-modal-overlay" id="workerModalOverlay">
      <div class="schedule-modal">
        <div class="schedule-modal-head"><h3>Добавить работника</h3><button class="schedule-close" id="closeWorkerModal" type="button">✕</button></div>
        <div class="schedule-modal-grid">
          <div class="schedule-field"><label for="workerFullname">ФИО</label><input id="workerFullname" placeholder="Например: Иванов Иван Иванович"></div>
          <div class="schedule-field"><label for="workerRole">Тип</label><select id="workerRole"><option value="engineer">Муверы/инженеры</option><option value="courier">Курьеры</option></select></div>
          <div class="schedule-modal-message" id="workerModalMessage" role="status" aria-live="polite"></div>
          <button class="schedule-btn" id="saveWorker" type="button">Сохранить</button>
        </div>
      </div>
    </div>
    <div class="schedule-modal-overlay" id="statusModalOverlay">
      <div class="schedule-modal">
        <div class="schedule-modal-head"><h3>Рабочий день</h3><button class="schedule-close" id="closeStatusModal" type="button">✕</button></div>
        <div class="schedule-modal-grid">
          <div class="schedule-muted" id="statusModalContext"></div>
          <div class="schedule-field"><label for="statusStartTime">Начало</label><input id="statusStartTime" type="time" value="09:00"></div>
          <div class="schedule-field"><label for="statusEndTime">Окончание</label><input id="statusEndTime" type="time" value="21:00"></div>
          <div class="schedule-field"><label for="statusZone">Локация</label><select id="statusZone"></select></div>
          <div class="schedule-modal-message" id="statusModalMessage" role="status" aria-live="polite"></div>
          <button class="schedule-btn" id="saveStatus" type="button">Сохранить рабочий день</button>
        </div>
      </div>
    </div>`;
  document.getElementById('scheduleRefresh').addEventListener('click', loadSchedule);
  document.getElementById('scheduleSourceRefresh').addEventListener('click', loadSchedule);
  document.getElementById('scheduleRole').addEventListener('change', loadSchedule);
  document.getElementById('scheduleCity').addEventListener('change', loadSchedule);
  document.getElementById('scheduleStart').addEventListener('change', loadSchedule);
  document.getElementById('scheduleSearch').addEventListener('input', renderData);
  document.getElementById('openWorkerModal').addEventListener('click', openWorkerModal);
  document.getElementById('closeWorkerModal').addEventListener('click', closeWorkerModal);
  document.getElementById('workerModalOverlay').addEventListener('click', (event)=>{ if(event.target.id === 'workerModalOverlay') closeWorkerModal(); });
  document.getElementById('saveWorker').addEventListener('click', saveWorker);
  document.getElementById('closeStatusModal').addEventListener('click', closeStatusModal);
  document.getElementById('statusModalOverlay').addEventListener('click', (event)=>{ if(event.target.id === 'statusModalOverlay') closeStatusModal(); });
  document.getElementById('saveStatus').addEventListener('click', saveWorkingStatus);
}

function setScheduleSkeletonVisible(visible){
  const skeleton = document.getElementById('scheduleSkeleton');
  if (skeleton) skeleton.hidden = !visible;
}

async function loadScheduleCities(){
  const select = document.getElementById('scheduleCity');
  if (!select) return;
  let cities = ['Москва'];
  try {
    const me = await apiJson('/api/me');
    const user = me?.user || {};
    cities = Array.isArray(user.cityScope) && user.cityScope.length ? user.cityScope : cities;
    if (user.role === 'admin' && !(Array.isArray(user.cityScope) && user.cityScope.length)) {
      const cityData = await apiJson('/api/settings/cities');
      cities = (cityData.cities || []).filter((city)=>city.isActive !== false).map((city)=>city.name);
    }
  } catch (_) {}
  state.cityOptions = [...new Set(cities)];
  const initialCity = select.dataset.initialCity || select.value || '';
  select.innerHTML = '<option value="">Все доступные города</option>' + state.cityOptions.map((city)=>`<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`).join('');
  if (initialCity && state.cityOptions.includes(initialCity)) select.value = initialCity;
}

function scheduleCityMetaLabel(source){
  const label = source?.cityScopeLabel || (Array.isArray(source?.cityScope) && source.cityScope.length ? source.cityScope.join(', ') : 'Все доступные города');
  const filter = source?.cityFilter ? ` · фильтр: ${source.cityFilter}` : '';
  return ` · город: ${label}${filter}`;
}

function formatCsvSource(source){
  if (!source) return 'Источник CSV: не определен';
  const fileName = source.file?.name || 'файл не найден';
  const labels = { local: 'локальный файл', remote: 'удаленный файл', cache: 'кэш', fallback: 'fallback bookings.csv', loading: 'загрузка', unknown: 'неизвестно' };
  const updated = source.file?.mtime ? ` · обновлен ${new Date(source.file.mtime).toLocaleString('ru-RU')}` : '';
  const error = source.error ? ` · ошибка источника: ${source.error}` : '';
  return `Источник CSV: ${labels[source.source] || source.source} · ${fileName}${updated}${error}${scheduleCityMetaLabel(source)}`;
}

function updateSourceStatus(source){
  state.csvSource = source || null;
  const status = document.getElementById('scheduleSourceStatus');
  const retry = document.getElementById('scheduleSourceRefresh');
  if (status) status.textContent = formatCsvSource(source);
  if (retry) retry.hidden = !(source?.error || source?.source === 'fallback' || source?.source === 'cache');
}

function setMobileState({ summary, message, className = 'schedule-empty' } = {}){
  const mobileSummary = document.getElementById('scheduleMobileSummary');
  const mobileList = document.getElementById('scheduleMobileList');
  if (mobileSummary && summary) mobileSummary.textContent = summary;
  if (mobileList && message) mobileList.innerHTML = `<div class="${className}">${escapeHtml(message)}</div>`;
}

async function loadSchedule(){
  const role = document.getElementById('scheduleRole').value;
  const start = document.getElementById('scheduleStart').value || mondayOf(todayIso());
  const city = document.getElementById('scheduleCity')?.value || '';
  writeScheduleStateToUrl(role, start, city);
  const error = document.getElementById('scheduleError');
  const sourceRetry = document.getElementById('scheduleSourceRefresh');
  if (sourceRetry) sourceRetry.disabled = true;
  error.classList.remove('show'); error.textContent = '';
  updateSourceStatus({ source: 'loading', file: { name: 'загрузка...' } });
  document.getElementById('scheduleTable').innerHTML = '<tr><td class="schedule-empty">Загрузка расписания...</td></tr>';
  setMobileState({ summary: 'Загрузка расписания...', message: 'Загрузка мобильных карточек...' });
  setScheduleSkeletonVisible(true);
  try{
    const zoneStart = todayIso();
    const zoneDays = daysUntilWeekEnd(zoneStart);
    const params = new URLSearchParams({ roleType: role, start, days: '7', zonesStart: zoneStart, zonesDays: String(zoneDays) });
    if (city) params.set('city', city);
    const data = await apiJson(`/api/bookings/schedule/range?${params.toString()}`);
    state.data = data;
    state.selectedDate = data.dates.includes(state.selectedDate) ? state.selectedDate : data.dates[0];
    updateSourceStatus({ ...(data.csvSource || {}), cityScope: data.cityScope, cityScopeLabel: data.cityScopeLabel, cityFilter: data.cityFilter });
    renderData();
    notifyScheduleAlerts(data);
  }catch(err){
    UiFeedback.showApiError(err, error);
    error.classList.add('show');
    document.getElementById('scheduleTable').innerHTML = '<tr><td class="schedule-empty">Не удалось загрузить данные</td></tr>';
    document.getElementById('zonesPanel').innerHTML = '<div class="schedule-empty">Нет данных по зонам</div>';
    const source = err?.data?.csvSource || state.csvSource || { source: 'unknown', error: err.message || 'Не удалось загрузить расписание' };
    updateSourceStatus(source);
    setMobileState({ summary: 'Ошибка загрузки расписания', message: source.error || err.message || 'Проверьте источник CSV и повторите загрузку.', className: 'schedule-empty schedule-mobile-error' });
    setScheduleSkeletonVisible(false);
  } finally {
    if (sourceRetry) sourceRetry.disabled = false;
  }
}


function isFailedSlotStatus(status = ''){
  const normalized = String(status || '').trim().toLowerCase();
  return normalized.includes('провал') || normalized.includes('невыход') || normalized.includes('не выш') || normalized.includes('no show');
}

function collectScheduleAlerts(data){
  const alerts = [];
  (data?.performers || []).forEach((person)=>{
    (data.dates || []).forEach((date)=>{
      (person.days?.[date] || []).forEach((slot)=>{
        if (!isFailedSlotStatus(slot.status)) return;
        alerts.push({
          key: [person.fullname, date, slot.startTime, slot.endTime, slot.zoneFull || slot.zone, slot.status].join('|'),
          message: `${person.fullname}: слот провален / невыход · ${formatDay(date)} · ${slot.timeRange || 'время —'} · ${slot.zone || 'зона не указана'}`
        });
      });
    });
  });
  return alerts;
}

function notifyScheduleAlerts(data){
  const alertBox = document.getElementById('scheduleAlerts');
  const alerts = collectScheduleAlerts(data);
  if (alertBox) {
    alertBox.hidden = !alerts.length;
    alertBox.innerHTML = alerts.length ? `<strong>Внимание: ${alerts.length} проблемных слотов</strong>${alerts.slice(0, 6).map((alert)=>`<div>${escapeHtml(alert.message)}</div>`).join('')}${alerts.length > 6 ? `<div>+${alerts.length - 6} еще</div>` : ''}` : '';
  }
  const shown = new Set(JSON.parse(sessionStorage.getItem('scheduleSlotAlertKeys') || '[]'));
  const freshAlerts = alerts.filter((alert)=>!shown.has(alert.key));
  freshAlerts.slice(0, 4).forEach((alert)=>window.AppUI?.notifyByType?.(`⚠ ${alert.message}`, 'warning'));
  freshAlerts.forEach((alert)=>shown.add(alert.key));
  sessionStorage.setItem('scheduleSlotAlertKeys', JSON.stringify(Array.from(shown).slice(-200)));
}

function collectOverlapZones(data, performers){
  const counter = new Map();
  performers.forEach((person)=>{
    data.dates.forEach((date)=>{
      const slots = person.days?.[date] || [];
      slots.forEach((slot)=>{
        const key = `${date}::${(slot.zone || '').trim().toLowerCase()}`;
        if (!slot.zone) return;
        counter.set(key, (counter.get(key) || 0) + 1);
      });
    });
  });
  const overlaps = new Set();
  counter.forEach((count,key)=>{ if(count>1) overlaps.add(key); });
  return overlaps;
}

function normalizeScheduleZoneKey(value = ''){
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function slotZoneKey(slot = {}){
  return normalizeScheduleZoneKey(slot.zoneFull || slot.zone);
}

function scheduleQueryMatches(query, fields){
  if (!query) return true;
  if (window.SharedSearch?.matchesAnyField(query, fields)) return true;
  return fields.some((field)=>String(field || '').toLowerCase().includes(query));
}

function buildPolygonRows(data, performers, query = ''){
  const rows = new Map();
  (data.zones || []).forEach((zone)=>{
    const name = zone.name || zone.shortName || '';
    if (!name) return;
    const key = normalizeScheduleZoneKey(name);
    rows.set(key, { key, name, city: zone.city || '', roleType: zone.roleType || data.roleType, days: Object.fromEntries(data.dates.map((date)=>[date, []])), totalSlots: 0 });
  });
  performers.forEach((person)=>{
    data.dates.forEach((date)=>{
      (person.days?.[date] || []).forEach((slot)=>{
        const key = slotZoneKey(slot);
        if (!key) return;
        if (!rows.has(key)) rows.set(key, { key, name: slot.zoneFull || slot.zone, city: '', roleType: data.roleType, days: Object.fromEntries(data.dates.map((day)=>[day, []])), totalSlots: 0 });
        const row = rows.get(key);
        row.days[date].push({ ...slot, workerName: person.fullname, workerRole: person.role || roleLabel(data.roleType) });
        row.totalSlots += 1;
      });
    });
  });
  return Array.from(rows.values()).filter((row)=>{
    if (!query) return true;
    if (scheduleQueryMatches(query, [row.name, row.city, row.roleType])) return true;
    return data.dates.some((date)=>(row.days[date] || []).some((slot)=>scheduleQueryMatches(query, [slot.workerName, slot.timeRange, slot.status, slot.zone, slot.zoneFull])));
  }).sort((a,b)=>a.name.localeCompare(b.name, 'ru'));
}

function renderData(){
  const data = state.data;
  if(!data) return;
  const query = window.SharedSearch?.normalizeSearchText(document.getElementById('scheduleSearch').value) || document.getElementById('scheduleSearch').value.trim().toLowerCase();
  const polygonRows = buildPolygonRows(data, data.performers, query);
  const mobilePerformers = data.performers.filter((person)=>{
    if (!query) return true;
    if (scheduleQueryMatches(query, [person.fullname])) return true;
    for (const date of data.dates) {
      const daySlots = person.days?.[date] || [];
      if (daySlots.some((slot)=>scheduleQueryMatches(query, [slot?.zone, slot?.zoneFull, slot?.timeRange, slot?.status]))) return true;
      const dayStatusZone = person.dayStatuses?.[date]?.zoneName || '';
      if (scheduleQueryMatches(query, [dayStatusZone, person.dayStatuses?.[date]?.timeRange, person.dayStatuses?.[date]?.status])) return true;
    }
    return false;
  });
  document.querySelector('[data-stat="performers"]').textContent = data.stats.performers;
  document.querySelector('[data-stat="slots"]').textContent = data.stats.totalSlots;
  document.querySelector('[data-stat="working"]').textContent = data.stats.workingToday;
  document.querySelector('[data-stat="off"]').textContent = data.stats.withoutSlotToday;
  document.getElementById('scheduleCaption').textContent = `${roleLabel(data.roleType)} · полигоны по дням · ${formatDay(data.dates[0])} — ${formatDay(data.dates[data.dates.length-1])}`;

  const overlaps = collectOverlapZones(data, data.performers);
  renderScheduleTable(data, polygonRows, overlaps);
  renderMobileCards(data, mobilePerformers, overlaps);
  renderZones(data);
}

function renderPolygonDayCell(row, date, overlaps){
  const slots = row.days[date] || [];
  if (!slots.length) return '<td><div class="schedule-zone-empty"><span>Пусто</span><small>Нет курьера</small></div></td>';
  return `<td>${slots.map((slot)=>{ const overlapKey = `${date}::${(slot.zone || '').trim().toLowerCase()}`; const overlapClass = overlaps.has(overlapKey) ? ' slot-overlap' : ''; const visualState = getSlotVisualState(slot.status); return `<div class="slot-card ${visualState.cardClass}${overlapClass}"><div class="slot-top"><span class="slot-status ${visualState.badgeClass}">${escapeHtml(visualState.label)}</span><span class="slot-time">${escapeHtml(slot.timeRange || 'время —')}</span></div><div class="slot-zone">${escapeHtml(slot.workerName || 'Курьер не указан')}</div><div class="slot-role">${escapeHtml(slot.status || 'Запланирован')}</div>${overlaps.has(overlapKey) ? '<div class="slot-overlap-badge">Совпадение полигона</div>' : ''}</div>`; }).join('')}</td>`;
}

function buildScheduleTableHtml(data, polygonRows, overlaps){
  const head = `<tr><th>Полигон</th>${data.dates.map((date)=>`<th><span class="schedule-day-head"><span class="schedule-day-name">${escapeHtml(dayName(date))}</span><span class="schedule-day-date">${escapeHtml(formatDay(date))}</span></span></th>`).join('')}</tr>`;
  const rows = polygonRows.map((row)=>`<tr>
    <td class="schedule-person schedule-zone-cell"><div class="schedule-person-name">${escapeHtml(row.name)}</div><div class="schedule-person-meta">${escapeHtml(row.city || roleLabel(data.roleType))} · ${row.totalSlots} слотов</div></td>
    ${data.dates.map((date)=>renderPolygonDayCell(row, date, overlaps)).join('')}
  </tr>`).join('');
  return head + (rows || `<tr><td colspan="8" class="schedule-empty">По фильтру полигонов никого не найдено</td></tr>`);
}

function attachDayStatusHandlers(root = document){
  root.querySelectorAll('[data-status-worker]').forEach((btn)=>btn.addEventListener('click',()=>saveDayStatus(btn)));
}

function attachMobileHandlers(){
  const week = document.getElementById('scheduleMobileWeek');
  const list = document.getElementById('scheduleMobileList');
  week?.querySelectorAll('[data-schedule-day-target]').forEach((btn)=>btn.addEventListener('click',()=>selectMobileDate(btn.dataset.scheduleDayTarget)));
  list?.querySelectorAll('[data-worker-toggle]').forEach((btn)=>btn.addEventListener('click',()=>toggleMobileWorker(btn.dataset.workerToggle)));
  if (list) attachDayStatusHandlers(list);
}

function renderScheduleTable(data, polygonRows, overlaps){
  const table = document.getElementById('scheduleTable');
  table.innerHTML = buildScheduleTableHtml(data, polygonRows, overlaps);
  attachDayStatusHandlers(table);
}

function isToday(date){
  return date === todayIso();
}

function selectMobileDate(date){
  state.selectedDate = date;
  renderData();
  requestAnimationFrame(()=>{
    document.querySelectorAll(`[data-mobile-date="${date}"]`).forEach((day)=>day.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' }));
  });
}

function toggleMobileWorker(workerId){
  if (state.expandedWorkers.has(workerId)) state.expandedWorkers.delete(workerId);
  else state.expandedWorkers.add(workerId);
  renderData();
}

function getNearestShift(person, dates){
  for (const date of dates) {
    const slots = person.days?.[date] || [];
    if (slots.length) return `${formatDay(date)} · ${slots[0].timeRange || 'время —'} · ${slots[0].zone || 'зона не указана'}`;
    const status = person.dayStatuses?.[date];
    if (status?.status === 'working') return `${formatDay(date)} · ${status.timeRange || 'время не указано'} · ${status.zoneName || 'локация не указана'}`;
  }
  return 'На неделе только выходные или нет слотов';
}

function renderMobileWeek(data){
  return data.dates.map((date)=>{
    const active = date === state.selectedDate;
    const today = isToday(date);
    const classes = ['schedule-mobile-week-day', 'app-mobile-chip'];
    if (active) classes.push('is-active');
    if (today) classes.push('is-today');
    const labelParts = [dayName(date), formatDay(date)];
    if (today) labelParts.push('сегодня');
    if (active) labelParts.push('выбран');
    return `<button class="${classes.join(' ')}" type="button" role="tab" aria-selected="${active ? 'true' : 'false'}" aria-label="${escapeHtml(labelParts.join(', '))}" data-schedule-day-target="${date}"><span class="schedule-mobile-week-name">${escapeHtml(dayName(date))}</span><span class="schedule-mobile-week-date">${escapeHtml(formatDay(date))}</span>${today ? '<span class="schedule-mobile-week-marker">Сегодня</span>' : ''}</button>`;
  }).join('');
}

function renderMobileCards(data, performers, overlaps){
  const list = document.getElementById('scheduleMobileList');
  const summary = document.getElementById('scheduleMobileSummary');
  const week = document.getElementById('scheduleMobileWeek');
  if (!list || !summary || !week) return;
  const totalSlots = performers.reduce((sum, person)=>sum + data.dates.reduce((inner, date)=>inner + (person.days?.[date] || []).length, 0), 0);
  summary.textContent = `${formatDay(data.dates[0])} — ${formatDay(data.dates[data.dates.length-1])} · ${roleLabel(data.roleType)} · ${performers.length} чел. · ${totalSlots} слотов`;
  week.innerHTML = renderMobileWeek(data);
  setScheduleSkeletonVisible(false);
  if (!performers.length) {
    list.innerHTML = '<div class="schedule-empty schedule-mobile-empty">По фильтру никого не найдено. Ищите по ФИО, полигону, времени слота или смените тип слотов.</div>';
    attachMobileHandlers();
    return;
  }
  if (!totalSlots) {
    list.innerHTML = `<div class="schedule-empty schedule-mobile-empty">За выбранную неделю нет слотов. Можно отмечать рабочие дни вручную.</div>${performers.map((person)=>renderMobileCard(data, person, overlaps)).join('')}`;
    attachMobileHandlers();
    return;
  }
  list.innerHTML = performers.map((person)=>renderMobileCard(data, person, overlaps)).join('');
  attachMobileHandlers();
}

function renderMobileCard(data, person, overlaps){
  const workerId = String(person.id ?? person.fullname);
  const expanded = state.expandedWorkers.has(workerId);
  const selectedDate = state.selectedDate || data.dates[0];
  const visibleDates = expanded ? data.dates : [selectedDate];
  const toggleLabel = expanded ? 'Свернуть неделю' : 'Показать всю неделю';
  return `<article class="schedule-mobile-card app-mobile-card${expanded ? ' is-expanded' : ' is-compact'}">
    <div class="schedule-mobile-person">
      <div><div class="schedule-mobile-name">${escapeHtml(person.fullname)}</div><div class="schedule-mobile-nearest">${escapeHtml(getNearestShift(person, data.dates))}</div></div>
      <div class="schedule-mobile-meta">${escapeHtml(person.role || roleLabel(data.roleType))} · ${person.workingDays}/7</div>
    </div>
    <button class="schedule-mobile-toggle app-mobile-action" type="button" data-worker-toggle="${escapeHtml(workerId)}" aria-expanded="${expanded ? 'true' : 'false'}">${toggleLabel}</button>
    <div class="schedule-mobile-days">${visibleDates.map((date)=>renderMobileDay(person, date, overlaps)).join('')}</div>
  </article>`;
}

function buildStatusAttrs(person, date, dayStatus){
  return `data-status-worker="${person.id}" data-status-name="${escapeHtml(person.fullname)}" data-status-date="${date}" data-status-start="${escapeHtml(dayStatus.startTime || '')}" data-status-end="${escapeHtml(dayStatus.endTime || '')}" data-status-zone-id="${escapeHtml(dayStatus.zoneId || '')}" data-status-zone-name="${escapeHtml(dayStatus.zoneName || '')}"`;
}

function renderManualActions(person, date, dayStatus, status){
  const canEdit = Number.isInteger(Number(person.id));
  if (!canEdit) return '';
  const statusAttrs = buildStatusAttrs(person, date, dayStatus);
  return status === 'working'
    ? `<span class="manual-actions"><button class="manual-toggle" type="button" ${statusAttrs} data-status-next="working" data-status-action="edit">Изменить</button><button class="manual-toggle" type="button" ${statusAttrs} data-status-next="off">Сделать выходным</button></span>`
    : `<span class="manual-actions"><button class="manual-toggle" type="button" ${statusAttrs} data-status-next="working">Сделать рабочим</button></span>`;
}

function renderMobileDay(person, date, overlaps = new Set()){
  const slots = person.days[date] || [];
  const dayStatus = person.dayStatuses?.[date] || { status: 'off', label: 'Выходной', timeRange: '', zoneName: '' };
  const status = dayStatus.status === 'working' ? 'working' : 'off';
  const describedBy = `mobile-day-${person.id}-${date}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  const label = `${person.fullname}, ${dayName(date)} ${formatDay(date)}, ${slots.length ? `${slots.length} слотов` : status === 'working' ? 'рабочий день без слота' : 'выходной'}`;
  const content = slots.length
    ? slots.map((slot, index)=>{
      const visualState = getSlotVisualState(slot.status);
      const overlapKey = `${date}::${(slot.zone || '').trim().toLowerCase()}`;
      const overlapClass = overlaps.has(overlapKey) ? ' slot-overlap' : '';
      return `<div class="schedule-mobile-slot ${visualState.cardClass}${overlapClass}" role="group" aria-label="Слот ${index + 1}: ${escapeHtml(slot.timeRange || 'время не указано')}, ${escapeHtml(slot.zone || 'зона не указана')}"><div class="schedule-mobile-slot-time">${escapeHtml(slot.timeRange || 'время —')}</div><div class="schedule-mobile-slot-zone">${escapeHtml(slot.zone || 'зона не указана')}</div><div class="schedule-mobile-slot-status app-mobile-status-chip">${escapeHtml(visualState.label)}</div>${overlaps.has(overlapKey) ? '<div class="slot-overlap-badge">Совпадение полигона</div>' : ''}</div>`;
    }).join('')
    : `<div class="schedule-mobile-off">${status === 'working' ? 'Рабочий день' : 'Выходной'}${status === 'working' ? `<span>${escapeHtml(dayStatus.timeRange || 'время не указано')}</span><span>${escapeHtml(dayStatus.zoneName || 'локация не указана')}</span>` : ''}</div>${renderManualActions(person, date, dayStatus, status)}`;
  return `<section class="schedule-mobile-day${slots.length ? '' : ' is-off'}${date === state.selectedDate ? ' is-selected' : ''}${isToday(date) ? ' is-today' : ''}" data-mobile-date="${date}" aria-label="${escapeHtml(label)}" aria-describedby="${describedBy}"><div class="schedule-mobile-day-head" id="${describedBy}"><span class="schedule-mobile-day-name">${escapeHtml(dayName(date))}</span><span class="schedule-mobile-day-date">${escapeHtml(formatDay(date))}</span></div>${content}</section>`;
}

function renderDayCell(person, date, overlaps = new Set()){
  const slots = person.days[date] || [];
  if(slots.length) return `<td>${slots.map((slot)=>{ const overlapKey = `${date}::${(slot.zone || '').trim().toLowerCase()}`; const overlapClass = overlaps.has(overlapKey) ? ' slot-overlap' : ''; const visualState = getSlotVisualState(slot.status); return `<div class="slot-card ${visualState.cardClass}${overlapClass}"><div class="slot-top"><span class="slot-status ${visualState.badgeClass}">${escapeHtml(visualState.label)}</span><span class="slot-time">${escapeHtml(slot.timeRange || 'время —')}</span></div><div class="slot-zone">${escapeHtml(slot.zone)}</div><div class="slot-role">${escapeHtml(slot.status || 'Запланирован')}</div>${overlaps.has(overlapKey) ? '<div class="slot-overlap-badge">Совпадение полигона</div>' : ''}</div>`;}).join('')}</td>`;
  const dayStatus = person.dayStatuses?.[date] || { status: 'off', label: 'Выходной', timeRange: '', zoneName: '' };
  const status = dayStatus.status === 'working' ? 'working' : 'off';
  const label = status === 'working' ? 'Рабочий' : 'Выходной';
  const details = status === 'working' ? `<span class="manual-details"><span>${escapeHtml(dayStatus.timeRange || 'время не указано')}</span><span>${escapeHtml(dayStatus.zoneName || 'локация не указана')}</span></span>` : '';
  const actions = renderManualActions(person, date, dayStatus, status);
  return `<td><div class="manual-cell ${status}"><span>${label}</span>${details}${actions}</div></td>`;
}

function renderZones(data){
  const zonesPanel = document.getElementById('zonesPanel');
  if (!data.stats.zones.length) {
    zonesPanel.innerHTML = '<div class="schedule-empty">Нет данных по зонам для выбранного периода</div>';
    return;
  }
  zonesPanel.innerHTML = data.stats.zones.map((day)=>`
    <div class="zone-day">
      <div class="zone-day-head"><div class="zone-day-title">${escapeHtml(dayName(day.date))}, ${escapeHtml(formatDay(day.date))}</div><div class="zone-day-count">${day.busy}/${day.total} занято</div></div>
      <div class="zone-list">${day.free.slice(0,10).map((zone)=>`<span class="zone-pill">${escapeHtml(zone)}</span>`).join('') || '<span class="zone-pill">Все зоны заняты</span>'}${day.free.length > 10 ? `<span class="zone-pill">+${day.free.length - 10}</span>` : ''}</div>
    </div>`).join('');
}

function openWorkerModal(){
  document.getElementById('workerFullname').value = '';
  document.getElementById('workerRole').value = document.getElementById('scheduleRole').value;
  document.getElementById('workerModalMessage').textContent = '';
  document.getElementById('workerModalOverlay').classList.add('open');
  setTimeout(()=>document.getElementById('workerFullname').focus(), 50);
}

function closeWorkerModal(){
  document.getElementById('workerModalOverlay').classList.remove('open');
}

async function saveWorker(){
  const fullname = document.getElementById('workerFullname').value.trim();
  const roleType = document.getElementById('workerRole').value;
  const message = document.getElementById('workerModalMessage');
  message.textContent = '';
  if(!fullname){ message.textContent = 'Введите ФИО работника'; return; }
  try{
    await apiJson('/api/bookings/schedule/workers', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ fullname, roleType }) });
    document.getElementById('scheduleRole').value = roleType;
    closeWorkerModal();
    await loadSchedule();
  }catch(error){
    message.textContent = error.message || 'Не удалось сохранить работника';
  }
}

function openStatusModal(button){
  state.pendingStatus = {
    workerId: Number(button.dataset.statusWorker),
    workerName: button.dataset.statusName || '',
    date: button.dataset.statusDate
  };
  const zones = state.data?.zones || [];
  const zoneSelect = document.getElementById('statusZone');
  document.getElementById('statusModalContext').textContent = `${state.pendingStatus.workerName} · ${formatDay(state.pendingStatus.date)}`;
  zoneSelect.innerHTML = zones.map((zone)=>`<option value="${escapeHtml(zone.id)}" data-name="${escapeHtml(zone.name)}">${escapeHtml(zone.shortName || zone.name)}</option>`).join('');
  document.getElementById('statusStartTime').value = button.dataset.statusStart || '09:00';
  document.getElementById('statusEndTime').value = button.dataset.statusEnd || '21:00';
  if(button.dataset.statusZoneId){
    zoneSelect.value = button.dataset.statusZoneId;
  }else if(button.dataset.statusZoneName){
    const option = Array.from(zoneSelect.options).find((item)=>item.dataset.name === button.dataset.statusZoneName);
    if(option) zoneSelect.value = option.value;
  }
  document.getElementById('statusModalMessage').textContent = '';
  document.getElementById('statusModalOverlay').classList.add('open');
}

function closeStatusModal(){
  document.getElementById('statusModalOverlay').classList.remove('open');
  state.pendingStatus = null;
}

async function saveWorkingStatus(){
  const pending = state.pendingStatus;
  const message = document.getElementById('statusModalMessage');
  const zoneSelect = document.getElementById('statusZone');
  const selectedZone = zoneSelect.options[zoneSelect.selectedIndex];
  const payload = {
    workerId: pending?.workerId,
    date: pending?.date,
    status: 'working',
    startTime: document.getElementById('statusStartTime').value,
    endTime: document.getElementById('statusEndTime').value,
    zoneId: Number(zoneSelect.value) || null,
    zoneName: selectedZone?.dataset.name || selectedZone?.textContent || ''
  };
  message.textContent = '';
  if(!payload.workerId || !payload.date){ message.textContent = 'Не выбран работник или дата'; return; }
  if(!payload.startTime || !payload.endTime || !payload.zoneName){ message.textContent = 'Укажите время и локацию'; return; }
  try{
    await saveDayStatus(payload);
    closeStatusModal();
  }catch(error){
    message.textContent = error.message || 'Не удалось сохранить статус дня';
  }
}

async function saveDayStatus(source){
  const isButton = source instanceof HTMLElement;
  if(isButton && source.dataset.statusNext === 'working'){
    openStatusModal(source);
    return;
  }
  const payload = isButton ? { workerId: Number(source.dataset.statusWorker), date: source.dataset.statusDate, status: source.dataset.statusNext } : source;
  if(isButton) source.disabled = true;
  try{
    await apiJson('/api/bookings/schedule/day-status', { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
    await loadSchedule();
  }catch(error){
    if(isButton){
      const text = error.message || 'Не удалось сохранить статус дня';
      window.AppUI?.notifyByType?.(`❌ ${text}`, 'error');
      const errorBox = document.getElementById('scheduleError');
      if (errorBox) { errorBox.textContent = text; errorBox.classList.add('show'); }
      source.disabled = false;
      return;
    }
    throw error;
  }
}

renderShell();
loadScheduleCities().finally(() => loadSchedule());
