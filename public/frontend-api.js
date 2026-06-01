(function initFrontendApi(global){
  async function safeJson(response) {
    const text = await response.text();
    try { return text ? JSON.parse(text) : {}; } catch { return { raw: text }; }
  }

  async function request(url, options = {}) {
    const response = await fetch(url, options);
    const data = await safeJson(response);
    return { ok: response.ok, status: response.status, data };
  }

  async function getJson(url) {
    const result = await request(url);
    if (!result.ok) throw new Error(result.data?.error || `HTTP ${result.status}`);
    return result.data;
  }

  global.AppApi = { safeJson, request, getJson };
})(window);
