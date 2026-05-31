(function(){
  function go(path){ window.location.href = path; }
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const getCurrentUser = () => apiJson('/api/me').catch(() => ({ user: null }));
  const logout = () => apiJson('/api/logout', { method: 'POST' }).catch(() => ({}));
  function cityScopeLabel(user){
    const cities = Array.isArray(user?.cityScope) ? user.cityScope.filter(Boolean) : [];
    return cities.length ? cities.join(', ') : 'Все города';
  }
  function renderUserTopBar(user){
    if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) {
      document.getElementById('sharedUserTopBar')?.remove();
      return;
    }
    let bar=document.getElementById('sharedUserTopBar');
    if(!bar){
      bar=document.createElement('div');
      bar.id='sharedUserTopBar';
      bar.className='shared-user-topbar';
      document.body.appendChild(bar);
    }
    bar.innerHTML=`<span><b>${user?.login||'—'}</b> · ${user?.role||'—'} · ${cityScopeLabel(user)}</span><button type="button" id="sharedTopLogoutBtn" class="shared-logout-btn-pill">Выйти</button>`;
    document.getElementById('sharedTopLogoutBtn')?.addEventListener('click', async()=>{
      await logout();
      window.location.href='/login';
    });
  }

  function renderDesktopMenu(){
    const host = document.getElementById('sharedDesktopSidebar');
    if(!host) return;
    const current = document.body.getAttribute('data-page') || '';
    const isActive = (k) => current===k ? ' nav-active' : '';
    host.innerHTML = `
      <div class="sidebar-header"><img src="https://yastatic.net/s3/fleet/brand/FaviconYandexTaxi.png" class="logo-img"></div>
      <div class="nav-section">
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navSlotsNrp" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('slots')}" aria-label="Слоты"><svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12.767 2h2.537l-1.29 7.09h4.775v2.487L9.313 22h-2.59l1.72-7.09h-4.47v-2.546L12.767 2Z" clip-rule="evenodd"></path></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navSalaryNrp" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl AtXTul MyVNLk uikJoc${isActive('salary')}" aria-label="Зарплата"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M11 9.5h1.5A1.5 1.5 0 0 1 14 11m-3-1.5H9.5A1.5 1.5 0 0 0 8 11v.5A1.5 1.5 0 0 0 9.5 13h3a1.5 1.5 0 0 1 1.5 1.5v.5a1.5 1.5 0 0 1-1.5 1.5H11m0-7V8m0 8.5H9.5A1.5 1.5 0 0 1 8 15m3 1.5V18"/><path d="M12 4.055A9 9 0 1 0 19.945 12M18.5 2v7M22 5.5h-7"/></g></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navScheduleDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('schedule')}" aria-label="Расписание"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="4" y="5" width="16" height="15" rx="3" stroke="currentColor" stroke-width="1.8"/><path d="M8 3v4M16 3v4M4 10h16M8 14h3M13 14h3M8 17h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navTasksDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('tasks')}" aria-label="Задачи"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M8 7h8M8 12h8M8 17h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="4" y="3" width="16" height="18" rx="3" stroke="currentColor" stroke-width="1.8"/></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navCompensationsDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('compensations')}" aria-label="Компенсации"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 3v18M8 7.5h5.5a2.5 2.5 0 0 1 0 5H10.5a2.5 2.5 0 0 0 0 5H16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navConsumablesDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('consumables')}" aria-label="Расходники"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4 7.5 12 12l8-4.5M12 12v9" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navRedListDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('red-list')}" aria-label="Красный список"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 3l9 16H3L12 3Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navNrpDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('nrp')}" aria-label="NRP"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><path d="M9 16h6m-5-5L8.5 9.5m0 0L7 8m1.5 1.5L7 11m1.5-1.5L10 8m7 3l-1.5-1.5m0 0L14 8m1.5 1.5L14 11m1.5-1.5L17 8"/></g></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navHeatmapDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('heatmap')}" aria-label="Тепловая карта"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navPolygonStatsDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('polygon-stats')}" aria-label="Статистика полигонов"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M4 18V6M9 18v-5M14 18V9M19 18V4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3 18h18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navAvailabilityMapDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('availability-map')}" aria-label="Карта SLA"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M4 18c3-6 5-6 8-3s5 3 8-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="7" cy="14" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="8" r="2" fill="currentColor"/></svg></button></div>
      </div>
      <div class="nav-section shared-user-box shared-user-footer"><div id="sharedUserLogin">...</div><button type="button" id="sharedLogoutBtn" class="shared-logout-btn-small">Выйти</button></div>
      <div class="nav-section shared-nav-section-end">
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navSettingsDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('settings')}" aria-label="Настройки"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" stroke="currentColor" stroke-width="1.7"/><path d="M19.4 15a1.8 1.8 0 0 0 .36 1.98l.05.05a2.1 2.1 0 0 1-2.97 2.97l-.05-.05a1.8 1.8 0 0 0-1.98-.36 1.8 1.8 0 0 0-1.09 1.65V21.4a2.1 2.1 0 0 1-4.2 0v-.08A1.8 1.8 0 0 0 8.43 19.7a1.8 1.8 0 0 0-1.98.36l-.05.05a2.1 2.1 0 0 1-2.97-2.97l.05-.05A1.8 1.8 0 0 0 3.84 15a1.8 1.8 0 0 0-1.65-1.09H2.1a2.1 2.1 0 0 1 0-4.2h.08A1.8 1.8 0 0 0 3.83 8a1.8 1.8 0 0 0-.36-1.98l-.05-.05A2.1 2.1 0 0 1 6.4 3l.05.05a1.8 1.8 0 0 0 1.98.36h.01A1.8 1.8 0 0 0 9.52 1.8V1.7a2.1 2.1 0 0 1 4.2 0v.08a1.8 1.8 0 0 0 1.09 1.65 1.8 1.8 0 0 0 1.98-.36l.05-.05a2.1 2.1 0 0 1 2.97 2.97l-.05.05A1.8 1.8 0 0 0 19.4 8a1.8 1.8 0 0 0 1.65 1.09h.08a2.1 2.1 0 0 1 0 4.2h-.08A1.8 1.8 0 0 0 19.4 15Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg></button></div>
      <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navFormAdminDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('form-admin')}" aria-label="Формы"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M7 3h8l4 4v14H7z" stroke="currentColor" stroke-width="1.8"/><path d="M15 3v4h4M10 12h6M10 16h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div></div>`;
    document.getElementById('navSlotsNrp')?.addEventListener('click',()=>go('/'));
    document.getElementById('navSalaryNrp')?.addEventListener('click',()=>go('/salary'));
    document.getElementById('navNrpDesktop')?.addEventListener('click',()=>go('/nrp'));
    document.getElementById('navScheduleDesktop')?.addEventListener('click',()=>go('/schedule'));
    document.getElementById('navTasksDesktop')?.addEventListener('click',()=>go('/tasks'));
    document.getElementById('navHeatmapDesktop')?.addEventListener('click',()=>go('/heatmap'));
    document.getElementById('navAvailabilityMapDesktop')?.addEventListener('click',()=>go('/availability-map'));
    document.getElementById('navPolygonStatsDesktop')?.addEventListener('click',()=>go('/polygon-stats'));
    document.getElementById('navCompensationsDesktop')?.addEventListener('click',()=>go('/compensations'));
    document.getElementById('navRedListDesktop')?.addEventListener('click',()=>go('/red-list'));
    document.getElementById('navConsumablesDesktop')?.addEventListener('click',()=>go('/consumables'));
    document.getElementById('navSettingsDesktop')?.addEventListener('click',()=>go('/settings'));
    document.getElementById('navFormAdminDesktop')?.addEventListener('click',()=>go('/report-form-admin'));
    getCurrentUser().then(({user})=>{
      const el=document.getElementById('sharedUserLogin');
      if(el&&user) el.textContent=`${user.login} (${user.role || '—'} · ${cityScopeLabel(user)})`;
      if(user) renderUserTopBar(user);
    }).catch(()=>{});
    document.getElementById('sharedLogoutBtn')?.addEventListener('click', async()=>{
      await logout();
      window.location.href='/login';
    });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', renderDesktopMenu); else renderDesktopMenu();
})();
