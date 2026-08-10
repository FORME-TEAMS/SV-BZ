const https = require('https');

function telegramConfig() {
  return {
    token: process.env.TELEGRAM_BOT_TOKEN || process.env.REPORT_FORM_TELEGRAM_BOT_TOKEN || '',
    chatId: process.env.REPORT_FORM_TELEGRAM_CHAT_ID || process.env.TELEGRAM_REPORT_FORM_CHAT_ID || process.env.TELEGRAM_CHAT_ID || '',
  };
}

function polygonStatsTelegramConfig() {
  const base = telegramConfig();
  return {
    token: process.env.POLYGON_STATS_TELEGRAM_BOT_TOKEN || base.token,
    chatId: process.env.POLYGON_STATS_TELEGRAM_CHAT_ID || process.env.TELEGRAM_POLYGON_STATS_CHAT_ID || base.chatId,
  };
}

function supervisorOfflineTelegramConfig(settings = {}) {
  const base = polygonStatsTelegramConfig();
  return {
    token: String(settings.botToken || settings.token || '').trim() || base.token,
    chatId: String(settings.chatId || '').trim() || base.chatId,
    apiBaseUrl: String(settings.apiBaseUrl || '').trim() || 'https://api.telegram.org',
    timeoutMs: Math.max(1000, Number(settings.timeoutMs) || 15000),
  };
}

function normalizeTelegramMention(value = '') {
  const text = String(value || '').trim();
  if (!text) return '';
  const explicit = text.match(/@[a-zA-Z0-9_]{5,32}/);
  if (explicit) return explicit[0];
  if (/^[a-zA-Z0-9_]{5,32}$/.test(text)) return `@${text}`;
  return text;
}

function compactLine(label, value) {
  const clean = String(value || '').trim();
  return clean ? `${label}: ${clean}` : '';
}

function reportFormMentionText(record = {}, { reason = '', by = '' } = {}) {
  const mention = normalizeTelegramMention(record.assignee);
  return [
    `🚨 Призыв ответственного ${mention || 'не указан'}`,
    compactLine('Причина', reason),
    compactLine('Заявка', record.id ? `№${record.id}` : ''),
    compactLine('Город', record.city),
    compactLine('Аппарат', record.machineNumber || record.machine_number),
    compactLine('Категория', record.category),
    compactLine('Статус', record.status),
    compactLine('ФИО', record.fio),
    compactLine('Комментарий', record.description),
    compactLine('Админ', by),
  ].filter(Boolean).join('\n');
}

function telegramRequestOptions({ token, apiBaseUrl = 'https://api.telegram.org', timeoutMs = 8000 }, payload) {
  const base = new URL(apiBaseUrl);
  if (base.protocol !== 'https:') throw new Error('Telegram API gateway must use HTTPS');
  const prefix = base.pathname.replace(/\/$/, '');
  return {
    protocol: base.protocol,
    hostname: base.hostname,
    port: base.port || undefined,
    path: `${prefix}/bot${token}/sendMessage`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    },
    timeout: Math.max(1000, Number(timeoutMs) || 8000),
  };
}

function postTelegramMessage({ token, chatId, text, apiBaseUrl, timeoutMs }) {
  const payload = JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true });
  const options = telegramRequestOptions({ token, apiBaseUrl, timeoutMs }, payload);
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve({ ok: true, statusCode: res.statusCode, body });
        const error = new Error(`Telegram API error ${res.statusCode}`);
        error.statusCode = res.statusCode;
        error.body = body;
        return reject(error);
      });
    });
    req.on('timeout', () => req.destroy(new Error(`Telegram API timeout (${options.hostname})`)));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function sendReportFormAssigneeMention(record = {}, options = {}) {
  const reason = String(options.reason || '').trim();
  if (!reason) return { skipped: true, reason: 'empty_reason' };
  const config = telegramConfig();
  if (!config.token || !config.chatId) return { skipped: true, reason: 'telegram_not_configured' };
  const text = reportFormMentionText(record, options);
  await postTelegramMessage({ ...config, text });
  return { sent: true, chatId: config.chatId };
}

async function sendPolygonStatsNewPoints(text = '') {
  const message = String(text || '').trim();
  if (!message) return { skipped: true, reason: 'empty_message' };
  const config = polygonStatsTelegramConfig();
  if (!config.token || !config.chatId) return { skipped: true, reason: 'telegram_not_configured' };
  await postTelegramMessage({ ...config, text: message });
  return { sent: true, chatId: config.chatId };
}

async function sendSupervisorOfflineAlert(text = '', settings = {}) {
  const message = String(text || '').trim();
  if (!message) return { skipped: true, reason: 'empty_message' };
  const config = supervisorOfflineTelegramConfig(settings);
  if (!config.token || !config.chatId) return { skipped: true, reason: 'telegram_not_configured' };
  await postTelegramMessage({ ...config, text: message });
  return { sent: true, chatId: config.chatId };
}

module.exports = {
  normalizeTelegramMention,
  polygonStatsTelegramConfig,
  reportFormMentionText,
  sendPolygonStatsNewPoints,
  sendSupervisorOfflineAlert,
  sendReportFormAssigneeMention,
  supervisorOfflineTelegramConfig,
  telegramRequestOptions,
};
