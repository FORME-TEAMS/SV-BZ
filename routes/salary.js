const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { Parser } = require('json2csv');
const { calculateSalary, generateSalaryReport } = require('../services/salaryCalculator');
const { getSalarySettings } = require('../services/salarySettings');
const { logAudit } = require('../services/auditService');
const { csvTemplate } = require('../services/csvService');
const { timeAsyncOperation, recordCityScopeDenied } = require('../services/observability');
const { cityScopeForQuery, canAccessCity } = require('../services/authService');
const { cityMeta: buildCityMeta } = require('../services/cityMeta');

const router = express.Router();

const MAX_SALARY_UPLOAD_SIZE = 20 * 1024 * 1024;

function salaryCityMeta(cityScope = [], requestedCity = '') {
    return buildCityMeta({ scope: cityScope, cityFilter: requestedCity, allCitiesLabel: 'Все города' });
}

function currentLogin(req) {
    return req.authUser?.login || req.authUser?.username || '';
}

function denySalaryCity(req, city) {
    recordCityScopeDenied({ module: 'salary', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: currentLogin(req) });
    const error = new Error(`Нет доступа к городу: ${city}`);
    error.status = 403;
    return error;
}

const upload = multer({ 
    dest: 'uploads/',
    limits: { fileSize: MAX_SALARY_UPLOAD_SIZE },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext !== '.csv') {
            return cb(new Error('Только CSV файлы разрешены!'), false);
        }
        cb(null, true);
    }
});


