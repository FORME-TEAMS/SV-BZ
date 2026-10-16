const fs = require('fs');
const path = require('path');

const DEFAULT_ADJUSTMENT_REASONS = ['Перерасчёт', 'Доначисление', 'Списание', 'Ошибка начисления', 'Штраф/удержание'];

function settingsPath(dataDir = path.join(process.cwd(), 'data')) {
  return path.join(dataDir, 'compensations-settings.json');
}

function uniqueNonEmpty(values = []) {
  const seen = new Set();
  const result = [];
  for (const value of Array.isArray(values) ? values : []) {
    const text = String(value || '').trim().replace(/\s+/g, ' ');
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text.slice(0, 128));
  }
  return result;
}

function normalizeAdjustmentReasons(values = []) {
  const reasons = uniqueNonEmpty(values);
  return reasons.length ? reasons : [...DEFAULT_ADJUSTMENT_REASONS];
}

function readCompensationSettings(dataDir = path.join(process.cwd(), 'data')) {
  const filePath = settingsPath(dataDir);
  try {
    if (!fs.existsSync(filePath)) return { adjustmentReasons: [...DEFAULT_ADJUSTMENT_REASONS] };
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { adjustmentReasons: normalizeAdjustmentReasons(parsed.adjustmentReasons) };
  } catch (error) {
    return { adjustmentReasons: [...DEFAULT_ADJUSTMENT_REASONS] };
  }
}

function saveCompensationSettings(dataDir = path.join(process.cwd(), 'data'), settings = {}) {
  const normalized = { adjustmentReasons: normalizeAdjustmentReasons(settings.adjustmentReasons) };
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(settingsPath(dataDir), `${JSON.stringify(normalized, null, 2)}\n`);
  return normalized;
}

async function readCompensationSettingsAsync(dataDir = path.join(process.cwd(), 'data')) {
  try { const parsed = await require('./asyncJsonFile').readJson(settingsPath(dataDir), {}); return { adjustmentReasons: normalizeAdjustmentReasons(parsed.adjustmentReasons) }; }
  catch (_) { return { adjustmentReasons: [...DEFAULT_ADJUSTMENT_REASONS] }; }
}
async function saveCompensationSettingsAsync(dataDir = path.join(process.cwd(), 'data'), settings = {}) {
  const normalized = { adjustmentReasons: normalizeAdjustmentReasons(settings.adjustmentReasons) };
  await require('./asyncJsonFile').writeJson(settingsPath(dataDir), normalized); return normalized;
}
module.exports = { readCompensationSettingsAsync, saveCompensationSettingsAsync,
  DEFAULT_ADJUSTMENT_REASONS,
  normalizeAdjustmentReasons,
  readCompensationSettings,
  saveCompensationSettings,
  settingsPath,
};
