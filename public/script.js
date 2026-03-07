// script.js - Полная исправленная версия с защитой от дублирования

// Глобальные переменные
let categoriesChart = null;
let dailyChart = null;
let lastUpdate = null;
let currentLimits = {
    daily: { limit: 0, used: 0, remaining: 0, usage: 0, status: 'normal' },
    monthly: { limit: 0, used: 0, remaining: 0, usage: 0, status: 'normal' }
};

// Флаги для защиты от двойных кликов
let isAddingExpense = false;
let isSettingLimit = false;

// Форматирование валюты
function formatCurrency(amount) {
    if (amount === undefined || amount === null || isNaN(amount)) return '0 ₽';
    return new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency: 'RUB',
        minimumFractionDigits: 0
    }).format(amount);
}

// Форматирование даты
function formatDate(dateString) {
    try {
        if (!dateString) return 'Недавно';
        const date = new Date(dateString);
        if (isNaN(date.getTime())) {
            console.warn('Неверная дата:', dateString);
            return 'Недавно';
        }
        
        const now = new Date();
        const diff = Math.floor((now - date) / (1000 * 60));
        
        if (diff < 1) {
            return 'Только что';
        } else if (diff < 60) {
            return `${diff} мин. назад`;
        } else if (diff < 1440) {
            return `${Math.floor(diff / 60)} ч. назад`;
        } else {
            return date.toLocaleDateString('ru-RU', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit'
            });
        }
    } catch (error) {
        console.error('Ошибка форматирования даты:', error, 'Дата:', dateString);
        return 'Недавно';
    }
}

// Получение отображаемого имени действия (без дублирования эмодзи)
function getActionDisplayName(action, details = '') {
    const actionConfig = {
        'income_added': { icon: '💰', default: 'Доход' },
        'cash_withdrawn': { icon: '💸', default: 'Снятие наличных' },
        'expense_added': { icon: '🛒', default: 'Расход' },
        'expense_web': { icon: '🛒', default: 'Расход' },
        'goal_added': { icon: '🎯', default: 'Новая цель' },
        'goal_funded': { icon: '🎯', default: 'Пополнение цели' },
        'payment_added': { icon: '📅', default: 'Новый платеж' },
        'expense_deleted': { icon: '↩️', default: 'Возврат расхода' },
        'limit_set': { icon: '🎚️', default: 'Установлен лимит' }
    };
    
    const config = actionConfig[action] || { icon: '⚙️', default: 'Операция' };
    
    // Если нет деталей, возвращаем стандартный формат
    if (!details) {
        return `${config.icon} ${config.default}`;
    }
    
    // Для расходов через веб
    if (action === 'expense_web' && details.includes('Расход через веб:')) {
        let text = details.split('Расход через веб:')[1]?.trim() || '';
        text = text.split('-')[0]?.trim() || text.split(':')[0]?.trim() || '';
        text = text.replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
        return text ? `${config.icon} ${text}` : `${config.icon} Расход`;
    }
    
    // Для обычных расходов
    if ((action === 'expense_added' || action === 'expense_web') && details.includes('Расход ')) {
        let text = details.split('Расход ')[1]?.trim() || '';
        text = text.split(':')[0]?.trim() || text.split('-')[0]?.trim() || '';
        text = text.replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
        return text ? `${config.icon} ${text}` : `${config.icon} Расход`;
    }
    
    // Для дохода
    if (action === 'income_added') {
        return `${config.icon} Доход`;
    }
    
    // Для целей
    if (action.includes('goal')) {
        return `${config.icon} Цель`;
    }
    
    // Для платежей
    if (action.includes('payment')) {
        return `${config.icon} Платеж`;
    }
    
    // Для лимитов
    if (action === 'limit_set') {
        return `${config.icon} Лимит`;
    }
    
    // По умолчанию
    return `${config.icon} ${config.default}`;
}

// Получение класса для операции
function getOperationClass(action) {
    if (action.includes('income')) return 'operation-income';
    if (action.includes('expense') || action === 'cash_withdrawn') return 'operation-expense';
    if (action.includes('goal')) return 'operation-goal';
    if (action.includes('payment')) return 'operation-payment';
    if (action.includes('limit')) return 'operation-limit';
    return '';
}

// Показать уведомление
function showNotification(message, type = 'info') {
    const alertClass = {
        'success': 'alert-success',
        'error': 'alert-danger',
        'info': 'alert-info',
        'warning': 'alert-warning'
    }[type] || 'alert-info';

    const iconMap = {
        'success': 'check-circle',
        'error': 'exclamation-triangle',
        'info': 'info-circle',
        'warning': 'exclamation-circle'
    };

    const notification = document.createElement('div');
    notification.className = `alert ${alertClass} alert-dismissible fade show`;
    notification.innerHTML = `
        <i class="fas fa-${iconMap[type]} me-2"></i>
        ${message}
        <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
    `;
    
    const container = document.getElementById('notificationArea');
    if (container) {
        container.insertBefore(notification, container.firstChild);
        
        // Автоматически скрываем через 5 секунд
        setTimeout(() => {
            if (notification.parentNode === container) {
                const bsAlert = new bootstrap.Alert(notification);
                bsAlert.close();
            }
        }, 5000);
    }
}

