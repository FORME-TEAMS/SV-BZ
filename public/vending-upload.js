(function () {
  const form = document.getElementById('vendingUploadForm'), button = document.getElementById('vendingUploadButton');
  const input = document.getElementById('vendingFile'), status = document.getElementById('vendingUploadStatus');
  const previewBox = document.getElementById('vendingPreview'), commit = document.getElementById('vendingCommit');
  const history = document.getElementById('vendingHistory');
  let busy = false, preview = null, version = '';
  function setBusy(value) { busy = value; button.disabled = value; commit.disabled = value; input.disabled = value; history.querySelectorAll('button').forEach(item => { item.disabled = value; }); }
  async function json(url, options = {}) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 180000);
    try { const response = await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' }); const data = await response.json(); if (!response.ok) throw Error(data.error || 'Не удалось выполнить действие.'); return data; }
    finally { clearTimeout(timer); }
  }
  async function current() {
    try {
      const data = await json('/api/public/vending/status'); version = data.version;
      document.getElementById('vendingCurrent').textContent = data.available ? 'Текущий файл обновлён ' + new Date(data.updatedAt).toLocaleString('ru-RU') : 'Файл ещё не загружен.';
      const backups = await json('/api/public/vending/history'); history.replaceChildren();
      for (const item of backups.items) {
        const line = document.createElement('p'), restore = document.createElement('button'); restore.type = 'button'; restore.className = 'rf-btn';
        restore.textContent = 'Восстановить версию от ' + new Date(item.createdAt).toLocaleString('ru-RU');
        restore.onclick = async () => {
          if (busy || !window.confirm('Заменить текущий файл этой резервной версией?')) return;
          setBusy(true);
          try { await json('/api/public/vending/rollback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: item.token, version }) }); status.textContent = 'Предыдущая версия восстановлена. Карты используют её данные.'; preview = null; previewBox.hidden = true; await current(); }
          catch (error) { status.textContent = error.message; } finally { setBusy(false); }
        };
        line.appendChild(restore); history.appendChild(line);
      }
    } catch (_) { document.getElementById('vendingCurrent').textContent = 'Не удалось проверить текущий файл. Повторите проверку перед заменой.'; }
  }
  input.addEventListener('change', () => { preview = null; previewBox.hidden = true; });
  form.addEventListener('submit', event => {
    event.preventDefault(); if (busy || !input.files?.length) return;
    if (input.files[0].size > 120 * 1024 * 1024) { status.textContent = 'Файл превышает 120 МБ.'; return; }
    preview = null; previewBox.hidden = true; setBusy(true); status.textContent = 'Загружаем файл для проверки…';
    const body = new FormData(); body.append('file', input.files[0]);
    const xhr = new XMLHttpRequest(); xhr.open('POST', '/api/public/vending/preview'); xhr.timeout = 600000;
    let finishTask = window.SiteUpdate ? window.SiteUpdate.beginTask() : () => {};
    const finish = text => { status.textContent = text; setBusy(false); finishTask(); };
    xhr.upload.onprogress = e => { status.textContent = e.lengthComputable ? 'Загружено ' + Math.round(e.loaded / e.total * 100) + '%' : 'Загружаем файл…'; };
    xhr.upload.onload = () => { status.textContent = 'Проверяем файл. Текущие данные пока не меняются…'; };
    xhr.onload = () => {
      let data; try { data = JSON.parse(xhr.responseText); } catch (_) {}
      if (xhr.status >= 200 && xhr.status < 300 && data?.success) {
        preview = data.preview; const s = preview.summary;
        document.getElementById('vendingPreviewText').textContent = 'Аппаратов: ' + s.rows.toLocaleString('ru-RU') + '. Франшиз: ' + s.franchises + '. Изменение количества: ' + (s.deltaRows === null ? 'первый файл' : (s.deltaRows > 0 ? '+' : '') + s.deltaRows) + '. Без координат: ' + s.coordinatesMissing + '. Повторных аппаратов: ' + s.duplicateStations + '. Неизвестных ID франшиз: ' + s.unknownFranchiseeCount + '.';
        previewBox.hidden = false; finish('Файл проверен. Просмотрите результат и подтвердите замену.');
      } else finish(data?.error || 'Не удалось проверить файл. Текущий файл не заменён.');
    };
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => finish('Проверка не завершилась. Текущий файл не заменён; повторите загрузку.');
    xhr.send(body);
  });
  commit.onclick = async () => {
    if (busy || !preview) return; setBusy(true); const finishTask = window.SiteUpdate ? window.SiteUpdate.beginTask() : () => {};
    try { const result = await json('/api/public/vending/commit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: preview.token }) }); status.textContent = 'Готово: ' + result.rows.toLocaleString('ru-RU') + ' аппаратов. Карты используют новый файл.'; preview = null; previewBox.hidden = true; form.reset(); }
    catch (error) { status.textContent = error.message + ' Проверьте текущий файл перед повтором.'; }
    finally { await current(); setBusy(false); finishTask(); }
  };
  current();
})();
