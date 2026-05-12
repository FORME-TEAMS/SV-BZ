
// Исправленный URL - без /api
const API_BASE = ''; // legacy var


async function init() {
    let configData = { fioOptions: [], categoryOptions: [] };
    
    try {
        // Пробуем получить конфигурацию
        const { ok, data } = await ReportFormApi.requestJsonWithFallback([
            '/api/public/report-form/config',
            '/public/report-form/config'
        ], { cache: 'no-store' });
        if (!ok) throw new Error(data.error || 'Не удалось загрузить конфигурацию');
        configData = data;
        console.log('Загружена конфигурация:', configData);
    } catch (error) {
        console.error('Ошибка загрузки конфигурации:', error);
    }
    
    // Получаем списки (с запасными значениями)
    const fioOptions = (configData.fioOptions && configData.fioOptions.length) ? configData.fioOptions : [];
    const categoryOptions = (configData.categoryOptions && configData.categoryOptions.length) ? configData.categoryOptions : ['NRP', 'Другое'];
    
    // Заполняем список ФИО
    const fioSelect = document.getElementById('fioSelect');
    fioSelect.innerHTML = '<option value="">Выберите ФИО</option>';
    
    if (fioOptions.length > 0) {
        fioOptions.forEach(fio => {
            const option = document.createElement('option');
            option.value = fio;
            option.textContent = fio;
            fioSelect.appendChild(option);
        });
    }
    
    // Заполняем список категорий
    const categorySelect = document.getElementById('category');
    categorySelect.innerHTML = '<option value="">Выберите категорию</option>';
    categoryOptions.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat;
        option.textContent = cat;
        categorySelect.appendChild(option);
    });
}

// Обработчик изменения ФИО
const fioSelect = document.getElementById('fioSelect');
// Обработчик выбора файлов
const photos = document.getElementById('photos');
const fileName = document.getElementById('fileName');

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

// Обработчик отправки формы
const rf = document.getElementById('rf');
const msg = document.getElementById('msg');
const machine = document.getElementById('machine');
const comment = document.getElementById('comment');
const category = document.getElementById('category');

// Функция для подсветки ошибок
function showError(element, message) {
    element.classList.add('error-field');
    msg.textContent = message;
    msg.style.color = '#dc3545';
    setTimeout(() => {
        element.classList.remove('error-field');
    }, 3000);
}

rf.onsubmit = async (e) => {
    e.preventDefault();
    msg.textContent = '';
    msg.style.color = '';
    
    // Получаем ФИО
    const selectedFio = fioSelect.value.trim();
    
    const online = document.querySelector('input[name="online"]:checked');
    const files = [...photos.files].slice(0, 5);
    const machineNumber = machine.value.trim();
    const categoryValue = category.value;
    
    // Валидация
    if (!selectedFio) {
        showError(fioSelect, '✗ Выберите или введите ФИО');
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
        msg.textContent = '✗ Нужно прикрепить минимум 1 фото';
        msg.style.color = '#dc3545';
        return;
    }
    
    if (!online) {
        msg.textContent = '✗ Укажите, в сети ли аппарат';
        msg.style.color = '#dc3545';
        return;
    }
    
    // Отправка данных
    const formData = new FormData();
    formData.append('fio', selectedFio);
    formData.append('machineNumber', machineNumber);
    formData.append('category', categoryValue);
    formData.append('description', comment.value.trim());
    formData.append('online', online.value);
    
    for (const file of files) {
        formData.append('photos', file);
    }
    
    msg.textContent = '⏳ Отправляем...';
    msg.style.color = '#007bff';
    
    try {
        let response = null;
        let result = {};

        for (const submitUrl of ['/api/public/report-form/submit', '/public/report-form/submit']) {
            const submitResult = await ReportFormApi.requestJson(submitUrl, { method: 'POST', body: formData });
            response = { ok: submitResult.ok };
            result = submitResult.data || {};
            if (submitResult.ok) break;
        }

        if (response && response.ok && result.success) {
            msg.textContent = '✓ Форма успешно отправлена!';
            msg.style.color = '#28a745';
            showToast('✅ Форма успешно отправлена');
            
            // Сброс формы
            rf.reset();
            fileName.textContent = 'Файлы не выбраны';
            
            // Перезагружаем списки (чтобы обновить динамические данные)
            setTimeout(() => init(), 1000);
        } else {
            msg.textContent = '✗ ' + (result.error || 'Ошибка при отправке формы');
            msg.style.color = '#dc3545';
        }
    } catch (error) {
        console.error('Ошибка отправки:', error);
        msg.textContent = '✗ Ошибка соединения с сервером';
        msg.style.color = '#dc3545';
    }
};

// Загружаем данные при старте
init();

