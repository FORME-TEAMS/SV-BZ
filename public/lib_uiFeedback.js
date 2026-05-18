window.UiFeedback = {
  showApiError(error, target) {
    const message = error?.message || String(error || 'Неизвестная ошибка');
    if (target) target.textContent = message;
    console.error('API error:', message);
    return message;
  },
  showSuccess(text, target) {
    if (target) target.textContent = text;
    return text;
  }
};
