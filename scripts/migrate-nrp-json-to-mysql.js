async function run() {
  process.env.ALLOW_JSON_FALLBACK = process.env.ALLOW_JSON_FALLBACK || 'true';
  process.env.NODE_ENV = process.env.NODE_ENV || 'development';

  const isDryRun = process.argv.includes('--dry-run');
  const isJson = process.argv.includes('--json');
  const { readNrpRecords, saveNrpRecords } = require('../services/nrpService');

  const records = await readNrpRecords({ includeDeleted: true });
  if (!records.length) {
    if (isJson) console.log(JSON.stringify({ migrated: 0, found: 0, dryRun: isDryRun }));
    else console.log('No JSON NRP records found to migrate.');
    return;
  }

  if (isDryRun) {
    if (isJson) console.log(JSON.stringify({ migrated: 0, found: records.length, dryRun: true }));
    else console.log(`[dry-run] Found ${records.length} NRP records ready for migration.`);
    return;
  }

  await saveNrpRecords(records);
  if (isJson) console.log(JSON.stringify({ migrated: records.length, found: records.length, dryRun: false }));
  else console.log(`Migrated ${records.length} NRP records to MySQL.`);
}

run().catch((error) => {
  console.error('Migration failed:', error.message);
  process.exit(1);
});
