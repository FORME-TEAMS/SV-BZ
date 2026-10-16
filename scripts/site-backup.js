require('../services/env');
const path = require('path');
const backup = require('../services/siteBackup');
const [command, source, destination, ...flags] = process.argv.slice(2);
(async () => {
  let result;
  if (command === 'create' && source && destination) result = await backup.createBackup({ root: path.resolve(source), destination: path.resolve(destination), offline: flags.includes('--offline') });
  else if (command === 'prune' && source) result = await backup.pruneBackups(path.resolve(source), Number((destination || '--keep=14').replace('--keep=', '')));
  else if (command === 'verify' && source) result = await backup.verifyBackup(path.resolve(source));
  else if (command === 'restore' && source && destination) result = await backup.restoreBackup({ source: path.resolve(source), destination: path.resolve(destination) });
  else throw Error('Использование: site-backup create PROJECT COPY --offline | verify COPY | restore COPY NEW_DIRECTORY');
  console.log(JSON.stringify({ success: true, files: result.files.length, databaseDump: result.database, createdAt: result.createdAt }));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
