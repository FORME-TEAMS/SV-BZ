(function(){
  function go(path){ window.location.href = path; }
  function renderDesktopMenu(){
    const host = document.getElementById('sharedDesktopSidebar');
    if(!host) return;
    const current = document.body.getAttribute('data-page') || '';
    const isActive = (k) => current===k ? ' nav-active' : '';
    host.innerHTML = `
      <div class="sidebar-header"><img src="https://yastatic.net/s3/fleet/brand/FaviconYandexTaxi.png" class="logo-img"></div>
      <div class="nav-section">
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navSlotsNrp" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('slots')}" aria-label="Общее"><svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12.767 2h2.537l-1.29 7.09h4.775v2.487L9.313 22h-2.59l1.72-7.09h-4.47v-2.546L12.767 2Z" clip-rule="evenodd"></path></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navEngineersNrp" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl AtXTul MyVNLk uikJoc${isActive('engineers')}" aria-label="Персонал"><svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path fill-rule="evenodd" clip-rule="evenodd" d="M3 19C3 15.5 6.00375 14 12 14C17.9963 14 21 15.5 21 19" fill="currentColor"></path><circle cx="12" cy="8" r="4" fill="currentColor"></circle></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navSalaryNrp" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl AtXTul MyVNLk uikJoc${isActive('salary')}" aria-label="Персонал"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M11 9.5h1.5A1.5 1.5 0 0 1 14 11m-3-1.5H9.5A1.5 1.5 0 0 0 8 11v.5A1.5 1.5 0 0 0 9.5 13h3a1.5 1.5 0 0 1 1.5 1.5v.5a1.5 1.5 0 0 1-1.5 1.5H11m0-7V8m0 8.5H9.5A1.5 1.5 0 0 1 8 15m3 1.5V18"/><path d="M12 4.055A9 9 0 1 0 19.945 12M18.5 2v7M22 5.5h-7"/></g></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navTasksDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('tasks')}" aria-label="Задачи"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M8 7h8M8 12h8M8 17h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="4" y="3" width="16" height="18" rx="3" stroke="currentColor" stroke-width="1.8"/></svg></button></div>
        <div class="eltgej vGEKNl THUkpl BcWlAh xoOMJe REsbCk"><button type="button" id="navNrpDesktop" class="IOtiej xBcMNl BcWlAh xoOMJe REsbCk AOYnjj VMcoRf ibeiqd lYRHWg ruXjNl Guzchn DQAXLd IfNAIm PptQdl knoQFk shlKBl uikJoc${isActive('nrp')}" aria-label="Общее"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><path d="M9 16h6m-5-5L8.5 9.5m0 0L7 8m1.5 1.5L7 11m1.5-1.5L10 8m7 3l-1.5-1.5m0 0L14 8m1.5 1.5L14 11m1.5-1.5L17 8"/></g></svg></button></div>
      </div>`;
    document.getElementById('navSlotsNrp')?.addEventListener('click',()=>go('/'));
    document.getElementById('navEngineersNrp')?.addEventListener('click',()=>go('/engineers'));
    document.getElementById('navSalaryNrp')?.addEventListener('click',()=>go('/salary'));
    document.getElementById('navNrpDesktop')?.addEventListener('click',()=>go('/nrp'));
    document.getElementById('navTasksDesktop')?.addEventListener('click',()=>go('/tasks'));
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', renderDesktopMenu); else renderDesktopMenu();
})();
