(function(global) {
  'use strict';
  const $ = id => document.getElementById(id), ids = ['from','to','dateBasis','city','fio','status','priority'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
  const num = value => Number(value || 0).toLocaleString('ru-RU',{ maximumFractionDigits: 3 });
  const day = value => value.slice(8,10)+'.'+value.slice(5,7)+'.'+value.slice(0,4);
  const date = value => value ? new Date(value).toLocaleString('ru-RU',{ timeZone:'Europe/Moscow', year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit' }) : '—';
  const color = index => `hsl(${(index*137.508+215)%360},65%,43%)`;
  let generation = 0, controller, page = 1, snapshot, optionsReady = false, optionsPending = false;
  const selectedTypes = new Set();
  function typeSummary() { $('taskTypeSummary').textContent=selectedTypes.size ? 'Выбрано типов: '+selectedTypes.size : 'Все типы задач'; }
  function addTaskType(value) {
    if(!value||[...$('taskType').querySelectorAll('input')].some(input=>input.value===value))return;
    const label=document.createElement('label'),input=document.createElement('input'),text=document.createElement('span');
    label.className='op-type-option';input.type='checkbox';input.value=value;input.checked=selectedTypes.has(value);text.textContent=value;
    input.addEventListener('change',()=>{if(input.checked)selectedTypes.add(value);else selectedTypes.delete(value);typeSummary();});
    label.appendChild(input);label.appendChild(text);$('taskType').appendChild(label);
  }
  function clearTypes() { selectedTypes.clear();$('taskType').querySelectorAll('input').forEach(input=>input.checked=false);typeSummary(); }
  function preset() {
    if ($('period').value === 'custom') return;
    const end = new Date(Date.now()+10800000).toISOString().slice(0,10);
    $('to').value = end; $('from').value = new Date(Date.parse(end+'T00:00:00Z')-(Number($('period').value)-1)*86400000).toISOString().slice(0,10);
  }
  function table(id, headers, rows) {
    $(id).innerHTML = '<thead><tr>'+headers.map(text=>`<th scope="col">${esc(text)}</th>`).join('')+'</tr></thead><tbody>'+ (rows.length ? rows.map(row=>'<tr>'+row.map(cell=>`<td>${cell}</td>`).join('')+'</tr>').join('') : `<tr><td colspan="${headers.length}">Нет операций по выбранным фильтрам</td></tr>`)+'</tbody>';
  }
  function chart(data) {
    const total = data.summary.total, types = data.byType, days = data.days;
    if (!total) { $('operationChart').innerHTML = '<p class="rfs-empty">Операций в выбранном периоде нет.</p>'; $('operationLegend').innerHTML = ''; }
    else {
      const width = Math.max(680,days.length*34+80), left = 50, bottom = 240, step = (width-left-20)/days.length;
      const max = Math.max(1,...days.map(row=>row.counts.reduce((a,b)=>a+b,0))), tickStep = Math.max(1,Math.ceil(max/4)), ticks = Math.ceil(max/tickStep), ceiling = ticks*tickStep;
      let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="300" role="img" aria-labelledby="operationChartTitle"><title id="operationChartTitle">Операции по дням и типам. Точные числа в таблице ниже.</title>`;
      for (let tick=0;tick<=ticks;tick++) {
        const y = bottom-tick/ticks*208;
        svg += `<line x1="${left}" x2="${width-20}" y1="${y}" y2="${y}" stroke="#e0e6ed"/><text x="42" y="${y+4}" text-anchor="end" font-size="11" fill="#627087">${tick*tickStep}</text>`;
      }
      days.forEach((row,index)=>{
        let y = bottom;
        row.counts.forEach((count,type)=>{ if (!count) return; const height = count/ceiling*208; y-=height;
          svg += `<rect x="${left+index*step+3}" y="${y}" width="${Math.max(1,step-6)}" height="${height}" fill="${color(type)}"><title>${esc(day(row.date))} · ${esc(types[type].name)}: ${count}</title></rect>`;
        });
        if (days.length<=31 || index%Math.ceil(days.length/30)===0 || index===days.length-1) svg += `<text x="${left+index*step+step/2}" y="254" transform="rotate(-45 ${left+index*step+step/2} 254)" text-anchor="end" font-size="11" fill="#627087">${row.date.slice(8)+'.'+row.date.slice(5,7)}</text>`;
      });
      $('operationChart').innerHTML = svg+'</svg>';
      $('operationLegend').innerHTML = types.map((type,index)=>`<span><i class="rfs-swatch" style="background:${color(index)}"></i>${esc(type.name)}</span>`).join('');
    }
    table('operationDays',['День',...types.map(type=>type.name),'Всего','Выполнены','Прерваны / отменены'],days.map(row=>[
      `<button class="op-link" type="button" data-day="${row.date}">${day(row.date)}</button>`,...row.counts.map(num),`<strong>${num(row.counts.reduce((a,b)=>a+b,0))}</strong>`,num(row.completed),num(row.aborted)]));
    $('operationDays').querySelectorAll('[data-day]').forEach(button=>button.addEventListener('click',()=>{ $('from').value = button.dataset.day; $('to').value = button.dataset.day; $('period').value = 'custom'; page=1; load(); }));
  }
  function render(data) {
    const summary = data.summary;
    const metrics = [['Операций',num(summary.total),'Уникальные task_id'],['Выполнены',num(summary.completed),`Прерваны / отменены: ${num(summary.aborted)}`],['Сотрудников',num(summary.employees),'За выбранный период'],['Обработано (факт)',num(summary.fact),'Сумма processed_fact, не число задач']];
    $('operationSummary').innerHTML = metrics.map(([title,value,note])=>`<div class="rfs-metric">${esc(title)}<strong>${esc(value)}</strong><small>${esc(note)}</small></div>`).join('');
    function ensureOption(id,value,label) {
      if ([...$(id).options].some(option=>option.value===value)) return;
      const option=document.createElement('option');option.value=value;option.textContent=label;$(id).appendChild(option);
    }
    data.byCity.forEach(row=>ensureOption('city',row.value,row.name));data.byType.forEach(row=>addTaskType(row.name));
    chart(data);
    const headers = ['Тип операции','Всего','Выполнены','Прерваны / отменены','Прочие','Факт','План'];
    const counts = row => [num(row.total),num(row.completed),num(row.aborted),num(row.other),num(row.fact),num(row.plan)];
    table('operationTypes',headers,data.byType.map(row=>[esc(row.name),...counts(row)]));
    table('operationCities',['Город',...headers.slice(1)],data.byCity.map(row=>[`<button class="op-link" type="button" data-city="${esc(row.value)}">${esc(row.name)}</button>`,...counts(row)]));
    $('operationCities').querySelectorAll('[data-city]').forEach(button=>button.addEventListener('click',()=>{ $('city').value = button.dataset.city; page=1; load(); }));
    table('operationPeople',['ФИО','contractor_id',...headers.slice(1),'Среднее до выполнения, ч'],data.byEmployee.map(row=>[esc(row.name),esc(row.contractorId||'—'),...counts(row),row.completed?num(row.averageHours):'—']));
    const priorities = { high:'Высокий',medium:'Средний',low:'Низкий',negligible:'Незначительный' };
    const fieldLabels = { region_code:'Код региона', task_id:'ID задачи',contractor_id:'ID сотрудника',location_id:'ID локации',park_id:'ID парка',specialization_id:'ID специализации',specialization_name:'Специализация',vendor_id:'Подрядчик',workshift_id:'ID смены',utc_assigned_dttm:'Назначена',resolution:'Результат',franchisee_id:'ID франшизы' };
    table('operationDetails',['ФИО','Тип операции','Город','Дата создания, МСК','Дата выполнения, МСК','Последний статус, МСК','Статус','Приоритет','Факт / план','Аппарат','Локация','Подробности'],data.items.map(row=>[
      esc(row.full_name),esc(row.task_type),esc(row.region_display_name||row.region_name||row.region_code),esc(date(row.utc_created_dttm)),esc(date(row.completed_at)),esc(date(row.last_status_dttm)),`<span class="op-status op-status-${esc(row.status_kind)}">${esc(row.last_status_name)}</span>`,esc(priorities[row.priority]||row.priority||'—'),`${row.processed_fact===null?'—':num(row.processed_fact)} / ${row.to_process_plan===null?'—':num(row.to_process_plan)}`,esc(row.station_id||'—'),esc(row.location_name||'—'),
      `<details class="op-details"><summary>Данные задачи</summary><dl>${Object.entries(fieldLabels).map(([field,label])=>`<dt>${label}</dt><dd>${esc(field==='utc_assigned_dttm'?date(row[field]):row[field]||'—')}</dd>`).join('')}</dl></details>`
    ]));
    const pages = Math.max(1,Math.ceil(summary.total/data.filters.pageSize));
    $('operationPageInfo').textContent = `Страница ${data.filters.page} из ${pages} · показано ${data.items.length} из ${num(summary.total)}`;
    $('previousOperations').disabled = data.filters.page<=1; $('nextOperations').disabled = data.filters.page>=pages;
    $('operationMessage').className = '';
    $('operationMessage').textContent = `${day(data.filters.from)} — ${day(data.filters.to)} · МСК · Последний импорт: ${date(data.lastImport?.finished_at)}${summary.unmatched?' · Без сопоставленной франшизы: '+num(summary.unmatched):''}`;
  }
  async function load(useSnapshot=false) {
    if (!optionsReady) options();
    const current = ++generation;
    if (controller) controller.abort(); controller = typeof AbortController==='function'?new AbortController():null;
    const params = useSnapshot&&snapshot?new URLSearchParams(snapshot):new URLSearchParams();
    if (!useSnapshot || !snapshot) { ids.forEach(id=>params.set(id,$(id).value)); selectedTypes.forEach(value=>params.append('taskType',value)); }
    params.set('page',String(page)); params.set('pageSize','50');
    $('operationResults').hidden=true; $('operationResults').setAttribute('aria-busy','true'); $('operationMessage').className=''; $('operationMessage').textContent='Считаем статистику из базы…';
    try {
      const result=await global.ReportFormApi.requestJson('/api/operation-statistics/statistics?'+params,{ signal:controller?.signal,timeout:45000 });
      if(current!==generation)return;
      if(!result.ok)throw Error(result.data?.error||`Не удалось загрузить статистику (${result.status}).`);
      if(page>1&&!result.data.items.length){page=Math.max(1,Math.ceil(result.data.summary.total/50));return load(useSnapshot);}
      snapshot=params; render(result.data); $('operationResults').hidden=false;
    }catch(error){if(current!==generation)return; $('operationMessage').className='rfs-error';$('operationMessage').textContent=(error.message||'Ошибка соединения.')+' Нажмите «Показать», чтобы повторить.';}
    finally{if(current===generation)$('operationResults').setAttribute('aria-busy','false');}
  }
  async function options() {
    if (optionsReady || optionsPending) return; optionsPending = true;
    const result=await global.ReportFormApi.requestJson('/api/operation-statistics/options');
    optionsPending = false; if(!result.ok)return; optionsReady = true;
    result.data.types.forEach(row=>addTaskType(row.value));
    for(const [id,list,label]of [['city',result.data.cities,'Все доступные города'],['priority',result.data.priorities,'Все приоритеты']]){
      const selected=$(id).value;const priorities={high:'Высокий',medium:'Средний',low:'Низкий',negligible:'Незначительный'};
      $(id).innerHTML=`<option value="">${label}</option>`+list.filter(row=>row.value).map(row=>`<option value="${esc(row.value)}">${esc(row.name||(id==='priority'?priorities[row.value]:null)||row.value)}</option>`).join('');$(id).value=selected;
    }
  }
  $('clearTaskTypes').addEventListener('click',clearTypes);
  $('selectAllTaskTypes').addEventListener('click',()=>{$('taskType').querySelectorAll('input').forEach(input=>{input.checked=true;selectedTypes.add(input.value);});typeSummary();});
  $('operationFilters').addEventListener('submit',event=>{event.preventDefault();page=1;load();});
  $('period').addEventListener('change',()=>{preset();page=1;load();});
  ['from','to'].forEach(id=>$(id).addEventListener('change',()=>{$('period').value='custom';}));
  $('status').addEventListener('change',()=>{if(['aborted','other'].includes($('status').value)&&$('dateBasis').value==='completed')$('dateBasis').value='status';});
  $('previousOperations').addEventListener('click',()=>{if(page>1){page--;load(true);}});$('nextOperations').addEventListener('click',()=>{page++;load(true);});
  $('resetOperationFilters').addEventListener('click',()=>{ids.forEach(id=>$(id).value='');clearTypes();$('dateBasis').value='status';$('period').value='30';preset();page=1;load();});
  global.apiClient.json('/api/me').then(data=>{if(data.user?.role==='admin')$('importLink').hidden=false;}).catch(()=>{});
  preset();
  const initial=new URLSearchParams(global.location.search);
  initial.getAll('taskType').filter(Boolean).forEach(value=>{selectedTypes.add(value);addTaskType(value);});typeSummary();
  for(const id of ['from','to','dateBasis']) if(initial.has(id)) $(id).value=initial.get(id);
  if(initial.has('from')||initial.has('to'))$('period').value='custom';
  load();
})(window);
