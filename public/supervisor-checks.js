const app = document.getElementById('supervisorChecksApp');
const state = { day: null, cityOptions: ['Москва'] };

function todayIso(){ const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function escapeHtml(value){ return String(value ?? '').replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char])); }
async function apiJson(url, options = {}){ return apiClient.json(url, { method: options.method || 'GET', body: options.body, headers: options.headers || {} }); }

function renderShell(){
  app.innerHTML = `
    <section class="check-hero"><h1>Проверка СВ по слотам</h1><p>Таблица формируется ежедневно в 12:00 из графика: ФИО и время работы подтягиваются автоматически по сегодняшним слотам, остальные поля заполняет СВ.</p></section>
    <section class="check-card check-controls">
      <div class="check-field"><label for="checkDate">Дата</label><input id="checkDate" type="date" value="${todayIso()}"></div>
      <div class="check-field"><label for="checkCity">Город</label><select id="checkCity"><option value="">Все доступные города</option></select></div>
      <div class="check-field"><label for="checkRole">Тип слотов</label><select id="checkRole"><option value="engineer">Муверы/инженеры</option><option value="courier">Курьеры</option></select></div>
      <button class="check-btn" id="refreshChecks" type="button">Сформировать / обновить</button>
    </section>
    <div class="check-error" id="checkError" role="alert"></div>
    <section class="check-card"><div class="check-meta" id="checkMeta">Загрузка...</div><div class="check-table-wrap"><table class="check-table" id="checkTable"></table></div></section>`;
  document.getElementById('refreshChecks').addEventListener('click', () => loadChecks(true));
  document.getElementById('checkDate').addEventListener('change', () => loadChecks(false));
  document.getElementById('checkCity').addEventListener('change', () => loadChecks(false));
  document.getElementById('checkRole').addEventListener('change', () => loadChecks(false));
}

async function loadCities(){
  const select = document.getElementById('checkCity');
  try {
    const me = await apiJson('/api/me');
    const user = me?.user || {};
    state.cityOptions = Array.isArray(user.cityScope) && user.cityScope.length ? user.cityScope : state.cityOptions;
    if (user.role === 'admin' && !(Array.isArray(user.cityScope) && user.cityScope.length)) {
      const data = await apiJson('/api/settings/cities');
      state.cityOptions = (data.cities || []).filter((city)=>city.isActive !== false).map((city)=>city.name);
    }
  } catch (_) {}
  select.innerHTML = '<option value="">Все доступные города</option>' + [...new Set(state.cityOptions)].map((city)=>`<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`).join('');
}

async function loadChecks(force = false){
  const error = document.getElementById('checkError');
  error.classList.remove('show'); error.textContent = '';
  const params = new URLSearchParams({ date: document.getElementById('checkDate').value || todayIso(), roleType: document.getElementById('checkRole').value });
  const city = document.getElementById('checkCity').value;
  if (city) params.set('city', city);
  if (force) params.set('force', '1');
  document.getElementById('checkMeta').textContent = 'Формируем таблицу проверки...';
  try {
    const data = await apiJson(`/api/supervisor-checks/day?${params.toString()}`);
    state.day = data.day;
    renderTable();
  } catch (err) {
    error.textContent = err.message || 'Не удалось загрузить проверку СВ';
    error.classList.add('show');
    document.getElementById('checkMeta').textContent = 'Ошибка загрузки';
  }
}

function rowInput(row, field, type = 'text'){
  const value = row[field] || '';
  const tag = type === 'textarea' ? 'textarea' : 'input';
  const attrs = `data-row-id="${escapeHtml(row.id)}" data-field="${field}"`;
  return tag === 'textarea' ? `<textarea ${attrs}>${escapeHtml(value)}</textarea>` : `<input ${attrs} value="${escapeHtml(value)}">`;
}

function renderTable(){
  const day = state.day;
  document.getElementById('checkMeta').textContent = `${day.date} · ${day.city} · строк: ${day.rows.length} · сформировано: ${day.generatedAt ? new Date(day.generatedAt).toLocaleString('ru-RU') : '—'}`;
  const table = document.getElementById('checkTable');
  if (!day.rows.length) { table.innerHTML = '<tr><td class="check-empty">На выбранную дату в графике нет слотов</td></tr>'; return; }
  table.innerHTML = `<tr><th>ФИО</th><th>Время работы</th><th>Начал слот</th><th>Первая точка</th><th>Бездействие на слоту</th><th>Комментарий СВ</th><th>Принятые меры</th></tr>` + day.rows.map((row)=>`<tr><td>${escapeHtml(row.fio)}<div class="check-meta">${escapeHtml(row.polygon || '')}</div></td><td>${escapeHtml(row.workTime)}</td><td>${rowInput(row,'slotStartedAt')}</td><td>${rowInput(row,'firstPointAt')}</td><td>${rowInput(row,'idleOnSlot','textarea')}</td><td>${rowInput(row,'supervisorComment','textarea')}</td><td>${rowInput(row,'actionsTaken','textarea')}</td></tr>`).join('');
  table.querySelectorAll('input,textarea').forEach((input)=>input.addEventListener('change', () => saveCell(input)));
}

async function saveCell(input){
  const payload = { [input.dataset.field]: input.value, city: state.day.city };
  try {
    await apiJson(`/api/supervisor-checks/day/${state.day.date}/rows/${encodeURIComponent(input.dataset.rowId)}`, { method: 'PATCH', body: payload, headers: { 'Content-Type': 'application/json' } });
    window.AppUI?.notifyByType?.('✅ Проверка сохранена', 'success');
  } catch (err) {
    window.AppUI?.notifyByType?.(`❌ ${err.message || 'Не удалось сохранить'}`, 'error');
  }
}

renderShell();
loadCities().finally(() => loadChecks(false));
