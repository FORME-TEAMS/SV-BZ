(function () {
  function renderSalaryEmptyState(container, text = 'Загрузите CSV файл и нажмите «Рассчитать», чтобы увидеть результаты.') {
    if (container) container.innerHTML = `<div class="empty-state">${text}</div>`;
  }

  function renderSalaryErrorState(container, error) {
    if (container) container.innerHTML = `<div class="error-state">❌ Ошибка: ${error?.message || error || 'неизвестно'}</div>`;
  }

  function renderSalarySourceInfo(settings = {}, source = {}) {
    const updatedAt = source.updatedAt || settings.updatedAt || '';
    const updatedText = updatedAt ? ` · обновлено ${new Date(updatedAt).toLocaleString('ru-RU')}` : '';
    return `Источник ставок: ${source.source || 'настройки сервера'}${updatedText}`;
  }

  window.SalaryRender = { renderSalaryEmptyState, renderSalaryErrorState, renderSalarySourceInfo };
})();
