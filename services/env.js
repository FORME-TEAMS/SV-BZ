const fs = require('fs');
const path = require('path');

let loaded = false;
let loadedPath = null;
let triedPaths = [];

function uniqueExistingOrder(paths) {
  const seen = new Set();
  return paths
    .filter(Boolean)
    .map((filePath) => path.resolve(filePath))
    .filter((filePath) => {
      if (seen.has(filePath)) return false;
      seen.add(filePath);
      return true;
    });
}

function envPathFromRoot(rootPath) {
  return rootPath ? path.join(rootPath, '.env') : null;
}

function getEnvCandidatePaths(explicitPath) {
  return uniqueExistingOrder([
    explicitPath,
    process.env.ENV_FILE,
    process.env.DOTENV_CONFIG_PATH,
    envPathFromRoot(process.env.APP_ROOT),
    envPathFromRoot(process.env.PROJECT_ROOT),
    path.join(process.cwd(), '.env'),
    path.join(__dirname, '../.env'),
    path.join(__dirname, '.env'),
    process.platform === 'win32' ? 'C:/app/.env' : null,
  ]);
}

function unquoteEnvValue(value) {
  const trimmed = String(value || '').trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseEnvLine(rawLine) {
  const line = String(rawLine || '').replace(/^\uFEFF/, '').trim();
  if (!line || line.startsWith('#')) return null;

  const normalizedLine = line.startsWith('export ') ? line.slice('export '.length).trim() : line;
  const separatorIndex = normalizedLine.indexOf('=');
  if (separatorIndex === -1) return null;

  const key = normalizedLine.slice(0, separatorIndex).trim();
  if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return null;

  return {
    key,
    value: unquoteEnvValue(normalizedLine.slice(separatorIndex + 1)),
  };
}

function loadEnvFile(filePath) {
  if (loaded) return Boolean(loadedPath);
  loaded = true;

  triedPaths = getEnvCandidatePaths(filePath);
  const existingPath = triedPaths.find((candidatePath) => fs.existsSync(candidatePath));
  if (!existingPath) return false;

  const content = fs.readFileSync(existingPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const parsed = parseEnvLine(rawLine);
    if (!parsed) continue;

    const currentValue = process.env[parsed.key];
    if (currentValue !== undefined && currentValue !== '') continue;

    process.env[parsed.key] = parsed.value;
  }

  loadedPath = existingPath;
  return true;
}

function getEnvLoadStatus() {
  return {
    loaded: Boolean(loadedPath),
    loadedPath,
    triedPaths: [...triedPaths],
    cwd: process.cwd(),
  };
}

loadEnvFile();

module.exports = {
  getEnvLoadStatus,
  loadEnvFile,
};
