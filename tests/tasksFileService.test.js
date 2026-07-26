const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isTasksCsvName, listTasksCsvFiles, pickLatestTasksFile } = require('../services/tasksFileService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-files-'));
try {
  const oldFile = path.join(dir, 'task.csv');
  const currentFile = path.join(dir, 'task (4).csv');
  fs.writeFileSync(oldFile, 'old');
  fs.writeFileSync(currentFile, 'current');
  fs.writeFileSync(path.join(dir, 'task-report.txt'), 'ignore');
  fs.utimesSync(oldFile, new Date('2026-07-20T10:00:00Z'), new Date('2026-07-20T10:00:00Z'));
  fs.utimesSync(currentFile, new Date('2026-07-26T10:00:00Z'), new Date('2026-07-26T10:00:00Z'));

  assert.ok(isTasksCsvName('task.csv'));
  assert.ok(isTasksCsvName('task.cvs'));
  assert.ok(isTasksCsvName('task (4).csv'));
  assert.ok(isTasksCsvName('tasks (12).csv'));
  assert.ok(!isTasksCsvName('task-report.txt'));
  assert.deepStrictEqual(listTasksCsvFiles(dir).map((file) => file.name), ['task (4).csv', 'task.csv']);
  assert.strictEqual(pickLatestTasksFile(dir).name, 'task (4).csv');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('tasksFileService.test.js passed');
