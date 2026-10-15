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
    let timer;
    try {
      const timeout = Number(options.timeout) > 0 ? Number(options.timeout) : 60000;
      const deadline = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Превышено время ожидания ответа сервера')), timeout);
      });
      const data = await Promise.race([global.apiClient.json(url, options), deadline]);
      return { ok: true, status: 200, data };
    } catch (error) {
      return normalizeApiError(error);
    } finally {
      clearTimeout(timer);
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
  const PHOTO_PREPARE_LIMIT_MS = 5000;
  const PHOTO_BATCH_LIMIT_MS = 15000;
  function photoStep(start, deadline) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return Promise.reject(new Error('photo preparation timeout'));
    let timer;
    return new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('photo preparation timeout')), remaining);
      start(resolve, reject);
    }).finally(() => clearTimeout(timer));
  }
  async function preparePhoto(file, budgetMs = PHOTO_PREPARE_LIMIT_MS) {
    if (file.size < 512 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
    const deadline = Date.now() + budgetMs;
    let url, image, canvas;
    try {
      // Header reads, image decoding and encoding share one per-file budget.
      if (file.type === 'image/webp') {
        if (!file.slice(0, 32).arrayBuffer) return file;
        const bytes = new Uint8Array(await photoStep((resolve, reject) => file.slice(0, 32).arrayBuffer().then(resolve, reject), deadline));
        if (bytes[12] === 86 && bytes[13] === 80 && bytes[14] === 56 && bytes[15] === 88 && (bytes[20] & 2)) return file;
      }
      if (typeof global.Image !== 'function' || !global.URL?.createObjectURL) return file;
      url = global.URL.createObjectURL(file);
      image = new global.Image();
      await photoStep((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('decode failed'));
        image.src = url;
      }, deadline);
      const width = image.naturalWidth, height = image.naturalHeight;
      if (!width || !height || width * height > 100000000) return file;
      const scale = Math.min(1, 2560 / Math.max(width, height));
      canvas = global.document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context || !canvas.toBlob) return file;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await photoStep(resolve => canvas.toBlob(resolve, 'image/webp', 0.88), deadline);
      if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file;
      return new global.File([blob], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp', lastModified: file.lastModified });
    } catch (_) {
      return file;
    } finally {
      if (image) { image.onload = image.onerror = null; image.src = ''; }
      if (canvas) canvas.width = canvas.height = 0;
      if (url) global.URL.revokeObjectURL(url);
    }
  }
  async function preparePhotos(files, onProgress = () => {}) {
    const result = [];
    const deadline = Date.now() + PHOTO_BATCH_LIMIT_MS;
    onProgress(0, files.length);
    for (const file of files) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) result.push(file);
      else {
        if (!preparedPhotos.has(file)) preparedPhotos.set(file, preparePhoto(file, Math.min(PHOTO_PREPARE_LIMIT_MS, remaining)).catch(() => file));
        result.push(await photoStep((resolve, reject) => preparedPhotos.get(file).then(resolve, reject), deadline).catch(() => file));
      }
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

