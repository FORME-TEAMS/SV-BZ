const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { Parser } = require('json2csv');
const { calculateSalary, generateSalaryReport } = require('../services/salaryCalculator');

const router = express.Router();

const upload = multer({ 
    dest: 'uploads/',
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext !== '.csv') {
            return cb(new Error('Только CSV файлы разрешены!'), false);
        }
        cb(null, true);
    }
});

router.post('/upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) throw new Error('Файл не загружен');
        
        const groupIntervalMinutes = parseInt(req.body.interval) || 30;
        const fileType = req.body.fileType || 'general'; // Получаем тип файла
        const filePath = req.file.path;
        
        console.log(`\n📁 Обработка файла: ${req.file.originalname}`);
        console.log(`📊 Интервал группировки: ${groupIntervalMinutes} мин`);
        console.log(`📁 Тип файла: ${fileType}`);
        
        const { employees, visits } = await calculateSalary(filePath, fs, groupIntervalMinutes, fileType);
        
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
            'ФИО', 'вендер', 'количество смен',
            'КУРЬЕР Операции (Загрузка/Выгрузка)',
            'ИНЖ Операции', 'МУВ Операции (полевые)', 'IoT Операции',
            'всего операций', 'время выполнения (мин)', 'время выполнения',
            ...sortedDates,
            'Сумма'
        ];
        
        const json2csvParser = new Parser({ fields, withBOM: true });
        const csv = json2csvParser.parse(csvData);
        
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
                totalSum: emp.totalSum,
                dailyData: Array.from(emp.dailyData.entries()).map(([date, data]) => ({
                    date: date,
                    engineeringCount: data.engineeringCount,
                    moverCount: data.moverCount,
                    courierCount: data.courierCount,
                    iotCount: data.iotCount,
                    sum: data.sum
                }))
            };
        });
        
        // Удаляем временный файл
        fs.unlinkSync(filePath);
        
        setTimeout(() => {
            if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
        }, 60000);
        
        res.json({
            success: true,
            csvData: csv,
            filename: path.basename(outputPath),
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
        console.error('Ошибка:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

router.get('/download/:filename', (req, res) => {
    const filepath = path.join(__dirname, '../uploads', req.params.filename);
    if (fs.existsSync(filepath)) {
        res.download(filepath);
    } else {
        res.status(404).send('Файл не найден');
    }
});

module.exports = router;