(function () {
  const MAX_SALARY_FILE_SIZE = 20 * 1024 * 1024;

  function validateSalaryFile(file) {
    if (!file) return { valid: false, message: 'Выберите CSV файл' };
    if (!/\.csv$/i.test(file.name || '')) return { valid: false, message: 'Пожалуйста, загрузите CSV файл' };
    if (file.size > MAX_SALARY_FILE_SIZE) return { valid: false, message: 'CSV файл должен быть не больше 20 МБ' };
    return { valid: true, message: '' };
  }

  function bindSalaryUploadArea(uploadArea, fileInput, onFile) {
    if (!uploadArea || !fileInput) return;
    uploadArea.setAttribute('tabindex', '0');
    uploadArea.setAttribute('role', 'button');
    uploadArea.setAttribute('aria-label', 'Выбрать CSV файл для расчета зарплаты');
    uploadArea.addEventListener('click', () => fileInput.click());
    uploadArea.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        fileInput.click();
      }
    });
    uploadArea.addEventListener('dragover', (event) => {
      event.preventDefault();
      uploadArea.classList.add('is-drag-over');
    });
    uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('is-drag-over'));
    uploadArea.addEventListener('drop', (event) => {
      event.preventDefault();
      uploadArea.classList.remove('is-drag-over');
      onFile(event.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', (event) => onFile(event.target.files[0]));
  }

  window.SalaryEvents = { MAX_SALARY_FILE_SIZE, validateSalaryFile, bindSalaryUploadArea };
})();
