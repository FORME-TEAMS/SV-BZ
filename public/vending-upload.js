(function () {
  const form = document.getElementById('vendingUploadForm'), button = document.getElementById('vendingUploadButton');
  const input = document.getElementById('vendingFile'), status = document.getElementById('vendingUploadStatus');
  let busy = false;
  async function current() {
    try {
      const response = await fetch('/api/public/vending/status', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const data = await response.json();
      document.getElementById('vendingCurrent').textContent = data.available
        ? 'Текущий файл: ' + data.file + ', обновлён ' + new Date(data.updatedAt).toLocaleString('ru-RU')
        : 'Файл ещё не загружен.';
    } catch (_) { document.getElementById('vendingCurrent').textContent = 'Не удалось проверить текущий файл.'; }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || !input.files?.length) return;
    if (input.files[0].size > 120 * 1024 * 1024) { status.textContent = 'Файл превышает 120 МБ.'; return; }
    busy = true; button.disabled = true; status.textContent = 'Загружаем файл…';
    const body = new FormData(); body.append('file', input.files[0]);
    const xhr = new XMLHttpRequest(); xhr.open('POST', '/api/public/vending/upload'); xhr.timeout = 600000;
    const finish = text => { status.textContent = text; busy = false; button.disabled = false; };
    xhr.upload.onprogress = e => { status.textContent = e.lengthComputable ? 'Загружено ' + Math.round(e.loaded / e.total * 100) + '%' : 'Загружаем файл…'; };
    xhr.upload.onload = () => { status.textContent = 'Файл передан. Проверяем и подготавливаем данные для карты…'; };
    xhr.onload = () => {
      let data; try { data = JSON.parse(xhr.responseText); } catch (_) {}
      if (xhr.status >= 200 && xhr.status < 300 && data?.success) {
        finish('Готово: ' + Number(data.rows).toLocaleString('ru-RU') + ' аппаратов. Карта использует новый файл.');
        form.reset(); current();
      } else finish(data?.error || (xhr.status === 413 ? 'Файл превышает лимит сервера.' : 'Не удалось загрузить файл.'));
    };
    xhr.onerror = xhr.ontimeout = () => { finish('Не получено подтверждение. Проверьте текущий файл перед повторной загрузкой.'); current(); };
    xhr.send(body);
  });
  current();
})();
