#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const args = new Set(process.argv.slice(2));
const json = args.has('--json');
const roadmapPath = process.env.CITY_ROADMAP_PATH || path.join(process.cwd(), 'docs/city-separation-roadmap-2026-06.md');
const text = fs.readFileSync(roadmapPath, 'utf8');

function parseStatus(markdown) {
  const sections = {};
  let current = 'root';
  for (const line of markdown.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) current = heading[1].trim();
    const checkbox = line.match(/^(?:[-*]|\d+\.)\s+\[([ xX])\]\s+(.+)$/);
    if (!checkbox) continue;
    if (!sections[current]) sections[current] = { total: 0, done: 0, open: 0, openItems: [] };
    sections[current].total += 1;
    if (checkbox[1].toLowerCase() === 'x') sections[current].done += 1;
    else {
      sections[current].open += 1;
      sections[current].openItems.push(checkbox[2]);
    }
  }
  const pSections = Object.fromEntries(Object.entries(sections).filter(([name]) => /^P\d/.test(name)));
  const batchSections = Object.fromEntries(Object.entries(sections).filter(([name]) => /^Batch\s+\d+/.test(name)));
  const totals = Object.values(pSections).reduce((acc, section) => {
    acc.total += section.total;
    acc.done += section.done;
    acc.open += section.open;
    return acc;
  }, { total: 0, done: 0, open: 0 });
  const completedBatchTasks = Object.values(batchSections).reduce((sum, section) => sum + section.done, 0);
  return { roadmapPath, pSections, batchSections, totals, completedBatchTasks };
}

const status = parseStatus(text);
if (json) {
  console.log(JSON.stringify(status, null, 2));
} else {
  console.log(`City roadmap status: ${status.totals.open}/${status.totals.total} top-level P0-P3 items open`);
  console.log(`Completed batch tasks: ${status.completedBatchTasks}`);
  for (const [name, section] of Object.entries(status.pSections)) {
    console.log(`${name}: ${section.open}/${section.total} open`);
  }
}
