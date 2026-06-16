#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { DEFAULT_CITY_SCOPE, listCities, normalizeCityName, cityKey } = require('../services/cityDirectory');

const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const json = args.has('--json');
const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const submissionsPath = process.env.REPORT_FORM_SUBMISSIONS_PATH || path.join(dataDir, 'report_form_submissions.json');
const defaultCity = DEFAULT_CITY_SCOPE[0];
const knownCityKeys = new Set(listCities().filter((city) => city.isActive !== false).map((city) => cityKey(city.name)));

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_error) {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function classifyRow(row) {
  const rawCity = String(row?.city || '').trim();
  if (!rawCity) return { reason: 'missing_city', city: defaultCity, action: 'assign_default_city' };
  const normalizedCity = normalizeCityName(rawCity);
  if (!knownCityKeys.has(cityKey(normalizedCity))) return { reason: 'unknown_city', city: rawCity, action: 'manual_review' };
  if (normalizedCity !== rawCity) return { reason: 'city_alias', city: normalizedCity, action: 'normalize_alias' };
  return { reason: 'valid_city', city: normalizedCity, action: 'keep' };
}

function buildReport(rows) {
  const report = {
    source: submissionsPath,
    mode: apply ? 'apply' : 'dry-run',
    defaultCity,
    totalRows: rows.length,
    assignedDefaultCity: 0,
    normalizedAliases: 0,
    manualReviewRequired: 0,
    alreadyValid: 0,
    reasons: { missing_city: 0, city_alias: 0, unknown_city: 0, valid_city: 0 },
    manualReviewRows: [],
  };

  const nextRows = rows.map((row) => {
    const classification = classifyRow(row);
    report.reasons[classification.reason] += 1;
    if (classification.reason === 'missing_city') report.assignedDefaultCity += 1;
    if (classification.reason === 'city_alias') report.normalizedAliases += 1;
    if (classification.reason === 'unknown_city') {
      report.manualReviewRequired += 1;
      report.manualReviewRows.push({ id: row?.id || null, city: row?.city || '', fio: row?.fio || '' });
    }
    if (classification.reason === 'valid_city') report.alreadyValid += 1;

    if (!apply || classification.action === 'manual_review' || classification.action === 'keep') return row;
    return { ...row, city: classification.city };
  });

  return { report, nextRows };
}

const rows = readJson(submissionsPath, []);
if (!Array.isArray(rows)) {
  console.error(`Expected JSON array in ${submissionsPath}`);
  process.exit(1);
}

const { report, nextRows } = buildReport(rows);
if (apply) writeJson(submissionsPath, nextRows);

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Report-form legacy city audit (${report.mode})`);
  console.log(`Source: ${report.source}`);
  console.log(`Total rows: ${report.totalRows}`);
  console.log(`Assigned to ${report.defaultCity}: ${report.assignedDefaultCity}`);
  console.log(`Normalized aliases: ${report.normalizedAliases}`);
  console.log(`Manual review required: ${report.manualReviewRequired}`);
}
