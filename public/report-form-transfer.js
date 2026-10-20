(function (global) {
  'use strict';
  var api = global.ReportFormApi;
  if (!api) return;
  var state = null, loading = null;
  async function transfers(key) {
    if (!state) {
      if (!loading) loading = api.loadTransfers();
      var result = await loading; state = result.ok && result.value || { requestKey: key, files: {} };
    }
    if (!state || state.requestKey !== key || !state.files || typeof state.files !== 'object' || Array.isArray(state.files)) state = { requestKey: key, files: {} };
    return state;
  }
  var clear = api.deleteDraft;
  api.deleteDraft = function () { state = null; loading = null; return clear(); };
  function chunk(url, blob, progress) {
    return new Promise(function (resolve) {
      var xhr = new global.XMLHttpRequest(), idle, finished = false;
      function resetIdle() { clearTimeout(idle); idle = setTimeout(function () { xhr.abort(); }, 45000); }
      function done(result) { if (finished) return; finished = true; clearTimeout(idle); resolve(result); }
      xhr.onload = function () { var data; try { data = JSON.parse(xhr.responseText); } catch (_) { data = {}; } done({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data: data }); };
      xhr.onerror = xhr.ontimeout = xhr.onabort = function () { done({ ok: false, status: 0, data: {} }); };
      try {
        xhr.open('POST', url); xhr.timeout = 120000; xhr.setRequestHeader('Content-Type', 'application/octet-stream');
        var headers = api.clientHeaders ? api.clientHeaders() : {}; Object.keys(headers).forEach(function (name) { xhr.setRequestHeader(name, headers[name]); });
        if (xhr.upload) xhr.upload.onprogress = function (event) { if (finished) return; resetIdle(); progress(event.loaded || 0); };
        resetIdle(); xhr.send(blob);
      } catch (_) { done({ ok: false, status: 0, data: {} }); }
    });
  }
  async function available(url, options) {
    var result;
    for (var attempt = 0; attempt < 3; attempt++) {
      result = await api.requestJson(url, options);
      if (result.status !== 409) return result;
      if (attempt < 2) await new Promise(function (resolve) { setTimeout(resolve, [400, 1200][attempt]); });
    }
    return result;
  }
  function failed(result) { return { ok: false, status: result.status || 0, data: Object.assign({ code: 'UPLOAD_PAUSED', error: 'Загрузка фото приостановлена. Продолжим с сохранённого места после восстановления соединения.' }, result.data || {}) }; }
  function needsMultipart(result) {
    return !result.ok && ([404, 405, 501].indexOf(result.status) !== -1 || (result.data && result.data.fallbackAllowed === true) || (result.status === 503 && result.data && ['Не удалось обработать фото. Повторите позже.','Очередь загрузок заполнена. Повторите позже.'].indexOf(result.data.error) !== -1));
  }
  api.uploadResumable = async function (url, options) {
    var body = options.body;
    if (!body || typeof body.entries !== 'function') return api.upload(url, options);
    api.ensureAttempt(body);
    var fields = {}, parts = [];
    Array.from(body.entries()).forEach(function (pair) { if (typeof pair[1] === 'string') fields[pair[0]] = pair[1]; else parts.push({ fieldname: pair[0], file: pair[1] }); });
    if (parts.some(function (part) { return typeof part.file.slice !== 'function'; })) return api.upload(url, options);
    var saved = await transfers(fields.requestKey), refs = [], expired = {}, completed = 0, total = parts.reduce(function (sum, part) { return sum + part.file.size; }, 0);
    async function multipart() {
      var cleanup = Array.isArray(saved.cleanupRefs) ? saved.cleanupRefs.filter(function(ref){return ref&&typeof ref.token==='string'&&/^[a-f0-9]{48}$/.test(ref.token);}) : [];
      Object.keys(saved.files).forEach(function (id) { var token=saved.files[id]&&saved.files[id].token; if (/^[a-f0-9]{48}$/.test(token||'')&&!cleanup.some(function(ref){return ref.token===token;})) cleanup.push({token:token}); });
      saved.cleanupRefs=cleanup.slice(0,8);saved.multipart = true; saved.files = {}; await api.saveTransfers(saved);
      if (options.onFallback) options.onFallback();
      var result=await api.upload(url, options);
      if(result.ok&&result.data&&result.data.success&&saved.cleanupRefs.length){
        void api.requestJson('/api/public/report-form/uploads/discard',{method:'POST',body:{requestKey:fields.requestKey,uploadedPhotos:saved.cleanupRefs},timeout:5000}).catch(function(){});
        saved.cleanupRefs=[];
      }
      return result;
    }
    if (saved.multipart) return multipart();
    files: for (var index = 0; index < parts.length; index++) {
      var part = parts[index], id = part.fieldname + ':' + index + ':' + api.photoId(part.file), entry = saved.files[id];
      if (entry && (typeof entry.token !== 'string' || !/^[a-f0-9]{48}$/.test(entry.token) || !entry.blob || typeof entry.blob.slice !== 'function' || !Number.isSafeInteger(entry.blob.size) || entry.blob.size < 1)) { delete saved.files[id]; entry = null; }
      var blob = entry && entry.blob || part.file;
      if (!entry) {
        var created = await available('/api/public/report-form/uploads', { method: 'POST', body: { requestKey: fields.requestKey, name: blob.name || part.file.name, size: blob.size, type: blob.type }, timeout: 15000 });
        // During a rolling deployment an older server may only support multipart.
        if (needsMultipart(created)) return multipart();
        if (!created.ok) return failed(created);
        if (!created.data || !/^[a-f0-9]{48}$/.test(created.data.token || '')) return failed({});
        entry = saved.files[id] = { token: created.data.token, blob: blob, name: blob.name || part.file.name };
        await api.saveTransfers(saved);
      }
      var status = await available('/api/public/report-form/uploads/' + encodeURIComponent(entry.token), { timeout: 10000 });
      if (status.status === 410) { if ((expired[id] = (expired[id] || 0) + 1) > 2) return failed(status); delete saved.files[id]; await api.saveTransfers(saved); index--; continue; }
      if (needsMultipart(status)) return multipart();
      if (!status.ok) return failed(status);
      if (!status.data || Number(status.data.size) !== blob.size) return failed({});
      var offset = Number(status.data.offset), failures = 0;
      while (offset < blob.size) {
        if (!Number.isSafeInteger(offset) || offset < 0) return failed({});
        var end = Math.min(blob.size, offset + 256 * 1024);
        var result = await chunk('/api/public/report-form/uploads/' + encodeURIComponent(entry.token) + '/chunk?offset=' + offset, blob.slice(offset, end), function (loaded) {
          if (options.onProgress) options.onProgress(Math.min(99, Math.floor((completed + offset + loaded) / Math.max(total, 1) * 100)), { index: index + 1, count: parts.length, bytes: total });
        });
        if (needsMultipart(result)) return multipart();
        if (result.status === 410) { if ((expired[id] = (expired[id] || 0) + 1) > 2) return failed(result); delete saved.files[id]; await api.saveTransfers(saved); index--; continue files; }
        var next = result.ok && result.data ? Number(result.data.offset) : offset;
        if (result.ok && Number.isSafeInteger(next) && next > offset && next <= blob.size) { offset = next; failures = 0; continue; }
        if (result.ok) return failed({}); // Invalid acknowledgements are retried through the bounded queue.
        if ((result.status && result.status < 500 && [408, 409].indexOf(result.status) === -1) || ++failures > 3 || (global.navigator && global.navigator.onLine === false)) return failed(result);
        await new Promise(function (resolve) { setTimeout(resolve, [500, 1500, 3500][failures - 1]); });
        var confirmed = await available('/api/public/report-form/uploads/' + encodeURIComponent(entry.token), { timeout: 10000 });
        if (confirmed.status === 410) { if ((expired[id] = (expired[id] || 0) + 1) > 2) return failed(confirmed); delete saved.files[id]; await api.saveTransfers(saved); index--; continue files; }
        if (needsMultipart(confirmed)) return multipart();
        if (!confirmed.ok) return failed(confirmed);
        if (!confirmed.data || Number(confirmed.data.size) !== blob.size) return failed({});
        offset = Number(confirmed.data.offset);
      }
      if (!Number.isSafeInteger(offset) || offset !== blob.size) return failed({});
      refs.push({ token: entry.token, fieldname: part.fieldname }); completed += blob.size;
    }
    if (options.onProgress) options.onProgress(100);
    var finalResult = await api.upload(url, { body: body, requestBody: JSON.stringify(Object.assign({}, fields, { uploadedPhotos: refs })), contentType: 'application/json', timeout: options.timeout, onRecover: options.onRecover });
    if (needsMultipart(finalResult)) return multipart();
    if (finalResult.status === 410 && (options.stageRestarts || 0) < 1) { saved.files = {}; await api.saveTransfers(saved); return api.uploadResumable(url, Object.assign({}, options, { stageRestarts: 1 })); }
    return finalResult;
  };
})(window);
