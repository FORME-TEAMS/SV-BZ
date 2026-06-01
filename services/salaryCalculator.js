const { findVendor } = require('./vendorMap');
const { DEFAULT_SALARY_SETTINGS, normalizeSalarySettings } = require('./salarySettings');
const { parseCsvFile } = require('./csvService');

// Категории задач
const ENGINEERING_TASKS = [
    'Модульный ремонт',
    'Диагностика аппарата',
    'Обновление ПО'
];

const COURIER_TASKS = [
    'Загрузка аппарата',
    'Выгрузка аппарата'
];

const MOVER_TASKS = [
    'Диагностика зарядки',
    'Поиск зарядки',
    'Изъятие зарядки конкурента',
    'Замена сим-карты',
    'Оклейка и брендинг',
    'NRP'
];

const IOT_TASKS = [
    'Установка IoT',
    'Монтаж IoT',
    'Подключение IoT',
    'Настройка IoT'
];

// Ставки оплаты по умолчанию
const RATES = {
    engineering: DEFAULT_SALARY_SETTINGS.engineeringRate,
    iot: DEFAULT_SALARY_SETTINGS.iotRate,
    mover: DEFAULT_SALARY_SETTINGS.moverRate,
    courier: DEFAULT_SALARY_SETTINGS.courierRate
};

function buildRates(settings = DEFAULT_SALARY_SETTINGS) {
    const normalized = normalizeSalarySettings(settings);
    return {
        engineering: normalized.engineeringRate,
        iot: normalized.iotRate,
        mover: normalized.moverRate,
        courier: normalized.courierRate
    };
}

function getTaskType(cellValue, fileType) {
    if (!cellValue) return null;
    const cellStr = String(cellValue);
    
    // Для курьерского файла - только курьерские задачи
    if (fileType === 'courier') {
        for (const task of COURIER_TASKS) {
            if (cellStr === task || cellStr.includes(task)) {
                return 'courier';
            }
        }
        return null;
    }
    
    // Для муверского/инженерного файла
    if (fileType === 'mover') {
        // Инженерные задачи
        for (const task of ENGINEERING_TASKS) {
            if (cellStr === task || cellStr.includes(task)) {
                return 'engineering';
            }
        }
        // Муверские задачи
        for (const task of MOVER_TASKS) {
            if (cellStr === task || cellStr.includes(task)) {
                return 'mover';
            }
        }
        // IoT задачи
        for (const task of IOT_TASKS) {
            if (cellStr === task || cellStr.includes(task)) {
                return 'iot';
            }
        }
        return null;
    }
    
    // Общий файл - все типы
    for (const task of COURIER_TASKS) {
        if (cellStr === task || cellStr.includes(task)) {
            return 'courier';
        }
    }
    for (const task of ENGINEERING_TASKS) {
        if (cellStr === task || cellStr.includes(task)) {
            return 'engineering';
        }
    }
    for (const task of MOVER_TASKS) {
        if (cellStr === task || cellStr.includes(task)) {
            return 'mover';
        }
    }
    for (const task of IOT_TASKS) {
        if (cellStr === task || cellStr.includes(task)) {
            return 'iot';
        }
    }
    return null;
}

function parseDateTime(dateTimeStr) {
    if (!dateTimeStr) return null;
    const str = String(dateTimeStr);
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
    if (match) {
        return new Date(Date.UTC(
            parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]),
            parseInt(match[4]), parseInt(match[5]), parseInt(match[6])
        ));
    }
    return null;
}

function formatDate(date) {
    return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
}

function applyMoverDailyFixedPay(emp, daily, settings = DEFAULT_SALARY_SETTINGS) {
    const normalized = normalizeSalarySettings(settings);
    const rates = buildRates(normalized);
    if (daily.moverCount < normalized.moverFixedMin || daily.moverCount > normalized.moverFixedMax) {
        return;
    }

    const fixedEquivalentOps = normalized.moverRate ? normalized.moverFixedPay / normalized.moverRate : daily.moverCount;
    const additionalMoverOps = fixedEquivalentOps - daily.moverCount;
    if (additionalMoverOps <= 0) return;

    const delta = additionalMoverOps * rates.mover;
    daily.moverCount = fixedEquivalentOps;
    emp.moverOps += additionalMoverOps;
    daily.sum += delta;
    emp.totalSum += delta;
}

