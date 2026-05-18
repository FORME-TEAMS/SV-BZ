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

  global.ReportFormApi = {
    requestJson,
    requestJsonWithFallback,
    normalizeApiError,
  };
})(window);
