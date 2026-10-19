(function(){
  const MENU_GROUPS = [
    { title: 'Основное', items: [
      { page: 'slots', label: 'Слоты', path: '/', icon: '▦' },
      { page: 'salary', label: 'Зарплата', path: '/salary', icon: '₽' },
      { page: 'schedule', label: 'Расписание', path: '/schedule', icon: '◷' },
      { page: 'nrp', label: 'NRP', path: '/nrp', icon: '▤' },
      { page: 'heatmap', label: 'Теплокарта', path: '/heatmap', icon: '◉' },
      { page: 'polygon-stats', label: 'Полигоны', path: '/polygon-stats', icon: '▥' },
      { page: 'air-polygon-stats', label: 'AIR полигоны', path: '/air-polygon-stats', icon: '▧' },
      { page: 'air-tasks-map-public', label: 'AIR задачи', path: '/air-tasks-map', icon: '◎' },
      { page: 'operation-statistics', label: 'Статистика операций', path: '/operation-statistics', icon: '📈' },
      { page: 'street-workers', label: 'Уличники', path: '/street-workers', icon: '☷' },
    ] },
    { title: 'Управление', items: [
      { page: 'compensations', label: 'Компенсации', path: '/compensations', icon: '＋' },
      { page: 'red-list', label: 'Красный список', path: '/red-list', icon: '!' },
    ] },
    { title: 'Система', items: [
      { page: 'settings', label: 'Настройки', path: '/settings', icon: '⚙' },
      { page: 'form-admin', label: 'Формы', path: '/report-form-admin', icon: '📝' },
      { page: 'form-statistics', label: 'Статистика форм', path: '/report-form-statistics', icon: '📊' },
      { page: 'updates', label: 'Обновления', path: '/updates', icon: '↻' },
    ] },
  ];
  const ITEMS = MENU_GROUPS.flatMap((group) => group.items);

  function go(path){ if(path) window.location.href=path; }
  const apiJson = (url, options = {}) => window.apiClient.json(url, options);
  const getCurrentUser = () => apiJson('/api/me').catch(() => ({ user: null }));
  const logout = () => apiJson('/api/logout', { method: 'POST' }).catch(() => ({}));
  const cityScopeLabel = (user) => { const cities = Array.isArray(user?.cityScope) ? user.cityScope.filter(Boolean) : []; return cities.length ? cities.map(window.Franchisees.label).join(', ') : 'Все франшизы'; };

  function currentPage(){
    const dataPage = document.body?.dataset?.page;
    if (dataPage) return dataPage;
    const path = window.location.pathname.replace(/\.html$/,'') || '/';
    const item = ITEMS.find((entry) => entry.path === path);
    return item ? item.page : '';
  }

  function closeAll(){
    document.querySelectorAll('.mobile-sidebar.open').forEach((el)=>{
      el.classList.remove('open');
      el.setAttribute('aria-hidden', 'true');
    });
    document.querySelectorAll('.mobile-sidebar-overlay.open').forEach((el)=>el.classList.remove('open'));
    document.querySelectorAll('.menu-btn[aria-expanded="true"]').forEach((btn)=>btn.setAttribute('aria-expanded', 'false'));
    document.body?.classList.remove('app-sidebar-open');
  }

  function openSidebar(sidebar, overlay, trigger){
    if (sidebar) {
      sidebar.classList.add('open');
      sidebar.setAttribute('aria-hidden', 'false');
      const firstItem = sidebar.querySelector('.mobile-nav-item, .close-sidebar, button, [tabindex]');
      setTimeout(() => firstItem?.focus?.(), 120);
    }
    if (overlay) overlay.classList.add('open');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    document.body?.classList.add('app-sidebar-open');
  }

  function findMenuParts(trigger){
    const container = trigger.closest('.mobile-container') || document;
    const sidebar = container.querySelector('.mobile-sidebar') || document.querySelector('.mobile-sidebar');
    const overlay = container.querySelector('.mobile-sidebar-overlay') || document.querySelector('.mobile-sidebar-overlay');
    return { sidebar, overlay };
  }

  function ensureSharedStyles(){
    if (document.getElementById('sharedMobileMenuStyle')) return;
    const style = document.createElement('style');
    style.id = 'sharedMobileMenuStyle';
    style.textContent = `
      body.app-sidebar-open{overflow:hidden;touch-action:none;}
      .mobile-sidebar{overflow-y:auto;padding-bottom:calc(18px + env(safe-area-inset-bottom));}
      .mobile-nav-item{user-select:none;}
      .mobile-nav-item.mobile-nav-active{background:#fff3a3;font-weight:800;}
      .mobile-nav-item:focus-visible,.close-sidebar:focus-visible,.shared-mobile-logout:focus-visible{outline:3px solid rgba(253,224,71,.75);outline-offset:2px;}
      .shared-mobile-generated{display:none;}
      .shared-mobile-group-title{margin:14px 8px 6px;color:#8a8a8a;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;}
      .shared-mobile-group-title:first-child{margin-top:0;}
      .shared-mobile-icon{width:24px;min-width:24px;height:24px;border-radius:8px;background:#f2f3f5;display:inline-flex;justify-content:center;align-items:center;font-weight:800;}
      .mobile-nav-item.mobile-nav-active .shared-mobile-icon{background:#fff;}
      .shared-mobile-user{margin-top:auto;border-top:1px solid var(--border-color,#e5e5ea);padding-top:14px;}
      .shared-mobile-user-card{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#fff;border:1px solid var(--border-color,#e5e5ea);border-radius:14px;padding:10px;}
      .shared-mobile-user-login{font-weight:800;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      .shared-mobile-user-role{font-size:12px;color:#777;margin-top:2px;}
      .shared-mobile-logout{border:0;background:#eee;border-radius:10px;padding:8px 10px;font-weight:800;cursor:pointer;}
      @media (max-width: 768px){.shared-mobile-generated{display:block;}}
    `;
    document.head.appendChild(style);
  }

  function buildMenuHtml(){
    const active = currentPage();
    return MENU_GROUPS.map((group) => `
      <div class="shared-mobile-group-title">${group.title}</div>
      ${group.items.map((item) => `
        <div class="mobile-nav-item ${item.page === active ? 'mobile-nav-active' : ''}" data-go="${item.path}" data-page-target="${item.page}" role="button" tabindex="0" aria-current="${item.page === active ? 'page' : 'false'}">
          <span class="shared-mobile-icon">${item.icon}</span>
          <span class="nav-label">${item.label}</span>
        </div>
      `).join('')}
    `).join('');
  }

  function ensureUserFooter(){
    document.querySelectorAll('.mobile-sidebar').forEach((sidebar) => {
      if (sidebar.querySelector('.shared-mobile-user')) return;
      const footer = document.createElement('div');
      footer.className = 'shared-mobile-user';
      footer.innerHTML = `
        <div class="shared-mobile-user-card">
          <div>
            <div class="shared-mobile-user-login" data-mobile-user-login>Пользователь</div>
            <div class="shared-mobile-user-role" data-mobile-user-role>—</div>
          </div>
          <button type="button" class="shared-mobile-logout" data-mobile-logout>Выйти</button>
        </div>
      `;
      sidebar.appendChild(footer);
    });
  }

  function bindUserFooter(){
    document.querySelectorAll('[data-mobile-logout]').forEach((btn) => {
      if (btn.dataset.sharedMobileBound) return;
      btn.dataset.sharedMobileBound = '1';
      btn.addEventListener('click', async () => {
        await logout();
        window.location.href = '/login';
      });
    });

    getCurrentUser()
      .then(({ user }) => {
        if (!user) return;
        document.querySelectorAll('[data-mobile-user-login]').forEach((el) => { el.textContent = user.login || 'Пользователь'; });
        document.querySelectorAll('[data-mobile-user-role]').forEach((el) => { el.textContent = `${user.role || '—'} · ${cityScopeLabel(user)}`; });
      })
      .catch(() => {});
  }

  function fillAllMenus(){
    const html = buildMenuHtml();
    document.querySelectorAll('.mobile-nav-section').forEach((section) => {
      if (section.dataset.sharedMenuFilled === '1') return;
      section.innerHTML = html;
      section.dataset.sharedMenuFilled = '1';
    });
  }

  function ensureGeneratedMenu(){
    if (document.querySelector('.mobile-sidebar')) return;
    const active = ITEMS.find((item) => item.page === currentPage());
    const shell = document.createElement('div');
    shell.className = 'shared-mobile-generated';
    shell.innerHTML = `
      <div class="mobile-header">
        <div class="mobile-header-left">
          <button class="menu-btn" id="sharedMobileMenuBtn" type="button" aria-label="Открыть меню" aria-controls="sharedMobileSidebar" aria-expanded="false">☰</button>
          <img src="https://yastatic.net/s3/fleet/brand/FaviconYandexTaxi.png" alt="logo" class="logo-img">
          <div class="page-title">${active ? active.label : 'Меню'}</div>
        </div>
      </div>
      <div class="mobile-sidebar" id="sharedMobileSidebar" aria-hidden="true">
        <div class="mobile-sidebar-header">
          <img src="https://yastatic.net/s3/fleet/brand/FaviconYandexTaxi.png" alt="logo" class="logo-img">
          <div class="app-name">YANDEX GO</div>
          <button class="close-sidebar" id="sharedCloseSidebar" type="button" aria-label="Закрыть меню">✕</button>
        </div>
        <div class="mobile-nav-section"></div>
      </div>
      <div class="mobile-sidebar-overlay" id="sharedMobileSidebarOverlay"></div>
    `;
    document.body.insertBefore(shell, document.body.firstChild);
  }

  function bindSharedMobileMenu(){
    ensureSharedStyles();
    ensureGeneratedMenu();
    fillAllMenus();
    ensureUserFooter();
    bindUserFooter();

    document.querySelectorAll('.mobile-nav-item[data-go], .mobile-submenu-item[data-go]').forEach((item)=>{
      if(item.dataset.sharedMobileBound) return;
      item.dataset.sharedMobileBound='1';
      if (!item.hasAttribute('role')) item.setAttribute('role', 'button');
      if (!item.hasAttribute('tabindex')) item.setAttribute('tabindex', '0');
      item.addEventListener('click',()=>go(item.dataset.go));
      item.addEventListener('keydown',(event)=>{
        if(event.key === 'Enter' || event.key === ' '){
          event.preventDefault();
          go(item.dataset.go);
        }
      });
    });

    document.querySelectorAll('.mobile-sidebar').forEach((sidebar)=>{
      if(!sidebar.hasAttribute('aria-hidden')) sidebar.setAttribute('aria-hidden', sidebar.classList.contains('open') ? 'false' : 'true');
    });

    document.querySelectorAll('.menu-btn').forEach((btn)=>{
      if(btn.dataset.sharedMobileButtonBound) return;
      btn.dataset.sharedMobileButtonBound='1';
      btn.setAttribute('aria-expanded', 'false');
      if(!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', 'Открыть меню');
      btn.addEventListener('click',()=>{
        const { sidebar, overlay } = findMenuParts(btn);
        openSidebar(sidebar, overlay, btn);
      });
    });

    document.querySelectorAll('.mobile-sidebar-overlay').forEach((overlay)=>{
      if(overlay.dataset.sharedMobileBound) return;
      overlay.dataset.sharedMobileBound='1';
      overlay.addEventListener('click', closeAll);
    });

    document.querySelectorAll('.close-sidebar').forEach((btn)=>{
      if(btn.dataset.sharedMobileBound) return;
      btn.dataset.sharedMobileBound='1';
      btn.addEventListener('click', closeAll);
    });

  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeAll();
  });

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', bindSharedMobileMenu); else bindSharedMobileMenu();
  window.SharedMobileMenu={bind:bindSharedMobileMenu,closeAll};
})();