function cityKey(value) {
    return String(value || '').trim().toLowerCase();
}

function readCSVAsArray(filePath) {
    const parsed = parseCsvFile(filePath, { headers: false });
    return Promise.resolve(parsed.rows.map((row) => row.values));
}


async function calculateSalary(filePath, fs, groupIntervalMinutes = 30, fileType = 'general', salarySettings = DEFAULT_SALARY_SETTINGS, options = {}) {
    const normalizedSalarySettings = normalizeSalarySettings(salarySettings);
    const rates = buildRates(normalizedSalarySettings);
    const allowedCities = Array.isArray(options.allowedCities) ? options.allowedCities.map((city) => String(city || '').trim()).filter(Boolean) : [];
    const allowedCitySet = allowedCities.length ? new Set(allowedCities.map(cityKey)) : null;
    const rows = await readCSVAsArray(filePath);
    
    if (rows.length === 0) throw new Error('Файл пуст');

    console.log(`\n📄 Найдено строк в файле: ${rows.length}`);
    console.log(`📁 Тип файла: ${fileType}`);
    
    // Определяем наличие заголовка
    const hasHeader = rows[0][0] === 'ID задачи' || rows[0][2] === 'ФИО исполнителя';
    const startRow = hasHeader ? 1 : 0;
    
    // Определяем индексы в зависимости от типа файла
    let idxFio = 2;        // ФИО исполнителя (везде одинаково)
    let idxTask = 7;       // Тип задачи (везде одинаково)
    let idxStatus = 0;     // Итоговый статус
    let idxDateStatus = 0; // Дата итогового статуса
    let idxDateAssign = 0; // Дата назначения
    let idxCity = 10;      // Регион/город
    
    if (fileType === 'courier') {
        // Курьерский файл: 16 колонок (нет колонки Резолюция)
        // [0]-ID, [1]-ID_исп, [2]-ФИО, [3]-ID_слота, [4]-ID_локации, [5]-Название, [6]-ID_венд, [7]-Тип, [8]-План, [9]-Факт, [10]-Регион, [11]-Дата_созд, [12]-Дата_назн, [13]-Статус, [14]-Дата_статуса
        idxStatus = 13;
        idxDateStatus = 14;
        idxDateAssign = 12;
        idxCity = 10;
        console.log(`📋 КУРЬЕРСКИЙ файл (16 колонок): статус в [${idxStatus}], дата статуса в [${idxDateStatus}]`);
    } else {
        // Муверский/инженерный и общий файл: 17 колонок
        // [0]-ID, [1]-ID_исп, [2]-ФИО, [3]-ID_слота, [4]-ID_локации, [5]-Название, [6]-ID_венд, [7]-Тип, [8]-Резолюция, [9]-Регион, [10]-Дата_созд, [11]-Дата_назн, [12]-Статус, [13]-Дата_статуса
        idxStatus = 12;
        idxDateStatus = 13;
        idxDateAssign = 11;
        idxCity = 9;
        console.log(`📋 МУВЕР/ИНЖЕНЕР/ОБЩИЙ файл (17 колонок): статус в [${idxStatus}], дата статуса в [${idxDateStatus}]`);
    }
    
    console.log(`📋 Индексы: ФИО=[${idxFio}], Задача=[${idxTask}], Статус=[${idxStatus}], Дата статуса=[${idxDateStatus}], Дата назначения=[${idxDateAssign}]`);
    
    if (hasHeader) {
        console.log(`📋 Заголовок обнаружен, начинаем с строки ${startRow}`);
        console.log(`   Пример: ФИО="${rows[0][idxFio]}", Задача="${rows[0][idxTask]}", Статус="${rows[0][idxStatus]}"`);
    }
    
    // Показываем пример первой строки данных
    if (rows.length > startRow) {
        console.log(`\n📋 ПЕРВАЯ СТРОКА ДАННЫХ:`);
        console.log(`   ФИО: "${rows[startRow][idxFio]}"`);
        console.log(`   Тип задачи: "${rows[startRow][idxTask]}"`);
        console.log(`   Статус: "${rows[startRow][idxStatus]}"`);
        console.log(`   Дата статуса: "${rows[startRow][idxDateStatus]}"`);
        console.log(`   Дата назначения: "${rows[startRow][idxDateAssign]}"`);
    }
    
    const operations = [];
    let stats = {
        total: rows.length - (hasHeader ? 1 : 0),
        noFio: 0,
        noTask: 0,
        notCompleted: 0,
        noDate: 0,
        wrongTaskType: 0,
        wrongCity: 0,
        unknownCity: 0,
        added: 0,
        statusCounts: new Map(),
        taskTypeCounts: {
            courier: 0,
            engineering: 0,
            mover: 0,
            iot: 0,
            unknown: 0
        }
    };

    for (let idx = startRow; idx < rows.length; idx++) {
        const row = rows[idx];
        
        const fio = row[idxFio];                    // ФИО исполнителя
        const taskRaw = row[idxTask];               // Тип задачи
        const finalStatus = row[idxStatus];         // Итоговый статус
        const finalDateStr = row[idxDateStatus];    // Дата итогового статуса
        const assignedDateStr = row[idxDateAssign]; // Дата назначения
        const city = String(row[idxCity] || '').trim();

        if (!city) stats.unknownCity++;
        if (allowedCitySet && !allowedCitySet.has(cityKey(city))) {
            stats.wrongCity++;
            continue;
        }
        
        if (finalStatus) {
            stats.statusCounts.set(finalStatus, (stats.statusCounts.get(finalStatus) || 0) + 1);
        }
        
        if (!fio) { stats.noFio++; continue; }
        if (!taskRaw) { stats.noTask++; continue; }
        
        if (finalStatus !== 'Выполнена') { 
            stats.notCompleted++; 
            continue; 
        }
        
        const taskType = getTaskType(taskRaw, fileType);
        if (!taskType) { 
            stats.wrongTaskType++; 
            stats.taskTypeCounts.unknown++;
            continue; 
        }
        
        if (taskType === 'courier') stats.taskTypeCounts.courier++;
        if (taskType === 'engineering') stats.taskTypeCounts.engineering++;
        if (taskType === 'mover') stats.taskTypeCounts.mover++;
        if (taskType === 'iot') stats.taskTypeCounts.iot++;
        
        let dateStr = finalDateStr;
        if (!dateStr || dateStr === '') {
            dateStr = assignedDateStr;
        }
        if (!dateStr || dateStr === '') {
            stats.noDate++;
            continue;
        }
        
        const taskDate = parseDateTime(dateStr);
        if (!taskDate) {
            stats.noDate++;
            continue;
        }
        
        let executionTime = 5;
        if (assignedDateStr && assignedDateStr !== '' && finalDateStr && finalDateStr !== '') {
            const assignedDate = parseDateTime(assignedDateStr);
            const completedDate = parseDateTime(finalDateStr);
            if (assignedDate && completedDate) {
                executionTime = Math.round((completedDate - assignedDate) / 1000 / 60);
                if (executionTime < 1) executionTime = 1;
                if (executionTime > 60) executionTime = 30;
            }
        }
        
        operations.push({
            fio: String(fio).trim(),
            taskType: taskType,
            taskName: taskRaw,
            completedDate: taskDate,
            executionTime: executionTime,
            timestamp: taskDate.getTime()
        });
        
        stats.added++;
    }

    console.log(`\n📊 СТАТИСТИКА ПО СТАТУСАМ:`);
    for (const [status, count] of stats.statusCounts) {
        console.log(`   "${status}": ${count} раз(а)`);
    }

    console.log(`\n📊 ТИПЫ ЗАДАЧ (по классификации):`);
    console.log(`   КУРЬЕР (Загрузка/Выгрузка): ${stats.taskTypeCounts.courier}`);
    console.log(`   ИНЖЕНЕР: ${stats.taskTypeCounts.engineering}`);
    console.log(`   МУВЕР (полевые): ${stats.taskTypeCounts.mover}`);
    console.log(`   IoT: ${stats.taskTypeCounts.iot}`);
    console.log(`   НЕИЗВЕСТНЫЕ: ${stats.taskTypeCounts.unknown}`);

    console.log(`\n📊 СТАТИСТИКА ОБРАБОТКИ:`);
    console.log(`   Всего строк (без заголовка): ${stats.total}`);
    console.log(`   Без ФИО: ${stats.noFio}`);
    console.log(`   Без задачи: ${stats.noTask}`);
    console.log(`   Не выполнено: ${stats.notCompleted}`);
    console.log(`   Неверный тип задачи: ${stats.wrongTaskType}`);
    if (allowedCitySet) console.log(`   Не из города пользователя: ${stats.wrongCity}`);
    console.log(`   Без даты: ${stats.noDate}`);
    console.log(`   ✅ Добавлено операций: ${stats.added}`);
    
    if (operations.length === 0) {
        const cityHint = allowedCitySet ? ` для городов: ${allowedCities.join(', ')}` : '';
        throw new Error(`Нет выполненных операций${cityHint}. Статусы в файле: ${Array.from(stats.statusCounts.keys()).slice(0, 5).join(', ')}`);
    }

    // Сортируем операции
    operations.sort((a, b) => {
        if (a.fio !== b.fio) return a.fio.localeCompare(b.fio);
        return a.timestamp - b.timestamp;
    });

    // Группируем в посещения
    const visits = [];
    const intervalMs = groupIntervalMinutes * 60 * 1000;

    for (const op of operations) {
        let lastVisit = null;
        for (let i = visits.length - 1; i >= 0; i--) {
            if (visits[i].fio === op.fio) {
                lastVisit = visits[i];
                break;
            }
        }
        
        if (!lastVisit || (op.timestamp - lastVisit.endTimestamp > intervalMs)) {
            visits.push({
                fio: op.fio,
                date: op.completedDate,
                taskType: op.taskType,
                startTimestamp: op.timestamp,
                endTimestamp: op.timestamp,
                totalExecutionTime: op.executionTime,
                operations: [op],
                engineeringCount: op.taskType === 'engineering' ? 1 : 0,
                moverCount: op.taskType === 'mover' ? 1 : 0,
                courierCount: op.taskType === 'courier' ? 1 : 0,
                iotCount: op.taskType === 'iot' ? 1 : 0
            });
        } else {
            lastVisit.operations.push(op);
            lastVisit.totalExecutionTime += op.executionTime;
            if (op.timestamp > lastVisit.endTimestamp) {
                lastVisit.endTimestamp = op.timestamp;
            }
            if (op.taskType === 'engineering') lastVisit.engineeringCount++;
            if (op.taskType === 'mover') lastVisit.moverCount++;
            if (op.taskType === 'courier') lastVisit.courierCount++;
            if (op.taskType === 'iot') lastVisit.iotCount++;
        }
    }

    console.log(`🔄 Сформировано посещений: ${visits.length}`);

    // Агрегируем по сотрудникам
    const employees = new Map();

    for (const visit of visits) {
        if (!employees.has(visit.fio)) {
            employees.set(visit.fio, {
                fio: visit.fio,
                vendor: findVendor(visit.fio),
                engineeringOps: 0,
                moverOps: 0,
                courierOps: 0,
                iotOps: 0,
                shiftsCount: 0,
                totalSum: 0,
                totalExecutionTime: 0,
                dailyData: new Map(),
                uniqueDays: new Set()
            });
        }
        
        const emp = employees.get(visit.fio);
        const dateKey = formatDate(visit.date);
        
        if (!emp.dailyData.has(dateKey)) {
            emp.dailyData.set(dateKey, {
                engineeringCount: 0,
                moverCount: 0,
                courierCount: 0,
                iotCount: 0,
                sum: 0
            });
        }
        
        const daily = emp.dailyData.get(dateKey);
        
        if (visit.engineeringCount > 0) {
            emp.engineeringOps += visit.engineeringCount;
            daily.engineeringCount += visit.engineeringCount;
            const cost = visit.engineeringCount * rates.engineering;
            emp.totalSum += cost;
            daily.sum += cost;
        }
        
        if (visit.moverCount > 0) {
            emp.moverOps += visit.moverCount;
            daily.moverCount += visit.moverCount;
            const cost = visit.moverCount * rates.mover;
            emp.totalSum += cost;
            daily.sum += cost;
        }
        
        if (visit.courierCount > 0) {
            emp.courierOps += visit.courierCount;
            daily.courierCount += visit.courierCount;
            const cost = visit.courierCount * rates.courier;
            emp.totalSum += cost;
            daily.sum += cost;
        }
        
        if (visit.iotCount > 0) {
            emp.iotOps += visit.iotCount;
            daily.iotCount += visit.iotCount;
            const cost = visit.iotCount * rates.iot;
            emp.totalSum += cost;
            daily.sum += cost;
        }
        
        emp.totalExecutionTime += visit.totalExecutionTime;
        emp.uniqueDays.add(dateKey);
    }
    
    for (const emp of employees.values()) {
        for (const daily of emp.dailyData.values()) {
            applyMoverDailyFixedPay(emp, daily, normalizedSalarySettings);
        }
        emp.shiftsCount = emp.uniqueDays.size;
    }

    console.log(`\n💰 ИТОГОВАЯ СТАТИСТИКА ЗАРПЛАТЫ:`);
    let totalSumAll = 0;
    for (const emp of employees.values()) {
        console.log(`\n👤 ${emp.fio} (${emp.vendor || 'нет вендера'})`);
        console.log(`   📊 КУРЬЕР: ${emp.courierOps}, ИНЖ: ${emp.engineeringOps}, МУВ: ${emp.moverOps}, IoT: ${emp.iotOps}`);
        console.log(`   💰 Сумма: ${emp.totalSum.toLocaleString()} ₽`);
        totalSumAll += emp.totalSum;
    }
    console.log(`\n💰 ОБЩАЯ СУММА: ${totalSumAll.toLocaleString()} ₽`);

    return { employees, visits, cityStats: { cityScope: allowedCities, filteredByCity: stats.wrongCity, unknownCity: stats.unknownCity } };
}

