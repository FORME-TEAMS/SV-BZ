const app = document.getElementById('scheduleApp');
const state = { data: null, loading: false, pendingStatus: null };

async function apiJson(url, options = {}) {
  const method = options.method || 'GET';
  const body = options.body ? JSON.parse(options.body) : undefined;
  const headers = options.headers || {};
  return apiClient.json(url, { method, body, headers });
}

function todayIso(){ const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function addDaysIso(iso, days){ const [y,m,d]=iso.split('-').map(Number); const date=new Date(Date.UTC(y,m-1,d)); date.setUTCDate(date.getUTCDate()+days); return date.toISOString().slice(0,10); }
function mondayOf(iso){ const [y,m,d]=iso.split('-').map(Number); const date=new Date(Date.UTC(y,m-1,d)); const day=date.getUTCDay() || 7; date.setUTCDate(date.getUTCDate()-day+1); return date.toISOString().slice(0,10); }
function daysUntilWeekEnd(iso){ const [y,m,d]=iso.split('-').map(Number); const date=new Date(Date.UTC(y,m-1,d)); const day=date.getUTCDay() || 7; return 8 - day; }
function formatDay(iso){ const [y,m,d]=iso.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)).toLocaleDateString('ru-RU',{day:'2-digit',month:'short'}).replace('.',''); }
function dayName(iso){ const [y,m,d]=iso.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)).toLocaleDateString('ru-RU',{weekday:'short'}).replace('.',''); }
function escapeHtml(value){return String(value ?? '').replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char]));}
function roleLabel(role){ return role === 'engineer' ? 'Муверы/инженеры' : 'Курьеры'; }
function getSlotVisualState(rawStatus){
  const normalized = String(rawStatus || '').trim().toLowerCase();
  if(!normalized) return { cardClass: 'slot-planned', badgeClass: 'slot-status-planned', label: 'Запланирован' };
  if(normalized.includes('отмен')) return { cardClass: 'slot-cancelled', badgeClass: 'slot-status-cancelled', label: 'Отменен' };
  if(normalized.includes('провал')) return { cardClass: 'slot-failed', badgeClass: 'slot-status-failed', label: 'Провален' };
  if(normalized.includes('процес')) return { cardClass: 'slot-in-progress', badgeClass: 'slot-status-in-progress', label: 'В процессе' };
  if(normalized.includes('заплан')) return { cardClass: 'slot-planned', badgeClass: 'slot-status-planned', label: 'Запланирован' };
  return { cardClass: 'slot-in-progress', badgeClass: 'slot-status-in-progress', label: rawStatus };
}

