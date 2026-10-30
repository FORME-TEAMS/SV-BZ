// Исправленный URL - без /api
const API_BASE = ''; // legacy var

const CONFIG_ENDPOINTS = ['/api/public/report-form/config'];
const MACHINE_LOOKUP_ENDPOINT = '/api/public/report-form/machine-lookup';
const REPORT_FORM_DRAFT_KEY = 'report-form:draft:v2';
const SUBMIT_ENDPOINTS = ['/api/public/report-form/submit'];
const STATUS_ENDPOINT = '/api/public/report-form/status';
const MAX_REPORT_PHOTOS = 5;
const MAX_REPORT_PHOTO_SIZE = 50 * 1024 * 1024;
const REPORT_FORM_SUBMIT_TIMEOUT_MS = 5 * 60 * 1000;
const REPORT_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'];
const REPORT_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif'];
const REPORT_IPHONE_PHOTO_EXTENSIONS = ['.heic', '.heif'];
let offlineReasonOptions = ['Заведение закрылось', 'Закрылось на ремонт', 'Сломана розетка', 'Отключили люди', 'Закрыто на выходных'];
let categoryRules = {};
let draftRestored = false;
let resumableAvailable = false, formMaintenanceActive = false;
let pendingReport = null, pendingTimer = null, resumingQueuedReport = false;
let draftRevision = 0, draftSaveTimer = null, draftPhotosSaved = false;
let maintenanceSettings = { title: 'Форма отключена', message: 'На техническое обслуживание, скоро мы вернемся.', until: '' };
let currentMachineLookupItem = null;
let reportSubmitting = false;
let placementSurveyQuestions = [];
let placementSurveyState = { machine: '', status: 'empty' };
const placementSurveyRequests = new Map();
let placementSurveyExpiryTimer = null;
const previewPhotoUrls = [];

const rf = document.getElementById('rf');
const rfMaintenance = document.getElementById('rfMaintenance');
const rfHero = document.getElementById('rfHero');
const rfMaintenanceTitle = document.getElementById('rfMaintenanceTitle');
const rfMaintenanceMessage = document.getElementById('rfMaintenanceMessage');
const rfMaintenanceUntil = document.getElementById('rfMaintenanceUntil');
const msg = document.getElementById('msg');
const machine = document.getElementById('machine');
const comment = document.getElementById('comment');
const category = document.getElementById('category');
const fioSelect = document.getElementById('fioSelect');
const citySelect = document.getElementById('citySelect');
const photos = document.getElementById('photos');
const fileName = document.getElementById('fileName');
const retryConfig = document.getElementById('retryConfig');
const onlineTitle = document.getElementById('onlineTitle');
const onlineYes = document.getElementById('onlineYes');
const onlineNo = document.getElementById('onlineNo');
const onlineYesText = document.getElementById('onlineYesText');
const onlineNoText = document.getElementById('onlineNoText');
const offlineReasonField = document.getElementById('offlineReasonField');
const offlineReason = document.getElementById('offlineReason');
const machineLookupInfo = document.getElementById('machineLookupInfo');
const machineNumberHint = document.getElementById('machineNumberHint');
const categorySlaInfo = document.getElementById('categorySlaInfo');
const categoryHintInfo = document.getElementById('categoryHintInfo');
const draftRestoredNotice = document.getElementById('draftRestoredNotice');
const clearDraftNotice = document.getElementById('clearDraftNotice');
const photoPreviewList = document.getElementById('photoPreviewList');
const photoLabel = document.getElementById('photoLabel');
const commentLabel = document.getElementById('commentLabel');
const commentCounter = document.getElementById('commentCounter');
const commentTemplates = document.getElementById('commentTemplates');
const progressPercent = document.getElementById('rfProgressPercent');
const progressText = document.getElementById('rfProgressText');
const statusCheckId = document.getElementById('statusCheckId');
const statusCheckBtn = document.getElementById('statusCheckBtn');
const statusCheckResult = document.getElementById('statusCheckResult');
let selectedReportPhotos = [];

function setHidden(element, hidden) {
    if (!element) return;
    element.classList.toggle('is-hidden', Boolean(hidden));
}

function setMessage(text = '', type = '') {
    if (!msg) return;
    msg.textContent = text;
    msg.classList.remove('is-error', 'is-loading', 'is-success');
    if (type) msg.classList.add(`is-${type}`);
}

function fillSelect(select, placeholder, options) {
    select.replaceChildren();
    const placeholderOption = document.createElement('option');
    placeholderOption.value = '';
    placeholderOption.textContent = placeholder;
    select.appendChild(placeholderOption);

    options.forEach((item) => {
        const option = document.createElement('option');
        option.value = item;
        option.textContent = item;
        select.appendChild(option);
    });
}


function fillOfflineReasons(options = offlineReasonOptions) {
    offlineReasonOptions = [...new Set((options || []).map((item) => String(item || '').trim()).filter(Boolean))];
    if (!offlineReasonOptions.length) offlineReasonOptions = ['Заведение закрылось', 'Закрылось на ремонт', 'Сломана розетка'];
    fillSelect(offlineReason, 'Выберите причину', offlineReasonOptions);
}

function normalizeCategoryRule(rule = {}) {
    return {
        onlineTitle: String(rule.onlineTitle || '').trim(),
        positiveAnswer: String(rule.positiveAnswer || '').trim(),
        negativeAnswer: String(rule.negativeAnswer || '').trim(),
        photoLabel: String(rule.photoLabel || '').trim(),
        photoRequired: rule.photoRequired !== false,
        slaText: String(rule.slaText || '').trim(),
        slaHours: Number.isFinite(Number(rule.slaHours)) ? Number(rule.slaHours) : 0,
        slaByCity: rule.slaByCity && typeof rule.slaByCity === 'object' && !Array.isArray(rule.slaByCity) ? rule.slaByCity : {},
        commentRequiredWhenNegative: Boolean(rule.commentRequiredWhenNegative),
        negativeCommentPlaceholder: String(rule.negativeCommentPlaceholder || '').trim(),
        commentTemplates: Array.isArray(rule.commentTemplates) ? [...new Set(rule.commentTemplates.map((item) => String(item || '').trim()).filter(Boolean))].slice(0, 12) : [],
        offlineReasonRequired: rule.offlineReasonRequired !== false,
    };
}

function defaultCategoryRule(value = (category && category.value) || '') {
    if (isVoblerCategory(value)) return normalizeCategoryRule({ onlineTitle: 'Воблер обработан?', positiveAnswer: 'Обработан', negativeAnswer: 'Не обработан', photoLabel: 'Фото помещения', photoRequired: true, commentRequiredWhenNegative: true, negativeCommentPlaceholder: 'Укажите причину, почему воблер не обработан...', commentTemplates: ['Воблер обработан, фото прикреплено', 'Не смогли обработать: нет доступа в помещение', 'Не смогли обработать: точка закрыта'], offlineReasonRequired: false });
    if (isSimCategory(value)) return normalizeCategoryRule({ onlineTitle: 'СИМ заменена?', positiveAnswer: 'Заменили', negativeAnswer: 'Не заменили', photoLabel: 'Фото помещения', photoRequired: true, commentTemplates: ['СИМ заменена, связь восстановлена', 'СИМ не заменена: нет доступа', 'Нужна повторная проверка связи'], offlineReasonRequired: false });
    return normalizeCategoryRule({ onlineTitle: 'Аппарат в сети?', positiveAnswer: 'Да', negativeAnswer: 'Нет', photoLabel: 'Фото аппарата', photoRequired: true, commentTemplates: ['Аппарат не отвечает, нужна проверка на месте', 'Аппарат в сети, проблема не подтвердилась', 'Нет доступа к аппарату'], offlineReasonRequired: true });
}

function currentCategoryRule(value = (category && category.value) || '') {
    return normalizeCategoryRule(categoryRules[value] || defaultCategoryRule(value));
}

function formatSlaHours(hours) {
    const value = Number(hours || 0);
    if (!Number.isFinite(value) || value <= 0) return '';
    if (value < 24) return `${value} ч.`;
    const days = Math.ceil(value / 24);
    return `${days} дн.`;
}

