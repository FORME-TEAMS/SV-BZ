const app = document.getElementById('scheduleGeneratorApp');
const state = { workers: [], polygons: [], centralPolygons: [], schedule: null, editingWorkerId: '', editingPolygonId: '' };
const dayLabels = [{ v: 1, t: 'Пн' }, { v: 2, t: 'Вт' }, { v: 3, t: 'Ср' }, { v: 4, t: 'Чт' }, { v: 5, t: 'Пт' }, { v: 6, t: 'Сб' }, { v: 0, t: 'Вс' }];

function todayIso(){ const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function escapeHtml(value){ return String(value ?? '').replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char])); }
async function apiJson(url, options = {}){ return apiClient.json(url, { method: options.method || 'GET', body: options.body, headers: options.headers || {} }); }

function renderShell(){
  app.innerHTML = `
    <section class="gen-hero"><h1>Генератор расписания</h1><p>Внесите ФИО, рабочие дни или цикл 2/2, 3/2 и приоритетный полигон. Полигоны подтягиваются из списка полигонов сайта. Если приоритет не указан — сотрудник ставится на свободный полигон; если свободных нет, день подсвечивается. Центральные полигоны не должны быть пустыми.</p></section>
    <section class="gen-card"><div class="gen-muted">Центральные полигоны</div><div class="gen-central" id="centralList"></div></section>
    <section class="gen-grid">
      <div class="gen-card"><h2>Работники и графики</h2><div class="gen-form">
        <div class="gen-field"><label for="workerFio">ФИО</label><input id="workerFio" placeholder="Владимир Прозоровский"></div>
        <div class="gen-field"><label for="contractorId">ID исполнителя</label><input id="contractorId" placeholder="contractor_id"></div>
        <div class="gen-field"><label for="workerStartTime">Начало</label><input id="workerStartTime" type="time" value="10:00"></div>
        <div class="gen-field"><label for="workerDuration">Часов</label><input id="workerDuration" type="number" min="1" max="24" value="12"></div>
        <div class="gen-field"><label for="workerPolygon">Приоритетный полигон курьера</label><select id="workerPolygon"><option value="">Без приоритета</option></select></div>
        <div class="gen-field"><label for="scheduleMode">Тип графика</label><select id="scheduleMode"><option value="weekDays">По дням недели</option><option value="cycle">Цикл 2/2 или 3/2</option></select></div>
        <div class="gen-field" id="weekDaysField"><label>Дни работы</label><div class="gen-days" id="workerDays"></div></div>
        <div class="gen-field" id="cycleField"><label>Цикл</label><div class="gen-days"><input id="cycleWorkDays" type="number" min="1" max="31" value="2" aria-label="Рабочих дней"><span class="gen-muted">/</span><input id="cycleOffDays" type="number" min="1" max="31" value="2" aria-label="Выходных дней"><input id="cycleStartDate" type="date" value="${todayIso()}" aria-label="Первый рабочий день цикла"></div></div>
        <div class="gen-field"><label for="vehicleType">Тип средства</label><select id="vehicleType"><option value=""></option><option value="car">car</option><option value="scooter">scooter</option></select></div>
        <div class="gen-field"><label for="specializationName">Специализация</label><input id="specializationName" value="Инженер-курьер_МСК"></div>
        <div class="gen-field"><label for="vendorId">Вендор</label><input id="vendorId" placeholder="vendor_id"></div>
        <button class="gen-btn" id="saveWorker" type="button">Добавить</button>
      </div><div id="workersList"></div></div>
      <div class="gen-card"><h2>Полигоны</h2><div class="gen-form">
        <div class="gen-field"><label for="polygonId">ID полигона</label><input id="polygonId" placeholder="polygon-293330"></div>
        <div class="gen-field"><label for="polygonName">Название</label><input id="polygonName" placeholder="Пушкинская"></div>
        <div class="gen-field"><label for="locationName">Адрес</label><input id="locationName" placeholder="не обязательно"></div>
        <button class="gen-btn" id="savePolygon" type="button">Добавить полигон</button>
        <button class="gen-btn" id="copyCourierPolygons" type="button">Скопировать курьерские</button>
      </div><div id="polygonsList"></div></div>
      <div class="gen-card"><h2>Генерация</h2><div class="gen-form" style="grid-template-columns:1fr 1fr auto">
        <div class="gen-field"><label for="genStart">Дата начала</label><input id="genStart" type="date" value="${todayIso()}"></div>
        <div class="gen-field"><label for="genDays">Дней</label><input id="genDays" type="number" min="1" max="31" value="7"></div>
        <button class="gen-btn" id="runGenerator" type="button">Сгенерировать</button><button class="gen-btn" id="downloadXlsx" type="button">Скачать XLSX</button>
      </div><div class="gen-muted">Если на день не хватит людей — увидите полигоны без сотрудников и пустые центральные полигоны.</div></div>
    </section>
    <section class="gen-card"><h2>Результат</h2><div class="gen-scroll"><table class="gen-table" id="generationTable"></table></div></section>`;
  document.getElementById('workerDays').innerHTML = dayLabels.map((day)=>`<label><input type="checkbox" value="${day.v}">${day.t}</label>`).join('');
  document.getElementById('saveWorker').addEventListener('click', saveWorker);
  document.getElementById('runGenerator').addEventListener('click', generateSchedule);
  document.getElementById('downloadXlsx').addEventListener('click', downloadXlsx);
  document.getElementById('savePolygon').addEventListener('click', savePolygon);
  document.getElementById('copyCourierPolygons').addEventListener('click', copyCourierPolygons);
  document.getElementById('scheduleMode').addEventListener('change', updateScheduleModeFields);
  updateScheduleModeFields();
}

