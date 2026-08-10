const assert = require('assert');
const { normalizeTelegramMention, polygonStatsTelegramConfig, reportFormMentionText, supervisorOfflineTelegramConfig, telegramRequestOptions } = require('../services/telegramService');

assert.strictEqual(normalizeTelegramMention('ivan_ops'), '@ivan_ops');
assert.strictEqual(normalizeTelegramMention('@ivan_ops'), '@ivan_ops');
assert.strictEqual(normalizeTelegramMention('Иван Иванов'), 'Иван Иванов');
assert.ok(Object.prototype.hasOwnProperty.call(polygonStatsTelegramConfig(), 'chatId'));
assert.deepStrictEqual(supervisorOfflineTelegramConfig({ botToken: 'file-token', chatId: '-1001', apiBaseUrl: 'https://gateway.example.com/tg', timeoutMs: 20000 }), { token: 'file-token', chatId: '-1001', apiBaseUrl: 'https://gateway.example.com/tg', timeoutMs: 20000 });
const gatewayRequest = telegramRequestOptions({ token: 'file-token', apiBaseUrl: 'https://gateway.example.com/tg/', timeoutMs: 20000 }, '{}');
assert.strictEqual(gatewayRequest.hostname, 'gateway.example.com');
assert.strictEqual(gatewayRequest.path, '/tg/botfile-token/sendMessage');
assert.strictEqual(gatewayRequest.timeout, 20000);
assert.throws(() => telegramRequestOptions({ token: 'x', apiBaseUrl: 'http://unsafe.example.com' }, '{}'), /must use HTTPS/);

const text = reportFormMentionText({ id: 42, assignee: 'ivan_ops', city: 'Москва', machineNumber: '1001', category: 'NRP', status: 'new', fio: 'Петров', description: 'Не отвечает' }, { reason: 'Срочно проверить', by: 'admin' });
assert.ok(text.includes('@ivan_ops'));
assert.ok(text.includes('Причина: Срочно проверить'));
assert.ok(text.includes('Заявка: №42'));
assert.ok(text.includes('Аппарат: 1001'));
assert.ok(text.includes('Админ: admin'));

console.log('telegramService.test.js passed');
