const assert = require('assert');
const { normalizeTelegramMention, polygonStatsTelegramConfig, reportFormMentionText, supervisorOfflineTelegramConfig } = require('../services/telegramService');

assert.strictEqual(normalizeTelegramMention('ivan_ops'), '@ivan_ops');
assert.strictEqual(normalizeTelegramMention('@ivan_ops'), '@ivan_ops');
assert.strictEqual(normalizeTelegramMention('Иван Иванов'), 'Иван Иванов');
assert.ok(Object.prototype.hasOwnProperty.call(polygonStatsTelegramConfig(), 'chatId'));
assert.deepStrictEqual(supervisorOfflineTelegramConfig({ botToken: 'file-token', chatId: '-1001' }), { token: 'file-token', chatId: '-1001' });

const text = reportFormMentionText({ id: 42, assignee: 'ivan_ops', city: 'Москва', machineNumber: '1001', category: 'NRP', status: 'new', fio: 'Петров', description: 'Не отвечает' }, { reason: 'Срочно проверить', by: 'admin' });
assert.ok(text.includes('@ivan_ops'));
assert.ok(text.includes('Причина: Срочно проверить'));
assert.ok(text.includes('Заявка: №42'));
assert.ok(text.includes('Аппарат: 1001'));
assert.ok(text.includes('Админ: admin'));

console.log('telegramService.test.js passed');