function currentSlaText(rule = currentCategoryRule()) {
    const city = (citySelect && citySelect.value) || '';
    const cityText = (rule.slaByCity && rule.slaByCity[city]) || '';
    if (cityText) return cityText;
    if (rule.slaText) return rule.slaText;
    const formatted = formatSlaHours(rule.slaHours);
    return formatted ? `Ожидаемый срок обработки: ${formatted}` : '';
}


function normalizeHintText(value = '') {
    return String(value || '').toLowerCase().replace(/ё/g, 'е').trim();
}

function categoryOptionValues() {
    return Array.from((category && category.options) || []).map((option) => option.value).filter(Boolean);
}

function findCategoryByPatterns(patterns = []) {
    return categoryOptionValues().find((value) => patterns.some((pattern) => pattern.test(normalizeHintText(value)))) || '';
}

function categoryHintForMachine(item = {}) {
    const status = normalizeHintText(item.status);
    const dust = Number(item.dustPercent);
    if (status === 'not_responding') {
        const value = findCategoryByPatterns([/\bnrp\b/, /нрп/, /не\s*в\s*сети/, /offline/]);
        if (value) return { category: value, reason: 'аппарат не отвечает по данным vendings выбранного города' };
    }
    if (Number.isFinite(dust) && dust >= 100) {
        const value = findCategoryByPatterns([/заполн/, /полный/, /full/]);
        if (value) return { category: value, reason: 'заполненность 100%' };
    }
    if (Number.isFinite(dust) && dust <= 0) {
        const value = findCategoryByPatterns([/пуст/, /empty/, /нет\s*товар/]);
        if (value) return { category: value, reason: 'заполненность 0%' };
    }
    return null;
}

function hideCategoryHint() {
    if (!categoryHintInfo) return;
    categoryHintInfo.replaceChildren();
    categoryHintInfo.classList.add('is-hidden');
}

function renderCategoryHint(item = currentMachineLookupItem) {
    if (!categoryHintInfo) return;
    categoryHintInfo.replaceChildren();
    const hint = item ? categoryHintForMachine(item) : null;
    if (!hint || !hint.category || (category && category.value) === hint.category) {
        categoryHintInfo.classList.add('is-hidden');
        return;
    }
    const text = document.createElement('span');
    text.textContent = `Подсказка: возможно нужна категория “${hint.category}” — ${hint.reason}.`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rf-category-hint-btn';
    button.textContent = 'Выбрать категорию';
    button.addEventListener('click', () => {
        category.value = hint.category;

        updateVoblerMode();
        saveDraft();
        renderCategoryHint();
        showToast(`Категория “${hint.category}” выбрана`);
    });
    categoryHintInfo.append(text, button);
    categoryHintInfo.classList.remove('is-hidden');
}


function applyCommentTemplate(template = '') {
    if (!comment) return;
    const text = String(template || '').trim();
    if (!text) return;
    const current = comment.value.trim();
    comment.value = current ? `${current}\n${text}`.slice(0, 500) : text.slice(0, 500);
    updateCommentCounter();
    updateProgress();
    saveDraft();
    comment.focus();
}

function renderCommentTemplates() {
    if (!commentTemplates) return;
    const rule = currentCategoryRule();
    const templates = Array.isArray(rule.commentTemplates) ? rule.commentTemplates : [];
    commentTemplates.replaceChildren();
    if (!templates.length) {
        commentTemplates.classList.add('is-hidden');
        return;
    }
    const title = document.createElement('span');
    title.className = 'rf-comment-templates-title';
    title.textContent = 'Быстрый комментарий:';
    commentTemplates.appendChild(title);
    templates.forEach((template) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'rf-comment-template-btn';
        button.textContent = template;
        button.addEventListener('click', () => applyCommentTemplate(template));
        commentTemplates.appendChild(button);
    });
    commentTemplates.classList.remove('is-hidden');
}

function updateCategorySlaInfo() {
    if (!categorySlaInfo) return;
    const text = currentSlaText();
    categorySlaInfo.textContent = text;
    categorySlaInfo.classList.toggle('is-hidden', !text);
}


function setListsLoading() {
    setMaintenanceMode(false);
    fillSelect(citySelect, 'Загрузка городов...', []);
    fillSelect(fioSelect, 'Загрузка списка ФИО...', []);
    fillSelect(category, 'Загрузка категорий...', []);
    fillOfflineReasons([]);
    citySelect.disabled = true;
    fioSelect.disabled = true;
    category.disabled = true;
    setHidden(retryConfig, true);
    setMessage('⏳ Загружаем списки ФИО и категорий...', 'loading');
}

function setMaintenanceMode(disabled) {
    formMaintenanceActive = Boolean(disabled);
    if (rfMaintenanceTitle) rfMaintenanceTitle.textContent = maintenanceSettings.title || 'Форма отключена';
    if (rfMaintenanceMessage) rfMaintenanceMessage.textContent = maintenanceSettings.message || 'На техническое обслуживание, скоро мы вернемся.';
    if (rfMaintenanceUntil) rfMaintenanceUntil.textContent = maintenanceSettings.until ? `Плановое возобновление: ${new Date(maintenanceSettings.until).toLocaleString('ru-RU')}` : '';
    setHidden(rfMaintenance, !disabled);
    if (rfHero) rfHero.classList.toggle('is-hidden', Boolean(disabled));
    if (rf) rf.classList.toggle('is-hidden', Boolean(disabled));
}

function placementSurveyAnswers() {
    return Object.fromEntries(placementSurveyQuestions.map(question => [
        question.id, (document.querySelector(`input[name="survey_${question.id}"]:checked`) || {}).value || ''
    ]));
}
function restorePlacementSurvey(answers = {}) {
    placementSurveyQuestions.forEach(question => {
        document.querySelectorAll(`input[name="survey_${question.id}"]`).forEach(input => { input.checked = input.value === answers[question.id]; });
    });
}
function renderPlacementSurvey(survey) {
    const container = document.getElementById('placementSurveyQuestions');
    const section = document.getElementById('placementSurveySection');
    if (!container || !section) return;
    const previous = placementSurveyAnswers();
    placementSurveyQuestions = Array.isArray((survey && survey.questions)) ? survey.questions : [];
    container.replaceChildren();
    placementSurveyQuestions.forEach((question, index) => {
        const field = document.createElement('fieldset');
        field.className = 'rf-survey-question';
        const legend = document.createElement('legend');
        legend.textContent = `${index + 1}. ${question.title} (${question.label}) *`;
        field.appendChild(legend);
        question.options.forEach(option => {
            const label = document.createElement('label');
            label.className = 'rf-survey-choice';
            const input = document.createElement('input');
            input.type = 'radio'; input.name = `survey_${question.id}`; input.value = option.id; input.required = true;
            input.addEventListener('change', () => { updateSurveyPhotoRequirements(); saveDraft(); updateProgress(); });
            const text = document.createElement('span'); text.textContent = option.label;
            label.append(input, text); field.appendChild(label);
        });
        container.appendChild(field);
    });
    restorePlacementSurvey(previous);
    if (typeof updatePlacementSurveyVisibility === 'function') updatePlacementSurveyVisibility();
    else section.classList.toggle('is-hidden', !placementSurveyQuestions.length);
    updateSurveyPhotoRequirements();
}
function validatePlacementSurvey() {
    const answers = placementSurveyAnswers();
    if (typeof placementSurveyActive === 'function' && !placementSurveyActive()) return { valid: true, answers };
    const missing = placementSurveyQuestions.find(question => !question.options.some(option => option.id === answers[question.id]));
    if (missing) {
        const input = document.querySelector(`input[name="survey_${missing.id}"]`);
        focusReportField(input);
        setMessage(`✗ Выберите ответ: ${missing.label}`, 'error');
    }
    return { valid: !missing, answers };
}