async function loadConfig(){
  const data = await apiJson('/api/schedule-generator/config?roleType=courier');
  state.workers = data.workers || [];
  state.polygons = data.polygons || [];
  state.centralPolygons = data.centralPolygons || [];
  document.getElementById('centralList').innerHTML = state.centralPolygons.map((item)=>`<span>${escapeHtml(item)}</span>`).join('');
  renderPolygonSelect();
  renderWorkers();
  renderPolygons();
}



function renderPolygonSelect(){
  const select = document.getElementById('workerPolygon');
  if (!select) return;
  select.innerHTML = '<option value="">Без приоритета</option>' + state.polygons.map((polygon)=>`<option value="${escapeHtml(polygon.name)}">${escapeHtml(polygon.shortName || polygon.name)}</option>`).join('');
}

function renderPolygons(){
  const host = document.getElementById('polygonsList');
  if (!host) return;
  host.innerHTML = state.polygons.length ? state.polygons.map((polygon)=>`<div class="gen-worker"><div><b>${escapeHtml(polygon.name)}</b><div class="gen-muted">${escapeHtml(polygon.polygonId || polygon.id || 'без ID')} · ${escapeHtml(polygon.locationName || 'адрес не указан')}</div></div><button class="gen-btn" data-edit-polygon="${escapeHtml(polygon.id || polygon.polygonId)}" type="button">Редактировать</button><button class="gen-btn" data-delete-polygon="${escapeHtml(polygon.id || polygon.polygonId)}" type="button">Удалить</button></div>`).join('') : '<div class="gen-muted">Полигоны еще не сохранены. Можно скопировать курьерские и добавить ID.</div>';
  host.querySelectorAll('[data-edit-polygon]').forEach((button)=>button.addEventListener('click', () => editPolygon(button.dataset.editPolygon)));
  host.querySelectorAll('[data-delete-polygon]').forEach((button)=>button.addEventListener('click', () => deletePolygon(button.dataset.deletePolygon)));
}

async function savePolygon(){
  const payload = { id: state.editingPolygonId, polygonId: document.getElementById('polygonId').value.trim(), name: document.getElementById('polygonName').value.trim(), locationName: document.getElementById('locationName').value.trim() };
  if (!payload.name) return AppUI.notifyByType('⚠️ Укажите название полигона', 'warning');
  const data = await apiJson('/api/schedule-generator/polygons', { method: 'POST', body: payload });
  state.polygons = data.polygons || [];
  document.getElementById('polygonId').value = '';
  document.getElementById('polygonName').value = '';
  document.getElementById('locationName').value = '';
  state.editingPolygonId = '';
  document.getElementById('savePolygon').textContent = 'Добавить полигон';
  renderPolygons();
  renderPolygonSelect();
}