// Показать загрузку
function showLoading() {
    const statsCards = document.getElementById('statsCards');
    if (statsCards) {
        statsCards.innerHTML = `
            <div class="col-md-3">
                <div class="stat-card loading">
                    <div class="stat-label">Общий доход</div>
                    <div class="stat-value">...</div>
                </div>
            </div>
            <div class="col-md-3">
                <div class="stat-card loading">
                    <div class="stat-label">Баланс</div>
                    <div class="stat-value">...</div>
                </div>
            </div>
            <div class="col-md-3">
                <div class="stat-card loading">
                    <div class="stat-label">Расходы сегодня</div>
                    <div class="stat-value">...</div>
                </div>
            </div>
            <div class="col-md-3">
                <div class="stat-card loading">
                    <div class="stat-label">Расходы в месяце</div>
                    <div class="stat-value">...</div>
                </div>
            </div>
        `;
    }
    
    const operationsTable = document.getElementById('operationsTable');
    if (operationsTable) {
        let tbody = operationsTable.querySelector('tbody');
        if (!tbody) {
            tbody = document.createElement('tbody');
            operationsTable.appendChild(tbody);
        }
        
        tbody.innerHTML = `
            <tr>
                <td colspan="4" class="text-center py-5">
                    <div class="spinner-border text-primary" role="status">
                        <span class="visually-hidden">Загрузка...</span>
                    </div>
                </td>
            </tr>
        `;
    }
}

// Загрузка статистики
async function loadStats() {
    try {
        showLoading();
        console.log('Загрузка статистики...');
        
        const response = await fetch('/api/stats');
        
        if (!response.ok) {
            throw new Error(`HTTP ошибка: ${response.status}`);
        }
        
        const data = await response.json();
        console.log('Получены данные:', data);
        
        if (data.success) {
            lastUpdate = new Date();
            updateLastUpdateTime();
            
            if (data.data && data.data.limits) {
                currentLimits = data.data.limits;
            }
            
            updateDashboard(data.data);
            showNotification('Данные обновлены', 'success');
        } else {
            showError(data.error || 'Ошибка загрузки данных');
        }
    } catch (error) {
        console.error('Ошибка загрузки:', error);
        showNotification('Ошибка подключения к серверу: ' + error.message, 'error');
    }
}

// Показать ошибку
function showError(message) {
    showNotification(message, 'error');
}

// Обновление времени последнего обновления
function updateLastUpdateTime() {
    if (!lastUpdate) return;
    
    const element = document.getElementById('lastUpdate');
    if (element) {
        element.textContent = `Обновлено: ${lastUpdate.toLocaleTimeString('ru-RU', { 
            hour: '2-digit', 
            minute: '2-digit' 
        })}`;
    }
}

// Обновление дашборда
function updateDashboard(data) {
    console.log('Обновление дашборда с данными:', data);
    
    try {
        updateStatsCards(data);
        
        if (data.limits) {
            updateLimitsCards(data.limits);
            updateLimitsFocus(data.limits);
            updateLimitsAlert(data.limits);
        }
        
        if (data.goals) {
            updateGoals(data.goals);
        }
        
        if (data.payments) {
            updatePayments(data.payments);
        }
        
        if (data.recent && data.recent.operations) {
            console.log('Операции для отображения:', data.recent.operations);
            updateOperationsTable(data.recent.operations);
        } else {
            console.warn('Нет данных об операциях в response');
            updateOperationsTable([]);
        }
        
        if (data.expenses) {
            buildCharts(data);
        }
    } catch (error) {
        console.error('Ошибка обновления дашборда:', error);
        showError('Ошибка отображения данных');
    }
}

// Обновление карточек статистики
function updateStatsCards(data) {
    const statsCards = document.getElementById('statsCards');
    if (!statsCards) return;
    
    const budget = data.budget || { total_income: 0, current_balance: 0 };
    const expenses = data.expenses || { today: 0, month: 0, last_month: 0, avg_daily: 0 };
    
    const monthDiff = expenses.month - expenses.last_month;
    const monthDiffPercent = expenses.last_month > 0 ? 
        ((monthDiff / expenses.last_month) * 100).toFixed(1) : 0;
    
    const budgetPercent = budget.total_income > 0 ? 
        ((expenses.month / budget.total_income) * 100).toFixed(1) : 0;
    
    statsCards.innerHTML = `
        <div class="col-md-3 fade-in-up">
            <div class="stat-card">
                <div class="stat-label">Общий доход</div>
                <div class="stat-value">${formatCurrency(budget.total_income)}</div>
                <div class="text-muted small">За всё время</div>
            </div>
        </div>
        <div class="col-md-3 fade-in-up">
            <div class="stat-card">
                <div class="stat-label">Текущий баланс</div>
                <div class="stat-value">${formatCurrency(budget.current_balance)}</div>
                <div class="text-muted small">Доступно сейчас</div>
            </div>
        </div>
        <div class="col-md-3 fade-in-up">
            <div class="stat-card">
                <div class="stat-label">Расходы сегодня</div>
                <div class="stat-value">${formatCurrency(expenses.today)}</div>
                <div class="text-muted small">
                    <i class="fas fa-calendar-day me-1"></i> ${new Date().toLocaleDateString('ru-RU', { weekday: 'short' })}
                </div>
            </div>
        </div>
        <div class="col-md-3 fade-in-up">
            <div class="stat-card">
                <div class="stat-label">Расходы в месяце</div>
                <div class="stat-value">${formatCurrency(expenses.month)}</div>
                <div class="d-flex align-items-center mt-2">
                    ${monthDiff !== 0 ? `
                        <span class="stat-change ${monthDiff > 0 ? 'negative' : 'positive'} me-2">
                            ${monthDiff > 0 ? '↑' : '↓'} ${Math.abs(monthDiffPercent)}%
                        </span>
                    ` : ''}
                    <span class="text-muted small">${budgetPercent}% от дохода</span>
                </div>
            </div>
        </div>
    `;
}

