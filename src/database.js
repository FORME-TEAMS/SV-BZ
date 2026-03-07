import mysql from 'mysql2/promise';
import { CONFIG } from '../config.js';

export const pool = mysql.createPool(CONFIG.DATABASE);

export async function initDatabase() {
    try {
        // Таблица семейного бюджета
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS family_budget (
                id INT PRIMARY KEY AUTO_INCREMENT,
                total_income DECIMAL(10,2) DEFAULT 0,
                current_balance DECIMAL(10,2) DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);

        const [budgetRows] = await pool.execute('SELECT COUNT(*) as count FROM family_budget');
        if (budgetRows[0].count === 0) {
            await pool.execute('INSERT INTO family_budget (total_income, current_balance) VALUES (0, 0)');
        }

        // Таблица расходов
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS expenses (
                id INT PRIMARY KEY AUTO_INCREMENT,
                amount DECIMAL(10,2) NOT NULL,
                category VARCHAR(100) NOT NULL,
                description TEXT,
                expense_date DATE DEFAULT CURRENT_DATE,
                added_by_telegram_id BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_date (expense_date),
                INDEX idx_category (category)
            )
        `);

        // Таблица операций
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS operations_log (
                id INT PRIMARY KEY AUTO_INCREMENT,
                telegram_id BIGINT,
                action VARCHAR(100) NOT NULL,
                details TEXT,
                amount DECIMAL(10,2),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_action (action),
                INDEX idx_created (created_at)
            )
        `);

        // Таблица целей
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS savings_goals (
                id INT PRIMARY KEY AUTO_INCREMENT,
                name VARCHAR(100) NOT NULL,
                target_amount DECIMAL(10,2) NOT NULL,
                current_amount DECIMAL(10,2) DEFAULT 0,
                deadline DATE NOT NULL,
                is_completed BOOLEAN DEFAULT FALSE,
                created_by_telegram_id BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_deadline (deadline),
                INDEX idx_completed (is_completed)
            )
        `);

        // Таблица платежей
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS payment_schedule (
                id INT PRIMARY KEY AUTO_INCREMENT,
                name VARCHAR(100) NOT NULL,
                amount DECIMAL(10,2) NOT NULL,
                payment_day TINYINT NOT NULL,
                is_active BOOLEAN DEFAULT TRUE,
                created_by_telegram_id BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_active (is_active),
                INDEX idx_payment_day (payment_day)
            )
        `);

        // Таблица лимитов
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS spending_limits (
                id INT PRIMARY KEY AUTO_INCREMENT,
                limit_type ENUM('daily', 'monthly') NOT NULL,
                amount DECIMAL(10,2) NOT NULL,
                start_date DATE NOT NULL,
                end_date DATE NULL,
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_type_active (limit_type, is_active),
                INDEX idx_start_date (start_date)
            )
        `);

        return true;
    } catch (error) {
        throw error;
    }
}