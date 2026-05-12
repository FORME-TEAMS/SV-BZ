(function initReportFormApi(global){
  async function safeJson(response) {
    const text = await response.text();
    try { return text ? JSON.parse(text) : {}; } catch { return { raw: text }; }
  }

  async function requestJson(url, options = {}) {
    const response = await fetch(url, options);
    const data = await safeJson(response);
    return { ok: response.ok, status: response.status, data };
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

  global.ReportFormApi = {
    safeJson,
    requestJson,
    requestJsonWithFallback,
  };
})(window);