async function copyCourierPolygons(){
  const data = await apiJson('/api/schedule-generator/polygons/copy-courier', { method: 'POST', body: {} });
  state.polygons = data.polygons || [];
  renderPolygons();
  renderPolygonSelect();
}

async function deletePolygon(id){
  const data = await apiJson(`/api/schedule-generator/polygons/${encodeURIComponent(id)}`, { method: 'DELETE' });
  state.polygons = data.polygons || [];
  renderPolygons();
  renderPolygonSelect();
}

function editPolygon(id){
  const polygon = state.polygons.find((item)=>(item.id || item.polygonId) === id);
  if (!polygon) return;
  state.editingPolygonId = polygon.id || polygon.polygonId || '';
  document.getElementById('polygonId').value = polygon.polygonId || polygon.id || '';
  document.getElementById('polygonName').value = polygon.name || polygon.shortName || '';
  document.getElementById('locationName').value = polygon.locationName || '';
  document.getElementById('savePolygon').textContent = 'Сохранить полигон';
}

function updateScheduleModeFields(){
  const isCycle = document.getElementById('scheduleMode')?.value === 'cycle';
  const weekDaysField = document.getElementById('weekDaysField');
  const cycleField = document.getElementById('cycleField');
  if (weekDaysField) weekDaysField.hidden = isCycle;
  if (cycleField) cycleField.hidden = !isCycle;
}

function workerScheduleLabel(worker){
  if (worker.scheduleMode === 'cycle') return `${worker.cycleWorkDays || 2}/${worker.cycleOffDays || 2} с ${worker.cycleStartDate || 'сегодня'}`;
  return dayLabels.filter((day)=>(worker.weekDays || []).includes(day.v)).map((day)=>day.t).join(', ') || 'дни не выбраны';
}

function renderWorkers(){
  const host = document.getElementById('workersList');
  host.innerHTML = state.workers.length ? state.workers.map((worker)=>`<div class="gen-worker"><div><b>${escapeHtml(worker.fio)}</b><div class="gen-muted">ID: ${escapeHtml(worker.contractorId || 'не указан')} · ${escapeHtml(worker.startTime || '10:00:00')} · ${escapeHtml(worker.durationHours || 12)} ч · ${escapeHtml(worker.priorityPolygon || 'без приоритета')} · ${escapeHtml(workerScheduleLabel(worker))}</div></div><button class="gen-btn" data-edit-worker="${escapeHtml(worker.id)}" type="button">Редактировать</button><button class="gen-btn" data-delete-worker="${escapeHtml(worker.id)}" type="button">Удалить</button></div>`).join('') : '<div class="gen-muted">Пока нет работников. Добавьте ФИО и график вручную.</div>';
  host.querySelectorAll('[data-edit-worker]').forEach((button)=>button.addEventListener('click', () => editWorker(button.dataset.editWorker)));
  host.querySelectorAll('[data-delete-worker]').forEach((button)=>button.addEventListener('click', () => deleteWorker(button.dataset.deleteWorker)));
}

async function saveWorker(){
  const fio = document.getElementById('workerFio').value.trim();
  const priorityPolygon = document.getElementById('workerPolygon').value;
  const contractorId = document.getElementById('contractorId').value.trim();
  const startTime = `${document.getElementById('workerStartTime').value || '10:00'}:00`;
  const durationHours = Number(document.getElementById('workerDuration').value) || 12;
  const vehicleType = document.getElementById('vehicleType').value;
  const specializationName = document.getElementById('specializationName').value.trim();
  const vendorId = document.getElementById('vendorId').value.trim();
  const scheduleMode = document.getElementById('scheduleMode').value;
  const weekDays = Array.from(document.querySelectorAll('#workerDays input:checked')).map((item)=>Number(item.value));
  const cycleWorkDays = Number(document.getElementById('cycleWorkDays').value) || 2;
  const cycleOffDays = Number(document.getElementById('cycleOffDays').value) || 2;
  const cycleStartDate = document.getElementById('cycleStartDate').value || todayIso();
  if (!fio) return AppUI.notifyByType('⚠️ Укажите ФИО', 'warning');
  const data = await apiJson('/api/schedule-generator/workers', { method: 'POST', body: { id: state.editingWorkerId, fio, contractorId, startTime, durationHours, vehicleType, specializationName, vendorId, priorityPolygon, scheduleMode, weekDays, cycleWorkDays, cycleOffDays, cycleStartDate } });
  state.workers = data.workers || [];
  document.getElementById('workerFio').value = '';
  document.getElementById('contractorId').value = '';
  state.editingWorkerId = '';
  document.getElementById('saveWorker').textContent = 'Добавить';
  document.querySelectorAll('#workerDays input').forEach((item)=>{ item.checked = false; });
  document.getElementById('scheduleMode').value = 'weekDays';
  updateScheduleModeFields();
  renderWorkers();
}

