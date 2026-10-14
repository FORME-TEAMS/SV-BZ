(function initReportFormApi(global){
  function normalizeApiError(error) {
    return {
      ok: false,
      status: Number(error?.status || 0),
      data: error?.data || { error: error?.message || 'Ошибка запроса' }
    };
  }

  async function requestJson(url, options = {}) {
    if (!global.apiClient?.json) {
      return { ok: false, status: 0, data: { error: 'API client is not loaded' } };
    }
    try {
      const data = await global.apiClient.json(url, options);
      return { ok: true, status: 200, data };
    } catch (error) {
      return normalizeApiError(error);
    }
  }

  async function requestJsonWithFallback(urls, options = {}) {
    let last = null;
    for (const url of urls) {
      const result = await requestJson(url, options);
      if (result.ok) return result;
      last = result;
    }
    return last || { ok: false, status: 0, data: { error: 'No endpoints available' } };
  }

  const preparedPhotos = new WeakMap();
  async function preparePhoto(file) {
    if (file.size < 512 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
    // Do not flatten animated WebP files to their first frame.
    if (file.type === 'image/webp') {
      if (!file.slice(0, 32).arrayBuffer) return file;
      const bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
      if (bytes[12] === 86 && bytes[13] === 80 && bytes[14] === 56 && bytes[15] === 88 && (bytes[20] & 2)) return file;
    }
    if (typeof global.Image !== 'function' || !global.URL?.createObjectURL) return file;
    let url;
    try {
      url = global.URL.createObjectURL(file);
      const image = new global.Image();
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { image.src = ''; reject(new Error('decode timeout')); }, 15000);
        image.onload = () => { clearTimeout(timer); resolve(); };
        image.onerror = () => { clearTimeout(timer); reject(new Error('decode failed')); };
        image.src = url;
      });
      const width = image.naturalWidth, height = image.naturalHeight;
      if (!width || !height || width * height > 100000000) return file;
      const scale = Math.min(1, 2560 / Math.max(width, height));
      const canvas = global.document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context || !canvas.toBlob) return file;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), 15000);
        canvas.toBlob((value) => { clearTimeout(timer); resolve(value); }, 'image/webp', 0.88);
      });
      canvas.width = canvas.height = 0;
      if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file;
      return new global.File([blob], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp', lastModified: file.lastModified });
    } catch (_) {
      return file;
    } finally {
      if (url) global.URL.revokeObjectURL(url);
    }
  }
  async function preparePhotos(files, onProgress = () => {}) {
    const result = [];
    for (const file of files) {
      if (!preparedPhotos.has(file)) preparedPhotos.set(file, preparePhoto(file).catch(() => file));
      result.push(await preparedPhotos.get(file));
      onProgress(result.length, files.length);
    }
    return result;
  }

  function upload(url, { body, timeout = 300000, onProgress = () => {} } = {}) {
    return new Promise((resolve) => {
      const xhr = new global.XMLHttpRequest();
      xhr.open('POST', url);
      xhr.timeout = timeout;
      xhr.upload.onprogress = (event) => onProgress(event.lengthComputable ? Math.min(100, Math.round(event.loaded / event.total * 100)) : null);
      xhr.upload.onload = () => onProgress(100);
      xhr.onload = () => {
        let data;
        try { data = JSON.parse(xhr.responseText); } catch (_) {
          data = { error: xhr.status === 413 ? 'Фото превышают лимит сервера. Уменьшите количество или размер фото.' : 'Сервер вернул некорректный ответ. Проверьте, появилась ли заявка, прежде чем отправлять повторно.' };
        }
        resolve({ ok: xhr.status >= 200 && xhr.status < 300 && typeof data === 'object' && data !== null, status: xhr.status, data });
      };
      const uncertain = () => resolve({ ok: false, status: 0, data: { error: 'Не получено подтверждение отправки. Проверьте соединение и список заявок перед повторной отправкой; фото и поля сохранены.' } });
      xhr.onerror = xhr.ontimeout = xhr.onabort = uncertain;
      xhr.send(body);
    });
  }

  global.ReportFormApi = {
    preparePhotos,
    upload,
    requestJson,
    requestJsonWithFallback,
    normalizeApiError,
  };
})(window);

