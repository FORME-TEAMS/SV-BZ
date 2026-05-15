// Исправленный URL - без /api
const API_BASE = ''; // legacy var

const CONFIG_ENDPOINTS = ['/api/public/report-form/config'];
const SUBMIT_ENDPOINTS = ['/api/public/report-form/submit'];

const rf = document.getElementById('rf');
const msg = document.getElementById('msg');
const machine = document.getElementById('machine');
const comment = document.getElementById('comment');
const category = document.getElementById('category');
const fioSelect = document.getElementById('fioSelect');
const photos = document.getElementById('photos');
const fileName = document.getElementById('fileName');
const retryConfig = document.getElementById('retryConfig');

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
    fillSelect(fioSelect, 'Загрузка списка ФИО...', []);
    fillSelect(category, 'Загрузка категорий...', []);
    fioSelect.disabled = true;
    category.disabled = true;
    setHidden(retryConfig, true);
    setMessage('⏳ Загружаем списки ФИО и категорий...', 'loading');
}

function setListsReady(configData) {
    const fioOptions = (configData.fioOptions && configData.fioOptions.length) ? configData.fioOptions : [];
    const categoryOptions = (configData.categoryOptions && configData.categoryOptions.length) ? configData.categoryOptions : ['NRP', 'Другое'];

    fillSelect(fioSelect, fioOptions.length ? 'Выберите ФИО' : 'Список ФИО пуст', fioOptions);
    fillSelect(category, 'Выберите категорию', categoryOptions);
    fioSelect.disabled = false;
    category.disabled = false;
    setHidden(retryConfig, true);
    setMessage('', '');
}

function setListsFallback(error) {
    console.error('Ошибка загрузки конфигурации:', error);
    fillSelect(fioSelect, 'Список ФИО недоступен', []);
    fillSelect(category, 'Выберите категорию', ['NRP', 'Другое']);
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

photos.addEventListener('change', () => {
    const fileList = [...photos.files].slice(0, 5);
    if (fileList.length) {
        fileName.textContent = `${fileList.length} файл(ов): ${fileList.map(f => f.name).join(', ')}`;
    } else {
        fileName.textContent = 'Файлы не выбраны';
    }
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
    const online = document.querySelector('input[name="online"]:checked');
    const files = [...photos.files].slice(0, 5);
    const machineNumber = machine.value.trim();
    const categoryValue = category.value;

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

    if (!online) {
        setMessage('✗ Укажите, в сети ли аппарат', 'error');
        return;
    }

    const formData = new FormData();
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
            fileName.textContent = 'Файлы не выбраны';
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