function editWorker(id){
  const worker = state.workers.find((item)=>item.id === id);
  if (!worker) return;
  state.editingWorkerId = worker.id;
  document.getElementById('workerFio').value = worker.fio || '';
  document.getElementById('contractorId').value = worker.contractorId || '';
  document.getElementById('workerStartTime').value = String(worker.startTime || '10:00:00').slice(0,5);
  document.getElementById('workerDuration').value = worker.durationHours || 12;
  document.getElementById('workerPolygon').value = worker.priorityPolygon || '';
  document.getElementById('scheduleMode').value = worker.scheduleMode || 'weekDays';
  document.getElementById('vehicleType').value = worker.vehicleType || '';
  document.getElementById('specializationName').value = worker.specializationName || 'Инженер-курьер_МСК';
  document.getElementById('vendorId').value = worker.vendorId || '';
  document.getElementById('cycleWorkDays').value = worker.cycleWorkDays || 2;
  document.getElementById('cycleOffDays').value = worker.cycleOffDays || 2;
  document.getElementById('cycleStartDate').value = worker.cycleStartDate || todayIso();
  document.querySelectorAll('#workerDays input').forEach((item)=>{ item.checked = (worker.weekDays || []).includes(Number(item.value)); });
  document.getElementById('saveWorker').textContent = 'Сохранить';
  updateScheduleModeFields();
}

async function deleteWorker(id){
  const data = await apiJson(`/api/schedule-generator/workers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  state.workers = data.workers || [];
  renderWorkers();
}

async function downloadXlsx(){
  const body = { start: document.getElementById('genStart').value, days: Number(document.getElementById('genDays').value) || 7, roleType: 'courier' };
  const response = await fetch('/api/schedule-generator/export.xlsx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) return AppUI.notifyByType('❌ Не удалось скачать XLSX', 'error');
  const blob = await response.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `schedule-generator-${Date.now()}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
}

async function generateSchedule(){
  const data = await apiJson('/api/schedule-generator/generate', { method: 'POST', body: { start: document.getElementById('genStart').value, days: Number(document.getElementById('genDays').value) || 7, roleType: 'courier' } });
  state.schedule = data.schedule;
  renderGeneration();
}

function renderGeneration(){
  const table = document.getElementById('generationTable');
  const rows = state.schedule?.rows || [];
  if (!rows.length) { table.innerHTML = '<tr><td class="gen-muted">Нет результата генерации</td></tr>'; return; }
  table.innerHTML = '<tr><th>Дата</th><th>Назначения</th><th>Что проверить вручную</th></tr>' + rows.map((row)=>`<tr><td><b>${escapeHtml(row.date)}</b></td><td>${row.assignments.map((item)=>`<div class="gen-assignment"><b>${escapeHtml(item.polygon)}</b> — ${escapeHtml(item.fio)} <span class="gen-muted">${escapeHtml(item.source)}</span></div>`).join('') || '<span class="gen-muted">Нет назначений</span>'}</td><td>${row.warnings.map((warning)=>`<div class="gen-warn">${escapeHtml(warning.message)}</div>`).join('') || '<span class="gen-muted">Ок</span>'}</td></tr>`).join('');
}

renderShell();
loadConfig().catch((error)=>AppUI.notifyByType(`❌ ${error.message}`, 'error'));
