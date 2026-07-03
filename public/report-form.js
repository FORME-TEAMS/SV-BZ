// Исправленный URL - без /api
const API_BASE = ''; // legacy var

const CONFIG_ENDPOINTS = ['/api/public/report-form/config'];
const SUBMIT_ENDPOINTS = ['/api/public/report-form/submit'];
const MAX_REPORT_PHOTOS = 5;
const MAX_REPORT_PHOTO_SIZE = 50 * 1024 * 1024;
const REPORT_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'];
const REPORT_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif'];
const REPORT_IPHONE_PHOTO_EXTENSIONS = ['.heic', '.heif'];

const rf = document.getElementById('rf');
const msg = document.getElementById('msg');
const machine = document.getElementById('machine');
const comment = document.getElementById('comment');
const category = document.getElementById('category');
const fioSelect = document.getElementById('fioSelect');
const citySelect = document.getElementById('citySelect');
const photos = document.getElementById('photos');
const fileName = document.getElementById('fileName');
const retryConfig = document.getElementById('retryConfig');
let selectedReportPhotos = [];

function setHidden(element, hidden) {
    if (!element) return;
    element.classList.toggle('is-hidden', Boolean(hidden));
}

function setMessage(text = '', type = '') {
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

function setListsLoading() {
    fillSelect(citySelect, 'Загрузка городов...', []);
    fillSelect(fioSelect, 'Загрузка списка ФИО...', []);
    fillSelect(category, 'Загрузка категорий...', []);
    citySelect.disabled = true;
    fioSelect.disabled = true;
    category.disabled = true;
    setHidden(retryConfig, true);
    setMessage('⏳ Загружаем списки ФИО и категорий...', 'loading');
}

function setListsReady(configData) {
    const cityOptions = (configData.cityOptions && configData.cityOptions.length) ? configData.cityOptions : ['Москва', 'Санкт-Петербург'];
    const fioOptionsByCity = configData.fioOptionsByCity && typeof configData.fioOptionsByCity === 'object' ? configData.fioOptionsByCity : {};
    const categoryOptions = (configData.categoryOptions && configData.categoryOptions.length) ? configData.categoryOptions : ['NRP', 'Другое'];

    fillSelect(citySelect, 'Выберите город', cityOptions);
    citySelect.value = cityOptions.includes(citySelect.value) ? citySelect.value : cityOptions[0] || '';
    updateFioOptionsForCity(fioOptionsByCity);
    fillSelect(category, 'Выберите категорию', categoryOptions);
    citySelect.disabled = false;
    fioSelect.disabled = false;
    category.disabled = false;
    citySelect.onchange = () => updateFioOptionsForCity(fioOptionsByCity);
    setHidden(retryConfig, true);
    setMessage('', '');
}

function updateFioOptionsForCity(fioOptionsByCity) {
    const city = citySelect.value || '';
    const options = Array.isArray(fioOptionsByCity?.[city]) ? fioOptionsByCity[city] : [];
    fillSelect(fioSelect, options.length ? `Выберите ФИО (${city || 'город не выбран'})` : `Список ФИО для города ${city || 'не выбран'} пуст`, options);
}

function setListsFallback(error) {
    console.error('Ошибка загрузки конфигурации:', error);
    fillSelect(citySelect, 'Выберите город', ['Москва', 'Санкт-Петербург']);
    fillSelect(fioSelect, 'Список ФИО недоступен', []);
    fillSelect(category, 'Выберите категорию', ['NRP', 'Другое']);
    citySelect.disabled = false;
    fioSelect.disabled = false;
    category.disabled = false;
    setHidden(retryConfig, false);
    setMessage('✗ Не удалось загрузить списки. Категории доступны с резервными значениями, ФИО появятся после повтора.', 'error');
}

async function init() {
    setListsLoading();

    try {
        const { ok, data } = await ReportFormApi.requestJsonWithFallback(CONFIG_ENDPOINTS, { cache: 'no-store' });
        if (!ok) throw new Error(data.error || 'Не удалось загрузить конфигурацию');
        setListsReady(data || {});
        console.log('Загружена конфигурация:', data);
    } catch (error) {
        setListsFallback(error);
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
    return hasKnownMime || REPORT_IPHONE_PHOTO_EXTENSIONS.includes(ext) || (type.startsWith('image/') && hasKnownExtension);
}

function photoIdentity(file) {
    return [file.name || '', file.size || 0, file.lastModified || 0, file.type || ''].join('|');
}

function mergePhotoSelection(currentFiles, nextFiles) {
    const merged = [...currentFiles];
    const seen = new Set(merged.map(photoIdentity));
    [...nextFiles].forEach((file) => {
        const key = photoIdentity(file);
        if (!seen.has(key)) {
            seen.add(key);
            merged.push(file);
        }
    });
    return merged;
}

function renderSelectedPhotos(files = selectedReportPhotos) {
    if (files.length) {
        fileName.textContent = `${files.length} файл(ов): ${files.map(f => f.name || 'photo').join(', ')}`;
    } else {
        fileName.textContent = 'Файлы не выбраны';
    }
}

function validatePhotos(fileList) {
    const files = [...fileList];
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
    if (!validation.valid) setMessage(validation.message, 'error');
});

function showToast(text){
    const t = document.getElementById('rfToast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(()=>t.classList.remove('show'), 2600);
}

function showError(element, message) {
    element.classList.add('error-field');
    setMessage(message, 'error');
    setTimeout(() => {
        element.classList.remove('error-field');
    }, 3000);
}

async function submitReportForm(e) {
    e.preventDefault();
    setMessage('', '');

    const selectedFio = fioSelect.value.trim();
    const selectedCity = citySelect.value.trim();
    const online = document.querySelector('input[name="online"]:checked');
    const photoValidation = validatePhotos(selectedReportPhotos);
    const files = photoValidation.files;
    const machineNumber = machine.value.trim();
    const categoryValue = category.value;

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

    if (!files.length) {
        setMessage('✗ Нужно прикрепить минимум 1 фото', 'error');
        return;
    }

    if (!photoValidation.valid) {
        setMessage(photoValidation.message, 'error');
        return;
    }

    if (!online) {
        setMessage('✗ Укажите, в сети ли аппарат', 'error');
        return;
    }

    const formData = new FormData();
    formData.append('city', selectedCity);
    formData.append('fio', selectedFio);
    formData.append('machineNumber', machineNumber);
    formData.append('category', categoryValue);
    formData.append('description', comment.value.trim());
    formData.append('online', online.value);

    for (const file of files) {
        formData.append('photos', file);
    }

    setMessage('⏳ Отправляем...', 'loading');

    try {
        const submitResult = await ReportFormApi.requestJsonWithFallback(SUBMIT_ENDPOINTS, { method: 'POST', body: formData });
        const result = submitResult.data || {};

        if (submitResult.ok && result.success) {
            setMessage('✓ Форма успешно отправлена!', 'success');
            showToast('✅ Форма успешно отправлена');
            rf.reset();
            selectedReportPhotos = [];
            photos.value = '';
            renderSelectedPhotos();
            setTimeout(() => init(), 1000);
        } else {
            setMessage('✗ ' + (result.error || 'Ошибка при отправке формы'), 'error');
        }
    } catch (error) {
        console.error('Ошибка отправки:', error);
        setMessage('✗ Ошибка соединения с сервером', 'error');
    }
}

rf.addEventListener('submit', submitReportForm);
if (retryConfig) retryConfig.addEventListener('click', init);

init();
