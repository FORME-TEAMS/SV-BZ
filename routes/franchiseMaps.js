const express = require('express');
const fs = require('fs');
const path = require('path');
const { listFranchisees, resolveFranchiseeId, UUID } = require('../services/franchiseDirectory');
const { releaseHead } = require('../services/siteRelease');
const { mapSlugs } = require('../services/franchiseMapSlugs');
const { buildCsv } = require('../services/csvService');
const router = express.Router();
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));
const mapPath = row => '/polygon-stats-map/' + row.mapSlug;
const publicOrigin = process.env.PUBLIC_BASE_URL || 'https://' + (process.env.DOMAIN || 'sv-bz.ru');
function records() { return mapSlugs(listFranchisees().filter(row => UUID.test(row.id))); }
const styleVersion = require('../config/assetVersions.json')['style.css'];
const page = body => `<!doctype html><html lang="ru"><head>${releaseHead()}<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Карты франшиз</title><link rel="stylesheet" href="/style.css?v=${styleVersion}"><style>main{max-width:1100px;margin:24px auto;padding:20px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:12px;border-bottom:1px solid #ddd;overflow-wrap:anywhere}td:last-child{word-break:break-all}form{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}input{padding:10px;flex:1;min-width:150px}h1{font-size:28px}a{color:#2454b8}button{padding:10px}</style></head><body><main>${body}</main></body></html>`;
router.get('/franchises', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 200), rows = records().filter(row => (row.name + ' ' + row.id + ' ' + row.mapSlug).toLocaleLowerCase('ru').includes(q.toLocaleLowerCase('ru')));
  const addresses = records().length;
  res.set('Cache-Control', 'no-cache').type('html').send(page(`<h1>Карты франшиз</h1><p>У каждой франшизы свой постоянный адрес. При открытии загружается НРП более 24 часов, приоритет «Все». Принадлежность аппаратов определяется по ID франшизы.</p><p><a href="/polygon-stats-map">Общая карта</a> · <a href="/polygon-stats-map/addresses.csv">Скачать все адреса CSV</a></p><form method="get"><input type="search" name="q" value="${escape(q)}" placeholder="Название или ID франшизы" aria-label="Название или ID франшизы"><button>Найти</button></form><p>Показано ${rows.length} из ${addresses}</p><table><thead><tr><th>Франшиза</th><th>Адрес карты</th></tr></thead><tbody>${rows.map(row => `<tr><td>${escape(row.name)}</td><td><a href="${mapPath(row)}">${mapPath(row)}</a></td></tr>`).join('')}</tbody></table>`));
});
router.get('/addresses.csv', (_req, res) => {
  res.set('Cache-Control', 'no-cache').attachment('franchise-map-addresses.csv').type('text/csv').send(buildCsv(['franchisee_id', 'franchisee_name', 'map_url'], records().map(row => [row.id, row.name, new URL(mapPath(row), publicOrigin).href])));
});
let template;
router.get('/:franchisee', (req, res) => {
  const key = String(req.params.franchisee).toLowerCase();
  const id = resolveFranchiseeId(key);
  const row = records().find(row => row.mapSlug === key) || (UUID.test(id) && records().find(row => row.id === id));
  if (!row) return res.status(404).type('html').send(page('<h1>Франшиза не найдена</h1><p><a href="/polygon-stats-map/franchises">Открыть список карт</a></p>'));
  if (key !== row.mapSlug) {
    const query = new URL(req.originalUrl, 'http://localhost').search;
    return res.redirect(308, mapPath(row) + query);
  }
  if (!template) template = fs.readFileSync(path.join(__dirname, '../public/polygon-stats-map.html'), 'utf8');
  const name = escape(row.name);
  res.set('Cache-Control', 'no-cache').type('html').send(template
    .replace('<title>Публичная карта аппаратов</title>', `<title>Карта аппаратов — ${name}</title>`)
    .replace('data-page="polygon-stats-map-public"', `data-page="polygon-stats-map-public" data-franchisee-id="${row.id}" data-franchisee-name="${name}"`)
    .replace('<h1>Карта аппаратов по состоянию</h1>', `<h1>Карта аппаратов — ${name}</h1>`));
});
module.exports = router;
