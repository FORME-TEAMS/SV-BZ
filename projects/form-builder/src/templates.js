const TEMPLATES = [
  {
    id: 'maintenance_request',
    title: 'Заявка на обслуживание',
    description: 'Быстрая форма для обращения по аппарату или точке.',
    successMessage: 'Заявка принята, скоро вернёмся с ответом.',
    fields: [
      { id: 'fio', type: 'text', label: 'ФИО', required: true },
      { id: 'phone', type: 'phone', label: 'Телефон', required: true },
      { id: 'machine', type: 'text', label: 'Номер аппарата', required: true },
      { id: 'problem', type: 'select', label: 'Тип проблемы', required: true, options: ['Не в сети', 'Нет питания', 'Нужна проверка', 'Другое'] },
      { id: 'comment', type: 'textarea', label: 'Комментарий' },
    ],
  },
  {
    id: 'employee_feedback',
    title: 'Опрос сотрудника',
    description: 'Сбор обратной связи после смены или задачи.',
    successMessage: 'Спасибо за обратную связь!',
    fields: [
      { id: 'fio', type: 'text', label: 'ФИО', required: true },
      { id: 'email', type: 'email', label: 'Email' },
      { id: 'rating', type: 'radio', label: 'Оценка', required: true, options: ['1', '2', '3', '4', '5'] },
      { id: 'comment', type: 'textarea', label: 'Что улучшить?' },
    ],
  },
  {
    id: 'nrp_check',
    title: 'Проверка NRP',
    description: 'Форма для фиксации причины и дальнейшего действия по NRP.',
    successMessage: 'NRP запись отправлена.',
    fields: [
      { id: 'fio', type: 'text', label: 'Кто проверил', required: true },
      { id: 'displayNumber', type: 'text', label: 'Номер аппарата', required: true },
      { id: 'reason', type: 'select', label: 'Причина', required: true, options: ['Отключили люди', 'Закрыто на выходных', 'Сломана розетка', 'Другое'] },
      { id: 'tracker', type: 'text', label: 'Ссылка на трекер' },
    ],
  },
];

function listTemplates() {
  return TEMPLATES.map((template) => ({ ...template, fields: template.fields.map((field) => ({ ...field, options: [...(field.options || [])] })) }));
}

function getTemplate(id) {
  return listTemplates().find((template) => template.id === id) || null;
}

module.exports = { listTemplates, getTemplate };
