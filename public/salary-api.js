(function () {
  async function uploadSalaryFile({ file, interval, fileType, city, onProgress = () => {} }) {
    const finishSiteTask = window.SiteUpdate ? window.SiteUpdate.beginTask() : () => {};
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('interval', interval);
      formData.append('fileType', fileType);
      if (city) formData.append('city', city);
      if (!window.apiClient?.json) throw new Error('API client is not loaded');
      const queued = await window.apiClient.json('/api/salary/jobs', { method: 'POST', body: formData, timeout: 60000 });
      const deadline = Date.now() + 8 * 60000;
      let data;
      while (Date.now() < deadline) {
        const job = await window.apiClient.json('/api/salary/jobs/' + encodeURIComponent(queued.jobId), { timeout: 15000, cache: 'no-store' });
        onProgress(job.progress || { percent: 0 });
        if (job.state === 'done' || job.state === 'failed') { data = job.result; break; }
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      if (!data) throw new Error('Расчёт ещё выполняется. Сохраните номер: ' + queued.jobId);
      if (data.resultUrl) data = await window.apiClient.json(data.resultUrl, { timeout: 30000, cache: 'no-store' });
      if (data.success === false) {
        const error = new Error(data.error || 'Ошибка загрузки файла зарплаты');
        error.data = data;
        throw error;
      }
      return data;
    } finally { finishSiteTask(); }
  }

  function downloadSalaryReport(reportData) {
    if (!reportData) return false;
    if (reportData.downloadUrl) { window.location.href = reportData.downloadUrl; return true; }
    if (reportData.csvData) {
      const blob = new Blob([reportData.csvData], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `salary_report_${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return true;
    }
    if (reportData.filename) {
      window.location.href = `/api/salary/download/${encodeURIComponent(reportData.filename)}`;
      return true;
    }
    return false;
  }

  window.SalaryApi = { uploadSalaryFile, downloadSalaryReport };
})();
