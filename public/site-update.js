(function (global, document) {
  'use strict';
  if (global.SiteUpdate) return;
  var meta = document.querySelector('meta[name="site-release"]');
  var initial = meta && meta.getAttribute('content');
  if (!/^[a-f0-9]{16}$/.test(initial || '')) return;
  try { var telemetry = document.createElement('script'); telemetry.src = '/client-telemetry.js?v=' + initial; telemetry.defer = true; document.head.appendChild(telemetry); } catch (_) {}
  var pending = '', candidate = '', requests = false, busy = 0, dismissedUntil = 0;
  var overlay, updateButton, busyHint, previousFocus, previousOverflow;
  function visible() { return !document.hidden; }
  function syncBusy() {
    if (updateButton) updateButton.disabled = busy > 0;
    if (busyHint) busyHint.hidden = busy === 0;
  }
  function beginTask() {
    busy++; syncBusy(); var ended = false;
    return function () { if (ended) return; ended = true; busy = Math.max(0, busy - 1); syncBusy(); };
  }
  function close() {
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true; dismissedUntil = Date.now() + 5 * 60000;
    document.body.style.overflow = previousOverflow;
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
  }
  function show() {
    if (!pending || !visible() || Date.now() < dismissedUntil || !document.body) return;
    if (!overlay) {
      var style = document.createElement('style');
      style.textContent = '#siteUpdateOverlay[hidden]{display:none!important}#siteUpdateOverlay{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:rgba(0,0,0,.68);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px)}#siteUpdateOverlay .site-update-card{box-sizing:border-box;width:100%;max-width:480px;padding:22px;border-radius:24px;background:#30302e;color:#eee;box-shadow:0 16px 60px rgba(0,0,0,.3);font-family:Arial,sans-serif}#siteUpdateOverlay h2{margin:0 30px 14px 0;font-size:25px;line-height:1.2;color:#eee}#siteUpdateOverlay p{margin:0 0 20px;font-size:17px;line-height:1.45;color:#d0d0ce}#siteUpdateOverlay .site-update-close{float:right;border:0;background:transparent;color:#ddd;font-size:28px;line-height:1;min-width:32px;min-height:32px;cursor:pointer}#siteUpdateOverlay .site-update-actions{display:flex;gap:10px}#siteUpdateOverlay .site-update-actions button{flex:1;min-width:0;min-height:50px;padding:12px;border:0;border-radius:17px;font-size:16px;cursor:pointer}#siteUpdateLater{background:#454543;color:#eee}#siteUpdateReload{background:#ffe500;color:#111;font-weight:700}#siteUpdateReload:disabled{opacity:.55;cursor:wait}#siteUpdateOverlay button:focus-visible{outline:3px solid white;outline-offset:3px}#siteUpdateBusy{font-size:14px!important;color:#ffe500!important}';
      document.head.appendChild(style);
      overlay = document.createElement('div'); overlay.id = 'siteUpdateOverlay'; overlay.hidden = true;
      overlay.innerHTML = '<section class="site-update-card" role="alertdialog" aria-modal="true" aria-labelledby="siteUpdateTitle" aria-describedby="siteUpdateText"><button class="site-update-close" type="button" aria-label="Напомнить позже">×</button><h2 id="siteUpdateTitle">Сайт обновлён</h2><p id="siteUpdateText">Доступна новая версия сайта. Обновите страницу, чтобы продолжить использование.</p><p id="siteUpdateBusy" role="status" hidden>Дождитесь завершения отправки данных.</p><div class="site-update-actions"><button id="siteUpdateLater" type="button">Позже</button><button id="siteUpdateReload" type="button">Обновить</button></div></section>';
      document.body.appendChild(overlay);
      updateButton = document.getElementById('siteUpdateReload'); busyHint = document.getElementById('siteUpdateBusy');
      document.getElementById('siteUpdateLater').onclick = close;
      overlay.querySelector('.site-update-close').onclick = close;
      updateButton.onclick = function () { if (busy === 0) global.location.reload(); };
      document.addEventListener('keydown', function (event) {
        if (overlay.hidden) return;
        if (event.key === 'Escape' || event.keyCode === 27) { event.preventDefault(); close(); }
        if (event.key === 'Tab' || event.keyCode === 9) {
          var buttons = overlay.querySelectorAll('button'), enabled = [], i;
          for (i = 0; i < buttons.length; i++) if (!buttons[i].disabled) enabled.push(buttons[i]);
          var first = enabled[0], last = enabled[enabled.length - 1], active = document.activeElement;
          if (event.shiftKey && (active === first || !overlay.contains(active))) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && (active === last || !overlay.contains(active))) { event.preventDefault(); first.focus(); }
        }
      });
    }
    if (!overlay.hidden) { syncBusy(); return; }
    previousFocus = document.activeElement; previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; overlay.hidden = false; syncBusy();
    (busy ? document.getElementById('siteUpdateLater') : updateButton).focus();
  }
  function check() {
    if (requests || !visible()) return;
    if (pending) { show(); return; }
    requests = true;
    var xhr = new global.XMLHttpRequest(), finished = false;
    function done() { if (!finished) { finished = true; requests = false; } }
    xhr.onload = function () {
      done();
      if (xhr.status !== 200) return;
      var data; try { data = JSON.parse(xhr.responseText); } catch (_) { return; }
      var next = data && data.version;
      if (!/^[a-f0-9]{16}$/.test(next || '')) return;
      if (next === initial) { candidate = ''; return; }
      // Confirm a second time to avoid a transient response during restart.
      if (candidate !== next) { candidate = next; global.setTimeout(check, 1000); return; }
      pending = next; show();
    };
    xhr.onerror = xhr.ontimeout = xhr.onabort = done;
    try { xhr.open('GET', '/api/public/site-version?t=' + Date.now()); xhr.timeout = 5000; xhr.send(); } catch (_) { done(); }
  }
  global.SiteUpdate = { beginTask: beginTask, check: check };
  global.setInterval(check, 30000);
  global.setTimeout(check, 2000);
  document.addEventListener('visibilitychange', check);
  global.addEventListener('focus', check);
  global.addEventListener('pageshow', check);
})(window, document);