// Обновление карточек лимитов
function updateLimitsCards(limits) {
    const limitsCards = document.getElementById('limitsCards');
    if (!limitsCards) return;
    
    const daily = limits.daily || { limit: 0, used: 0, remaining: 0, usage: 0, status: 'normal' };
    const monthly = limits.monthly || { limit: 0, used: 0, remaining: 0, usage: 0, status: 'normal' };
    
    function getProgressBarClass(status, usage) {
        if (status === 'exceeded' || usage >= 100) return 'bg-danger';
        if (status === 'warning' || usage >= 80) return 'bg-warning';
        return 'bg-success';
    }
    
    function getBorderClass(status, usage) {
        if (status === 'exceeded' || usage >= 100) return 'border-danger';
        if (status === 'warning' || usage >= 80) return 'border-warning';
        return '';
    }
    
    function getStatusBadge(status, usage) {
        if (status === 'exceeded' || usage >= 100) {
            return '<span class="badge bg-danger"><i class="fas fa-exclamation-triangle me-1"></i>Превышен</span>';
        }
        if (status === 'warning' || usage >= 80) {
            return '<span class="badge bg-warning"><i class="fas fa-exclamation-circle me-1"></i>Почти исчерпан</span>';
        }
        return '<span class="badge bg-success"><i class="fas fa-check-circle me-1"></i>В норме</span>';
    }
    
    limitsCards.innerHTML = `
        <div class="col-md-6 fade-in-up">
            <div class="card limit-card ${getBorderClass(daily.status, daily.usage)}">
                <div class="card-body">
                    <div class="d-flex justify-content-between align-items-start mb-3">
                        <div>
                            <h6 class="mb-0"><i class="fas fa-sun me-2"></i>Дневной лимит</h6>
                            <small class="text-muted">Траты за сегодня</small>
                        </div>
                        <span class="badge ${daily.status === 'exceeded' || daily.usage >= 100 ? 'bg-danger' : daily.status === 'warning' || daily.usage >= 80 ? 'bg-warning' : 'bg-success'}">
                            ${Math.min(100, daily.usage).toFixed(1)}%
                        </span>
                    </div>
                    
                    <div class="mb-3">
                        <div class="d-flex justify-content-between mb-1">
                            <span class="text-muted small">Использовано</span>
                            <span class="fw-bold">${formatCurrency(daily.used)} / ${formatCurrency(daily.limit)}</span>
                        </div>
                        <div class="progress" style="height: 8px;">
                            <div class="progress-bar ${getProgressBarClass(daily.status, daily.usage)}" 
                                 style="width: ${Math.min(100, daily.usage)}%"></div>
                        </div>
                    </div>
                    
                    <div class="d-flex justify-content-between align-items-center">
                        <span class="small ${daily.remaining <= 0 ? 'text-danger' : 'text-muted'}">
                            <i class="fas fa-wallet me-1"></i>
                            ${daily.remaining > 0 ? `Осталось: ${formatCurrency(daily.remaining)}` : 'Лимит превышен!'}
                        </span>
                        ${getStatusBadge(daily.status, daily.usage)}
                    </div>
                </div>
            </div>
        </div>
        
        <div class="col-md-6 fade-in-up">
            <div class="card limit-card ${getBorderClass(monthly.status, monthly.usage)}">
                <div class="card-body">
                    <div class="d-flex justify-content-between align-items-start mb-3">
                        <div>
                            <h6 class="mb-0"><i class="fas fa-calendar-alt me-2"></i>Месячный лимит</h6>
                            <small class="text-muted">Траты за месяц</small>
                        </div>
                        <span class="badge ${monthly.status === 'exceeded' || monthly.usage >= 100 ? 'bg-danger' : monthly.status === 'warning' || monthly.usage >= 80 ? 'bg-warning' : 'bg-success'}">
                            ${Math.min(100, monthly.usage).toFixed(1)}%
                        </span>
                    </div>
                    
                    <div class="mb-3">
                        <div class="d-flex justify-content-between mb-1">
                            <span class="text-muted small">Использовано</span>
                            <span class="fw-bold">${formatCurrency(monthly.used)} / ${formatCurrency(monthly.limit)}</span>
                        </div>
                        <div class="progress" style="height: 8px;">
                            <div class="progress-bar ${getProgressBarClass(monthly.status, monthly.usage)}" 
                                 style="width: ${Math.min(100, monthly.usage)}%"></div>
                        </div>
                    </div>
                    
                    <div class="d-flex justify-content-between align-items-center">
                        <span class="small ${monthly.remaining <= 0 ? 'text-danger' : 'text-muted'}">
                            <i class="fas fa-wallet me-1"></i>
                            ${monthly.remaining > 0 ? `Осталось: ${formatCurrency(monthly.remaining)}` : 'Лимит превышен!'}
                        </span>
                        ${getStatusBadge(monthly.status, monthly.usage)}
                    </div>
                </div>
            </div>
        </div>
    `;
}