function focusReportField(element) {
    if (!element) return;
    try { element.focus({ preventScroll: true }); } catch (_) { try { element.focus(); } catch (_ignored) {} }
    if (typeof element.scrollIntoView === 'function') {
        try { element.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        catch (_) { try { element.scrollIntoView(true); } catch (_ignored) {} }
    }
}
function placementSurveyActive() {
    // Also used by isolated compatibility tests without the page state.
    return placementSurveyQuestions.length > 0 && (typeof placementSurveyState === 'undefined'
        || ['required', 'unavailable'].includes(placementSurveyState.status));
}
function updatePlacementSurveyVisibility() {
    const active = placementSurveyActive();
    const section = document.getElementById('placementSurveySection');
    if (section) {
        section.classList.toggle('is-hidden', !active);
        section.querySelectorAll('input[type="radio"]').forEach(input => { input.disabled = !active; input.required = active; });
    }
    const notice = document.getElementById('placementSurveyStatus');
    if (notice) {
        const status = placementSurveyState.status;
        notice.dataset.state = status;
        notice.textContent = status === 'pending' ? 'Проверяем, заполнен ли опрос по этому аппарату…'
            : status === 'completed' ? 'Опрос по этому аппарату уже сохранён. Новый опрос и фото потребуются через 7 суток после последнего заполненного опроса.'
            : status === 'required' && placementSurveyState.lastSurveyAt ? 'Прошло 7 суток после последнего заполненного опроса. Ответьте заново и прикрепите новые фото опроса.'
            : status === 'unavailable' ? 'Не удалось проверить предыдущий опрос. Можно заполнить его сейчас или повторить проверку при отправке.' : '';
        notice.hidden = !notice.textContent;
    }
    updateSurveyPhotoRequirements();
    updateProgress();
}
function invalidatePlacementSurvey() {
    clearTimeout(placementSurveyExpiryTimer);
    const machineNumber = currentMachineNumberValue().toLowerCase();
    if (placementSurveyState.machine && placementSurveyState.machine !== machineNumber) {
        restorePlacementSurvey({}); resetSurveyPhotos();
    }
    placementSurveyState = { machine: machineNumber, status: machineNumber ? 'pending' : 'empty' };
    updatePlacementSurveyVisibility();
}
async function refreshPlacementSurveyStatus() {
    if (!placementSurveyQuestions.length) return;
    clearTimeout(placementSurveyExpiryTimer);
    const machineNumber = currentMachineNumberValue().toLowerCase();
    if (!machineNumber) { placementSurveyState = { machine: '', status: 'empty' }; updatePlacementSurveyVisibility(); return; }
    let entry = placementSurveyRequests.get(machineNumber);
    if (!entry || entry.expiresAt <= Date.now()) {
        entry = { requestedAt: Date.now(), expiresAt: Date.now() + 15000 };
        entry.promise = ReportFormApi.requestJson('/api/public/report-form/survey-status?' + new URLSearchParams({ machineNumber }), { timeout: 2500 });
        placementSurveyRequests.set(machineNumber, entry);
        if (placementSurveyRequests.size > 50) placementSurveyRequests.delete(placementSurveyRequests.keys().next().value);
    }
    placementSurveyState = { machine: machineNumber, status: 'pending' };
    updatePlacementSurveyVisibility();
    let response;
    try { response = await entry.promise; } catch (_) { response = { ok: false }; }
    if (machineNumber !== currentMachineNumberValue().toLowerCase()) return;
    const valid = response.ok && response.data && response.data.machineNumber === machineNumber && typeof response.data.completed === 'boolean';
    if (!valid) placementSurveyRequests.delete(machineNumber);
    // remainingMs comes from the server. Map it to this request's start time so
    // browser timezone/clock offsets and network latency cannot extend validity.
    const dueAt = valid && response.data.completed
        ? entry.requestedAt + (Number.isFinite(response.data.remainingMs) ? response.data.remainingMs : 15000) : 0;
    const remaining = Math.max(0, dueAt - Date.now());
    const completed = valid && response.data.completed;
    if (completed) {
        entry.expiresAt = Math.min(entry.expiresAt, dueAt);
        // Expire an open form at the boundary, including when its normal cache
        // lifetime would otherwise still cover these last seconds.
        placementSurveyExpiryTimer = setTimeout(() => {
            placementSurveyRequests.delete(machineNumber);
            if (!reportSubmitting && currentMachineNumberValue().toLowerCase() === machineNumber) void refreshPlacementSurveyStatus();
        }, remaining);
    }
    placementSurveyState = { machine: machineNumber, status: valid ? (completed ? 'completed' : 'required') : 'unavailable',
        lastSurveyAt: valid ? response.data.lastSurveyAt : null };
    updatePlacementSurveyVisibility();
}

function createReportPreviewUrl(file) {
    try { return typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : ''; }
    catch (_) { return ''; }
}
function releaseReportPreviewUrl(url) {
    try { if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url); } catch (_) {}
}

const surveyPhotoSlots = [
    { key: 'entrance', field: 'surveyEntrancePhoto', preview: 'surveyEntrancePreview', label: 'Фото 1. Что видит гость, когда входит' },
    { key: 'station', field: 'surveyStationPhoto', preview: 'surveyStationPreview', label: 'Фото 2. Наша станция' },
    { key: 'competitor', field: 'surveyCompetitorPhoto', preview: 'surveyCompetitorPreview', label: 'Фото 3. Станция конкурента' }
];
const selectedSurveyPhotos = {};
const surveyPreviewUrls = {};
function surveyHasCompetitor() {
    return ['better', 'equal', 'worse'].includes(placementSurveyAnswers().competition);
}
function competitorAlreadyPictured() {
    return surveyHasCompetitor() && Boolean((document.getElementById('surveyCompetitorInStationPhoto') || {}).checked);
}
function renderSurveyPhoto(slot) {
    const container = document.getElementById(slot.preview);
    if (surveyPreviewUrls[slot.key]) { releaseReportPreviewUrl(surveyPreviewUrls[slot.key]); delete surveyPreviewUrls[slot.key]; }
    if (!container) return;
    container.replaceChildren();
    const file = selectedSurveyPhotos[slot.key];
    if (!file) return;
    const card = document.createElement('div'); card.className = 'rf-photo-preview';
    const caption = document.createElement('span'); caption.textContent = file.name || slot.label;
    if ((file.type && file.type.startsWith('image/')) && !REPORT_IPHONE_PHOTO_EXTENSIONS.includes(fileExtension(file.name))) {
        const img = document.createElement('img'); img.alt = slot.label;
        const previewUrl = createReportPreviewUrl(file);
        if (previewUrl) { surveyPreviewUrls[slot.key] = previewUrl; img.src = previewUrl; card.appendChild(img); }
    }
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'rf-photo-remove'; remove.textContent = '×';
    remove.setAttribute('aria-label', `Удалить: ${slot.label}`);
    remove.addEventListener('click', () => { clearSurveyPhoto(slot); updateProgress(); if (typeof saveDraft === 'function') saveDraft(); });
    card.append(caption, remove); container.appendChild(card);
}
function clearSurveyPhoto(slot) {
    delete selectedSurveyPhotos[slot.key];
    const input = document.getElementById(slot.field); if (input) input.value = '';
    renderSurveyPhoto(slot);
    prewarmSelectedReportPhotos();
}
function resetSurveyPhotos() {
    surveyPhotoSlots.forEach(clearSurveyPhoto);
    const checkbox = document.getElementById('surveyCompetitorInStationPhoto'); if (checkbox) checkbox.checked = false;
    updateSurveyPhotoRequirements();
}
function updateSurveyPhotoRequirements() {
    const active = placementSurveyActive();
    const hasCompetitor = active && surveyHasCompetitor();
    const section = document.getElementById('surveyCompetitorSection'); if (section) section.hidden = !hasCompetitor;
    const checkbox = document.getElementById('surveyCompetitorInStationPhoto');
    if (checkbox) { checkbox.disabled = !hasCompetitor; if (active && !hasCompetitor) checkbox.checked = false; }
    const thirdRequired = hasCompetitor && !competitorAlreadyPictured();
    surveyPhotoSlots.forEach(slot => {
        const input = document.getElementById(slot.field); if (!input) return;
        input.disabled = !active || (slot.key === 'competitor' && !thirdRequired);
        input.required = active && (slot.key !== 'competitor' || thirdRequired);
        if (active && slot.key === 'competitor' && !thirdRequired && selectedSurveyPhotos.competitor) clearSurveyPhoto(slot);
    });
}
function surveyPhotosToUpload(includeHidden = false) {
    if (!placementSurveyQuestions.length || (!includeHidden && !placementSurveyActive())) return [];
    return surveyPhotoSlots.filter(slot => slot.key !== 'competitor' || (surveyHasCompetitor() && !competitorAlreadyPictured()))
        .map(slot => ({ ...slot, file: selectedSurveyPhotos[slot.key] }));
}
function prewarmSelectedReportPhotos() {
    if (typeof ReportFormApi === 'undefined' || typeof ReportFormApi.prewarmPhotos !== 'function') return;
    const files = [...selectedReportPhotos, ...surveyPhotosToUpload().map(slot => slot.file)]
        .filter(file => file && isAllowedReportPhoto(file) && file.size <= MAX_REPORT_PHOTO_SIZE);
    ReportFormApi.prewarmPhotos(files);
}
function validateSurveyPhotoSelection() {
    for (const slot of surveyPhotosToUpload()) {
        const result = slot.file ? validatePhotos([slot.file]) : { valid: false, message: `✗ Прикрепите: ${slot.label}` };
        if (!result.valid) {
            const input = document.getElementById(slot.field); focusReportField(input);
            setMessage(result.message, 'error'); return false;
        }
    }
    return true;
}
function bindSurveyPhotoInputs() {
    surveyPhotoSlots.forEach(slot => {
        const input = document.getElementById(slot.field);
        if (!input) return;
        input.addEventListener('change', event => {
            const file = (event.target.files && event.target.files[0]);
            if (!file) return; // Cancelling a mobile picker must preserve the previous photo.
            const result = validatePhotos([file]);
            if (!result.valid) { clearSurveyPhoto(slot); setMessage(result.message, 'error'); updateProgress(); return; }
            selectedSurveyPhotos[slot.key] = file; renderSurveyPhoto(slot); updateProgress();
            prewarmSelectedReportPhotos();
            if (typeof saveDraft === 'function') saveDraft();
        });
    });
    const competitorCheckbox = document.getElementById('surveyCompetitorInStationPhoto');
    if (competitorCheckbox) competitorCheckbox.addEventListener('change', () => { updateSurveyPhotoRequirements(); updateProgress(); saveDraft(); });
}

