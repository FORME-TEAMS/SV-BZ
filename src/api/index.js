import statsRoutes from './stats.js';
import limitRoutes from './limits.js';
import expenseRoutes from './expenses.js';
import budgetRoutes from './budget.js';
import goalsRoutes from './goals.js';
import paymentsRoutes from './payments.js';
export function setupApiRoutes(app, pool) {
    // ============ СТАТИСТИКА ============
    app.get('/api/stats', (req, res) => statsRoutes.getStats(req, res, pool));
    app.get('/api/stats/period', (req, res) => statsRoutes.getPeriodStats(req, res, pool));
    
    // ============ ЛИМИТЫ ============
    app.post('/api/set-limit', (req, res) => limitRoutes.setLimit(req, res, pool));
    app.get('/api/limits', (req, res) => limitRoutes.getLimits(req, res, pool));
    app.get('/api/limits/history', (req, res) => limitRoutes.getLimitsHistory(req, res, pool));
    app.delete('/api/limits/:id', (req, res) => limitRoutes.deleteLimit(req, res, pool));
    
    // ============ РАСХОДЫ ============
    app.post('/api/add-expense', (req, res) => expenseRoutes.addExpense(req, res, pool));
    app.get('/api/expenses', (req, res) => expenseRoutes.getExpenses(req, res, pool));
    app.get('/api/expenses/today', (req, res) => expenseRoutes.getTodayExpenses(req, res, pool));
    app.get('/api/expenses/month', (req, res) => expenseRoutes.getMonthExpenses(req, res, pool));
    app.get('/api/expenses/categories', (req, res) => expenseRoutes.getExpensesByCategory(req, res, pool));
    app.get('/api/expenses/:id', (req, res) => expenseRoutes.getExpenseById(req, res, pool));
    app.delete('/api/expenses/:id', (req, res) => expenseRoutes.deleteExpense(req, res, pool));
    app.put('/api/expenses/:id', (req, res) => expenseRoutes.updateExpense(req, res, pool));
    app.get('/api/export', (req, res) => expenseRoutes.exportExpenses(req, res, pool));
    
    // ============ БЮДЖЕТ ============
    app.get('/api/budget', (req, res) => budgetRoutes.getBudget(req, res, pool));
    app.post('/api/budget/income', (req, res) => budgetRoutes.addIncome(req, res, pool));
    app.post('/api/budget/withdraw', (req, res) => budgetRoutes.withdrawCash(req, res, pool));
    app.get('/api/budget/operations', (req, res) => budgetRoutes.getOperations(req, res, pool));
    app.get('/api/budget/operations/recent', (req, res) => budgetRoutes.getRecentOperations(req, res, pool));
    
    // ============ ЦЕЛИ ============
    app.get('/api/goals', (req, res) => goalsRoutes.getGoals(req, res, pool));
    app.get('/api/goals/active', (req, res) => goalsRoutes.getActiveGoals(req, res, pool));
    app.get('/api/goals/completed', (req, res) => goalsRoutes.getCompletedGoals(req, res, pool));
    app.get('/api/goals/:id', (req, res) => goalsRoutes.getGoalById(req, res, pool));
    app.post('/api/goals', (req, res) => goalsRoutes.createGoal(req, res, pool));
    app.put('/api/goals/:id', (req, res) => goalsRoutes.updateGoal(req, res, pool));
    app.delete('/api/goals/:id', (req, res) => goalsRoutes.deleteGoal(req, res, pool));
    app.post('/api/goals/:id/fund', (req, res) => goalsRoutes.fundGoal(req, res, pool));
    app.post('/api/goals/:id/complete', (req, res) => goalsRoutes.completeGoal(req, res, pool));
    
    // ============ ПЛАТЕЖИ ============
    app.get('/api/payments', (req, res) => paymentsRoutes.getPayments(req, res, pool));
    app.get('/api/payments/active', (req, res) => paymentsRoutes.getActivePayments(req, res, pool));
    app.get('/api/payments/upcoming', (req, res) => paymentsRoutes.getUpcomingPayments(req, res, pool));
    app.get('/api/payments/:id', (req, res) => paymentsRoutes.getPaymentById(req, res, pool));
    app.post('/api/payments', (req, res) => paymentsRoutes.createPayment(req, res, pool));
    app.put('/api/payments/:id', (req, res) => paymentsRoutes.updatePayment(req, res, pool));
    app.delete('/api/payments/:id', (req, res) => paymentsRoutes.deletePayment(req, res, pool));
    app.post('/api/payments/:id/toggle', (req, res) => paymentsRoutes.togglePayment(req, res, pool));
    

    // ============ ОБЩИЕ МАРШРУТЫ ============
    app.get('/api/health', (req, res) => {
        res.json({
            success: true,
            status: 'ok',
            timestamp: new Date().toISOString(),
            version: '1.0.0'
        });
    });
    
    // 404 обработчик для API
    app.use('/api/*', (req, res) => {
        res.status(404).json({
            success: false,
            error: 'API endpoint not found',
            path: req.originalUrl
        });
    });
    
    // Обработчик ошибок
    app.use((err, req, res, next) => {
        console.error('API Error:', err);
        res.status(500).json({
            success: false,
            error: err.message,
            ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
        });
    });
}