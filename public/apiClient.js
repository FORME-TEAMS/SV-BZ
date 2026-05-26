window.apiClient = {
  async json(url, { method = 'GET', body, timeout = 60000, headers = {}, ...fetchOptions } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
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
      if (error && error.name === 'AbortError') {
        throw new Error('Превышено время ожидания ответа сервера');
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  ,
  get(url, options = {}) { return this.json(url, { ...options, method: 'GET' }); },
  post(url, body, options = {}) { return this.json(url, { ...options, method: 'POST', body }); }
};
