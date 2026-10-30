(function initReportFormApi(global){
  var reportClient = '';
  try { reportClient = global.localStorage.getItem('report-form:client') || ''; } catch (_) {}
  if (!/^[a-f0-9]{32}$/.test(reportClient)) reportClient = 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'.replace(/x/g, function () { return Math.floor(Math.random() * 16).toString(16); });
  try { global.localStorage.setItem('report-form:client', reportClient); } catch (_) {}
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
    options = Object.assign({}, options, { headers: Object.assign({ 'X-Report-Client': reportClient }, options.headers || {}) });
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

  let preparedPhotos = new WeakMap();
  const photoIds = new WeakMap();
  const restoredPhotoFiles = new WeakSet();
  let slowMode = false;
  try { slowMode = global.localStorage.getItem('report-form:slow') === 'true' || Boolean(global.navigator && global.navigator.connection && global.navigator.connection.saveData); } catch (_) {}
  function photoId(file) { if (!photoIds.has(file)) photoIds.set(file, 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))); return photoIds.get(file); }
  function setSlowMode(value) { slowMode = Boolean(value); preparedPhotos = new WeakMap(); photoQueue.splice(0).forEach(entry => finishQueuedPhoto(entry, entry.file)); try { global.localStorage.setItem('report-form:slow', String(slowMode)); } catch (_) {} }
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
    const deadline = Date.now() + budgetMs;
    // Small IndexedDB-backed Files can stall Firefox's multipart serializer.
    // Materialize only restored small files, one at a time, within the existing
    // preparation budget; keep chosen originals and large photo memory bounded.
    if (restoredPhotoFiles.has(file) && file.size < 512 * 1024 && typeof file.arrayBuffer === 'function' && typeof global.File === 'function') {
      try {
        const bytes = await photoStep((resolve, reject) => file.arrayBuffer().then(resolve, reject), deadline);
        const copy = new global.File([bytes], file.name || 'photo', { type: file.type, lastModified: file.lastModified });
        photoIds.set(copy, photoId(file)); file = copy;
      } catch (_) { return file; }
    }
    if (file.size < 512 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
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
      const scale = Math.min(1, (slowMode ? 1920 : 2560) / Math.max(width, height));
      canvas = global.document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context || !canvas.toBlob) return file;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await photoStep(resolve => canvas.toBlob(resolve, 'image/webp', slowMode ? 0.82 : 0.88), deadline);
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
    photoIds.set(result, photoId(entry.file));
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

  // IndexedDB stores blobs separately from localStorage. Every write is ordered,
  // bounded, and acknowledged only when its transaction commits.
  var draftQueue = Promise.resolve(), draftUnavailableUntil = 0, lastStoredPhotos = null, lastStoredPhotoSet = '';
  function draftStorage(mode, key, value) {
    var work = function () { return new Promise(function (resolve) {
      if (Date.now() < draftUnavailableUntil && mode !== 'delete' && mode !== 'clear') return resolve({ ok: false });
      var db, transaction, done = false, output;
      var timer = setTimeout(function () { if (transaction) try { transaction.abort(); } catch (_) {} finish(false); }, 3000);
      function finish(ok) {
        if (done) return;
        done = true; clearTimeout(timer); if (db) db.close();
        if (ok && mode === 'putDraft') { lastStoredPhotos = value.files; lastStoredPhotoSet = value.photoSet; }
        if (ok && mode === 'clear') { lastStoredPhotos = null; lastStoredPhotoSet = ''; }
        draftUnavailableUntil = ok ? 0 : Date.now() + 30000;
        resolve({ ok: ok, value: output });
      }
      try {
        if (!global.indexedDB) return finish(false);
        var open = global.indexedDB.open('report-form-recovery', 1);
        open.onupgradeneeded = function () { if (!open.result.objectStoreNames.contains('state')) open.result.createObjectStore('state'); };
        open.onerror = open.onblocked = function () { finish(false); };
        open.onsuccess = function () {
          db = open.result; if (done) { db.close(); return; }
          try {
            transaction = db.transaction('state', mode === 'get' || mode === 'getDraft' ? 'readonly' : 'readwrite');
            var store = transaction.objectStore('state');
            if (mode === 'putDraft') {
              var samePhotos = lastStoredPhotos && value.files.length === lastStoredPhotos.length && value.files.every(function (file, index) { return file === lastStoredPhotos[index]; });
              value.photoSet = samePhotos ? lastStoredPhotoSet : Date.now() + ':' + Math.random().toString(36).slice(2);
              value.draft.photoSet = value.photoSet; value.photos.photoSet = value.photoSet;
              store.put(value.draft, 'draft');
              // Another tab may have replaced the shared draft since our last write.
              var currentSet = store.get('photoSet');
              currentSet.onsuccess = function () {
                try { if (currentSet.result !== value.photoSet) { store.put(value.photos, 'photos'); store.put(value.photoSet, 'photoSet'); } }
                catch (_) { try { transaction.abort(); } catch (_ignored) {} finish(false); }
              };
            } else if (mode === 'getDraft') {
              output = {};
              ['draft', 'photos', 'attempt', 'pending'].forEach(function (name) { var request = store.get(name); request.onsuccess = function () { output[name] = request.result; }; });
            } else {
              var request = mode === 'get' ? store.get(key) : mode === 'put' ? store.put(value, key) : mode === 'clear' ? (['draft', 'photos', 'photoSet', 'attempt', 'transfers', 'pending'].forEach(function (name) { store.delete(name); }), store.delete('pending')) : store.delete(key);
              request.onsuccess = function () { output = request.result; };
            }
            transaction.oncomplete = function () { finish(true); };
            transaction.onerror = transaction.onabort = function () { finish(false); };
          } catch (_) { finish(false); }
        };
      } catch (_) { finish(false); }
    }); };
    var result = draftQueue.then(work, work);
    draftQueue = result.then(function () {}, function () {});
    return result;
  }
  function storedPhoto(file) { return { id: photoId(file), blob: file, name: file.name || 'photo', lastModified: file.lastModified || 0 }; }
  function restoredPhoto(record) {
    if (!record || !record.blob || typeof record.blob.size !== 'number') return null;
    try { if (typeof global.File === 'function') { var file = new global.File([record.blob], record.name, { type: record.blob.type, lastModified: record.lastModified }); if (/^[a-f0-9]{32}$/.test(record.id || '')) photoIds.set(file, record.id); restoredPhotoFiles.add(file); return file; } } catch (_) {}
    var blob = record.blob; restoredPhotoFiles.add(blob); if (/^[a-f0-9]{32}$/.test(record.id || '')) photoIds.set(blob, record.id);
    try { Object.defineProperty(blob, 'name', { value: record.name, configurable: true }); Object.defineProperty(blob, 'lastModified', { value: record.lastModified, configurable: true }); } catch (_) {}
    return blob;
  }
  function saveDraft(snapshot) {
    var photos = snapshot.photos || [], survey = snapshot.surveyPhotos || {};
    return draftStorage('putDraft', null, { draft: { savedAt: snapshot.savedAt, fields: snapshot.fields },
      files: [photos.length].concat(photos, ['entrance', 'station', 'competitor'].map(function (key) { return survey[key] || null; })),
      photos: { photos: photos.map(storedPhoto), surveyPhotos: Object.fromEntries(Object.entries(survey).filter(function (pair) { return pair[1]; }).map(function (pair) { return [pair[0], storedPhoto(pair[1])]; })) } });
  }
  async function loadDraft() {
    var previousAttempt = activeAttempt;
    var result = await draftStorage('getDraft'), records = result.value || {}, snapshot = records.draft, photos = records.photos || {};
    if (snapshot && photos.photoSet !== snapshot.photoSet) photos = {};
    if (!result.ok || !snapshot) return null;
    if (!snapshot.savedAt || Date.now() - snapshot.savedAt > 7 * 86400000) { await deleteDraft(); return null; }
    if (validAttempt(records.attempt) && activeAttempt === previousAttempt) activeAttempt = records.attempt;
    return { savedAt: snapshot.savedAt, fields: snapshot.fields, pending: records.pending, photos: (Array.isArray(photos.photos) ? photos.photos : []).map(restoredPhoto).filter(Boolean),
      surveyPhotos: Object.fromEntries(Object.entries(photos.surveyPhotos || {}).map(function (pair) { return [pair[0], restoredPhoto(pair[1])]; }).filter(function (pair) { return pair[1]; })) };
  }
  function deleteDraft() { return draftStorage('clear'); }

  function validAttempt(value) { return value && typeof value.signature === 'string' && typeof value.key === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value.key); }
  var activeAttempt = null;
  function attemptSignature(body) {
    return JSON.stringify(['city', 'fio', 'machineNumber', 'category', 'description', 'online', 'offlineReason', 'surveyVersion', 'surveyAnswers', 'surveyCompetitorInStationPhoto'].map(function(key) { return body.get(key); }));
  }
  function matchesAttempt(body) {
    try { if (!activeAttempt) activeAttempt = JSON.parse(global.localStorage.getItem('report-form:attempt') || 'null'); } catch (_) {}
    return Boolean(validAttempt(activeAttempt) && activeAttempt.signature === attemptSignature(body));
  }
  function prepareAttempt(body) {
    if (!body || typeof body.get !== 'function' || !body.get('machineNumber') || body.get('requestKey')) return;
    var signature = attemptSignature(body);
    try { if (!activeAttempt) activeAttempt = JSON.parse(global.localStorage.getItem('report-form:attempt') || 'null'); } catch (_) {}
    var reused = Boolean(validAttempt(activeAttempt) && activeAttempt.signature === signature);
    if (!reused) {
      var key = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) { var n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3 | 8)).toString(16); });
      activeAttempt = { signature: signature, key: key };
      try { global.localStorage.setItem('report-form:attempt', JSON.stringify(activeAttempt)); } catch (_) {}
      void draftStorage('put', 'attempt', activeAttempt);
    }
    body.append('requestKey', activeAttempt.key);
    return reused;
  }
  function clearAttempt(key) {
    if (key && (!activeAttempt || activeAttempt.key !== key)) return;
    void draftStorage('delete', 'attempt');
    activeAttempt = null;
    try { global.localStorage.removeItem('report-form:attempt'); } catch (_) {}
  }
  async function lookupAttempt(body) {
    var values = {};
    ['requestKey', 'city', 'fio', 'machineNumber', 'category', 'description', 'online', 'offlineReason', 'surveyVersion', 'surveyAnswers'].forEach(function(key) {
      var value = body.get(key); if (value !== null) values[key] = value;
    });
    var response = await requestJson('/api/public/report-form/attempt', { method: 'POST', body: values, timeout: 2500 });
    if (response.ok && response.data && response.data.success) clearAttempt(body.get('requestKey'));
    return response;
  }
  async function checkAttempt(body) {
    var reused = prepareAttempt(body);
    if (!reused) return null;
    var response = await lookupAttempt(body);
    if (response.ok && response.data && response.data.success) return response;
    if (response.status === 409) return response;
    return null; // unavailable checks never block the transactional upload path
  }
  function upload(url, { body, requestBody, contentType, timeout = 300000, onProgress = () => {}, onRecover = () => {} } = {}) {
    prepareAttempt(body);
    return new Promise((resolve) => {
      const xhr = new global.XMLHttpRequest();
      let handled = false;
      const finish = result => { if (handled) return; handled = true; resolve(result); };
      async function uncertain(code, message, status = 0) {
        if (handled) return; handled = true;
        const canCheck = body && typeof body.get === 'function' && body.get('requestKey');
        if (canCheck) {
          try { onRecover(); } catch (_) {}
          for (const pause of [0, 1000, 2500, 5000]) {
            if (global.navigator && global.navigator.onLine === false) break;
            if (pause) await new Promise(done => setTimeout(done, pause));
            const response = await lookupAttempt(body);
            if ((response.ok && response.data && response.data.success) || response.status === 409) { resolve(response); return; }
            if ([400, 404, 405, 429].includes(response.status)) break;
          }
        }
        resolve({ ok: false, status, data: { code, error: message + ' Не удалось получить подтверждение сохранения отчёта. При повторной отправке сначала проверим, принят ли отчёт.' } });
      }
      xhr.onload = () => {
        let data;
        try { data = JSON.parse(xhr.responseText); } catch (_) {
          if (xhr.status === 413) { finish({ ok: false, status: 413, data: { error: 'Фото превышают лимит сервера. Уменьшите количество или размер фото.' } }); return; }
          void uncertain('UPLOAD_INVALID_RESPONSE', 'Сервер вернул некорректный ответ.', xhr.status); return;
        }
        if (xhr.status >= 200 && xhr.status < 300 && (!data || typeof data !== 'object' || (!data.success && !data.error))) { void uncertain('UPLOAD_INVALID_RESPONSE', 'Сервер вернул ответ без подтверждения сохранения.', xhr.status); return; }
        if (xhr.status >= 200 && xhr.status < 300 && data && data.success) clearAttempt(body && typeof body.get === 'function' ? body.get('requestKey') : undefined);
        if (data && data.retryable === false) { finish({ ok: false, status: xhr.status, data }); return; }
        if (!xhr.status || xhr.status === 408 || xhr.status >= 500) { void uncertain('UPLOAD_SERVER_ERROR', 'Сервер временно недоступен или не завершил запрос.', xhr.status); return; }
        finish({ ok: xhr.status >= 200 && xhr.status < 300 && typeof data === 'object' && data !== null, status: xhr.status, data });
      };
      xhr.onerror = () => { void uncertain('UPLOAD_NETWORK_ERROR', 'Соединение с сервером прервано.'); };
      xhr.ontimeout = () => { void uncertain('UPLOAD_TIMEOUT', 'Истекло время ожидания ответа сервера.'); };
      xhr.onabort = () => { void uncertain('UPLOAD_ABORTED', 'Отправка была прервана браузером.'); };
      try {
        xhr.open('POST', url); xhr.timeout = timeout; if (typeof xhr.setRequestHeader === 'function') xhr.setRequestHeader('X-Report-Client', reportClient); if (contentType) xhr.setRequestHeader('Content-Type', contentType);
        if (xhr.upload) {
          xhr.upload.onprogress = event => onProgress(event.lengthComputable ? Math.min(100, Math.round(event.loaded / event.total * 100)) : null);
          xhr.upload.onload = () => onProgress(100);
        }
        xhr.send(requestBody === undefined ? body : requestBody);
      } catch (_) { void uncertain('UPLOAD_NETWORK_ERROR', 'Не удалось установить соединение с сервером.'); }
    });
  }

  global.ReportFormApi = {
    clientHeaders: () => ({ 'X-Report-Client': reportClient }),
    appendPhoto(body, field, file) { body.append(field, file, file.name || 'photo'); if (typeof body.getAll === 'function') { var files = body.getAll(field); photoIds.set(files[files.length - 1], photoId(file)); } },
    saveDraft, loadDraft, deleteDraft, photoId, setSlowMode, getSlowMode: () => slowMode,
    saveTransfers: value => draftStorage('put', 'transfers', value),
    loadTransfers: () => draftStorage('get', 'transfers'),
    setPending: value => draftStorage('put', 'pending', value),
    ensureAttempt: prepareAttempt,
    cacheConfig: value => draftStorage('put', 'config', { value, savedAt: Date.now() }),
    async cachedConfig() { const result = await draftStorage('get', 'config'); return result.ok && result.value && Date.now() - result.value.savedAt < 7 * 86400000 ? result.value.value : null; },
    resetAttempt: clearAttempt,
    checkAttempt, matchesAttempt,
    prewarmPhotos,
    preparePhotos,
    upload,
    requestJson,
    requestJsonWithFallback,
    normalizeApiError,
  };
})(window);