// Обновление блока "Лимиты в фокусе"
function updateLimitsFocus(limits) {
    const limitsFocus = document.getElementById('limitsFocus');
    if (!limitsFocus) return;
    
    const daily = limits.daily || { limit: 0, used: 0, remaining: 0, usage: 0, status: 'normal' };
    const monthly = limits.monthly || { limit: 0, used: 0, remaining: 0, usage: 0, status: 'normal' };
    
    // Определяем самый критичный лимит
    let focusLimit, limitType, limitName;
    if (daily.usage >= monthly.usage) {
        focusLimit = daily;
        limitType = 'daily';
        limitName = 'дневной';
    } else {
        focusLimit = monthly;
        limitType = 'monthly';
        limitName = 'месячный';
    }
    
    let message = '';
    let icon = '';
    let progressColor = '';
    
    if (focusLimit.status === 'exceeded' || focusLimit.usage >= 100) {
        message = `<i class="fas fa-exclamation-triangle text-danger me-2"></i>
                  <span class="fw-bold text-danger">${limitName === 'дневной' ? 'Дневной' : 'Месячный'} лимит превышен!</span><br>
                  <small class="text-muted">На ${formatCurrency(Math.abs(focusLimit.remaining))}</small>`;
        icon = 'danger';
        progressColor = 'bg-danger';
    } else if (focusLimit.status === 'warning' || focusLimit.usage >= 80) {
        message = `<i class="fas fa-exclamation-circle text-warning me-2"></i>
                  <span class="fw-bold text-warning">Внимание: ${limitName} лимит почти исчерпан</span><br>
                  <small class="text-muted">Использовано ${focusLimit.usage.toFixed(1)}%</small>`;
        icon = 'warning';
        progressColor = 'bg-warning';
    } else {
        message = `<i class="fas fa-check-circle text-success me-2"></i>
                  <span class="fw-bold text-success">${limitName === 'дневной' ? 'Дневной' : 'Месячный'} лимит в норме</span><br>
                  <small class="text-muted">Доступно ${formatCurrency(focusLimit.remaining)}</small>`;
        icon = 'success';
        progressColor = 'bg-success';
    }
    
    limitsFocus.innerHTML = `
        <div class="limits-status">
            <div class="d-flex align-items-center mb-3">
                <div class="limits-icon bg-${icon} me-3">
                    <i class="fas fa-${limitType === 'daily' ? 'sun' : 'calendar-alt'}"></i>
                </div>
                <div>
                    ${message}
                </div>
            </div>
            
            <div class="limits-progress mb-3">
                <div class="d-flex justify-content-between mb-1">
                    <small>${limitType === 'daily' ? 'Дневной лимит' : 'Месячный лимит'}</small>
                    <small>${Math.min(100, focusLimit.usage).toFixed(1)}%</small>
                </div>
                <div class="progress">
                    <div class="progress-bar ${progressColor}" 
                         style="width: ${Math.min(100, focusLimit.usage)}%"></div>
                </div>
            </div>
        </div>
    `;
}

// Обновление предупреждения в заголовке
function updateLimitsAlert(limits) {
    const limitsAlert = document.getElementById('limitsAlert');
    if (!limitsAlert) return;
    
    const daily = limits.daily || { usage: 0, status: 'normal' };
    const monthly = limits.monthly || { usage: 0, status: 'normal' };
    
    if (daily.status === 'exceeded' || monthly.status === 'exceeded' || 
        daily.usage >= 100 || monthly.usage >= 100) {
        limitsAlert.innerHTML = '🚨';
        limitsAlert.className = 'badge bg-danger';
        limitsAlert.title = 'Лимиты превышены!';
    } else if (daily.status === 'warning' || monthly.status === 'warning' || 
               daily.usage >= 80 || monthly.usage >= 80) {
        limitsAlert.innerHTML = '⚠️';
        limitsAlert.className = 'badge bg-warning';
        limitsAlert.title = 'Лимиты почти исчерпаны';
    } else {
        limitsAlert.innerHTML = '✅';
        limitsAlert.className = 'badge bg-success';
        limitsAlert.title = 'Лимиты в норме';
    }
}

// Обновление целей
function updateGoals(goals) {
    const goalsList = document.getElementById('goalsList');
    const goalsCount = document.getElementById('goalsCount');
    
    if (!goalsList) return;
    
    if (!goals || goals.length === 0) {
        goalsList.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-bullseye"></i>
                <p>Нет активных целей</p>
                <small class="text-muted">Добавьте первую цель!</small>
            </div>
        `;
        if (goalsCount) goalsCount.textContent = '0';
        return;
    }
    
    if (goalsCount) goalsCount.textContent = goals.length.toString();
    
    let html = '';
    goals.forEach(goal => {
        const progress = Math.min(100, (goal.current_amount / goal.target_amount * 100));
        const daysLeft = Math.ceil((new Date(goal.deadline) - new Date()) / (1000 * 60 * 60 * 24));
        
        html += `
            <div class="goal-item hover-lift">
                <div class="d-flex justify-content-between align-items-start mb-2">
                    <div>
                        <div class="goal-name mb-1">${goal.name}</div>
                        <div class="text-muted small">
                            <i class="far fa-calendar me-1"></i>
                            до ${new Date(goal.deadline).toLocaleDateString('ru-RU')}
                        </div>
                    </div>
                    <span class="badge ${daysLeft < 0 ? 'bg-danger' : daysLeft <= 7 ? 'bg-warning' : 'bg-secondary'}">
                        ${daysLeft > 0 ? daysLeft + ' дн.' : daysLeft < 0 ? 'Просрочено' : 'Сегодня!'}
                    </span>
                </div>
                
                <div class="progress mb-3">
                    <div class="progress-bar" style="width: ${progress}%"></div>
                </div>
                
                <div class="d-flex justify-content-between align-items-center">
                    <div>
                        <div class="goal-amount">${formatCurrency(goal.current_amount)}</div>
                        <small class="text-muted">из ${formatCurrency(goal.target_amount)}</small>
                    </div>
                    <div class="fw-bold text-primary">${progress.toFixed(1)}%</div>
                </div>
            </div>
        `;
    });
    
    goalsList.innerHTML = html;
}

// Обновление платежей
function updatePayments(payments) {
    const paymentsList = document.getElementById('paymentsList');
    const paymentsCount = document.getElementById('paymentsCount');
    
    if (!paymentsList) return;
    
    if (!payments || payments.length === 0) {
        paymentsList.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-calendar-alt"></i>
                <p>Нет активных платежей</p>
                <small class="text-muted">Добавьте первый платёж!</small>
            </div>
        `;
        if (paymentsCount) paymentsCount.textContent = '0';
        return;
    }
    
    if (paymentsCount) paymentsCount.textContent = payments.length.toString();
    
    const today = new Date();
    const currentDay = today.getDate();
    const currentMonth = today.getMonth();
    const currentYear = today.getFullYear();
    const lastDayOfMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    
    let html = '';
    
    payments.forEach(payment => {
        let daysLeft = payment.payment_day - currentDay;
        
        if (daysLeft < 0) {
            daysLeft = payment.payment_day + (lastDayOfMonth - currentDay);
        }
        
        html += `
            <div class="payment-item hover-lift">
                <div class="d-flex justify-content-between align-items-start mb-2">
                    <div>
                        <div class="fw-bold mb-1">${payment.name}</div>
                        <div class="text-muted small">
                            ${payment.payment_day} число каждого месяца
                        </div>
                    </div>
                    <div class="text-end">
                        <div class="payment-amount">${formatCurrency(payment.amount)}</div>
                        <span class="badge ${daysLeft === 0 ? 'bg-warning' : daysLeft <= 3 ? 'bg-danger' : 'bg-secondary'}">
                            ${daysLeft === 0 ? 'Сегодня!' : daysLeft === 1 ? 'Завтра' : daysLeft + ' дн.'}
                        </span>
                    </div>
                </div>
            </div>
        `;
    });
    
    paymentsList.innerHTML = html;
}