function setListsReady(configData) {
    resumableAvailable = configData.uploadProtocol === 'chunks-v1';
    if (configData.isDisabled) {
        setMaintenanceMode(true);
        setMessage('', '');
        return;
    }
    setMaintenanceMode(false);
    const cityOptions = (configData.cityOptions && configData.cityOptions.length) ? configData.cityOptions : ['Москва', 'Санкт-Петербург'];
    const fioOptionsByCity = configData.fioOptionsByCity && typeof configData.fioOptionsByCity === 'object' ? configData.fioOptionsByCity : {};
    const rawCategoryOptions = (configData.categoryOptions && configData.categoryOptions.length) ? configData.categoryOptions : ['NRP', 'Другое'];
    const categoryOptions = ensureVoblerCategory(rawCategoryOptions);
    offlineReasonOptions = Array.isArray(configData.offlineReasonOptions) ? configData.offlineReasonOptions : offlineReasonOptions;
    categoryRules = configData.categoryRules && typeof configData.categoryRules === 'object' ? configData.categoryRules : {};
    maintenanceSettings = configData.maintenance && typeof configData.maintenance === 'object' ? configData.maintenance : maintenanceSettings;
    categoryRules._fioOptionsByCity = fioOptionsByCity;

    renderPlacementSurvey(configData.placementSurvey);
    fillSelect(citySelect, 'Выберите город', cityOptions);
    citySelect.value = cityOptions.includes(citySelect.value) ? citySelect.value : cityOptions[0] || '';
    updateFioOptionsForCity(fioOptionsByCity);
    fillSelect(category, 'Выберите категорию', categoryOptions);
    fillOfflineReasons(offlineReasonOptions);
    citySelect.disabled = false;
    fioSelect.disabled = false;
    category.disabled = false;
    citySelect.onchange = () => { updateFioOptionsForCity(fioOptionsByCity); updateCategorySlaInfo(); updateProgress(); };
    setHidden(retryConfig, true);
    restoreDraftOnce();
    updateVoblerMode();
    lookupMachineDebounced();
    void refreshPlacementSurveyStatus();
    updateProgress();
    setMessage('', '');
}

function updateFioOptionsForCity(fioOptionsByCity) {
    const city = citySelect.value || '';
    const options = Array.isArray((fioOptionsByCity && fioOptionsByCity[city])) ? fioOptionsByCity[city] : [];
    fillSelect(fioSelect, options.length ? `Выберите ФИО (${city || 'город не выбран'})` : `Список ФИО для города ${city || 'не выбран'} пуст`, options);
}

function setListsFallback(error) {
    setMaintenanceMode(false);
    console.error('Ошибка загрузки конфигурации:', error);
    fillSelect(citySelect, 'Выберите город', ['Москва', 'Санкт-Петербург']);
    fillSelect(fioSelect, 'Список ФИО недоступен', []);
    fillSelect(category, 'Выберите категорию', ensureVoblerCategory(['NRP', 'Другое']));
    fillOfflineReasons(offlineReasonOptions);
    citySelect.disabled = false;
    fioSelect.disabled = false;
    category.disabled = false;
    setHidden(retryConfig, false);
    setMessage('✗ Не удалось загрузить списки. Категории доступны с резервными значениями, ФИО появятся после повтора.', 'error');
}


function ensureVoblerCategory(options = []) {
    const result = [...new Set((options || []).map((item) => String(item || '').trim()).filter(Boolean))];
    if (!result.some((item) => isVoblerCategory(item))) result.push('Воблеры');
    if (!result.some((item) => isSimCategory(item))) result.push('Замена СИМ');
    return result;
}

function isVoblerCategory(value = (category && category.value) || '') {
    return /воблер/i.test(String(value || ''));
}

function isSimCategory(value = (category && category.value) || '') {
    return /(замена\s*сим|сим|sim)/i.test(String(value || ''));
}

function currentOnlineValue() {
    return (document.querySelector('input[name="online"]:checked') || {}).value || '';
}

function isOfflineReasonRequired() {
    const rule = currentCategoryRule();
    return rule.offlineReasonRequired !== false && currentOnlineValue() === rule.negativeAnswer;
}

function updateOfflineReasonVisibility() {
    const required = isOfflineReasonRequired();
    setHidden(offlineReasonField, !required);
    if (offlineReason) {
        offlineReason.required = required;
        offlineReason.disabled = !required;
        if (!required) offlineReason.value = '';
    }
}

function updateVoblerMode() {
    const rule = currentCategoryRule();
    const current = currentOnlineValue();
    if (onlineTitle) onlineTitle.textContent = rule.onlineTitle || 'Аппарат в сети?';
    if (onlineYes) onlineYes.value = rule.positiveAnswer || 'Да';
    if (onlineNo) onlineNo.value = rule.negativeAnswer || 'Нет';
    if (onlineYesText) onlineYesText.textContent = rule.positiveAnswer || 'Да';
    if (onlineNoText) onlineNoText.textContent = rule.negativeAnswer || 'Нет';
    if (photoLabel) photoLabel.innerHTML = `${rule.photoLabel || 'Фото аппарата'}${rule.photoRequired !== false ? ' <i>*</i>' : ''}`;
    const needsNegativeComment = rule.commentRequiredWhenNegative && current === rule.negativeAnswer;
    if (commentLabel) commentLabel.textContent = needsNegativeComment ? 'Причина / комментарий *' : 'Комментарий';
    if (comment) comment.placeholder = needsNegativeComment ? (rule.negativeCommentPlaceholder || 'Укажите причину...') : 'Опишите вашу ситуацию как можно подробнее...';
    updateOfflineReasonVisibility();
    updateCategorySlaInfo();
    renderCommentTemplates();
    updateProgress();
}

function updateCommentCounter() {
    if (!commentCounter || !comment) return;
    commentCounter.textContent = `${comment.value.length} / 500`;
}

function updateProgress() {
    document.querySelectorAll('input[type="radio"]').forEach(input => {
        const label = input.parentElement;
        if (label && label.classList) label.classList.toggle('is-selected', input.checked);
    });
    const values = [
        (citySelect && citySelect.value), (fioSelect && fioSelect.value), (machine && machine.value), (category && category.value), currentOnlineValue(),
        ...(currentCategoryRule().photoRequired !== false ? [selectedReportPhotos.length ? 'photos' : ''] : []),
        ...(isOfflineReasonRequired() ? [(offlineReason && offlineReason.value)] : []),
        ...(currentCategoryRule().commentRequiredWhenNegative && currentOnlineValue() === currentCategoryRule().negativeAnswer ? [(comment && comment.value)] : []),
        ...(placementSurveyActive() ? Object.values(placementSurveyAnswers()) : []),
        ...surveyPhotosToUpload().map(slot => slot.file ? slot.field : '')
    ];
    const total = values.length;
    const displayFilled = values.filter(value => String(value || '').trim()).length;
    const percent = Math.round(displayFilled / total * 100);
    if (progressPercent) progressPercent.textContent = `${percent}%`;
    if (progressText) progressText.textContent = `${displayFilled} из ${total} полей`;
    document.documentElement.style.setProperty('--rf-progress', `${percent}%`);
}


