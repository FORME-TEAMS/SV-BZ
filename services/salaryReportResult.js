const { Parser } = require('json2csv');
const { generateSalaryReport } = require('./salaryCalculator');
function formatSalaryResult({ employees, cityStats }, cityMeta) {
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
            'всего операций', 'удалено дублей', 'время выполнения (мин)', 'время выполнения',
            ...sortedDates,
            'Сумма'
        ];
        
        const json2csvParser = new Parser({ fields, withBOM: true });
        const csv = json2csvParser.parse(csvData.map((row) => ({ applied_city_scope: cityMeta.cityScopeLabel, applied_city_filter: cityMeta.cityFilter, ...row })));
        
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
                fraud: emp.fraud || { windowMinutes: 5, total: 0, machineCount: 0, machines: [] },
                totalSum: emp.totalSum,
                dailyData: Array.from(emp.dailyData.entries()).map(([date, data]) => ({
                    date: date,
                    engineeringCount: data.engineeringCount,
                    moverCount: data.moverCount,
                    courierCount: data.courierCount,
                    iotCount: data.iotCount,
                    removedPointsCount: data.removedPointsCount || 0,
                    sum: data.sum
                }))
            };
        });
        
  return { csv, cityStats, employeesData, stats: { totalEmployees: employees.size, totalShifts, totalEngineering, totalMover, totalCourier, totalIot, totalExecutionTime, totalSum } };
}
module.exports = { formatSalaryResult };
