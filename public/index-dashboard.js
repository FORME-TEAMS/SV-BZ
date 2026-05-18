(function(){
  const modules = [
    { name:'Зарплата', path:'/salary' },
    { name:'Задачи', path:'/tasks' },
    { name:'NRP', path:'/nrp' },
    { name:'Компенсации', path:'/compensations' },
    { name:'Расходники', path:'/consumables' },
    { name:'Красный список', path:'/red-list' },
    { name:'Тепловая карта', path:'/heatmap' },
    { name:'Карта SLA', path:'/availability-map' },
    { name:'Настройки', path:'/settings' },
    { name:'Слоты', path:'/' }
  ];

  function renderModules(){
    const host = document.getElementById('modulesList');
    if (!host) return;
    host.innerHTML = modules.map((module) => `<div class="module-item"><a href="${module.path}">${module.name}</a><span>→</span></div>`).join('');
    document.getElementById('statModules').textContent = String(modules.length);
  }

  fetch('/api/me').then((r)=>r.ok?r.json():{user:null}).then(({user})=>{
    const role = user?.role || '—';
    document.getElementById('statRole').textContent = role;
    const isAdmin = role === 'admin';
    document.getElementById('statAvailable').textContent = isAdmin ? String(modules.length) : 'по правам доступа';
  }).catch(()=>{});

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderModules); else renderModules();
})();