function statusResultText(item = {}) {
    const created = item.createdAt ? new Date(item.createdAt).toLocaleString('ru-RU') : 'дата не указана';
    return `Заявка №${item.id}: ${item.statusLabel || item.status || 'статус неизвестен'} · ${item.category || 'категория не указана'} · аппарат ${item.machineNumber || 'не указан'} · создана ${created}`;
}

async function checkSubmissionStatus() {
    const id = String((statusCheckId && statusCheckId.value) || '').trim();
    if (!statusCheckResult || !id) return;
    statusCheckResult.textContent = 'Проверяем статус...';
    statusCheckResult.classList.remove('is-hidden', 'is-error');
    try {
        const { ok, data } = await ReportFormApi.requestJson(`${STATUS_ENDPOINT}/${encodeURIComponent(id)}`);
        if (!ok) throw new Error(data.error || 'Заявка не найдена');
        statusCheckResult.textContent = statusResultText(data.submission || {});
    } catch (error) {
        statusCheckResult.textContent = (error && error.message) || 'Не удалось проверить статус заявки';
        statusCheckResult.classList.add('is-error');
    }
}

async function savedFormConfig() {
    try { const item = JSON.parse(localStorage.getItem('report-form:config') || 'null'); if (item && Date.now() - item.savedAt < 7 * 86400000) return item.value; } catch (_) {}
    return ReportFormApi.cachedConfig ? await ReportFormApi.cachedConfig() : null;
}
async function init() {
    const existing = typeof draftRestored !== 'undefined' && draftRestored && typeof draftPayload === 'function' ? draftPayload() : null;
    if (!existing) setListsLoading();
    const cached = await savedFormConfig();
    if (cached) {
        const previous = existing ? draftPayload() : null;
        setListsReady(cached); if (previous) applyDraftFields(previous);
        setMessage('Используются сохранённые списки. Проверяем обновления...', 'loading');
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setMessage('Нет связи. Можно заполнить форму и поставить отчёт на отправку.', 'loading'); return;
        }
    }
    try {
        let response = await ReportFormApi.requestJsonWithFallback(CONFIG_ENDPOINTS, { cache: 'no-store', timeout: cached ? 5000 : 12000 });
        if (!cached && !response.ok && (!response.status || response.status >= 500)) response = await ReportFormApi.requestJsonWithFallback(CONFIG_ENDPOINTS, { cache: 'no-store', timeout: 12000 });
        if (!response.ok) {
            if (cached) { setMessage('Списки взяты из этого браузера. Соединение с сервером пока недоступно.', 'loading'); return; }
            throw new Error(response.data.error || 'Не удалось загрузить конфигурацию');
        }
        const data = response.data || {}, previous = cached || existing ? draftPayload() : null;
        if (ReportFormApi.cacheConfig) void ReportFormApi.cacheConfig(data);
        try { localStorage.setItem('report-form:config', JSON.stringify({ value: data, savedAt: Date.now() })); } catch (_) {}
        setListsReady(data); if (previous) applyDraftFields(previous);
    } catch (error) {
        if (!cached) setListsFallback(error);
    }
}

function fileExtension(fileName = '') {
    const dotIndex = String(fileName || '').lastIndexOf('.');
    return dotIndex >= 0 ? String(fileName || '').slice(dotIndex).toLowerCase() : '';
}

function isAllowedReportPhoto(file) {
    const type = String(file.type || '').toLowerCase();
    const ext = fileExtension(file.name);
    const hasKnownMime = REPORT_PHOTO_TYPES.includes(type);
    const hasKnownExtension = REPORT_PHOTO_EXTENSIONS.includes(ext);
    const browserOmittedMime = !type || ['application/octet-stream', 'binary/octet-stream'].includes(type);
    return hasKnownMime || REPORT_IPHONE_PHOTO_EXTENSIONS.includes(ext) || (hasKnownExtension && (type.startsWith('image/') || browserOmittedMime));
}

function photoIdentity(file) {
    return [file.name || '', file.size || 0, file.lastModified || 0, file.type || ''].join('|');
}

function mergePhotoSelection(currentFiles, nextFiles) {
    const merged = [...currentFiles];
    const seen = new Set(merged.map(photoIdentity));
    Array.from(nextFiles || []).forEach((file) => {
        const key = photoIdentity(file);
        if (!seen.has(key)) {
            seen.add(key);
            merged.push(file);
        }
    });
    return merged;
}

function renderSelectedPhotos(files = selectedReportPhotos) {
    prewarmSelectedReportPhotos();
    if (files.length) {
        fileName.textContent = `${files.length} файл(ов): ${files.map(f => f.name || 'photo').join(', ')}`;
    } else {
        fileName.textContent = 'Файлы не выбраны';
    }
    previewPhotoUrls.splice(0).forEach(releaseReportPreviewUrl);
    if (!photoPreviewList) return;
    photoPreviewList.replaceChildren();
    files.forEach((file, index) => {
        const card = document.createElement('div');
        card.className = 'rf-photo-preview';
        const img = document.createElement('img');
        img.alt = file.name || `Фото ${index + 1}`;
        if (!REPORT_IPHONE_PHOTO_EXTENSIONS.includes(fileExtension(file.name))) { const url = createReportPreviewUrl(file); if (url) { previewPhotoUrls.push(url); img.src = url; } }
        const caption = document.createElement('span');
        caption.textContent = file.name || `Фото ${index + 1}`;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'rf-photo-remove';
        remove.textContent = '×';
        remove.setAttribute('aria-label', `Удалить ${caption.textContent}`);
        remove.addEventListener('click', () => {
            selectedReportPhotos = selectedReportPhotos.filter((_, fileIndex) => fileIndex !== index);
            renderSelectedPhotos();
            updateProgress();
            saveDraft();
        });
        card.append(img, caption, remove);
        photoPreviewList.appendChild(card);
    });
}

function validatePhotos(fileList) {
    const files = Array.from(fileList || []);
    if (files.length > MAX_REPORT_PHOTOS) {
        return { valid: false, files: files.slice(0, MAX_REPORT_PHOTOS), message: `✗ Можно прикрепить не больше ${MAX_REPORT_PHOTOS} фото` };
    }
    const invalidType = files.find(file => !isAllowedReportPhoto(file));
    if (invalidType) {
        return { valid: false, files, message: `✗ ${invalidType.name}: можно загружать только изображения JPG, PNG, WEBP, GIF, HEIC или HEIF` };
    }
    const oversized = files.find(file => file.size > MAX_REPORT_PHOTO_SIZE);
    if (oversized) {
        return { valid: false, files, message: `✗ ${oversized.name}: фото больше 50 МБ` };
    }
    return { valid: true, files, message: '' };
}

photos.addEventListener('change', () => {
    const mergedFiles = mergePhotoSelection(selectedReportPhotos, photos.files);
    const validation = validatePhotos(mergedFiles);
    selectedReportPhotos = validation.files;
    renderSelectedPhotos();
    photos.value = '';
    updateProgress();
    if (!validation.valid) setMessage(validation.message, 'error');
    saveDraft();
});

