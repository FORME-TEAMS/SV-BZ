const app = document.getElementById('scheduleGeneratorApp');
const state = { workers: [], polygons: [], centralPolygons: [], schedule: null };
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
        <div class="gen-field"><label for="workerPolygon">Приоритетный полигон курьера</label><select id="workerPolygon"><option value="">Без приоритета</option></select></div>
        <div class="gen-field"><label for="scheduleMode">Тип графика</label><select id="scheduleMode"><option value="weekDays">По дням недели</option><option value="cycle">Цикл 2/2 или 3/2</option></select></div>
        <div class="gen-field" id="weekDaysField"><label>Дни работы</label><div class="gen-days" id="workerDays"></div></div>
        <div class="gen-field" id="cycleField"><label>Цикл</label><div class="gen-days"><input id="cycleWorkDays" type="number" min="1" max="31" value="2" aria-label="Рабочих дней"><span class="gen-muted">/</span><input id="cycleOffDays" type="number" min="1" max="31" value="2" aria-label="Выходных дней"><input id="cycleStartDate" type="date" value="${todayIso()}" aria-label="Первый рабочий день цикла"></div></div>
        <button class="gen-btn" id="saveWorker" type="button">Добавить</button>
      </div><div id="workersList"></div></div>
      <div class="gen-card"><h2>Генерация</h2><div class="gen-form" style="grid-template-columns:1fr 1fr auto">
        <div class="gen-field"><label for="genStart">Дата начала</label><input id="genStart" type="date" value="${todayIso()}"></div>
        <div class="gen-field"><label for="genDays">Дней</label><input id="genDays" type="number" min="1" max="31" value="7"></div>
        <button class="gen-btn" id="runGenerator" type="button">Сгенерировать</button>
      </div><div class="gen-muted">Если на день не хватит людей — увидите полигоны без сотрудников и пустые центральные полигоны.</div></div>
    </section>
    <section class="gen-card"><h2>Результат</h2><div class="gen-scroll"><table class="gen-table" id="generationTable"></table></div></section>`;
  document.getElementById('workerDays').innerHTML = dayLabels.map((day)=>`<label><input type="checkbox" value="${day.v}">${day.t}</label>`).join('');
  document.getElementById('saveWorker').addEventListener('click', saveWorker);
  document.getElementById('runGenerator').addEventListener('click', generateSchedule);
  document.getElementById('scheduleMode').addEventListener('change', updateScheduleModeFields);
  updateScheduleModeFields();
}

async function loadConfig(){
  const data = await apiJson('/api/schedule-generator/config?roleType=courier');
  state.workers = data.workers || [];
  state.polygons = data.polygons || [];
  state.centralPolygons = data.centralPolygons || [];
  document.getElementById('centralList').innerHTML = state.centralPolygons.map((item)=>`<span>${escapeHtml(item)}</span>`).join('');
  document.getElementById('workerPolygon').innerHTML = '<option value="">Без приоритета</option>' + state.polygons.map((polygon)=>`<option value="${escapeHtml(polygon.name)}">${escapeHtml(polygon.shortName || polygon.name)}</option>`).join('');
  renderWorkers();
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
  host.innerHTML = state.workers.length ? state.workers.map((worker)=>`<div class="gen-worker"><div><b>${escapeHtml(worker.fio)}</b><div class="gen-muted">${escapeHtml(worker.priorityPolygon || 'без приоритета')} · ${escapeHtml(workerScheduleLabel(worker))}</div></div><button class="gen-btn" data-delete-worker="${escapeHtml(worker.id)}" type="button">Удалить</button></div>`).join('') : '<div class="gen-muted">Пока нет работников. Добавьте ФИО и график вручную.</div>';
  host.querySelectorAll('[data-delete-worker]').forEach((button)=>button.addEventListener('click', () => deleteWorker(button.dataset.deleteWorker)));
}

async function saveWorker(){
  const fio = document.getElementById('workerFio').value.trim();
  const priorityPolygon = document.getElementById('workerPolygon').value;
  const scheduleMode = document.getElementById('scheduleMode').value;
  const weekDays = Array.from(document.querySelectorAll('#workerDays input:checked')).map((item)=>Number(item.value));
  const cycleWorkDays = Number(document.getElementById('cycleWorkDays').value) || 2;
  const cycleOffDays = Number(document.getElementById('cycleOffDays').value) || 2;
  const cycleStartDate = document.getElementById('cycleStartDate').value || todayIso();
  if (!fio) return AppUI.notifyByType('⚠️ Укажите ФИО', 'warning');
  const data = await apiJson('/api/schedule-generator/workers', { method: 'POST', body: { fio, priorityPolygon, scheduleMode, weekDays, cycleWorkDays, cycleOffDays, cycleStartDate } });
  state.workers = data.workers || [];
  document.getElementById('workerFio').value = '';
  document.querySelectorAll('#workerDays input').forEach((item)=>{ item.checked = false; });
  document.getElementById('scheduleMode').value = 'weekDays';
  updateScheduleModeFields();
  renderWorkers();
}

async function deleteWorker(id){
  const data = await apiJson(`/api/schedule-generator/workers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  state.workers = data.workers || [];
  renderWorkers();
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
