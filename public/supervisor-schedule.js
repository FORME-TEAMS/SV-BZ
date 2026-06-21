(function(){
  const STORAGE_KEY = 'supervisorScheduleModule.v1';
  const dayNames = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
  const statusLabels = { work: 'Рабочий день', support: 'Дежурство', off: 'Выходной' };
  const MAX_SUPPORT_PER_DAY = 2;
  const MIN_SUPPORT_PER_DAY = 2;
  const MIN_SUPPORT_PER_SUPERVISOR = 2;
  let editingSupervisorId = null;
  const state = normalizeState(loadState());

  function todayIso(){ return new Date().toISOString().slice(0,10); }
  function mondayOf(iso){ const d=new Date(`${iso}T00:00:00Z`); const day=d.getUTCDay()||7; d.setUTCDate(d.getUTCDate()-day+1); return d.toISOString().slice(0,10); }
  function addDays(iso,n){ const d=new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
  function defaultState(){ return {start:mondayOf(todayIso()),supervisors:[],schedule:{},generationCounter:0}; }
  function loadState(){ try{return JSON.parse(localStorage.getItem(STORAGE_KEY))||defaultState();}catch(_){return defaultState();} }
  function normalizeState(raw){
    const next = { ...defaultState(), ...(raw || {}) };
    next.supervisors = Array.isArray(next.supervisors) ? next.supervisors.map((sv)=>({ ...sv, offDays: normalizeOffDays(sv.offDays) })) : [];
    next.schedule = next.schedule && typeof next.schedule === 'object' ? next.schedule : {};
    const counter = Number(next.generationCounter);
    next.generationCounter = Number.isFinite(counter) ? Math.max(0, Math.floor(counter)) : 0;
    return next;
  }
  function normalizeOffDays(days){
    return [...new Set((Array.isArray(days) ? days : []).map(Number).filter((day)=>Number.isInteger(day) && day >= 0 && day <= 6))].sort((a,b)=>a-b);
  }
  function saveState(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  function escapeHtml(v){ return String(v||'').replace(/[&<>'"]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }
  function dates(){ return Array.from({length:7},(_,i)=>addDays(state.start,i)); }
  function setMessage(text){ document.getElementById('svMessage').textContent = text || ''; }
  function supervisorById(id){ return state.supervisors.find((sv)=>sv.id === id); }
  function offDayLabels(days){ const labels = normalizeOffDays(days).map((day)=>dayNames[day]); return labels.length ? labels.join(', ') : 'без регулярных выходных'; }
  function selectedOffDays(){
    return Array.from(document.querySelectorAll('[data-sv-off-day]:checked')).map((input)=>Number(input.value));
  }
  function setOffDayCheckboxes(days = []){
    const selected = new Set(normalizeOffDays(days));
    document.querySelectorAll('[data-sv-off-day]').forEach((input)=>{ input.checked = selected.has(Number(input.value)); });
  }
  function resetSupervisorForm(){
    editingSupervisorId = null;
    const input = document.getElementById('svName');
    if (input) input.value = '';
    setOffDayCheckboxes([]);
    const addBtn = document.getElementById('svAdd');
    const cancelBtn = document.getElementById('svCancelEdit');
    if (addBtn) addBtn.textContent = 'Добавить';
    if (cancelBtn) cancelBtn.hidden = true;
  }
  function isWeeklyOff(sv, dayIndex){ return normalizeOffDays(sv.offDays).includes(dayIndex); }
  function applyWeeklyOffDaysToSchedule(sv){
    const ds = dates();
    state.schedule[sv.id] = state.schedule[sv.id] || {};
    ds.forEach((date, dayIndex)=>{
      if (isWeeklyOff(sv, dayIndex)) state.schedule[sv.id][date] = 'off';
    });
  }
  function addOrSaveSupervisor(){
    const input=document.getElementById('svName');
    const name=input.value.trim();
    if(!name) return setMessage('Введите ФИО супервайзера');
    const offDays = normalizeOffDays(selectedOffDays());
    if (editingSupervisorId) {
      const sv = supervisorById(editingSupervisorId);
      if (!sv) return resetSupervisorForm();
      sv.name = name;
      sv.offDays = offDays;
      applyWeeklyOffDaysToSchedule(sv);
      setMessage('СВ обновлен: выходные учтены в графике');
    } else {
      const sv = { id: Date.now(), name, offDays };
      state.supervisors.push(sv);
      applyWeeklyOffDaysToSchedule(sv);
      setMessage('СВ добавлен: регулярные выходные будут сохраняться при генерации');
    }
    saveState();
    resetSupervisorForm();
    render();
  }
  function editSupervisor(id){
    const sv = supervisorById(id);
    if (!sv) return;
    editingSupervisorId = id;
    document.getElementById('svName').value = sv.name || '';
    setOffDayCheckboxes(sv.offDays);
    document.getElementById('svAdd').textContent = 'Сохранить';
    document.getElementById('svCancelEdit').hidden = false;
    setMessage('Редактируете СВ: измените ФИО или регулярные выходные');
  }
  function removeSupervisor(id){
    state.supervisors = state.supervisors.filter((s)=>s.id!==id);
    delete state.schedule[id];
    if (editingSupervisorId === id) resetSupervisorForm();
    saveState();
    render();
  }
  function lockedOffDays(sv, ds){
    return new Set(ds.filter((date, dayIndex)=>isWeeklyOff(sv, dayIndex) || state.schedule[sv.id]?.[date] === 'off'));
  }
  function previousSundaySupportIds(){
    const previousSunday = addDays(state.start, -1);
    return new Set(state.supervisors.filter((sv)=>state.schedule[sv.id]?.[previousSunday] === 'support').map((sv)=>sv.id));
  }
  function supportDatesForSupervisor(id){
    return dates().filter((date)=>state.schedule[id]?.[date] === 'support');
  }
  function supervisorsBelowMinimumSupport(){
    return state.supervisors.filter((sv)=>supportDatesForSupervisor(sv.id).length < MIN_SUPPORT_PER_SUPERVISOR);
  }
  function supportCountForDate(date){
    return state.supervisors.filter((sv)=>state.schedule[sv.id]?.[date] === 'support').length;
  }
  function datesWithInvalidSupportCount(){
    return dates().filter((date)=>{
      const count = supportCountForDate(date);
      return count < MIN_SUPPORT_PER_DAY || count > MAX_SUPPORT_PER_DAY;
    });
  }
  function nextGenerationSeed(){
    return (Number(state.generationCounter || 0) + 1) % 1000000;
  }
  function supportCountNote(sv){
    const count = supportDatesForSupervisor(sv.id).length;
    if(count < MIN_SUPPORT_PER_SUPERVISOR) return `⚠️ меньше ${MIN_SUPPORT_PER_SUPERVISOR} дежурств — добавьте дежурства`;
    return `Дежурств: ${count}`;
  }
  function assignSupportDays(sv, available, target, daySupportCounts, previousSundaySupport, rotationIndex){
    const selected = new Set();
    for(let slot = 0; slot < target; slot += 1){
      const strictCandidates = available.filter((item)=>!selected.has(item.date) && (daySupportCounts.get(item.date) || 0) < MAX_SUPPORT_PER_DAY && !(item.dayIndex === 0 && previousSundaySupport.has(sv.id)));
      const fallbackCandidates = available.filter((item)=>!selected.has(item.date) && (daySupportCounts.get(item.date) || 0) < MAX_SUPPORT_PER_DAY);
      const candidates = strictCandidates.length ? strictCandidates : fallbackCandidates;
      if(!candidates.length) break;
      candidates.sort((a,b)=>{
        const countDelta = (daySupportCounts.get(a.date) || 0) - (daySupportCounts.get(b.date) || 0);
        if(countDelta) return countDelta;
        const aRotation = (a.dayIndex - rotationIndex + 7) % 7;
        const bRotation = (b.dayIndex - rotationIndex + 7) % 7;
        return aRotation - bRotation;
      });
      const chosen = candidates[0];
      selected.add(chosen.date);
      daySupportCounts.set(chosen.date, (daySupportCounts.get(chosen.date) || 0) + 1);
    }
    return selected;
  }
  function fillDailyMinimumSupport(ds, supportBySupervisor, lockedOffBySupervisor, daySupportCounts, maxSupportTarget, previousSundaySupport, generationSeed = 0){
    ds.forEach((date, dayIndex)=>{
      while ((daySupportCounts.get(date) || 0) < MIN_SUPPORT_PER_DAY) {
        const strictCandidates = state.supervisors.filter((sv)=>!lockedOffBySupervisor.get(sv.id)?.has(date)
          && !supportBySupervisor.get(sv.id)?.has(date)
          && supportBySupervisor.get(sv.id)?.size < maxSupportTarget
          && !(dayIndex === 0 && previousSundaySupport.has(sv.id)));
        const relaxedCandidates = state.supervisors.filter((sv)=>!lockedOffBySupervisor.get(sv.id)?.has(date)
          && !supportBySupervisor.get(sv.id)?.has(date)
          && supportBySupervisor.get(sv.id)?.size < maxSupportTarget);
        const overflowCandidates = state.supervisors.filter((sv)=>!lockedOffBySupervisor.get(sv.id)?.has(date)
          && !supportBySupervisor.get(sv.id)?.has(date));
        const candidates = strictCandidates.length ? strictCandidates : relaxedCandidates.length ? relaxedCandidates : overflowCandidates;
        if(!candidates.length) break;
        candidates.sort((a,b)=>{
          const countDelta = (supportBySupervisor.get(a.id)?.size || 0) - (supportBySupervisor.get(b.id)?.size || 0);
          if(countDelta) return countDelta;
          const total = state.supervisors.length || 1;
          const aIndex = state.supervisors.findIndex((item)=>item.id === a.id);
          const bIndex = state.supervisors.findIndex((item)=>item.id === b.id);
          const aRotation = (((aIndex < 0 ? 0 : aIndex) - generationSeed - dayIndex) + total * 2) % total;
          const bRotation = (((bIndex < 0 ? 0 : bIndex) - generationSeed - dayIndex) + total * 2) % total;
          if(aRotation !== bRotation) return aRotation - bRotation;
          return String(a.name || '').localeCompare(String(b.name || ''));
        });
        const chosen = candidates[0];
        supportBySupervisor.get(chosen.id).add(date);
        daySupportCounts.set(date, (daySupportCounts.get(date) || 0) + 1);
      }
    });
  }
  function generate(){
    const min=Math.max(MIN_SUPPORT_PER_SUPERVISOR,Math.min(7,Number(document.getElementById('svMinSupport').value)||MIN_SUPPORT_PER_SUPERVISOR));
    const max=Math.max(min,Math.min(7,Number(document.getElementById('svMaxSupport').value)||min));
    if(!state.supervisors.length) return setMessage('Добавьте хотя бы одного СВ');
    const ds=dates();
    const previousSundaySupport = previousSundaySupportIds();
    const generationSeed = nextGenerationSeed();
    const daySupportCounts = new Map(ds.map((date)=>[date, 0]));
    const supportBySupervisor = new Map();
    const lockedOffBySupervisor = new Map();
    const generatedSchedule = {};
    const belowMinimum = [];
    const invalidDays = [];
    let cappedByDailyLimit = false;
    let mondayWasAvoided = false;
    state.supervisors.forEach((sv,index)=>{
      const lockedOff=lockedOffDays(sv, ds);
      lockedOffBySupervisor.set(sv.id, lockedOff);
      const available=ds.map((date,dayIndex)=>({date,dayIndex})).filter((item)=>!lockedOff.has(item.date));
      const target=Math.min(available.length, min);
      const support = assignSupportDays(sv, available, target, daySupportCounts, previousSundaySupport, index + generationSeed);
      if (support.size < target) cappedByDailyLimit = true;
      supportBySupervisor.set(sv.id, support);
      if (previousSundaySupport.has(sv.id) && !support.has(ds[0]) && available.some((item)=>item.dayIndex === 0)) mondayWasAvoided = true;
    });
    fillDailyMinimumSupport(ds, supportBySupervisor, lockedOffBySupervisor, daySupportCounts, max, previousSundaySupport, generationSeed);
    state.supervisors.forEach((sv)=>{
      const lockedOff = lockedOffBySupervisor.get(sv.id) || new Set();
      const support = supportBySupervisor.get(sv.id) || new Set();
      if (support.size < MIN_SUPPORT_PER_SUPERVISOR) belowMinimum.push(sv.name);
      generatedSchedule[sv.id] = Object.fromEntries(ds.map((date)=>[date, lockedOff.has(date) ? 'off' : support.has(date) ? 'support' : 'work']));
    });
    ds.forEach((date, dayIndex)=>{
      const count = daySupportCounts.get(date) || 0;
      if (count < MIN_SUPPORT_PER_DAY || count > MAX_SUPPORT_PER_DAY) invalidDays.push(`${dayNames[dayIndex]} ${date}: ${count}`);
    });
    if (belowMinimum.length) {
      setMessage(`График не сформирован: минимум ${MIN_SUPPORT_PER_SUPERVISOR} дежурства на СВ, не хватает слотов для ${belowMinimum.join(', ')}`);
      render();
      return;
    }
    if (invalidDays.length) {
      setMessage(`График не сформирован: в каждый день должно быть ровно ${MIN_SUPPORT_PER_DAY} дежурных СВ; проверьте ${invalidDays.join(', ')}`);
      render();
      return;
    }
    state.schedule = { ...state.schedule, ...generatedSchedule };
    state.generationCounter = generationSeed;
    saveState();
    const notes = [`вариант #${generationSeed}`, `сначала ставим обязательный минимум ${MIN_SUPPORT_PER_SUPERVISOR} дежурства каждому СВ`, `ровно ${MIN_SUPPORT_PER_DAY} дежурных СВ в день`, `минимум ${MIN_SUPPORT_PER_SUPERVISOR} дежурства на каждого СВ`, 'после воскресного дежурства прошлой недели ПН по возможности не назначается'];
    if (cappedByDailyLimit) notes.push('часть желаемых дежурств не поставлена из-за дневного лимита');
    if (mondayWasAvoided) notes.push('ПН перераспределён после прошлого ВС');
    setMessage(`График сформирован: регулярные и ручные выходные СВ не тронуты; ${notes.join('; ')}`);
    render();
  }
  function changeStatus(id,date,status){
    state.schedule[id] = state.schedule[id] || {};
    state.schedule[id][date] = status;
    saveState();
    const belowMinimum = supervisorsBelowMinimumSupport();
    if(belowMinimum.length) setMessage(`Проверьте график: у ${belowMinimum.map((sv)=>sv.name).join(', ')} меньше ${MIN_SUPPORT_PER_SUPERVISOR} дежурств`);
    const invalidDays = datesWithInvalidSupportCount();
    if(invalidDays.length) setMessage(`Проверьте график: в день должно быть ровно ${MIN_SUPPORT_PER_DAY} дежурных СВ`);
    render();
  }
  function exportCsv(){
    const belowMinimum = supervisorsBelowMinimumSupport();
    if(belowMinimum.length) {
      setMessage(`Экспорт заблокирован: у ${belowMinimum.map((sv)=>sv.name).join(', ')} меньше ${MIN_SUPPORT_PER_SUPERVISOR} дежурств`);
      render();
      return;
    }
    const invalidDays = datesWithInvalidSupportCount();
    if(invalidDays.length) {
      setMessage(`Экспорт заблокирован: в каждый день должно быть ровно ${MIN_SUPPORT_PER_DAY} дежурных СВ`);
      render();
      return;
    }
    const ds=dates();
    const rows=[['Супервайзер','Регулярные выходные',...ds.map((d,i)=>`${dayNames[i]} ${d}`)]];
    state.supervisors.forEach((sv)=>rows.push([sv.name, offDayLabels(sv.offDays), ...ds.map((d)=>statusLabels[state.schedule[sv.id]?.[d] || 'off'])]));
    const csv='\ufeff'+rows.map((r)=>r.map((v)=>`"${String(v).replace(/"/g,'""')}"`).join(';')).join('\n');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.download=`supervisors-${state.start}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function render(){
    document.getElementById('svStart').value = state.start;
    const list=document.getElementById('svList');
    list.innerHTML = state.supervisors.length ? state.supervisors.map((sv)=>`<div class="sv-person"><div><span>${escapeHtml(sv.name)}</span><small>Выходные: ${escapeHtml(offDayLabels(sv.offDays))}</small></div><div class="sv-person-actions"><button class="sv-btn secondary" data-edit="${sv.id}" type="button">Редактировать</button><button class="sv-btn secondary sv-danger" data-remove="${sv.id}" type="button">Удалить</button></div></div>`).join('') : '<div class="sv-empty">Добавьте супервайзеров для генерации</div>';
    list.querySelectorAll('[data-edit]').forEach((b)=>b.addEventListener('click',()=>editSupervisor(Number(b.dataset.edit))));
    list.querySelectorAll('[data-remove]').forEach((b)=>b.addEventListener('click',()=>removeSupervisor(Number(b.dataset.remove))));
    const ds=dates();
    const table=document.getElementById('svTable');
    table.innerHTML = `<thead><tr><th>СВ</th>${ds.map((d,i)=>`<th>${dayNames[i]}<br>${d}</th>`).join('')}</tr></thead><tbody>${state.supervisors.map((sv)=>`<tr><td><div class="sv-name">${escapeHtml(sv.name)}</div><small>Выходные: ${escapeHtml(offDayLabels(sv.offDays))}</small><small>${escapeHtml(supportCountNote(sv))}</small></td>${ds.map((d)=>{ const st=state.schedule[sv.id]?.[d] || 'off'; return `<td><div class="sv-cell"><div class="sv-status ${st}">${statusLabels[st]}</div><select data-status-id="${sv.id}" data-date="${d}"><option value="work" ${st==='work'?'selected':''}>Рабочий</option><option value="support" ${st==='support'?'selected':''}>Дежурство</option><option value="off" ${st==='off'?'selected':''}>Выходной</option></select></div></td>`; }).join('')}</tr>`).join('')}</tbody>`;
    if(!state.supervisors.length) table.innerHTML='<tr><td class="sv-empty">Нет супервайзеров</td></tr>';
    table.querySelectorAll('[data-status-id]').forEach((s)=>s.addEventListener('change',()=>changeStatus(Number(s.dataset.statusId),s.dataset.date,s.value)));
  }
  document.addEventListener('DOMContentLoaded',()=>{
    document.getElementById('svStart').value=state.start;
    document.getElementById('svStart').addEventListener('change',(e)=>{state.start=e.target.value||mondayOf(todayIso()); state.supervisors.forEach(applyWeeklyOffDaysToSchedule); saveState(); render();});
    document.getElementById('svAdd').addEventListener('click',addOrSaveSupervisor);
    document.getElementById('svCancelEdit').addEventListener('click',()=>{ resetSupervisorForm(); setMessage('Редактирование отменено'); });
    document.getElementById('svGenerate').addEventListener('click',generate);
    document.getElementById('svExport').addEventListener('click',exportCsv);
    resetSupervisorForm();
    render();
  });
})();
