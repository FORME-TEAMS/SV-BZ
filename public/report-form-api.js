(function initReportFormApi(global){
  function normalizeApiError(error) {
    return {
      ok: false,
      status: Number((error && error.status) || 0),
      data: (error && error.data) || { error: (error && error.message) || 'Ошибка запроса' }
    };
  }

  function requestJsonViaXhr(url, options, timeout) {
    return new Promise(resolve => {
      const xhr = new global.XMLHttpRequest();
      xhr.open(options.method || 'GET', url, true);
      xhr.timeout = timeout;
      Object.entries(options.headers || {}).forEach(([name, value]) => xhr.setRequestHeader(name, value));
      let body = options.body;
      if (body && typeof body !== 'string' && !(typeof global.FormData === 'function' && body instanceof global.FormData)) {
        xhr.setRequestHeader('Content-Type', 'application/json'); body = JSON.stringify(body);
      }
      xhr.onload = () => {
        let data;
        try { data = JSON.parse(xhr.responseText); }
        catch (_) { return resolve({ ok: false, status: xhr.status, data: { error: 'Сервер вернул некорректный ответ' } }); }
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data });
      };
      const failed = () => resolve({ ok: false, status: 0, data: { error: 'Не удалось получить ответ сервера. Проверьте соединение.' } });
      xhr.onerror = xhr.ontimeout = xhr.onabort = failed;
      xhr.send(body === undefined ? null : body);
    });
  }
  async function requestJson(url, options = {}) {
    let timer;
    try {
      const timeout = Number(options.timeout) > 0 ? Number(options.timeout) : 60000;
      const deadline = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Превышено время ожидания ответа сервера')), timeout);
      });
      const canFetch = global.apiClient && typeof global.apiClient.json === 'function' && typeof global.fetch === 'function' && typeof global.AbortController === 'function';
      if (!canFetch) return await Promise.race([requestJsonViaXhr(url, options, timeout), deadline]);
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
  const photoQueue = [];
  let activePhoto = null;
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
      if (typeof global.Image !== 'function' || !global.URL || typeof global.URL.createObjectURL !== 'function') return file;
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
      if (image) { image.onload = image.onerror = null; try { image.src = ''; } catch (_) {} }
      if (canvas) canvas.width = canvas.height = 0;
      if (url) global.URL.revokeObjectURL(url);
    }
  }
  function finishQueuedPhoto(entry, result) {
    entry.state = 'done';
    entry.resolve(result);
  }
  function runPhotoQueue() {
    if (activePhoto) return;
    let entry;
    while ((entry = photoQueue.shift())) {
      if (entry.state !== 'queued') continue;
      if (Date.now() >= entry.deadline) {
        preparedPhotos.delete(entry.file);
        finishQueuedPhoto(entry, entry.file);
        continue;
      }
      activePhoto = entry; entry.state = 'running';
      const budget = Math.min(PHOTO_PREPARE_LIMIT_MS, entry.deadline - Date.now());
      preparePhoto(entry.file, budget).then(result => finishQueuedPhoto(entry, result), () => finishQueuedPhoto(entry, entry.file))
        .then(() => { activePhoto = null; runPhotoQueue(); });
      return;
    }
  }
  function queuedPhoto(file, deadline = Infinity) {
    let entry = preparedPhotos.get(file);
    if (!entry) {
      entry = { file, deadline, state: 'queued' };
      entry.promise = new Promise(resolve => { entry.resolve = resolve; });
      preparedPhotos.set(file, entry);
      photoQueue.push(entry);
    } else if (entry.state === 'queued' || entry.state === 'running') entry.deadline = Math.min(entry.deadline, deadline);
    return entry;
  }
  function prewarmPhotos(files) {
    const selected = new Set(files);
    // Drop removed/replaced photos before their decode starts.
    for (let i = photoQueue.length - 1; i >= 0; i--) {
      const entry = photoQueue[i];
      if (!selected.has(entry.file) && entry.deadline === Infinity) {
        photoQueue.splice(i, 1); preparedPhotos.delete(entry.file); finishQueuedPhoto(entry, entry.file);
      }
    }
    selected.forEach(file => queuedPhoto(file));
    runPhotoQueue();
  }
  async function preparePhotos(files, onProgress = () => {}) {
    const result = [];
    const deadline = Date.now() + PHOTO_BATCH_LIMIT_MS;
    onProgress(0, files.length);
    const entries = files.map(file => queuedPhoto(file, deadline));
    runPhotoQueue();
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      const remaining = deadline - Date.now();
      if (remaining <= 0) result.push(file);
      else {
        result.push(await photoStep((resolve, reject) => entries[index].promise.then(resolve, reject), deadline).catch(() => file));
      }
      onProgress(result.length, files.length);
    }
    return result;
  }

  var activeAttempt = null;
  function prepareAttempt(body) {
    if (!body || typeof body.get !== 'function' || !body.get('machineNumber') || body.get('requestKey')) return;
    var signature = JSON.stringify(['city', 'fio', 'machineNumber', 'category', 'description', 'online', 'offlineReason', 'surveyVersion', 'surveyAnswers', 'surveyCompetitorInStationPhoto'].map(function(key) { return body.get(key); }));
    try { if (!activeAttempt) activeAttempt = JSON.parse(global.localStorage.getItem('report-form:attempt') || 'null'); } catch (_) {}
    var reused = Boolean(activeAttempt && activeAttempt.signature === signature);
    if (!reused) {
      var key = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) { var n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3 | 8)).toString(16); });
      activeAttempt = { signature: signature, key: key };
      try { global.localStorage.setItem('report-form:attempt', JSON.stringify(activeAttempt)); } catch (_) {}
    }
    body.append('requestKey', activeAttempt.key);
    return reused;
  }
  function clearAttempt() {
    activeAttempt = null;
    try { global.localStorage.removeItem('report-form:attempt'); } catch (_) {}
  }
  async function checkAttempt(body) {
    if (!prepareAttempt(body)) return null;
    var values = {};
    ['requestKey', 'city', 'fio', 'machineNumber', 'category', 'description', 'online', 'offlineReason', 'surveyVersion', 'surveyAnswers'].forEach(function(key) {
      var value = body.get(key); if (value !== null) values[key] = value;
    });
    var response = await requestJson('/api/public/report-form/attempt', { method: 'POST', body: values, timeout: 2500 });
    if (response.ok && response.data && response.data.success) { clearAttempt(); return response; }
    if (response.status === 409) return response;
    return null; // unavailable checks never block the transactional upload path
  }
  function upload(url, { body, timeout = 300000, onProgress = () => {} } = {}) {
    prepareAttempt(body);
    return new Promise((resolve) => {
      const xhr = new global.XMLHttpRequest();
      xhr.open('POST', url);
      xhr.timeout = timeout;
      if (xhr.upload) {
        xhr.upload.onprogress = (event) => onProgress(event.lengthComputable ? Math.min(100, Math.round(event.loaded / event.total * 100)) : null);
        xhr.upload.onload = () => onProgress(100);
      }
      xhr.onload = () => {
        let data;
        try { data = JSON.parse(xhr.responseText); } catch (_) {
          data = { error: xhr.status === 413 ? 'Фото превышают лимит сервера. Уменьшите количество или размер фото.' : 'Сервер вернул некорректный ответ. Проверьте, появилась ли заявка, прежде чем отправлять повторно.' };
        }
        if (xhr.status >= 200 && xhr.status < 300 && data && data.success) clearAttempt();
        resolve({ ok: xhr.status >= 200 && xhr.status < 300 && typeof data === 'object' && data !== null, status: xhr.status, data });
      };
      const uncertain = () => resolve({ ok: false, status: 0, data: { error: 'Не получено подтверждение отправки. Проверьте соединение и список заявок перед повторной отправкой; фото и поля сохранены.' } });
      xhr.onerror = xhr.ontimeout = xhr.onabort = uncertain;
      xhr.send(body);
    });
  }

  global.ReportFormApi = {
    resetAttempt: clearAttempt,
    checkAttempt,
    prewarmPhotos,
    preparePhotos,
    upload,
    requestJson,
    requestJsonWithFallback,
    normalizeApiError,
  };
})(window);

