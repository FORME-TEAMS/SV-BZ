(function(){
  function ensureUiStyles(){
    if (document.getElementById('appUiRuntimeStyles')) return;
    const style = document.createElement('style');
    style.id = 'appUiRuntimeStyles';
    style.textContent = `
      #appToastHost{position:fixed;right:18px;top:18px;z-index:20000;display:flex;flex-direction:column;gap:10px;max-width:min(390px,calc(100vw - 36px));pointer-events:none;}
      .app-toast{pointer-events:auto;display:flex;align-items:flex-start;gap:10px;background:#fff;color:var(--text-primary,#1d1d1f);border:1px solid var(--border-color,#e5e5ea);border-left:5px solid #1565c0;border-radius:16px;padding:12px 14px;box-shadow:0 16px 40px rgba(15,23,42,.16);font:14px/1.35 inherit;animation:appToastIn .18s ease-out;}
      .app-toast[data-type=success]{border-left-color:#2e7d32}.app-toast[data-type=error]{border-left-color:#c62828}.app-toast[data-type=warning]{border-left-color:#ed6c02}.app-toast[data-type=info]{border-left-color:#1565c0}
      .app-toast-icon{width:22px;height:22px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 22px;background:#f2f3f5;font-size:13px;font-weight:900}.app-toast-message{flex:1;min-width:0}.app-toast-close{border:0;background:transparent;font-size:18px;line-height:1;cursor:pointer;color:#777;padding:0 0 0 4px}
      .app-confirm-backdrop{position:fixed;inset:0;z-index:21000;background:rgba(15,23,42,.42);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:18px;}
      .app-confirm-dialog{width:min(420px,100%);background:#fff;border:1px solid var(--border-color,#e5e5ea);border-radius:20px;padding:20px;box-shadow:0 24px 70px rgba(15,23,42,.24);animation:appToastIn .16s ease-out;}
      .app-confirm-title{font-size:18px;font-weight:900;margin-bottom:8px}.app-confirm-text{color:var(--text-secondary,#86868b);line-height:1.45;margin-bottom:18px}.app-confirm-actions{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}.app-confirm-actions button{border:0;border-radius:12px;padding:11px 16px;font-weight:800;cursor:pointer}.app-confirm-cancel{background:#ececf0}.app-confirm-ok{background:#ffebe9;color:#b42318}.app-confirm-ok:focus-visible,.app-confirm-cancel:focus-visible,.app-toast-close:focus-visible{outline:3px solid rgba(253,224,71,.75);outline-offset:2px}
      .app-loading{position:relative;color:transparent !important;pointer-events:none}.app-loading::after{content:'';position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:2px solid rgba(0,0,0,.22);border-top-color:rgba(0,0,0,.72);animation:appSpin .75s linear infinite;}
      @keyframes appToastIn{from{opacity:0;transform:translateY(-8px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes appSpin{to{transform:rotate(360deg)}}
      @media(max-width:768px){#appToastHost{left:12px;right:12px;top:auto;bottom:calc(12px + env(safe-area-inset-bottom));max-width:none}.app-toast{border-radius:14px}.app-confirm-backdrop{align-items:flex-end}.app-confirm-dialog{border-radius:20px 20px 16px 16px}.app-confirm-actions{display:grid;grid-template-columns:1fr 1fr}.app-confirm-actions button{width:100%;}}
    `;
    document.head.appendChild(style);
  }

  function ensureToastHost(){
    ensureUiStyles();
    let host=document.getElementById('appToastHost');
    if(host) return host;
    host=document.createElement('div');
    host.id='appToastHost';
    host.setAttribute('aria-live','polite');
    host.setAttribute('aria-atomic','true');
    document.body.appendChild(host);
    return host;
  }

  function notify(message,type='success',timeout=3500){
    const host=ensureToastHost();
    const item=document.createElement('div');
    const icons={success:'✓',error:'!',warning:'⚠',info:'i'};
    item.className='app-toast';
    item.dataset.type=type;
    item.innerHTML=`<span class="app-toast-icon">${icons[type]||icons.info}</span><span class="app-toast-message"></span><button type="button" class="app-toast-close" aria-label="Закрыть уведомление">×</button>`;
    item.querySelector('.app-toast-message').textContent=message || '';
    item.querySelector('.app-toast-close').addEventListener('click',()=>item.remove());
    host.appendChild(item);
    if(timeout) setTimeout(()=>item.remove(),timeout);
    return item;
  }

  function setLoading(button,loadingText='Сохраняем...'){
    if(!button) return function(){};
    const prevText=button.textContent;
    const prevDisabled=button.disabled;
    const prevLabel=button.getAttribute('aria-label');
    button.disabled=true;
    button.classList.add('app-loading');
    button.setAttribute('aria-busy','true');
    button.setAttribute('aria-label',loadingText);
    return ()=>{
      button.disabled=prevDisabled;
      button.classList.remove('app-loading');
      button.removeAttribute('aria-busy');
      if(prevLabel) button.setAttribute('aria-label',prevLabel); else button.removeAttribute('aria-label');
      button.textContent=prevText;
    };
  }

  async function confirmDanger(message){
    ensureUiStyles();
    return new Promise((resolve)=>{
      const backdrop=document.createElement('div');
      backdrop.className='app-confirm-backdrop';
      backdrop.innerHTML=`
        <div class="app-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="appConfirmTitle">
          <div class="app-confirm-title" id="appConfirmTitle">Подтвердите действие</div>
          <div class="app-confirm-text"></div>
          <div class="app-confirm-actions">
            <button type="button" class="app-confirm-cancel">Отмена</button>
            <button type="button" class="app-confirm-ok">Удалить</button>
          </div>
        </div>`;
      backdrop.querySelector('.app-confirm-text').textContent=message || 'Действие нельзя будет отменить.';
      const cleanup=(answer)=>{backdrop.remove();document.removeEventListener('keydown',onKey);resolve(answer);};
      const onKey=(event)=>{if(event.key==='Escape') cleanup(false);};
      backdrop.addEventListener('click',(event)=>{if(event.target===backdrop) cleanup(false);});
      backdrop.querySelector('.app-confirm-cancel').addEventListener('click',()=>cleanup(false));
      backdrop.querySelector('.app-confirm-ok').addEventListener('click',()=>cleanup(true));
      document.addEventListener('keydown',onKey);
      document.body.appendChild(backdrop);
      backdrop.querySelector('.app-confirm-cancel').focus();
    });
  }


  function normalizeApiError(error) {
    const status = Number(error?.status || error?.data?.status || 0);
    const message = String(error?.data?.error || error?.data?.message || error?.message || '').trim();
    if (status === 400 || /400/.test(message) || /валидац|некоррект|обязател/i.test(message)) return { type: 'warning', message: `⚠ Проверьте данные: ${message || 'заполните обязательные поля'}` };
    if (status === 401 || /401/.test(message)) return { type: 'warning', message: '⚠ Требуется вход: обновите страницу и войдите снова' };
    if (status === 403 || /403/.test(message) || /доступ|прав/i.test(message)) return { type: 'warning', message: `⚠ Недостаточно прав${message ? `: ${message}` : ''}` };
    if (status === 404 || /404/.test(message)) return { type: 'warning', message: `⚠ Объект не найден${message ? `: ${message}` : ''}` };
    if (status === 409 || /409/.test(message) || /конфликт/i.test(message)) return { type: 'warning', message: `⚠ Конфликт данных: ${message || 'обновите страницу и повторите действие'}` };
    if (status >= 500 || /5\d\d/.test(message)) return { type: 'error', message: `❌ Ошибка сервера: ${message || 'повторите позже'}` };
    return { type: 'error', message: `❌ Ошибка: ${message || 'неизвестная ошибка'}` };
  }

  async function apiJson(url, options = {}) {
    const method = options.method || 'GET';
    let body = options.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (_) {}
    }
    return window.apiClient.json(url, { method, body, headers: options.headers || {} });
  }


  function notifyByType(message, type = 'info') {
    return notify(message, type);
  }

  async function withApiAction(action, { button = null, loadingText = 'Сохраняем...', successMessage = '', onError } = {}) {
    const done = button ? setLoading(button, loadingText) : () => {};
    try {
      const result = await action();
      if (successMessage) notifyByType(`✅ ${successMessage}`, 'success');
      return result;
    } catch (error) {
      const normalized = normalizeApiError(error);
      notifyByType(normalized.message, normalized.type);
      if (typeof onError === 'function') onError(error, normalized);
      throw error;
    } finally {
      done();
    }
  }

  window.AppUI={notify,setLoading,confirmDanger,notifyByType};
  window.AppRuntime={apiJson,normalizeApiError,withApiAction};
})();