function renderShell(){
  const start = mondayOf(todayIso());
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
    <section class="schedule-controls">
      <div class="schedule-field"><label>Поиск ФИО</label><input id="scheduleSearch" placeholder="Введите имя исполнителя"></div>
      <div class="schedule-field"><label>Тип слотов</label><select id="scheduleRole"><option value="engineer">Муверы/инженеры</option><option value="courier">Курьеры</option></select></div>
      <div class="schedule-field"><label>Начало периода</label><input id="scheduleStart" type="date" value="${start}"></div>
      <button class="schedule-btn" id="scheduleRefresh" type="button">Обновить</button>
      <button class="schedule-btn" id="openWorkerModal" type="button">Добавить работника</button>
    </section>
    <section class="schedule-stats">
      <div class="schedule-stat"><div class="schedule-stat-label">Исполнителей</div><div class="schedule-stat-value" data-stat="performers">—</div><div class="schedule-stat-note">из базы работников</div></div>
      <div class="schedule-stat"><div class="schedule-stat-label">Слотов за неделю</div><div class="schedule-stat-value" data-stat="slots">—</div><div class="schedule-stat-note">по выбранному типу зон</div></div>
      <div class="schedule-stat"><div class="schedule-stat-label">Работают в первый день</div><div class="schedule-stat-value" data-stat="working">—</div><div class="schedule-stat-note">слот проставлен</div></div>
      <div class="schedule-stat"><div class="schedule-stat-label">Без слота в первый день</div><div class="schedule-stat-value" data-stat="off">—</div><div class="schedule-stat-note">выходной / нет графика</div></div>
    </section>
    <div class="schedule-mobile-summary" id="scheduleMobileSummary">Загрузка...</div>
    <div class="skeleton-wrap" id="scheduleSkeleton"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>
    <div class="schedule-mobile-list" id="scheduleMobileList"></div>
    <section class="schedule-main">
      <div class="schedule-card">
        <div class="schedule-card-head"><div><h2>Недельная сетка</h2><div class="schedule-muted" id="scheduleCaption">Загрузка...</div></div></div>
        <div class="schedule-error" id="scheduleError"></div>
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
          <div class="schedule-field"><label>ФИО</label><input id="workerFullname" placeholder="Например: Иванов Иван Иванович"></div>
          <div class="schedule-field"><label>Тип</label><select id="workerRole"><option value="engineer">Муверы/инженеры</option><option value="courier">Курьеры</option></select></div>
          <div class="schedule-modal-message" id="workerModalMessage"></div>
          <button class="schedule-btn" id="saveWorker" type="button">Сохранить</button>
        </div>
      </div>
    </div>
    <div class="schedule-modal-overlay" id="statusModalOverlay">
      <div class="schedule-modal">
        <div class="schedule-modal-head"><h3>Рабочий день</h3><button class="schedule-close" id="closeStatusModal" type="button">✕</button></div>
        <div class="schedule-modal-grid">
          <div class="schedule-muted" id="statusModalContext"></div>
          <div class="schedule-field"><label>Начало</label><input id="statusStartTime" type="time" value="09:00"></div>
          <div class="schedule-field"><label>Окончание</label><input id="statusEndTime" type="time" value="21:00"></div>
          <div class="schedule-field"><label>Локация</label><select id="statusZone"></select></div>
          <div class="schedule-modal-message" id="statusModalMessage"></div>
          <button class="schedule-btn" id="saveStatus" type="button">Сохранить рабочий день</button>
        </div>
      </div>
    </div>`;
  document.getElementById('scheduleRefresh').addEventListener('click', loadSchedule);
  document.getElementById('scheduleRole').addEventListener('change', loadSchedule);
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

async function loadSchedule(){
  const role = document.getElementById('scheduleRole').value;
  const start = document.getElementById('scheduleStart').value || mondayOf(todayIso());
  const error = document.getElementById('scheduleError');
  error.classList.remove('show'); error.textContent = '';
  document.getElementById('scheduleTable').innerHTML = '<tr><td class="schedule-empty">Загрузка расписания...</td></tr>';
  const sk = document.getElementById('scheduleSkeleton'); if (sk) sk.style.display = 'block';
  try{
    const zoneStart = todayIso();
    const zoneDays = daysUntilWeekEnd(zoneStart);
    const data = await apiJson(`/api/bookings/schedule/range?roleType=${encodeURIComponent(role)}&start=${encodeURIComponent(start)}&days=7&zonesStart=${encodeURIComponent(zoneStart)}&zonesDays=${zoneDays}`);
    state.data = data;
    renderData();
  }catch(err){
    UiFeedback.showApiError(err, error);
    error.classList.add('show');
    document.getElementById('scheduleTable').innerHTML = '<tr><td class="schedule-empty">Не удалось загрузить данные</td></tr>';
    document.getElementById('zonesPanel').innerHTML = '<div class="schedule-empty">Нет данных по зонам</div>';
    const sk = document.getElementById('scheduleSkeleton'); if (sk) sk.style.display = 'none';
  }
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

function renderData(){
  const data = state.data;
  if(!data) return;
  const query = document.getElementById('scheduleSearch').value.trim().toLowerCase();
  const performers = data.performers.filter((person)=>person.fullname.toLowerCase().includes(query));
  document.querySelector('[data-stat="performers"]').textContent = data.stats.performers;
  document.querySelector('[data-stat="slots"]').textContent = data.stats.totalSlots;
  document.querySelector('[data-stat="working"]').textContent = data.stats.workingToday;
  document.querySelector('[data-stat="off"]').textContent = data.stats.withoutSlotToday;
  document.getElementById('scheduleCaption').textContent = `${roleLabel(data.roleType)} · ${formatDay(data.dates[0])} — ${formatDay(data.dates[data.dates.length-1])}`;

  const overlaps = collectOverlapZones(data, performers);
  const head = `<tr><th>ФИО</th>${data.dates.map((date)=>`<th><span class="schedule-day-head"><span class="schedule-day-name">${escapeHtml(dayName(date))}</span><span class="schedule-day-date">${escapeHtml(formatDay(date))}</span></span></th>`).join('')}</tr>`;
  const rows = performers.map((person)=>`<tr>
    <td class="schedule-person"><div class="schedule-person-name">${escapeHtml(person.fullname)}</div><div class="schedule-person-meta">${escapeHtml(person.role || roleLabel(data.roleType))} · ${person.workingDays}/7 дней</div></td>
    ${data.dates.map((date)=>renderDayCell(person, date, overlaps)).join('')}
  </tr>`).join('');
  document.getElementById('scheduleTable').innerHTML = head + (rows || `<tr><td colspan="8" class="schedule-empty">По фильтру никого не найдено</td></tr>`);
  document.querySelectorAll('[data-status-worker]').forEach((btn)=>btn.addEventListener('click',()=>saveDayStatus(btn)));
  renderMobileCards(data, performers);
  renderZones(data);
}


function renderMobileCards(data, performers){
  const list = document.getElementById('scheduleMobileList');
  const summary = document.getElementById('scheduleMobileSummary');
  const skeleton = document.getElementById('scheduleSkeleton');
  if (!list || !summary) return;
  summary.textContent = `${formatDay(data.dates[0])} — ${formatDay(data.dates[data.dates.length-1])} · ${roleLabel(data.roleType)} · ${performers.length} чел.`;
  if (skeleton) skeleton.style.display = 'none';
  list.innerHTML = performers.map((person)=>`<div class="schedule-mobile-card"><div class="schedule-mobile-name">${escapeHtml(person.fullname)}</div>${data.dates.map((date)=>{const slots=person.days[date]||[];const label=slots.length?slots.map((slot)=>`${slot.zone} ${slot.timeRange||''}`.trim()).join(', '):'Выходной';return `<div class="schedule-mobile-day"><span>${escapeHtml(dayName(date))} ${escapeHtml(formatDay(date))}</span><span>${escapeHtml(label)}</span></div>`;}).join('')}</div>`).join('') || '<div class="schedule-empty">По фильтру никого не найдено</div>';
}

function renderDayCell(person, date, overlaps = new Set()){
  const slots = person.days[date] || [];
  if(slots.length) return `<td>${slots.map((slot)=>{ const overlapKey = `${date}::${(slot.zone || '').trim().toLowerCase()}`; const overlapClass = overlaps.has(overlapKey) ? ' slot-overlap' : ''; const visualState = getSlotVisualState(slot.status); return `<div class="slot-card ${visualState.cardClass}${overlapClass}"><div class="slot-top"><span class="slot-status ${visualState.badgeClass}">${escapeHtml(visualState.label)}</span><span class="slot-time">${escapeHtml(slot.timeRange || 'время —')}</span></div><div class="slot-zone">${escapeHtml(slot.zone)}</div><div class="slot-role">${escapeHtml(slot.status || 'Запланирован')}</div>${overlaps.has(overlapKey) ? '<div class="slot-overlap-badge">Совпадение полигона</div>' : ''}</div>`;}).join('')}</td>`;
  const dayStatus = person.dayStatuses?.[date] || { status: 'off', label: 'Выходной', timeRange: '', zoneName: '' };
  const status = dayStatus.status === 'working' ? 'working' : 'off';
  const label = status === 'working' ? 'Рабочий' : 'Выходной';
  const canEdit = Number.isInteger(Number(person.id));
  const details = status === 'working' ? `<span class="manual-details"><span>${escapeHtml(dayStatus.timeRange || 'время не указано')}</span><span>${escapeHtml(dayStatus.zoneName || 'локация не указана')}</span></span>` : '';
  const statusAttrs = `data-status-worker="${person.id}" data-status-name="${escapeHtml(person.fullname)}" data-status-date="${date}" data-status-start="${escapeHtml(dayStatus.startTime || '')}" data-status-end="${escapeHtml(dayStatus.endTime || '')}" data-status-zone-id="${escapeHtml(dayStatus.zoneId || '')}" data-status-zone-name="${escapeHtml(dayStatus.zoneName || '')}"`;
  const actions = canEdit ? (status === 'working'
    ? `<span class="manual-actions"><button class="manual-toggle" type="button" ${statusAttrs} data-status-next="working" data-status-action="edit">Изменить</button><button class="manual-toggle" type="button" ${statusAttrs} data-status-next="off">Сделать выходным</button></span>`
    : `<span class="manual-actions"><button class="manual-toggle" type="button" ${statusAttrs} data-status-next="working">Сделать рабочим</button></span>`) : '';
  return `<td><div class="manual-cell ${status}"><span>${label}</span>${details}${actions}</div></td>`;
}

function renderZones(data){
  document.getElementById('zonesPanel').innerHTML = data.stats.zones.map((day)=>`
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
      alert(error.message || 'Не удалось сохранить статус дня');
      source.disabled = false;
      return;
    }
    throw error;
  }
}

renderShell();
loadSchedule();
