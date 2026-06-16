#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { listCities, normalizeCityName, normalizeCityScope, cityKey } = require('../services/cityDirectory');

const args = new Set(process.argv.slice(2));
const json = args.has('--json');
const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const reportFormConfigPath = process.env.REPORT_FORM_CONFIG_PATH || path.join(dataDir, 'report_form_config.json');
const reportFormSubmissionsPath = process.env.REPORT_FORM_SUBMISSIONS_PATH || path.join(dataDir, 'report_form_submissions.json');
const authUsersPath = process.env.AUTH_USERS_PATH || '';
const knownCities = listCities().filter((city) => city.isActive !== false).map((city) => city.name);
const knownCityKeys = new Set(knownCities.map(cityKey));

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_error) {
    return fallback;
  }
}

function readUsers() {
  if (authUsersPath) return readJson(authUsersPath, []);
  try {
    return require('../config/authUsers');
  } catch (_error) {
    return [];
  }
}

function normalizeFioByCity(config = {}) {
  const byCity = config.fioOptionsByCity && typeof config.fioOptionsByCity === 'object' && !Array.isArray(config.fioOptionsByCity) ? config.fioOptionsByCity : {};
  return Object.fromEntries(Object.entries(byCity).map(([city, values]) => [normalizeCityName(city), Array.isArray(values) ? values.filter(Boolean) : []]));
}

function buildReport() {
  const users = Array.isArray(readUsers()) ? readUsers() : [];
  const config = readJson(reportFormConfigPath, {});
  const submissions = readJson(reportFormSubmissionsPath, []);
  const fioByCity = normalizeFioByCity(config);
  const usersWithoutCity = users
    .map((user, index) => ({ index, login: user.login || user.username || '', role: user.role || 'viewer', cityScope: normalizeCityScope(user.cityScope || user.city_scope || user.cities, user.role || 'viewer') }))
    .filter((user) => user.role !== 'admin' && user.cityScope.length === 0)
    .map(({ index, login, role }) => ({ index, login, role }));
  const unknownFioCities = Object.keys(fioByCity).filter((city) => city && !knownCityKeys.has(cityKey(city)));
  const emptyFioCities = knownCities.filter((city) => !Array.isArray(fioByCity[city]) || fioByCity[city].length === 0);
  const missingCityRows = Array.isArray(submissions) ? submissions.filter((row) => !String(row?.city || '').trim()).map((row) => ({ id: row?.id || null, fio: row?.fio || '' })) : [];
  const unknownCityRows = Array.isArray(submissions) ? submissions.filter((row) => {
    const city = String(row?.city || '').trim();
    return city && !knownCityKeys.has(cityKey(normalizeCityName(city)));
  }).map((row) => ({ id: row?.id || null, city: row?.city || '', fio: row?.fio || '' })) : [];

  return {
    generatedAt: new Date().toISOString(),
    knownCities,
    usersWithoutCity,
    reportForm: {
      emptyFioCities,
      unknownFioCities,
      missingCityRows,
      unknownCityRows,
      totals: {
        submissions: Array.isArray(submissions) ? submissions.length : 0,
        missingCityRows: missingCityRows.length,
        unknownCityRows: unknownCityRows.length,
      },
    },
  };
}

const report = buildReport();
if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('City audit report');
  console.log(`Known cities: ${report.knownCities.join(', ') || '—'}`);
  console.log(`Users without city: ${report.usersWithoutCity.length}`);
  console.log(`Report-form missing city rows: ${report.reportForm.totals.missingCityRows}`);
  console.log(`Report-form unknown city rows: ${report.reportForm.totals.unknownCityRows}`);
  console.log(`Report-form empty FIO cities: ${report.reportForm.emptyFioCities.join(', ') || '—'}`);
  console.log(`Report-form unknown FIO cities: ${report.reportForm.unknownFioCities.join(', ') || '—'}`);
}
