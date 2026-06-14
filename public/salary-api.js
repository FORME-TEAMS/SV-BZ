(function () {
  async function uploadSalaryFile({ file, interval, fileType, city }) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('interval', interval);
    formData.append('fileType', fileType);
    if (city) formData.append('city', city);
    if (!window.apiClient?.json) throw new Error('API client is not loaded');
    const data = await window.apiClient.json('/api/salary/upload', { method: 'POST', body: formData, timeout: 60000 });
    if (data.success === false) {
      const error = new Error(data.error || 'Ошибка загрузки файла зарплаты');
      error.data = data;
      throw error;
    }
    return data;
  }

  function downloadSalaryReport(reportData) {
    if (!reportData) return false;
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
