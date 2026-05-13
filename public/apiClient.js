window.apiClient = {
  async json(url, { method = 'GET', body, timeout = 15000, headers = {} } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Ошибка ${response.status}`);
      return data;
    } finally {
      clearTimeout(timer);
    }
  }
  ,
  get(url, options = {}) { return this.json(url, { ...options, method: 'GET' }); },
  post(url, body, options = {}) { return this.json(url, { ...options, method: 'POST', body }); }
};