// Обновление таблицы операций
function updateOperationsTable(operations) {
    console.log('updateOperationsTable вызвана с:', operations);
    
    const table = document.getElementById('operationsTable');
    if (!table) {
        console.error('Не найден элемент с id operationsTable');
        return;
    }
    
    // Получаем или создаем tbody
    let tbody = table.querySelector('tbody');
    if (!tbody) {
        tbody = document.createElement('tbody');
        table.appendChild(tbody);
    }
    
    if (!operations || operations.length === 0) {
        console.log('Нет операций для отображения');
        tbody.innerHTML = `
            <tr>
                <td colspan="4" class="text-center py-5 text-muted">
                    <i class="fas fa-inbox fa-2x mb-3"></i>
                    <div>Нет операций</div>
                    <small class="text-muted">Операции появятся здесь</small>
                </td>
            </tr>
        `;
        return;
    }
    
    console.log(`Отображаем ${operations.length} операций`);
    
    let html = '';
    operations.forEach((op, index) => {
        const displayName = getActionDisplayName(op.action, op.details);
        const operationClass = getOperationClass(op.action);
        
        // Подготавливаем описание
        let details = op.details || '';
        // Убираем префиксы и эмодзи для чистого отображения в описании
        if (details.includes('Расход через веб:')) {
            details = details.replace('Расход через веб:', '').trim();
        } else if (details.includes('Расход ')) {
            details = details.replace('Расход ', '').trim();
        }
        
        // Убираем эмодзи из описания
        details = details.replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
        
        // Обрезаем слишком длинное описание
        if (details.length > 50) {
            details = details.substring(0, 47) + '...';
        }
        
        // Форматируем сумму
        let amountDisplay = '-';
        let amountClass = '';
        if (op.amount) {
            if (op.action.includes('income')) {
                amountDisplay = `+${formatCurrency(op.amount)}`;
                amountClass = 'text-success';
            } else if (op.action.includes('expense') || op.action === 'cash_withdrawn') {
                amountDisplay = `-${formatCurrency(op.amount)}`;
                amountClass = 'text-danger';
            } else if (op.action.includes('goal')) {
                amountDisplay = formatCurrency(op.amount);
                amountClass = 'text-info';
            } else if (op.action.includes('limit')) {
                amountDisplay = formatCurrency(op.amount);
                amountClass = 'text-warning';
            } else {
                amountDisplay = formatCurrency(op.amount);
                amountClass = 'text-muted';
            }
        }
        
        const dateStr = formatDate(op.created_at);
        
        html += `
            <tr class="${operationClass}">
                <td class="ps-4 align-middle">
                    <div class="d-flex align-items-center">
                        <span class="fw-medium">${displayName}</span>
                    </div>
                </td>
                <td class="align-middle">
                    <span class="text-truncate d-inline-block" style="max-width: 200px;" 
                          title="${op.details || ''}">
                        ${details || '-'}
                    </span>
                </td>
                <td class="align-middle">
                    <span class="fw-bold ${amountClass}">${amountDisplay}</span>
                </td>
                <td class="text-end pe-4 align-middle">
                    <small class="text-muted">${dateStr}</small>
                </td>
            </tr>
        `;
    });
    
    tbody.innerHTML = html;
}

// Построение графиков
function buildCharts(data) {
    try {
        if (data.expenses && data.expenses.categories) {
            buildCategoriesChart(data.expenses.categories);
        }
        if (data.expenses && data.expenses.daily) {
            buildDailyChart(data.expenses.daily);
        }
    } catch (error) {
        console.error('Ошибка построения графиков:', error);
    }
}