router.get('/template.csv', async (req, res) => {
    const csv = csvTemplate(
        ['ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название', 'ID вендинга', 'Тип задачи', 'План', 'Факт', 'Регион', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса', 'Резолюция'],
        [{
            'ID задачи': 'TASK-1',
            'ID исполнителя': '100',
            'ФИО исполнителя': 'Иванов Иван',
            'ID слота': 'SLOT-1',
            'ID локации': 'LOC-1',
            'Название': 'Точка 1',
            'ID вендинга': '12345',
            'Тип задачи': 'Инж',
            'План': '2026-05-06 10:00:00',
            'Факт': '2026-05-06 10:30:00',
            'Регион': 'Москва',
            'Дата создания': '2026-05-06 09:00:00',
            'Дата назначения': '2026-05-06 09:10:00',
            'Итоговый статус': 'Выполнено',
            'Дата итогового статуса': '2026-05-06 10:30:00',
            'Резолюция': ''
        }],
        { delimiter: ',' }
    );
    await logAudit({ entityType: 'salary', entityId: 'template.csv', action: 'template_download', createdBy: req.authUser?.login || '', after: { fileName: 'salary_template.csv' } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="salary_template.csv"');
    res.send(csv);
});

router.post('/upload', upload.single('file'), async (req, res) => timeAsyncOperation('salary.upload', async () => {
    try {
        if (!req.file) throw new Error('Файл не загружен');
        
        const groupIntervalMinutes = parseInt(req.body.interval) || 30;
        const fileType = req.body.fileType || 'general'; // Получаем тип файла
        const filePath = req.file.path;
        
        console.log(`\n📁 Обработка файла: ${req.file.originalname}`);
        console.log(`📊 Интервал группировки: ${groupIntervalMinutes} мин`);
        console.log(`📁 Тип файла: ${fileType}`);
        
        const requestedCity = String(req.body.city || '').trim();
        if (requestedCity && !canAccessCity(req.authUser, requestedCity)) {
            throw denySalaryCity(req, requestedCity);
        }
        const salarySettings = await getSalarySettings();
        const cityScope = requestedCity ? [requestedCity] : cityScopeForQuery(req.authUser);
        const cityMeta = salaryCityMeta(cityScope, requestedCity);
        const { employees, visits, cityStats } = await calculateSalary(filePath, fs, groupIntervalMinutes, fileType, salarySettings, { allowedCities: cityScope });
        
        // Собираем все даты
        const allDates = new Set();
        for (const emp of employees.values()) {
            for (const date of emp.dailyData.keys()) {
                allDates.add(date);
            }
        }
        const sortedDates = Array.from(allDates).sort((a, b) => {
            const [da, ma, ya] = a.split('.');
            const [db, mb, yb] = b.split('.');
            return new Date(ya, ma - 1, da) - new Date(yb, mb - 1, db);
        });
        
        // Генерируем CSV отчет
        const csvData = generateSalaryReport(employees, sortedDates);
        
        const fields = [
            'applied_city_scope', 'applied_city_filter', 'ФИО', 'вендер', 'количество смен',
            'КУРЬЕР Операции (Загрузка/Выгрузка)',
            'ИНЖ Операции', 'МУВ Операции (полевые)', 'IoT Операции',
            'всего операций', 'удалено дублей', 'первая точка', 'последняя точка', 'промежутки между точками более 2 часов', 'время выполнения (мин)', 'время выполнения',
            ...sortedDates,
            'Сумма'
        ];
        
        const json2csvParser = new Parser({ fields, withBOM: true });
        const csv = json2csvParser.parse(csvData.map((row) => ({ applied_city_scope: cityMeta.cityScopeLabel, applied_city_filter: cityMeta.cityFilter, ...row })));
        
        const outputPath = `uploads/report_${Date.now()}.csv`;
        fs.writeFileSync(outputPath, csv);
        
        // Подсчет общей статистики
        let totalShifts = 0;
        let totalEngineering = 0;
        let totalMover = 0;
        let totalCourier = 0;
        let totalIot = 0;
        let totalExecutionTime = 0;
        let totalSum = 0;
        
        for (const emp of employees.values()) {
            totalShifts += emp.shiftsCount;
            totalEngineering += emp.engineeringOps;
            totalMover += emp.moverOps;
            totalCourier += emp.courierOps;
            totalIot += emp.iotOps;
            totalExecutionTime += emp.totalExecutionTime;
            totalSum += emp.totalSum;
        }
        
        // Формируем данные для отправки на клиент
        const employeesData = Array.from(employees.values()).map(emp => {
            let specialization = 'mover';
            if (emp.engineeringOps > emp.moverOps && emp.engineeringOps > emp.courierOps && emp.engineeringOps > emp.iotOps) {
                specialization = 'engineering';
            } else if (emp.iotOps > emp.engineeringOps && emp.iotOps > emp.moverOps && emp.iotOps > emp.courierOps) {
                specialization = 'iot';
            } else if (emp.courierOps > emp.engineeringOps && emp.courierOps > emp.moverOps && emp.courierOps > emp.iotOps) {
                specialization = 'courier';
            }
            
            return {
                fio: emp.fio,
                vendor: emp.vendor || '—',
                specialization: specialization,
                shiftsCount: emp.shiftsCount,
                engineeringOps: emp.engineeringOps,
                moverOps: emp.moverOps,
                courierOps: emp.courierOps,
                iotOps: emp.iotOps,
                totalExecutionTime: emp.totalExecutionTime,
                removedPointsCount: emp.removedPointsCount || 0,
                firstPointAt: emp.firstPointAt || '',
                lastPointAt: emp.lastPointAt || '',
                longPointGaps: emp.longPointGaps || '',
                totalSum: emp.totalSum,
                dailyData: Array.from(emp.dailyData.entries()).map(([date, data]) => ({
                    date: date,
                    engineeringCount: data.engineeringCount,
                    moverCount: data.moverCount,
                    courierCount: data.courierCount,
                    iotCount: data.iotCount,
                    removedPointsCount: data.removedPointsCount || 0,
                    firstPointAt: data.firstPointAt || '',
                    lastPointAt: data.lastPointAt || '',
                    longPointGaps: data.longPointGaps || '',
                    sum: data.sum
                }))
            };
        });
        
        // Удаляем временный файл
        fs.unlinkSync(filePath);
        
        setTimeout(() => {
            if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
        }, 60000);
        
        await logAudit({
            entityType: 'salary',
            entityId: path.basename(outputPath),
            action: 'calculate',
            createdBy: req.authUser?.login || '',
            after: { fileName: req.file.originalname, fileType, groupIntervalMinutes, ...cityMeta, cityStats, salarySettings }
        });

        res.json({
            success: true,
            csvData: csv,
            filename: path.basename(outputPath),
            salarySettings: salarySettings,
            salarySettingsSource: { source: 'settings', updatedAt: new Date().toISOString() },
            ...cityMeta,
            cityStats,
            stats: {
                totalEmployees: employees.size,
                totalShifts: totalShifts,
                totalEngineering: totalEngineering,
                totalMover: totalMover,
                totalCourier: totalCourier,
                totalIot: totalIot,
                totalExecutionTime: totalExecutionTime,
                totalSum: totalSum
            },
            employees: employeesData
        });
        
    } catch (error) {
        if (error.message !== 'Файл не загружен' && error.status !== 403) console.error('Ошибка:', error);
        if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        res.status(error.status || 500).json({ success: false, error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
}, { requestId: req.requestId, fileName: req.file?.originalname || '', bytes: req.file?.size || 0 }));

router.get('/download/:filename', async (req, res) => {
    const filepath = path.join(__dirname, '../uploads', req.params.filename);
    if (fs.existsSync(filepath)) {
        await logAudit({ entityType: 'salary', entityId: req.params.filename, action: 'download', createdBy: req.authUser?.login || '', after: { fileName: req.params.filename } });
        res.download(filepath);
    } else {
        res.status(404).send('Файл не найден');
    }
});

module.exports = router;
module.exports.MAX_SALARY_UPLOAD_SIZE = MAX_SALARY_UPLOAD_SIZE;
