const fs = require('fs');
const path = require('path');

function isTasksCsvName(name = '') {
  return /^tasks?(?:\s*\(\d+\))?\.(?:csv|cvs)$/i.test(path.basename(String(name || '')));
}

function listTasksCsvFiles(dataDir) {
  if (!dataDir || !fs.existsSync(dataDir)) return [];
  return fs.readdirSync(dataDir)
    .filter(isTasksCsvName)
    .map((name) => {
      const fullPath = path.join(dataDir, name);
      const stat = fs.statSync(fullPath);
      return { name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name, 'ru', { numeric: true }));
}

function pickLatestTasksFile(dataDir) {
  return listTasksCsvFiles(dataDir)[0] || null;
}

module.exports = { isTasksCsvName, listTasksCsvFiles, pickLatestTasksFile };
