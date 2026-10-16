window.apiClient = {
  async json(url, { method = 'GET', body, timeout = 60000, headers = {}, ...fetchOptions } = {}) {
    const controller = new AbortController();
    const externalSignal = fetchOptions.signal;
    const cancel = () => controller.abort();
    if (externalSignal) { if (externalSignal.aborted) cancel(); else externalSignal.addEventListener('abort', cancel, { once: true }); }
    const timer = setTimeout(() => controller.abort(), timeout);
    const finishSiteTask = !/^(GET|HEAD)$/i.test(method) && window.SiteUpdate ? window.SiteUpdate.beginTask() : () => {};
    try {
      const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
      const isStringBody = typeof body === 'string';
      const requestHeaders = isFormData ? { ...headers } : { 'Content-Type': 'application/json', ...headers };
      const response = await fetch(url, {
        ...fetchOptions,
        method,
        headers: requestHeaders,
        body: body ? (isFormData || isStringBody ? body : JSON.stringify(body)) : undefined,
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data.error || data.message || `Ошибка ${response.status}`);
        error.status = response.status;
        error.data = data;
        throw error;
      }
      return data;
    } catch (error) {
      if (error && error.name === 'AbortError' && !(externalSignal && externalSignal.aborted)) {
        throw new Error('Превышено время ожидания ответа сервера');
      }
      throw error;
    } finally {
      finishSiteTask();
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', cancel);
    }
  }
  ,
  get(url, options = {}) { return this.json(url, { ...options, method: 'GET' }); },
  post(url, body, options = {}) { return this.json(url, { ...options, method: 'POST', body }); }
};

// One bootstrap request shared by the menus and the page; API authorization is
// still checked independently on every protected operation.
(() => {
  const json = window.apiClient.json.bind(window.apiClient);
  let current = null;
  window.apiClient.json = function(url, options = {}) {
    if (url === '/api/logout' || url === '/api/login') current = null;
    if (url !== '/api/me' || options.signal || (options.method && options.method !== 'GET')) return json(url, options);
    if (!current || Date.now() - current.at > 15000) {
      const promise = json(url, options).catch(error => { current = null; throw error; });
      current = { at: Date.now(), promise };
    }
    return current.promise;
  };
})();