function showToast(text){
    const t = document.getElementById('rfToast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(()=>t.classList.remove('show'), 2600);
}


function draftPayload() {
    return { city: (citySelect && citySelect.value) || '', fio: (fioSelect && fioSelect.value) || '', machineNumber: (machine && machine.value) || '', category: (category && category.value) || '', online: currentOnlineValue(), offlineReason: (offlineReason && offlineReason.value) || '', comment: (comment && comment.value) || '', surveyAnswers: placementSurveyAnswers(), surveyCompetitorInStationPhoto: competitorAlreadyPictured() };
}

function draftStorageStatus(text) {
    const status = document.getElementById('draftStorageStatus');
    if (status) { status.textContent = text; status.hidden = !text; }
}
async function persistReportDraft() {
    if (!ReportFormApi.saveDraft) return false;
    const revision = draftRevision;
    const snapshot = { savedAt: Date.now(), fields: draftPayload(), photos: selectedReportPhotos.slice(), surveyPhotos: { ...selectedSurveyPhotos } };
    const result = await ReportFormApi.saveDraft(snapshot);
    if (revision !== draftRevision) return false;
    draftPhotosSaved = Boolean(result && result.ok);
    if (snapshot.photos.length || Object.keys(snapshot.surveyPhotos).length) {
        draftStorageStatus(draftPhotosSaved ? 'Черновик с фотографиями сохранён в этом браузере.' : 'Браузер не смог сохранить фотографии для восстановления. Не закрывайте и не обновляйте эту вкладку до подтверждения отправки.');
    } else draftStorageStatus('');
    return draftPhotosSaved;
}
function saveDraft() {
    if (typeof cancelQueuedReport === 'function' && !reportSubmitting) cancelQueuedReport();
    draftRevision++; draftPhotosSaved = false;
    try { localStorage.setItem(REPORT_FORM_DRAFT_KEY, JSON.stringify({ ...draftPayload(), _savedAt: Date.now() })); } catch (_error) {}
    clearTimeout(draftSaveTimer);
    if (ReportFormApi.saveDraft) draftSaveTimer = setTimeout(() => { void persistReportDraft(); }, 300);
}

function clearDraft() {
    cancelQueuedReport();
    draftRevision++; clearTimeout(draftSaveTimer); draftPhotosSaved = false;
    if (window.ReportFormApi && typeof window.ReportFormApi.resetAttempt === 'function') window.ReportFormApi.resetAttempt();
    const deletion = ReportFormApi.deleteDraft ? ReportFormApi.deleteDraft() : Promise.resolve();
    try { localStorage.removeItem(REPORT_FORM_DRAFT_KEY); } catch (_error) {}
    draftStorageStatus('');
    return deletion;
}

function showDraftNotice() {
    if (!draftRestoredNotice) return;
    draftRestoredNotice.classList.remove('is-hidden');
    showToast('📝 Черновик восстановлен');
}

function hideDraftNotice() {
    if (!draftRestoredNotice) return;
    draftRestoredNotice.classList.add('is-hidden');
}

function clearRestoredDraftForm() {
    if (reportSubmitting) { showToast('Дождитесь завершения отправки'); return; }
    clearDraft();
    hideDraftNotice();
    if (rf) rf.reset();
    invalidatePlacementSurvey();
    resetSurveyPhotos();
    selectedReportPhotos = [];
    renderSelectedPhotos();
    renderMachineNumberHint();
    updateCommentCounter();
    updateVoblerMode();
    renderCommentTemplates();
    updateProgress();
    showToast('Черновик очищен');
}


function applyDraftFields(draft) {
    if (!draft) return;
    if (draft.city && Array.from(citySelect.options).some((option) => option.value === draft.city)) citySelect.value = draft.city;
    updateFioOptionsForCity(categoryRules._fioOptionsByCity || {});
    if (draft.fio && Array.from(fioSelect.options).some((option) => option.value === draft.fio)) fioSelect.value = draft.fio;
    if (draft.machineNumber) machine.value = draft.machineNumber;
    renderMachineNumberHint();
    if (draft.category && Array.from(category.options).some((option) => option.value === draft.category)) category.value = draft.category;
    updateVoblerMode();
    const radio = Array.from(document.querySelectorAll('input[name="online"]')).find((item) => item.value === draft.online);
    if (radio) radio.checked = true;
    updateOfflineReasonVisibility();
    if (draft.offlineReason && Array.from(offlineReason.options).some((option) => option.value === draft.offlineReason)) offlineReason.value = draft.offlineReason;
    if (draft.comment) comment.value = draft.comment;
    restorePlacementSurvey(draft.surveyAnswers || {});
    const competitorCheckbox = document.getElementById('surveyCompetitorInStationPhoto');
    if (competitorCheckbox) competitorCheckbox.checked = draft.surveyCompetitorInStationPhoto === true;
    updateSurveyPhotoRequirements();
    updateCommentCounter();
    updateProgress();
    showDraftNotice();
    void refreshPlacementSurveyStatus();
}

async function restoreDraftOnce() {
    if (draftRestored) return;
    draftRestored = true;
    const revision = draftRevision;
    let local = null;
    try { local = JSON.parse(localStorage.getItem(REPORT_FORM_DRAFT_KEY) || 'null'); } catch (_) {}
    applyDraftFields(local);
    if (!ReportFormApi.loadDraft) return;
    const snapshot = await ReportFormApi.loadDraft();
    // Never replace user edits made while IndexedDB was opening.
    if (!snapshot || revision !== draftRevision || reportSubmitting) return;
    const newerLocal = local && local._savedAt > snapshot.savedAt;
    if (newerLocal && ['city', 'fio', 'machineNumber', 'category'].some(key => local[key] !== (snapshot.fields || {})[key])) return;
    if (!newerLocal) applyDraftFields(snapshot.fields);
    selectedReportPhotos = validatePhotos(snapshot.photos || []).files;
    surveyPhotoSlots.forEach(slot => {
        const file = (snapshot.surveyPhotos || {})[slot.key];
        if (file && validatePhotos([file]).valid) selectedSurveyPhotos[slot.key] = file;
        renderSurveyPhoto(slot);
    });
    updateSurveyPhotoRequirements(); renderSelectedPhotos(); updateProgress();
    draftPhotosSaved = true;
    draftStorageStatus('Черновик с фотографиями восстановлен из этого браузера.');
    showDraftNotice();
    if (snapshot.pending && snapshot.pending.signature === JSON.stringify(draftPayload())) { pendingReport = { ...snapshot.pending, tries: 0 }; scheduleQueuedReport(1000); }
}


function normalizeMachineNumberValue(value = '') {
    const raw = String(value || '').trim();
    const compact = raw.replace(/\s+/g, '').replace(',', '.').replace(/\.0+$/, '');
    const cleanLength = compact.replace(/[^a-zа-я0-9]/gi, '').length;
    const digits = compact.replace(/\D+/g, '');
    if (digits && digits.length >= cleanLength) return digits.replace(/^0+(?=\d)/, '');
    return compact;
}

function currentMachineNumberValue() {
    return normalizeMachineNumberValue((machine && machine.value) || '');
}

function renderMachineNumberHint() {
    if (!machineNumberHint || !machine) return;
    const raw = machine.value.trim();
    const normalized = normalizeMachineNumberValue(raw);
    machineNumberHint.replaceChildren();
    if (!raw || !normalized || raw === normalized) {
        machineNumberHint.classList.add('is-hidden');
        return;
    }
    const text = document.createElement('span');
    text.textContent = `Номер будет нормализован: ${normalized}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rf-machine-hint-btn';
    button.textContent = 'Применить';
    button.addEventListener('click', () => {
        machine.value = normalized;
        invalidatePlacementSurvey(); placementSurveyStatusDebounced();
        renderMachineNumberHint();

        updateProgress();
        saveDraft();
        lookupMachineDebounced();
    });
    machineNumberHint.append(text, button);
    machineNumberHint.classList.remove('is-hidden');
}

function setMachineLookup(text = '', type = '') {
    if (!machineLookupInfo) return;
    machineLookupInfo.textContent = text;
    machineLookupInfo.dataset.type = type;
}

const machineLookupRequests = new Map();
let machineLookupRevision = 0;
async function lookupMachine() {
    const revision = ++machineLookupRevision;
    const q = currentMachineNumberValue();
    const city = (citySelect && citySelect.value ? citySelect.value.trim() : '') || '';
    const isCurrent = () => revision === machineLookupRevision && q === currentMachineNumberValue() && city === (citySelect.value || '').trim();
    if (q.length < 2 || !city) { currentMachineLookupItem = null; setMachineLookup(''); hideCategoryHint(); return; }
    try {
        const params = new URLSearchParams({ city, q }), key = params.toString();
        let cached = machineLookupRequests.get(key);
        if (!cached || cached.expiresAt <= Date.now()) {
            cached = { expiresAt: Date.now() + 30000 };
            cached.promise = ReportFormApi.requestJson(`${MACHINE_LOOKUP_ENDPOINT}?${key}`, { timeout: 4000 });
            machineLookupRequests.set(key, cached);
            if (machineLookupRequests.size > 50) machineLookupRequests.delete(machineLookupRequests.keys().next().value);
        }
        const { ok, data } = await cached.promise;
        if (!ok && machineLookupRequests.get(key) === cached) machineLookupRequests.delete(key);
        if (!isCurrent()) return;
        if (!ok) { currentMachineLookupItem = null; hideCategoryHint(); return setMachineLookup('Не удалось проверить аппарат', 'error'); }
        const item = (data && Array.isArray(data.items) ? data.items : [])[0];
        if (!item) { currentMachineLookupItem = null; hideCategoryHint(); return setMachineLookup(`Аппарат не найден в vendings выбранного города (${city})`, 'warning'); }
        currentMachineLookupItem = item;
        setMachineLookup(`Найдено: ${item.displayNumber} · ${item.placeName || 'без названия'}${item.address ? ` · ${item.address}` : ''}${item.status ? ` · статус ${item.status}` : ''}${Number.isFinite(Number(item.dustPercent)) ? ` · заполненность ${item.dustPercent}%` : ''}`, 'success');
        renderCategoryHint(item);
    } catch (_error) {
        if (!isCurrent()) return;
        currentMachineLookupItem = null;
        hideCategoryHint();
        setMachineLookup('Не удалось проверить аппарат', 'error');
    }
}

function debounce(fn, delay = 350) {
    let timer;
    return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); };
}

const lookupMachineDebounced = debounce(lookupMachine, 350);
const placementSurveyStatusDebounced = debounce(refreshPlacementSurveyStatus, 350);

function showError(element, message) {
    element.classList.add('error-field');
    setMessage(message, 'error');
    setTimeout(() => {
        element.classList.remove('error-field');
    }, 3000);
}

function cancelQueuedReport() {
    pendingReport = null; clearTimeout(pendingTimer);
    if (ReportFormApi.setPending) void ReportFormApi.setPending(null);
}
async function queueReport(signature, previousTries = 0) {
    pendingReport = { signature, tries: previousTries };
    if (ReportFormApi.setPending) await ReportFormApi.setPending(pendingReport);
    scheduleQueuedReport();
}
function scheduleQueuedReport(delay) {
    clearTimeout(pendingTimer);
    if (!pendingReport || pendingReport.tries >= 3) return;
    pendingTimer = setTimeout(resumeQueuedReport, delay === undefined ? [10000, 30000, 90000][pendingReport.tries] : delay);
}
async function resumeQueuedReport() {
    if (!pendingReport || reportSubmitting || (typeof navigator !== 'undefined' && navigator.onLine === false) || document.hidden) return;
    if (pendingReport.signature !== JSON.stringify(draftPayload())) { cancelQueuedReport(); return; }
    resumingQueuedReport = true;
    try { await submitReportForm({ preventDefault() {} }); }
    finally { resumingQueuedReport = false; }
}

async function submitReportForm(e) {
    e.preventDefault();
    if (reportSubmitting) return;
    if (typeof formMaintenanceActive !== 'undefined' && formMaintenanceActive) return;
    setMessage('', '');
    if (typeof refreshPlacementSurveyStatus === 'function') {
        reportSubmitting = true;
        const checkingButton = rf.querySelector('[type="submit"]');
        if (checkingButton) checkingButton.disabled = true;
        try { await refreshPlacementSurveyStatus(); }
        finally { reportSubmitting = false; if (checkingButton) checkingButton.disabled = false; }
    }

    const selectedFio = fioSelect.value.trim();
    const selectedCity = citySelect.value.trim();
    const online = document.querySelector('input[name="online"]:checked');
    const photoValidation = validatePhotos(selectedReportPhotos);
    const files = photoValidation.files;
    const machineNumber = currentMachineNumberValue();
    const categoryValue = category.value;
    const rule = currentCategoryRule(categoryValue);
    const selectedOfflineReason = (offlineReason && offlineReason.value ? offlineReason.value.trim() : '') || '';
    const offlineReasonValue = offlineReasonOptions.includes(selectedOfflineReason) ? selectedOfflineReason : '';

    if (!selectedCity) {
        showError(citySelect, '✗ Выберите город');
        return;
    }

    if (!selectedFio) {
        showError(fioSelect, '✗ Выберите ФИО');
        return;
    }

    if (!machineNumber) {
        showError(machine, '✗ Введите номер аппарата');
        return;
    }

    if (!categoryValue) {
        showError(category, '✗ Выберите категорию');
        return;
    }

    if (rule.photoRequired !== false && !files.length) {
        setMessage('✗ Нужно прикрепить минимум 1 фото', 'error');
        return;
    }

    if (!photoValidation.valid) {
        setMessage(photoValidation.message, 'error');
        return;
    }

    if (!online) {
        setMessage(`✗ ${rule.onlineTitle || 'Укажите статус'}`, 'error');
        return;
    }

    if (rule.offlineReasonRequired !== false && online.value === rule.negativeAnswer && !offlineReasonValue) {
        showError(offlineReason, '✗ Выберите причину, почему аппарат не в сети');
        return;
    }

    if (rule.commentRequiredWhenNegative && online.value === rule.negativeAnswer && !comment.value.trim()) {
        showError(comment, '✗ Укажите причину в комментарии');
        return;
    }

    const survey = validatePlacementSurvey();
    if (!survey.valid) return;
    if (!validateSurveyPhotoSelection()) return;
    // A recovered, already accepted attempt must keep its original fields/key,
    // even when the station status now hides the completed survey.
    let sendSurvey = typeof placementSurveyActive === 'function' ? placementSurveyActive() : placementSurveyQuestions.length > 0;
    if (!sendSurvey && placementSurveyQuestions.length && ReportFormApi.matchesAttempt) {
        const candidate = new FormData();
        Object.entries({ city: selectedCity, fio: selectedFio, machineNumber, category: categoryValue, description: comment.value.trim(), online: online.value,
            offlineReason: offlineReasonValue, surveyVersion: '1', surveyAnswers: JSON.stringify(survey.answers), surveyCompetitorInStationPhoto: String(competitorAlreadyPictured()) })
            .forEach(([key, value]) => candidate.append(key, value));
        sendSurvey = ReportFormApi.matchesAttempt(candidate);
    }
    const surveyFiles = surveyPhotosToUpload(sendSurvey);
    const surveyCompetitorIncluded = competitorAlreadyPictured();
    reportSubmitting = true;
    const finishSiteTask = window.SiteUpdate ? window.SiteUpdate.beginTask() : () => {};
    const submitButton = rf.querySelector('[type="submit"]');
    if (submitButton) submitButton.disabled = true;
    const description = comment.value.trim();
    const queuedTries = typeof pendingReport !== 'undefined' && pendingReport ? pendingReport.tries : 0;
    const submissionSignature = typeof draftPayload === 'function' ? JSON.stringify(draftPayload()) : '';
    let submissionRevision = 0;
    try {
        if (typeof saveDraft === 'function') saveDraft();
        submissionRevision = typeof draftRevision !== 'undefined' ? draftRevision : 0;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            if (typeof persistReportDraft === 'function') { clearTimeout(draftSaveTimer); await persistReportDraft(); }
            if (typeof queueReport === 'function') await queueReport(submissionSignature);
            setMessage('⏳ Нет связи. Отчёт ожидает отправки в этой форме. При восстановлении соединения продолжим автоматически.', 'loading');
            return;
        }
        setMessage('⏳ Проверяем заявку...', 'loading');
        const formData = new FormData();
        formData.append('city', selectedCity);
        formData.append('fio', selectedFio);
        formData.append('machineNumber', machineNumber);
        formData.append('category', categoryValue);
        formData.append('description', description);
        formData.append('online', online.value);
        formData.append('offlineReason', offlineReasonValue);
        formData.append('surveyPolicy', 'first-report');
        if (sendSurvey) {
            formData.append('surveyVersion', '1');
            formData.append('surveyAnswers', JSON.stringify(survey.answers));
            formData.append('surveyCompetitorInStationPhoto', String(surveyCompetitorIncluded));
        }

        let submitResult = ReportFormApi.checkAttempt ? await ReportFormApi.checkAttempt(formData) : null;
        if (!submitResult) {
        if (typeof persistReportDraft === 'function') { clearTimeout(draftSaveTimer); await persistReportDraft(); }
        const allFiles = [...files, ...surveyFiles.map(slot => slot.file)];
        if (allFiles.length) setMessage(`⏳ Подготавливаем фото: 1 из ${allFiles.length}`, 'loading');
        const preparedFiles = await ReportFormApi.preparePhotos(allFiles, (done, total) => { if (total) setMessage(`⏳ Подготавливаем фото: ${Math.min(done + 1, total)} из ${total}`, 'loading'); });
        const uploadFiles = preparedFiles.slice(0, files.length);
          if (sendSurvey) surveyFiles.forEach((slot, index) => ReportFormApi.appendPhoto ? ReportFormApi.appendPhoto(formData, slot.field, preparedFiles[files.length + index]) : formData.append(slot.field, preparedFiles[files.length + index], preparedFiles[files.length + index].name || 'survey-photo'));
          for (const file of uploadFiles) { if (ReportFormApi.appendPhoto) ReportFormApi.appendPhoto(formData, 'photos', file); else formData.append('photos', file, file.name || 'photo'); }
          setMessage('⏳ Отправляем...', 'loading');
          const sendReport = typeof resumableAvailable !== 'undefined' && resumableAvailable && ReportFormApi.uploadResumable ? ReportFormApi.uploadResumable : ReportFormApi.upload;
          submitResult = await sendReport(SUBMIT_ENDPOINTS[0], { body: formData, timeout: REPORT_FORM_SUBMIT_TIMEOUT_MS,
            onFallback: () => setMessage('⏳ Временная загрузка фото недоступна. Отправляем отчёт другим способом...', 'loading'),
            onRecover: () => setMessage('⏳ Проверяем, сохранился ли отчёт. Повторно фото не отправляем...', 'loading'),
            onProgress: (percent, info) => setMessage(info ? `⏳ Фото ${info.index} из ${info.count}: ${percent}% набора (${(info.bytes / 1048576).toFixed(1)} МБ)` : percent === 100 ? '⏳ Фото переданы. Сервер сохраняет отчёт...' : `⏳ Передаём отчёт${percent === null ? '' : ': ' + percent + '%'}`, 'loading')
          });
        }
        const result = submitResult.data || {};

        if (submitResult.ok && result.success) {
            const successText = result.replayed ? `✓ Отправка подтверждена. Сохранена заявка №${result.submissionId}.` : result.submissionId ? `✓ Форма успешно отправлена. Номер заявки: ${result.submissionId}` : '✓ Форма успешно отправлена!';
            setMessage(successText, 'success');
            showToast(result.submissionId ? `✅ Заявка №${result.submissionId} отправлена` : '✅ Форма успешно отправлена');
            if (typeof draftRevision !== 'undefined' && draftRevision !== submissionRevision) {
                cancelQueuedReport(); await persistReportDraft();
                setMessage(successText + ' Изменения, сделанные во время отправки, оставлены в форме.', 'success'); return;
            }
            await clearDraft();
            hideDraftNotice();
            rf.reset();
            placementSurveyRequests.delete(machineNumber.toLowerCase());
            invalidatePlacementSurvey();
            resetSurveyPhotos();
            selectedReportPhotos = [];
            photos.value = '';
            renderSelectedPhotos();
            updateCommentCounter();
            updateVoblerMode();
            currentMachineLookupItem = null; hideCategoryHint(); setMachineLookup('');
            renderMachineNumberHint(); updateProgress();
        } else {
            if (result.code === 'SURVEY_REQUIRED' && typeof placementSurveyState !== 'undefined') {
                placementSurveyRequests.delete(machineNumber.toLowerCase());
                if (currentMachineNumberValue() === machineNumber) { placementSurveyState = { machine: machineNumber.toLowerCase(), status: 'required' }; updatePlacementSurveyVisibility(); }
            }
            if (typeof queueReport === 'function' && result.retryable !== false && result.code && (!submitResult.status || submitResult.status >= 500 || (submitResult.status === 409 && result.code === 'UPLOAD_PAUSED')) && (typeof draftRevision === 'undefined' || draftRevision === submissionRevision) && submissionSignature === JSON.stringify(draftPayload())) {
                await queueReport(submissionSignature, (typeof resumingQueuedReport !== 'undefined' && resumingQueuedReport) ? queuedTries + 1 : 0);
            } else if (typeof cancelQueuedReport === 'function') cancelQueuedReport();
            const recoveryHint = result.code && String(result.code).startsWith('UPLOAD_')
                ? (draftPhotosSaved ? ' Черновик с фото сохранён в этом браузере.' : ' Фото остаются только в открытой форме — не обновляйте и не закрывайте вкладку.') : '';
            const queued = typeof pendingReport !== 'undefined' && pendingReport;
            const queueHint = queued ? (queued.tries < 3 ? ' Отчёт ожидает повторной отправки; продолжим автоматически в открытой форме.' : ' Автоматические повторы завершены. Нажмите «Отправить», когда связь восстановится.') : '';
            setMessage((queued ? '⏳ ' : '✗ ') + (result.error || 'Ошибка при отправке формы') + (result.requestId ? ' Код ошибки: ' + result.requestId + '.' : '') + recoveryHint + queueHint, queued ? 'loading' : 'error');
        }
    } catch (error) {
        console.error('Ошибка отправки:', error);
        setMessage((error && error.message) ? `✗ ${error.message}` : '✗ Ошибка соединения с сервером', 'error');
    } finally {
        reportSubmitting = false;
        finishSiteTask();
        if (submitButton) submitButton.disabled = false;
    }
}

rf.addEventListener('submit', submitReportForm);
bindSurveyPhotoInputs();
if (category) category.addEventListener('change', () => { updateVoblerMode(); renderCategoryHint(); saveDraft(); });
if (comment) comment.addEventListener('input', () => { updateCommentCounter(); updateVoblerMode(); saveDraft(); });
if (machine) machine.addEventListener('input', () => { invalidatePlacementSurvey(); placementSurveyStatusDebounced();  currentMachineLookupItem = null; hideCategoryHint(); setMachineLookup(''); renderMachineNumberHint(); updateProgress(); saveDraft(); lookupMachineDebounced(); });
if (fioSelect) fioSelect.addEventListener('change', () => { updateProgress(); saveDraft(); });
if (citySelect) citySelect.addEventListener('change', () => {  currentMachineLookupItem = null; hideCategoryHint(); updateCategorySlaInfo(); updateProgress(); saveDraft(); lookupMachineDebounced(); });
if (offlineReason) offlineReason.addEventListener('change', () => { updateProgress(); saveDraft(); });
if (onlineYes) onlineYes.addEventListener('change', () => { updateVoblerMode(); saveDraft(); });
if (onlineNo) onlineNo.addEventListener('change', () => { updateVoblerMode(); saveDraft(); });
if (retryConfig) retryConfig.addEventListener('click', init);
if (clearDraftNotice) clearDraftNotice.addEventListener('click', clearRestoredDraftForm);
if (statusCheckBtn) statusCheckBtn.addEventListener('click', checkSubmissionStatus);
if (statusCheckId) statusCheckId.addEventListener('keydown', (event) => { if (event.key === 'Enter') checkSubmissionStatus(); });
if (typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => { if (!reportSubmitting) void refreshPlacementSurveyStatus(); if (pendingReport) pendingReport.tries = 0; scheduleQueuedReport(1000); });
    window.addEventListener('pageshow', () => { if (!reportSubmitting) void refreshPlacementSurveyStatus(); scheduleQueuedReport(1000); });
    if (document.addEventListener) document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (!reportSubmitting) void refreshPlacementSurveyStatus(); scheduleQueuedReport(1000); } });
}
const slowConnection = document.getElementById('slowConnection');
if (slowConnection && ReportFormApi.setSlowMode) {
    slowConnection.checked = ReportFormApi.getSlowMode();
    slowConnection.addEventListener('change', () => { if (reportSubmitting) return; ReportFormApi.setSlowMode(slowConnection.checked); prewarmSelectedReportPhotos(); });
}
try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) navigator.serviceWorker.register('/report-form-sw.js', { scope: '/report-form', updateViaCache: 'none' }).catch(() => {});
} catch (_) {}
updateCommentCounter();
updateProgress();
window.ReportFormStarted = true;
init();