// Построение графика категорий
function buildCategoriesChart(categoriesData) {
    const ctx = document.getElementById('categoriesChart');
    if (!ctx) return;
    
    if (categoriesChart) {
        categoriesChart.destroy();
    }
    
    if (!categoriesData || categoriesData.length === 0) {
        ctx.parentElement.innerHTML = `
            <div class="text-center py-5 text-muted">
                <i class="fas fa-chart-pie fa-2x mb-3"></i>
                <div>Нет данных</div>
            </div>
        `;
        return;
    }
    
    const sortedData = [...categoriesData]
        .sort((a, b) => (b.total || 0) - (a.total || 0))
        .slice(0, 6);
    
    const labels = sortedData.map(c => c.category || 'Без категории');
    const dataValues = sortedData.map(c => c.total || 0);
    const total = dataValues.reduce((sum, val) => sum + val, 0);
    
    const backgroundColors = [
        '#667eea', '#764ba2', '#f093fb', '#f5576c', 
        '#4facfe', '#00f2fe', '#f6d365', '#fda085'
    ];
    
    try {
        categoriesChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: dataValues,
                    backgroundColor: backgroundColors,
                    borderWidth: 2,
                    borderColor: 'rgba(255, 255, 255, 0.1)',
                    hoverOffset: 20
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '65%',
                plugins: {
                    legend: {
                        display: false
                    },
                    tooltip: {
                        backgroundColor: 'rgba(30, 41, 59, 0.9)',
                        titleColor: '#fff',
                        bodyColor: '#fff',
                        borderColor: 'rgba(255, 255, 255, 0.1)',
                        borderWidth: 1,
                        callbacks: {
                            label: function(context) {
                                const label = context.label || '';
                                const value = context.parsed;
                                const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : 0;
                                return `${label}: ${formatCurrency(value)} (${percentage}%)`;
                            }
                        }
                    }
                }
            }
        });
    } catch (error) {
        console.error('Ошибка создания графика категорий:', error);
        ctx.parentElement.innerHTML = `
            <div class="text-center py-5 text-muted">
                <i class="fas fa-exclamation-triangle fa-2x mb-3"></i>
                <div>Ошибка загрузки графика</div>
            </div>
        `;
    }
}

// Построение графика ежедневных расходов
function buildDailyChart(dailyData) {
    const ctx = document.getElementById('dailyChart');
    if (!ctx) return;
    
    if (dailyChart) {
        dailyChart.destroy();
    }
    
    if (!dailyData || dailyData.length === 0) {
        ctx.parentElement.innerHTML = `
            <div class="text-center py-5 text-muted">
                <i class="fas fa-chart-line fa-2x mb-3"></i>
                <div>Нет данных</div>
            </div>
        `;
        return;
    }
    
    try {
        const recentData = dailyData.slice(-14);
        
        const labels = recentData.map(d => {
            try {
                const date = new Date(d.date);
                return date.toLocaleDateString('ru-RU', {
                    day: 'numeric',
                    month: 'short'
                });
            } catch (error) {
                return d.date || 'Неизвестно';
            }
        });
        
        const dataValues = recentData.map(d => d.total || 0);
        const average = dataValues.reduce((sum, val) => sum + val, 0) / dataValues.length;
        const averageArray = Array(dataValues.length).fill(average);
        const dailyLimit = currentLimits.daily.limit || 0;
        const limitArray = Array(dataValues.length).fill(dailyLimit);
        
        dailyChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'Расходы',
                        data: dataValues,
                        borderColor: '#667eea',
                        backgroundColor: 'rgba(102, 126, 234, 0.1)',
                        borderWidth: 3,
                        fill: true,
                        tension: 0.4,
                        pointBackgroundColor: '#667eea',
                        pointBorderColor: '#fff',
                        pointBorderWidth: 2,
                        pointRadius: 4,
                        pointHoverRadius: 6
                    },
                    {
                        label: 'Дневной лимит',
                        data: limitArray,
                        borderColor: dailyLimit > 0 ? 'rgba(220, 53, 69, 0.5)' : 'transparent',
                        borderWidth: 1,
                        borderDash: [5, 5],
                        fill: false,
                        pointRadius: 0
                    },
                    {
                        label: 'Среднее',
                        data: averageArray,
                        borderColor: 'rgba(255, 255, 255, 0.3)',
                        borderWidth: 1,
                        borderDash: [5, 5],
                        fill: false,
                        pointRadius: 0
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: false
                    },
                    tooltip: {
                        backgroundColor: 'rgba(30, 41, 59, 0.9)',
                        titleColor: '#fff',
                        bodyColor: '#fff',
                        borderColor: 'rgba(255, 255, 255, 0.1)',
                        borderWidth: 1,
                        callbacks: {
                            label: function(context) {
                                return formatCurrency(context.parsed.y);
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        grid: {
                            color: 'rgba(255, 255, 255, 0.05)'
                        },
                        ticks: {
                            color: 'rgba(255, 255, 255, 0.5)',
                            callback: function(value) {
                                return formatCurrency(value);
                            }
                        }
                    },
                    x: {
                        grid: {
                            color: 'rgba(255, 255, 255, 0.05)'
                        },
                        ticks: {
                            color: 'rgba(255, 255, 255, 0.5)'
                        }
                    }
                },
                interaction: {
                    intersect: false,
                    mode: 'index'
                }
            }
        });
    } catch (error) {
        console.error('Ошибка создания графика расходов:', error);
        ctx.parentElement.innerHTML = `
            <div class="text-center py-5 text-muted">
                <i class="fas fa-exclamation-triangle fa-2x mb-3"></i>
                <div>Ошибка загрузки графика</div>
            </div>
        `;
    }
}

