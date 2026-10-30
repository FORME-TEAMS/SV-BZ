const { spawnSync } = require('child_process');
// Keep native-image duplicate checks outside Node 22's child-test IPC serializer.
const files = [
  "tests/performanceAudit.test.js",
  "tests/reportFormStatistics.test.js",
  "tests/operationStatistics.test.js",
  "tests/operationUploadRecovery.test.js",
  "tests/operationImportStorage.test.js",
  "tests/operationStreaming.test.js",
  "tests/improvementsPhase3.test.js",
  "tests/franchiseMapPages.test.js",
  "tests/franchisees.test.js",
  "tests/reportFormCitiesPreserved.test.js",
  "tests/polygonMapPriority.test.js",
  "tests/polygonMapNoPolygons.test.js",
  "tests/vendingExtendedFields.test.js",
  "tests/vendingUploadCache.test.js",
  "tests/vendingUploadConfirmation.test.js",
  "tests/reportFormBrowserCompatibility.test.js",
  "tests/reportFormPerformance.test.js",
  "tests/reportFormServerSpeed.test.js",
  "tests/reportFormSnapshot.test.js",
  "tests/reportPhotoQueue.test.js",
  "tests/reportPhotoService.test.js",
  "tests/reportFormSurvey.test.js",
  "tests/reportFormSurveyStatus.test.js",
  "tests/reportFormSurveyPhotos.test.js",
  "tests/scheduleRecovery.test.js",
  "tests/siteUpdate.test.js",
  "tests/reportFormRecovery.test.js",
  "tests/reportFormResumable.test.js",
  "tests/reportFormConnectivity.test.js",
  "tests/siteImprovementsPhase4.test.js",
  "tests/heatmapImport.test.js"
];
const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
for (const args of [['--test', '--test-concurrency=2', ...files], ['tests/reportFormAutoDuplicates.test.js']]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env, timeout: 10 * 60000 });
  if (result.error) { console.error(result.error.message); process.exit(1); }
  if (result.signal || result.status !== 0) process.exit(result.status || 1);
}
