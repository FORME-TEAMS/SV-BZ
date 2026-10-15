const PLACEMENT_SURVEY = {
  version: 1,
  questions: [
    { id: 'visibility', label: 'Заметность', title: 'Насколько заметна станция гостю от входа в локацию?', options: [
      { id: 'clear', label: 'Видна сразу, ничем не заслонена.' },
      { id: 'partial', label: 'Видна, только если повернуться или подойти ближе.' },
      { id: 'hidden', label: 'Приходится искать; скрыта мебелью или другими предметами.' }
    ] },
    { id: 'traffic', label: 'Расположение', title: 'Насколько проходное место у станции?', options: [
      { id: 'busy', label: 'Проходное место — большинство гостей проходит мимо или ожидает рядом.' },
      { id: 'some', label: 'Рядом бывает только часть гостей.' },
      { id: 'quiet', label: 'Людей рядом почти нет — место вне обычного маршрута гостей.' }
    ] },
    { id: 'accessibility', label: 'Доступность', title: 'Насколько удобно подойти и взять пауэрбанк?', options: [
      { id: 'free', label: 'Свободный подход, можно взять самостоятельно, не мешая другим.' },
      { id: 'restricted', label: 'Можно взять, но приходится протискиваться, тянуться или просить людей подвинуться.' },
      { id: 'staff', label: 'Нужно обращаться к персоналу, передвигать предметы или заходить в служебную зону.' }
    ] },
    { id: 'competition', label: 'Конкуренция', title: 'Есть ли конкуренты и как расположена станция относительно них?', options: [
      { id: 'none', label: 'Конкурентов нет.' },
      { id: 'better', label: 'Конкуренты есть, наша станция заметнее и не менее доступна.' },
      { id: 'equal', label: 'Конкуренты есть, заметность и доступность одинаковы.' },
      { id: 'worse', label: 'Конкурент заметнее или доступнее нашей станции.' }
    ] },
    { id: 'physical_condition', label: 'Физическое состояние', title: 'Как установлена станция и не мешает ли чужое оборудование?', options: [
      { id: 'good', label: 'Стоит ровно и устойчиво, не заслонена чужим оборудованием.' },
      { id: 'minor', label: 'Стоит немного криво или частично заслонена чужим оборудованием.' },
      { id: 'poor', label: 'Стоит неустойчиво или сильно заслонена чужим оборудованием.' }
    ] }
  ]
};
function readPlacementSurvey(raw, version) {
  if (raw === undefined && version === undefined) return null; // previously opened forms
  const invalid = message => { const error = new Error(message); error.status = 400; throw error; };
  if (String(version) !== String(PLACEMENT_SURVEY.version)) return invalid('Обновите форму: версия опроса изменилась.');
  let answers;
  try { answers = typeof raw === 'string' && raw.length <= 8192 ? JSON.parse(raw) : raw; }
  catch (_) { return invalid('Не удалось прочитать ответы опроса.'); }
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return invalid('Ответьте на вопросы об оценке размещения.');
  if (Object.keys(answers).length !== PLACEMENT_SURVEY.questions.length) return invalid('Ответьте на все пять вопросов об оценке размещения.');
  const responses = PLACEMENT_SURVEY.questions.map(question => {
    const choice = question.options.find(option => option.id === answers[question.id]);
    if (!choice) return invalid('Выберите ответ: ' + question.label + '.');
    return { id: question.id, label: question.label, question: question.title, answerId: choice.id, answerLabel: choice.label };
  });
  return { version: PLACEMENT_SURVEY.version, responses };
}
const SURVEY_PHOTO_FIELDS = { entrance: 'surveyEntrancePhoto', station: 'surveyStationPhoto', competitor: 'surveyCompetitorPhoto' };
function validateSurveyPhotos(survey, files = [], competitorInStationPhoto = false) {
  const grouped = Object.fromEntries(Object.entries(SURVEY_PHOTO_FIELDS).map(([key, field]) => [key, files.filter(file => file.fieldname === field)]));
  const invalid = message => { const error = new Error(message); error.status = 400; throw error; };
  if (!survey) {
    if (Object.values(grouped).some(group => group.length) || competitorInStationPhoto) invalid('Ответьте на вопросы об оценке размещения перед загрузкой фото опроса.');
    return null;
  }
  for (const key of ['entrance', 'station']) if (grouped[key].length !== 1) invalid(`Прикрепите фото ${key === 'entrance' ? '1: что видит гость от входа' : '2: наша станция'}.`);
  const hasCompetitor = survey.responses.find(answer => answer.id === 'competition')?.answerId !== 'none';
  if (!hasCompetitor && (grouped.competitor.length || competitorInStationPhoto)) invalid('Фото конкурента можно прикрепить только при ответе о наличии конкурента.');
  if (hasCompetitor && !competitorInStationPhoto && grouped.competitor.length !== 1) invalid('Прикрепите фото 3: станция конкурента, или отметьте, что она уже видна на фото 2.');
  if (grouped.competitor.length > 1) invalid('Можно прикрепить только одно фото конкурента.');
  return { files: Object.fromEntries(Object.entries(grouped).map(([key, group]) => [key, group[0]])), competitorInStationPhoto: hasCompetitor && competitorInStationPhoto };
}
module.exports = { PLACEMENT_SURVEY, readPlacementSurvey, SURVEY_PHOTO_FIELDS, validateSurveyPhotos };