// Показать модальное окно добавления расхода
function showAddExpenseModal() {
    console.log('showAddExpenseModal вызвана');
    
    // Сбрасываем флаг при открытии модального окна
    isAddingExpense = false;
    
    const modalElement = document.getElementById('addExpenseModal');
    if (!modalElement) {
        console.error('Модальное окно не найдено');
        return;
    }
    
    // Создаем новое модальное окно (уничтожаем старое)
    const modal = new bootstrap.Modal(modalElement, {
        backdrop: 'static',
        keyboard: false
    });
    
    // Сбрасываем форму
    const form = document.getElementById('expenseForm');
    if (form) {
        form.reset();
    }
    
    // Очищаем предупреждения
    const limitWarning = document.getElementById('limitWarning');
    if (limitWarning) {
        limitWarning.innerHTML = '';
    }
    
    // Включаем кнопку отправки
    const submitButton = document.getElementById('submitExpense');
    if (submitButton) {
        submitButton.disabled = false;
        submitButton.innerHTML = 'Добавить расход';
    }
    
    modal.show();
}

// Добавление расхода через форму (ИСПРАВЛЕНА - защита от двойного вызова)
async function addExpense(event) {
    console.log('addExpense вызвана, isAddingExpense:', isAddingExpense);
    
    event.preventDefault();
    event.stopPropagation();
    
    // Защита от двойного клика
    if (isAddingExpense) {
        console.log('Двойной клик заблокирован!');
        showNotification('Подождите, идет добавление расхода...', 'warning');
        return;
    }
    
    // Устанавливаем флаг
    isAddingExpense = true;
    
    const form = event.target;
    const amount = parseFloat(form.amount.value);
    const category = form.category.value;
    const description = form.description.value;
    
    console.log('Данные формы:', { amount, category, description });
    
    // Валидация
    if (!amount || amount <= 0 || isNaN(amount)) {
        showNotification('Введите корректную сумму', 'error');
        isAddingExpense = false;
        return;
    }
    
    if (!category) {
        showNotification('Выберите категорию', 'error');
        isAddingExpense = false;
        return;
    }
    
    // Блокируем кнопку
    const submitButton = document.getElementById('submitExpense');
    const originalButtonText = submitButton ? submitButton.innerHTML : 'Добавить расход';
    if (submitButton) {
        submitButton.disabled = true;
        submitButton.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Добавляем...';
    }
    
    try {
        console.log('Отправка запроса на сервер...');
        
        const response = await fetch('/api/add-expense', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ amount, category, description })
        });
        
        console.log('Ответ сервера получен, статус:', response.status);
        
        if (!response.ok) {
            throw new Error(`HTTP ошибка: ${response.status}`);
        }
        
        const result = await response.json();
        console.log('Результат:', result);
        
        if (result.success) {
            // Показываем уведомление с учетом предупреждений
            if (result.warnings && result.warnings.length > 0) {
                showNotification(result.message, 'warning');
            } else {
                showNotification(result.message, 'success');
            }
            
            form.reset();
            
            // Закрываем модальное окно через небольшой таймаут
            setTimeout(() => {
                const modal = bootstrap.Modal.getInstance(document.getElementById('addExpenseModal'));
                if (modal) {
                    modal.hide();
                }
            }, 500);
            
            // Обновляем данные через 1 секунду
            setTimeout(loadStats, 1000);
        } else {
            showNotification(result.error || 'Ошибка при добавлении расхода', 'error');
        }
    } catch (error) {
        console.error('Add expense error:', error);
        showNotification('Ошибка при добавлении расхода: ' + error.message, 'error');
    } finally {
        // ВАЖНО: Сбрасываем флаг только через 2 секунды, чтобы точно предотвратить двойной вызов
        setTimeout(() => {
            isAddingExpense = false;
            console.log('Флаг isAddingExpense сброшен');
            
            // Восстанавливаем кнопку
            if (submitButton) {
                submitButton.disabled = false;
                submitButton.innerHTML = originalButtonText;
            }
        }, 2000);
    }
}

// Показать модальное окно установки лимита
async function showSetLimitModal() {
    // Сбрасываем флаг
    isSettingLimit = false;
    
    const modal = new bootstrap.Modal(document.getElementById('setLimitModal'));
    
    // Загружаем текущие лимиты
    const limits = await loadCurrentLimits() || currentLimits;
    
    // Обновляем информацию в модальном окне
    const limitTypeSelect = document.getElementById('limitType');
    const currentLimitInfo = document.getElementById('currentLimitInfo');
    const limitRecommendation = document.getElementById('limitRecommendation');
    const currentSpending = document.getElementById('currentSpending');
    const currentUsage = document.getElementById('currentUsage');
    
    // Обработчик изменения типа лимита
    function updateLimitInfo() {
        const type = limitTypeSelect.value;
        const limit = type === 'daily' ? limits.daily : limits.monthly;
        
        if (limit && limit.limit > 0) {
            currentLimitInfo.textContent = `Текущий лимит: ${formatCurrency(limit.limit)}`;
            currentSpending.textContent = formatCurrency(limit.used);
            currentUsage.textContent = `${Math.min(100, limit.usage).toFixed(1)}%`;
            
            // Рекомендации
            if (type === 'daily') {
                const avgDaily = limit.used > 0 ? limit.used : 1000;
                const recommendation = Math.round(avgDaily * 1.2);
                limitRecommendation.textContent = `Рекомендуется: ${formatCurrency(recommendation)}`;
                limitRecommendation.style.display = 'block';
            } else {
                limitRecommendation.style.display = 'none';
            }
        } else {
            currentLimitInfo.textContent = 'Лимит не установлен';
            currentSpending.textContent = formatCurrency(0);
            currentUsage.textContent = '0%';
            limitRecommendation.style.display = 'none';
        }
    }
    
    // Удаляем старые обработчики
    limitTypeSelect.removeEventListener('change', updateLimitInfo);
    
    // Добавляем новый обработчик
    limitTypeSelect.addEventListener('change', updateLimitInfo);
    
    // Устанавливаем начальное значение
    if (limitTypeSelect.value) {
        updateLimitInfo();
    }
    
    modal.show();
}

