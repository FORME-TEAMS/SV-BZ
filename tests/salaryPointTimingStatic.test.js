const assert = require('assert');
const fs = require('fs');

const calculator = fs.readFileSync('services/salaryCalculator.js', 'utf8');
const route = fs.readFileSync('routes/salary.js', 'utf8');
const frontend = fs.readFileSync('public/salary.js', 'utf8');

assert.ok(calculator.includes('function summarizePointTiming'));
assert.ok(calculator.includes('gapThresholdMinutes = 120'));
assert.ok(calculator.includes('firstPointAt'));
assert.ok(calculator.includes('lastPointAt'));
assert.ok(calculator.includes('longPointGaps'));
assert.ok(calculator.includes('промежутки между точками более 2 часов'));
assert.ok(route.includes('первая точка'));
assert.ok(route.includes('последняя точка'));
assert.ok(route.includes('промежутки между точками более 2 часов'));
assert.ok(frontend.includes('Первая точка'));
assert.ok(frontend.includes('Последняя точка'));
assert.ok(frontend.includes('Перерывы &gt;2ч'));
console.log('salaryPointTimingStatic.test.js passed');