function generateSalaryReport(employees, sortedDates) {
    const csvData = [];
    for (const emp of employees.values()) {
        const hours = Math.floor(emp.totalExecutionTime / 60);
        const minutes = emp.totalExecutionTime % 60;
        const timeStr = hours > 0 ? `${hours} ч ${minutes} мин` : `${minutes} мин`;
        
        const row = {
            'ФИО': emp.fio,
            'вендер': emp.vendor || '—',
            'количество смен': emp.shiftsCount,
            'КУРЬЕР Операции (Загрузка/Выгрузка)': emp.courierOps,
            'ИНЖ Операции': emp.engineeringOps,
            'МУВ Операции (полевые)': emp.moverOps,
            'IoT Операции': emp.iotOps,
            'всего операций': emp.courierOps + emp.engineeringOps + emp.moverOps + emp.iotOps,
            'время выполнения (мин)': emp.totalExecutionTime,
            'время выполнения': timeStr
        };
        
        for (const date of sortedDates) {
            const daily = emp.dailyData.get(date);
            if (daily) {
                const totalOps = daily.courierCount + daily.engineeringCount + daily.moverCount + daily.iotCount;
                row[date] = `${totalOps} (${daily.sum}₽)`;
            } else {
                row[date] = '-';
            }
        }
        
        row['Сумма'] = emp.totalSum;
        csvData.push(row);
    }
    return csvData;
}

module.exports = {
    calculateSalary,
    generateSalaryReport,
    ENGINEERING_TASKS,
    COURIER_TASKS,
    MOVER_TASKS,
    IOT_TASKS,
    RATES,
    buildRates,
    applyMoverDailyFixedPay
};