// Установка лимита
async function setLimit(event) {
    event.preventDefault();
    event.stopPropagation();
    
    // Защита от двойного клика
    if (isSettingLimit) {
        showNotification('Подождите, идет установка лимита...', 'warning');
        return;
    }
    
    isSettingLimit = true;
    
    const form = event.target;
    const type = form.type.value;
    const amount = parseFloat(form.amount.value);
    
    if (!type) {
        showNotification('Выберите тип лимита', 'error');
        isSettingLimit = false;
        return;
    }
    
    if (!amount || amount <= 0) {
        showNotification('Введите корректную сумму', 'error');
        isSettingLimit = false;
        return;
    }
    
    // Блокируем кнопку
    const submitButton = form.querySelector('button[type="submit"]');
    const originalButtonText = submitButton ? submitButton.innerHTML : 'Установить лимит';
    if (submitButton) {
        submitButton.disabled = true;
        submitButton.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Устанавливаем...';
    }
    
    try {
        const response = await fetch('/api/set-limit', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ type, amount })
        });
        
        const result = await response.json();
        
        if (result.success) {
            showNotification('Лимит успешно установлен!', 'success');
            form.reset();
            
            // Закрываем модальное окно
            const modal = bootstrap.Modal.getInstance(document.getElementById('setLimitModal'));
            if (modal) {
                modal.hide();
            }
            
            // Обновляем данные
            setTimeout(loadStats, 500);
        } else {
            showNotification(result.error || 'Ошибка при установке лимита', 'error');
        }
    } catch (error) {
        console.error('Set limit error:', error);
        showNotification('Ошибка при установке лимита', 'error');
    } finally {
        // Сбрасываем флаг
        setTimeout(() => {
            isSettingLimit = false;
            
            // Восстанавливаем кнопку
            if (submitButton) {
                submitButton.disabled = false;
                submitButton.innerHTML = originalButtonText;
            }
        }, 2000);
    }
}

// Экспорт данных
async function exportData() {
    try {
        const start = prompt('Начальная дата (YYYY-MM-DD) или оставьте пустым:', '');
        const end = prompt('Конечная дата (YYYY-MM-DD) или оставьте пустым:', '');
        
        let url = '/api/export?format=csv';
        if (start) url += `&start=${start}`;
        if (end) url += `&end=${end}`;
        
        const response = await fetch(url);
        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = start && end ? `финансы_${start}_${end}.csv` : 'финансы_экспорт.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(downloadUrl);
        
        showNotification('Данные экспортированы успешно', 'success');
    } catch (error) {
        console.error('Export error:', error);
        showNotification('Ошибка при экспорте данных', 'error');
    }
}

// Загрузка текущих лимитов
async function loadCurrentLimits() {
    try {
        const response = await fetch('/api/limits');
        if (response.ok) {
            const data = await response.json();
            if (data.success) {
                currentLimits = data.data;
                return data.data;
            }
        }
        return null;
    } catch (error) {
        console.error('Ошибка загрузки лимитов:', error);
        return null;
    }
}

// Инициализация приложения
function initApp() {
    console.log('Инициализация приложения...');
    
    // Устанавливаем тему
    document.documentElement.setAttribute('data-bs-theme', 'dark');
    
    // Инициализация форм с защитой от двойного добавления обработчиков
    const expenseForm = document.getElementById('expenseForm');
    if (expenseForm) {
        // Удаляем все старые обработчики
        const newExpenseForm = expenseForm.cloneNode(true);
        expenseForm.parentNode.replaceChild(newExpenseForm, expenseForm);
        
        // Добавляем новый обработчик на новый элемент
        document.getElementById('expenseForm').addEventListener('submit', addExpense);
    }
    
    const limitForm = document.getElementById('limitForm');
    if (limitForm) {
        // Удаляем все старые обработчики
        const newLimitForm = limitForm.cloneNode(true);
        limitForm.parentNode.replaceChild(newLimitForm, limitForm);
        
        // Добавляем новый обработчик на новый элемент
        document.getElementById('limitForm').addEventListener('submit', setLimit);
    }
    
    // Загружаем данные при запуске
    loadStats();
    
    // Обновляем время последнего обновления
    setInterval(updateLastUpdateTime, 30000);
    
    // Полное обновление каждые 2 минуты
    setInterval(loadStats, 120000);
    
    // Анимация при загрузке
    setTimeout(() => {
        const elements = document.querySelectorAll('.fade-in-up');
        elements.forEach((el, index) => {
            el.style.animationDelay = `${index * 0.1}s`;
        });
    }, 100);
    
    console.log('Приложение инициализировано');
}

// Очистка обработчиков событий (вызовите при необходимости)
function cleanupEventListeners() {
    console.log('Очистка обработчиков событий...');
    
    // Очищаем флаги
    isAddingExpense = false;
    isSettingLimit = false;
    
    // Очищаем формы
    const forms = ['expenseForm', 'limitForm'];
    forms.forEach(formId => {
        const form = document.getElementById(formId);
        if (form) {
            const newForm = form.cloneNode(true);
            form.parentNode.replaceChild(newForm, form);
        }
    });
    
    console.log('Очистка завершена');
}

// Запуск приложения
document.addEventListener('DOMContentLoaded', function() {
    console.log('DOM загружен, запуск приложения');
    cleanupEventListeners();
    initApp();
});

// Экспортируем функции
window.loadStats = loadStats;
window.showAddExpenseModal = showAddExpenseModal;
window.showSetLimitModal = showSetLimitModal;
window.addExpense = addExpense;
window.setLimit = setLimit;
window.exportData = exportData;
window.cleanupEventListeners = cleanupEventListeners;