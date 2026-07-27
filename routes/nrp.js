const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { getPool } = require('../services/db');
const { logAudit, listAuditLogsForEntity } = require('../services/auditService');
const { validateCreateOrUpdateNrp, mapValidationErrors } = require('../services/nrpValidation');
const { listUsers, cityScopeForQuery, canAccessCity } = require('../services/authService');
const { listCities, cityKey } = require('../services/cityDirectory');
const { cityMeta } = require('../services/cityMeta');
const nrpRepository = require('../services/nrpRepository');
const { 
    parseFlexibleBuffer, 
    validateNrpCsvHeaders,
    findRecordsMissingRequiredFields,
    toCsv, 
    buildNrpTemplate,
    readBaseRecords, 
    saveBaseRecords, 
    analyzeImportBuffer 
} = require('../services/nrpService');
const { timeAsyncOperation, recordCityScopeDenied } = require('../services/observability');
const { pickLatestVendingsFile } = require('../services/vendingsFileService');
const { getVendingsIndex } = require('../services/vendingsIndexService');
const { resolveCityDataDir, resolveCityPolygonsDir } = require('../services/polygonStatsService');
const { listPolygonFiles, readPolygon, pointInPolygonGeometry } = require('../services/heatmapService');
const { readVendingStatusesForDisplays } = require('../services/vendingStatusLookupService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

function currentLogin(req) {
    return req.authUser?.login || 'unknown';
}

function sendNrpError(res, error, fileName = '') {
    const status = Number(error?.status || 500);
    res.status(status).json({ error: error.message, code: error.code, errors: [{ row: 0, column: 'file', value: fileName || '', reason: error.message }] });
}

function nrpCityMeta(req, cityScope = [], query = {}) {
    const cityFilter = String(query.city || '').trim();
    return cityMeta({ scope: cityScope, cityFilter, allCitiesLabel: 'Все города' });
}


function isNrpAdmin(req) {
    return req.authUser?.role === 'admin';
}

function normalizeLoginValue(value) {
    return String(value || '').trim();
}

function canEditNrpRecord(req, record) {
    if (isNrpAdmin(req)) return true;
    const login = normalizeLoginValue(req.authUser?.login);
    return Boolean(login && normalizeLoginValue(record?.createdBy) === login);
}

function assertCanEditNrpRecord(req, record) {
    if (canEditNrpRecord(req, record)) return;
    const error = new Error('Можно редактировать только свои записи NRP');
    error.status = 403;
    error.code = 'NRP_OWNER_REQUIRED';
    throw error;
}

function statusOf(record) {
    return record.processingStatus || (record.isObserved ? 'observed' : record.isImportant ? 'important' : record.isTrackerTask ? 'pending_tracker' : (record.tracker || '').trim() ? 'tracker' : 'new');
}

function hasTracker(record) {
    return statusOf(record) === 'tracker';
}

function isTrackerGroup(record) {
    return statusOf(record) === 'tracker';
}

function isUnprocessed(record) {
    return statusOf(record) === 'new';
}

function matchesNrpSearch(record, query) {
    if (!query) return true;
    const normalizedQuery = query.toLowerCase();
    const haystack = [
        record.displayNumber,
        record.placeName,
        record.address,
        record.city,
        record.reason,
        record.tracker,
        record.status,
        record.franchiseeName,
        record.b2b,
        record.createdBy
    ].map((value) => String(value || '').toLowerCase()).join(' ');
    return haystack.includes(normalizedQuery);
}


function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object || {}, key);
}

function bodyHasStatusOverride(body = {}) {
    return hasOwn(body, 'processingStatus') || hasOwn(body, 'processing_status') || hasOwn(body, 'isTrackerTask') || hasOwn(body, 'isObserved') || hasOwn(body, 'isImportant') || hasOwn(body, 'isNew');
}


function nrpStatusAuditAction(beforeStatus, afterStatus) {
    if (beforeStatus === afterStatus) return 'update';
    return `status_change_${beforeStatus || 'unknown'}_to_${afterStatus || 'unknown'}`;
}

const NRP_BULK_STATUS_TARGETS = new Set(['new', 'warehouse']);
const NRP_BULK_LIMIT = 500;

function normalizeBulkDisplayNumbers(value) {
    const source = Array.isArray(value) ? value : [];
    return [...new Set(source.map((item) => String(item || '').trim()).filter(Boolean))].slice(0, NRP_BULK_LIMIT);
}

function applyTrackerStatusFromEdit(current, body = {}) {
    if (!hasOwn(body, 'tracker') || bodyHasStatusOverride(body)) return body;

    const tracker = String(body.tracker || '').trim();
    if (tracker) return { ...body, processingStatus: 'tracker', isTrackerTask: true };
    if ((current.processingStatus || '') === 'tracker') return { ...body, processingStatus: 'new', isTrackerTask: false };
    return body;
}


async function sanitizeCreatedByForUpdate(req, body = {}, current) {
    if (!hasOwn(body, 'createdBy')) return body;
    if (req.authUser?.role !== 'admin') {
        const { createdBy, ...rest } = body;
        return rest;
    }
    const editorsAndAdmins = (await listUsers()).filter((user) => ['admin', 'manager'].includes(user.role) && user.isActive).map((user) => user.login);
    if (!editorsAndAdmins.includes(String(body.createdBy || '').trim())) {
        throw new Error('Нельзя назначить этого пользователя как автора');
    }
    return { ...body, createdBy: String(body.createdBy || '').trim() || current.createdBy };
}

function getFirstQueryValue(value) {
    return Array.isArray(value) ? value[0] : value;
}


function nrpCityWarnings(records = []) {
    const known = new Set(listCities().filter((city) => city.isActive !== false).map((city) => cityKey(city.name)));
    const unknownRows = [];
    const forbiddenRows = [];
    records.forEach((record, index) => {
        const city = String(record.city || '').trim();
        if (!city) return;
        const row = record.__rowNumber || index + 2;
        if (!known.has(cityKey(city))) unknownRows.push({ row, city });
        else if (!canAccessCity(record.__authUser, city)) forbiddenRows.push({ row, city });
    });
    return {
        unknownCity: unknownRows.length,
        forbiddenCity: forbiddenRows.length,
        unknownRows: unknownRows.slice(0, 20),
        forbiddenRows: forbiddenRows.slice(0, 20)
    };
}

function annotateImportRecordsForCityScope(records = [], req) {
    return records.map((record, index) => ({ ...record, __rowNumber: record.__rowNumber || index + 2, __authUser: req.authUser }));
}

function stripImportDiagnostics(records = []) {
    return records.map(({ __rowNumber, __authUser, ...record }) => record);
}


async function denyNrpCity(req, res, city, displayNumber = '') {
    recordCityScopeDenied({ module: 'nrp', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: currentLogin(req) });
    await logAudit({ entityType: 'security', entityId: displayNumber || 'nrp_city_scope', action: 'city_scope_denied', createdBy: currentLogin(req), after: { module: 'nrp', city, displayNumber } });
    return res.status(403).json({ error: 'Нет доступа к городу NRP' });
}

function scopedCityFilter(req) {
    const requestedCity = String(req.query.city || '').trim();
    if (!requestedCity) return cityScopeForQuery(req.authUser);
    if (canAccessCity(req.authUser, requestedCity)) return [requestedCity];
    recordCityScopeDenied({ module: 'nrp', route: req.route?.path || req.path || req.originalUrl || 'unknown', city: requestedCity, user: currentLogin(req) });
    return null;
}



function normalizeVendingDisplayNumber(value = '') {
    return String(value || '')
        .trim()
        .replace(/\.0+$/, '')
        .replace(/\s+/g, '')
        .replace(/^#/, '');
}

function nrpVendingsRootDir(req) {
    return req.app?.locals?.polygonStatsDataDir || path.join(process.cwd(), 'data');
}

function nrpVendingsLookupDirs(req, city = '') {
    const rootDir = nrpVendingsRootDir(req);
    const dirs = [];
    if (city) dirs.push(resolveCityDataDir(rootDir, city));
    dirs.push(rootDir);
    return [...new Set(dirs.map((dir) => path.resolve(dir)))];
}


function vendingRowMatchesCity(row, city = '') {
    const requestedCity = String(city || '').trim();
    if (!requestedCity) return true;
    const rowCity = String(row?.city || '').trim();
    if (!rowCity) return cityKey(requestedCity) === cityKey('Москва');
    return cityKey(rowCity) === cityKey(requestedCity);
}

function pickNrpVendingRow(index, displayNumber, city = '') {
    const directCandidates = [
        index.byDisplayNumber.get(String(displayNumber || '').trim().toLowerCase()),
        index.byDisplayNumber.get(normalizeVendingDisplayNumber(displayNumber).toLowerCase())
    ].filter(Boolean);
    const rowCandidates = (index.rows || []).filter((item) => normalizeVendingDisplayNumber(item.displayNumber) === normalizeVendingDisplayNumber(displayNumber));
    return [...directCandidates, ...rowCandidates].find((row) => vendingRowMatchesCity(row, city)) || null;
}

function findNrpVendingByDisplayNumber(req, displayNumber, city = '') {
    const normalizedDisplayNumber = normalizeVendingDisplayNumber(displayNumber);
    if (!normalizedDisplayNumber) return null;

    for (const dataDir of nrpVendingsLookupDirs(req, city)) {
        const index = getVendingsIndex(dataDir);
        const row = pickNrpVendingRow(index, normalizedDisplayNumber, city);
        if (row) return { row, metadata: index.metadata || {}, dataDir };
    }
    return null;
}


function nrpPolygonsRootDir(req) {
    return req.app?.locals?.polygonStatsPolygonsDir || path.join(nrpVendingsRootDir(req), 'polygons');
}

function nrpCitiesForScope(cityScope = []) {
    return (Array.isArray(cityScope) && cityScope.length)
        ? cityScope
        : listCities().filter((city) => city.isActive !== false).map((city) => city.name);
}

function nrpPolygonConfigs(req, cityScope = []) {
    const rootDir = nrpVendingsRootDir(req);
    const polygonsRoot = nrpPolygonsRootDir(req);
    return nrpCitiesForScope(cityScope).map((city) => ({
        city,
        dataDir: resolveCityDataDir(rootDir, city),
        polygonsDir: resolveCityPolygonsDir(polygonsRoot, rootDir, city)
    }));
}

function findNrpPolygonName(polygons = [], requested = '') {
    const value = String(requested || '').trim().toLowerCase();
    if (!value) return '';
    return polygons.find((name) => String(name || '').toLowerCase() === value)
        || polygons.find((name) => String(name || '').toLowerCase().includes(value))
        || requested;
}

function listNrpPolygons(req, cityScope = []) {
    const names = new Set();
    nrpPolygonConfigs(req, cityScope).forEach((config) => {
        try {
            listPolygonFiles(config.polygonsDir).forEach((name) => names.add(name));
        } catch (error) {
            console.warn('NRP polygons list failed:', config.city, error.message);
        }
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ru'));
}

function nrpPolygonDisplayKeys(req, polygonName = '', cityScope = []) {
    const requested = String(polygonName || '').trim();
    if (!requested) return null;
    const keys = new Set();
    nrpPolygonConfigs(req, cityScope).forEach((config) => {
        try {
            const polygon = readPolygon(findNrpPolygonName(listPolygonFiles(config.polygonsDir), requested), config.polygonsDir);
            if (!polygon?.geometry) return;
            const index = getVendingsIndex(config.dataDir);
            (index.rows || []).forEach((row) => {
                if (!row.displayNumber || !Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return;
                if (!vendingRowMatchesCity(row, config.city)) return;
                if (pointInPolygonGeometry(row.lon, row.lat, polygon.geometry)) keys.add(onlineStatusKey(row.displayNumber, row.city || config.city));
            });
        } catch (error) {
            console.warn('NRP polygon filter failed:', config.city, error.message);
        }
    });
    return keys;
}

function filterNrpRecordsByPolygon(records = [], req, polygonName = '', cityScope = []) {
    const keys = nrpPolygonDisplayKeys(req, polygonName, cityScope);
    if (!keys) return records;
    return records.filter((record) => keys.has(onlineStatusKey(record.displayNumber, record.city || 'Москва')));
}

function onlineStatusKey(displayNumber = '', city = '') {
    const number = normalizeVendingDisplayNumber(displayNumber);
    const cityPart = cityKey(city || 'Москва');
    return `${number}::${cityPart}`;
}

function normalizeOnlineVendingStatus(value = '') {
    const status = String(value || '').trim().toLowerCase();
    return status === 'ok' || status === 'ок' ? 'ok' : status;
}

function onlineStatusForRecord(record, onlineStatuses) {
    const displayNumber = normalizeVendingDisplayNumber(record?.displayNumber || '');
    if (!displayNumber) return '';
    const scoped = onlineStatuses.byDisplayCity.get(onlineStatusKey(displayNumber, record?.city || 'Москва'));
    if (scoped) return scoped;
    return onlineStatuses.byDisplay.get(displayNumber) || '';
}

async function readOnlineVendingStatuses(req, cityScope = [], nrpRecords = []) {
    const rootDir = nrpVendingsRootDir(req);
    const activeCities = (Array.isArray(cityScope) && cityScope.length)
        ? cityScope
        : listCities().filter((city) => city.isActive !== false).map((city) => city.name);
    const dirs = [rootDir, ...activeCities.map((city) => resolveCityDataDir(rootDir, city))]
        .map((dir) => path.resolve(dir));
    const uniqueDirs = [...new Set(dirs)];
    const byDisplay = new Map();
    const byDisplayCity = new Map();
    const sources = [];
    const selectedSources = [];

    uniqueDirs.forEach((dataDir) => {
        try {
            const selected = pickLatestVendingsFile(dataDir);
            if (!selected || !fs.existsSync(selected.fullPath)) return;
            selectedSources.push({ dataDir, selected });
        } catch (error) {
            console.warn('NRP online vendings read failed:', dataDir, error.message);
        }
    });

    selectedSources.sort((a, b) => Number(b.selected.mtimeMs || 0) - Number(a.selected.mtimeMs || 0));
    const unresolvedDisplays = new Set((nrpRecords || []).map((record) => normalizeVendingDisplayNumber(record.displayNumber)).filter(Boolean));
    for (const { dataDir, selected } of selectedSources) {
        if (!unresolvedDisplays.size) break;
        try {
            sources.push(path.relative(process.cwd(), selected.fullPath) || selected.name);
            const rows = await readVendingStatusesForDisplays(selected.fullPath, unresolvedDisplays);
            rows.forEach((row) => {
                const displayNumber = normalizeVendingDisplayNumber(row.displayNumber);
                if (!displayNumber) return;
                const status = normalizeOnlineVendingStatus(row.status);
                if (!status) return;
                const scopedKey = onlineStatusKey(displayNumber, row.city || 'Москва');
                if (!byDisplayCity.has(scopedKey)) byDisplayCity.set(scopedKey, status);
                if (!byDisplay.has(displayNumber)) byDisplay.set(displayNumber, status);
                unresolvedDisplays.delete(displayNumber);
            });
        } catch (error) {
            console.warn('NRP online vendings read failed:', dataDir, error.message);
        }
    }

    return {
        statuses: { byDisplay, byDisplayCity },
        byDisplay,
        byDisplayCity,
        source: sources.length ? sources.join('; ') : 'missing',
        fileName: sources.length ? sources.join('; ') : 'data/vendings*.csv'
    };
}

function withOnlineStatus(records, onlineStatuses) {
    return (records || []).map((record) => ({ ...record, onlineStatus: onlineStatusForRecord(record, onlineStatuses) }));
}

function onlineOnly(records, onlineStatuses) {
    return withOnlineStatus(records, onlineStatuses).filter((record) => record.onlineStatus === 'ok');
}

function paginateRecords(records, page = 1, size = 200) {
    const safePage = Math.max(1, Number(page) || 1);
    const safeSize = Math.max(1, Math.min(nrpRepository.MAX_NRP_PAGE_SIZE || 500, Number(size) || 200));
    const total = records.length;
    const pages = Math.max(1, Math.ceil(total / safeSize));
    const currentPage = Math.min(safePage, pages);
    const offset = (currentPage - 1) * safeSize;
    return { items: records.slice(offset, offset + safeSize), page: currentPage, size: safeSize, total, pages };
}

function nrpResponseFilters(tab, query = '', extra = {}) {
    const filters = { tab, query: query || '' };
    if (extra.createdBy) filters.createdBy = extra.createdBy;
    if (extra.category) filters.category = extra.category;
    return filters;
}

function filterNrpRecords(records, { tab = 'tracker', query = '' } = {}) {
    const requestTab = String(getFirstQueryValue(tab) || 'tracker');
    const normalizedTab = ['tracker', 'pending_tracker', 'observed', 'important', 'archived', 'warehouse', 'unprocessed'].includes(requestTab) ? requestTab : 'tracker';
    const normalizedQuery = String(getFirstQueryValue(query) || '').trim();
    const source = normalizedQuery ? records : records.filter((record) => {
        if (normalizedTab === 'pending_tracker') return statusOf(record) === 'pending_tracker';
        if (normalizedTab === 'observed') return statusOf(record) === 'observed';
        if (normalizedTab === 'important') return statusOf(record) === 'important';
        if (normalizedTab === 'archived') return statusOf(record) === 'archived';
        if (normalizedTab === 'warehouse') return statusOf(record) === 'warehouse';
        if (normalizedTab === 'unprocessed') return isUnprocessed(record);
        return isTrackerGroup(record);
    });
    return source.filter((record) => matchesNrpSearch(record, normalizedQuery));
}

router.get('/', async (req, res) => {
    try {
        const storage = await nrpRepository.getStorageStatus();
        const cityScope = scopedCityFilter(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к городу NRP' });
        const requestTab = String(req.query.tab || 'tracker').trim();
        if (requestTab === 'online') {
            const query = String(req.query.q || req.query.search || '').trim();
            const [scopedRecords, base] = await Promise.all([
                nrpRepository.listForExport({ tab: 'all', cityScope, createdBy: req.query.createdBy }),
                nrpRepository.listPage({ page: 1, size: 1, tab: 'all', cityScope, createdBy: req.query.createdBy })
            ]);
            const online = await readOnlineVendingStatuses(req, cityScope, scopedRecords);
            const allOnlineRecords = onlineOnly(scopedRecords, online.statuses);
            const searchedOnlineRecords = allOnlineRecords.filter((record) => matchesNrpSearch(record, query));
            const records = filterNrpRecordsByPolygon(searchedOnlineRecords, req, req.query.polygon, cityScope);
            const page = paginateRecords(records, req.query.page, req.query.size);
            res.setHeader('X-NRP-Data-Source', storage.source);
            return res.json({ ...page, filters: nrpResponseFilters('online', query, { createdBy: req.query.createdBy }), counts: { ...(base.counts || {}), online: allOnlineRecords.length }, source: storage.source, onlineSource: online.source, onlineChecked: scopedRecords.length, ...nrpCityMeta(req, cityScope, req.query) });
        }
        if (req.query.polygon) {
            const sourceRecords = await nrpRepository.listForExport({ tab: requestTab, query: req.query.q || req.query.search, cityScope, createdBy: req.query.createdBy, category: req.query.category });
            const records = filterNrpRecordsByPolygon(sourceRecords, req, req.query.polygon, cityScope);
            const page = paginateRecords(records, req.query.page, req.query.size);
            const base = await nrpRepository.listPage({ page: 1, size: 1, tab: 'all', cityScope, createdBy: req.query.createdBy });
            res.setHeader('X-NRP-Data-Source', storage.source);
            return res.json({ ...page, filters: nrpResponseFilters(requestTab, req.query.q || req.query.search || '', { createdBy: req.query.createdBy, category: req.query.category }), counts: base.counts || {}, source: storage.source, polygon: req.query.polygon, ...nrpCityMeta(req, cityScope, req.query) });
        }
        const page = await nrpRepository.listPage({ page: req.query.page, size: req.query.size, tab: requestTab, query: req.query.q || req.query.search, cityScope, createdBy: req.query.createdBy, category: req.query.category });
        res.setHeader('X-NRP-Data-Source', storage.source);
        console.log(`📤 GET /api/nrp: returning ${page.items.length}/${page.total} records from ${storage.source}`);
        res.json({ ...page, counts: page.counts || {}, source: storage.source, ...nrpCityMeta(req, cityScope, req.query) });
    } catch (error) {
        console.error('❌ Error in GET /:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});


router.get('/polygons', async (req, res) => {
    try {
        const cityScope = scopedCityFilter(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к городу NRP' });
        res.json({ polygons: listNrpPolygons(req, cityScope), ...nrpCityMeta(req, cityScope, req.query) });
    } catch (error) {
        console.error('❌ Error in GET /polygons:', error.message);
        sendNrpError(res, error);
    }
});

router.get('/creators', async (req, res) => {
    try {
        const cityScope = scopedCityFilter(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к городу NRP' });
        const creators = await nrpRepository.listCreators({ cityScope });
        res.json({ creators });
    } catch (error) {
        console.error('❌ Error in GET /creators:', error.message);
        sendNrpError(res, error);
    }
});



router.get('/vending/:displayNumber', async (req, res) => {
    try {
        const displayNumber = normalizeVendingDisplayNumber(req.params.displayNumber);
        if (!displayNumber) return res.status(400).json({ error: 'Номер аппарата обязателен' });
        const city = String(req.query.city || '').trim();
        if (city && !canAccessCity(req.authUser, city)) return denyNrpCity(req, res, city, displayNumber);

        const match = findNrpVendingByDisplayNumber(req, displayNumber, city);
        if (!match) return res.status(404).json({ error: 'Аппарат не найден в vendings', displayNumber });
        const { row, metadata, dataDir } = match;
        res.json({
            success: true,
            displayNumber: row.displayNumber || displayNumber,
            placeName: row.placeName || row.name || '',
            address: row.address || '',
            city: row.city || city || '',
            vendingsFile: metadata.sourceFile || '',
            dataDir
        });
    } catch (error) {
        console.error('❌ Error in GET /vending/:displayNumber:', error.message);
        sendNrpError(res, error);
    }
});

router.get('/source', async (req, res) => {
    try {
        res.json(await nrpRepository.getStorageStatus());
    } catch (error) {
        sendNrpError(res, error);
    }
});


router.post('/bulk/created-by', async (req, res) => {
    try {
        if (!isNrpAdmin(req)) return res.status(403).json({ error: 'Массово менять автора может только администратор' });
        const displayNumbers = normalizeBulkDisplayNumbers(req.body?.displayNumbers || req.body?.ids);
        const createdBy = normalizeLoginValue(req.body?.createdBy);
        const editorsAndAdmins = (await listUsers()).filter((user) => ['admin', 'manager'].includes(user.role) && user.isActive).map((user) => user.login);
        if (!displayNumbers.length) return res.status(400).json({ error: 'Выберите аппараты NRP для смены автора' });
        if (!createdBy || !editorsAndAdmins.includes(createdBy)) return res.status(400).json({ error: 'Выберите доступного автора' });
        const updated = [];
        const skipped = [];
        for (const displayNumber of displayNumbers) {
            const before = await nrpRepository.findActiveByDisplayNumber(displayNumber);
            if (!before) { skipped.push({ displayNumber, reason: 'not_found' }); continue; }
            if (!canAccessCity(req.authUser, before.city)) return denyNrpCity(req, res, before.city, displayNumber);
            const after = await nrpRepository.updateRecord(displayNumber, { createdBy });
            if (after) {
                updated.push(after);
                await logAudit({ entityType: 'nrp', entityId: displayNumber, action: 'bulk_created_by', createdBy: currentLogin(req), before, after });
            }
        }
        await logAudit({ entityType: 'nrp', entityId: 'bulk_created_by', action: 'bulk_created_by', createdBy: currentLogin(req), after: { requested: displayNumbers.length, updated: updated.length, skipped: skipped.length, createdBy } });
        res.json({ success: true, requested: displayNumbers.length, updated: updated.length, skipped, createdBy });
    } catch (error) {
        console.error('❌ Error in POST /bulk/created-by:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});

router.post('/bulk/status', async (req, res) => {
    try {
        const displayNumbers = normalizeBulkDisplayNumbers(req.body?.displayNumbers || req.body?.ids);
        const processingStatus = String(req.body?.processingStatus || '').trim();
        if (!displayNumbers.length) return res.status(400).json({ error: 'Выберите аппараты NRP для массового действия' });
        if (!NRP_BULK_STATUS_TARGETS.has(processingStatus)) return res.status(400).json({ error: 'Недопустимый массовый статус NRP' });
        const updated = [];
        const skipped = [];
        const candidates = [];
        for (const displayNumber of displayNumbers) {
            const before = await nrpRepository.findActiveByDisplayNumber(displayNumber);
            if (!before) {
                skipped.push({ displayNumber, reason: 'not_found' });
                continue;
            }
            assertCanEditNrpRecord(req, before);
            if (!canAccessCity(req.authUser, before.city)) return denyNrpCity(req, res, before.city, displayNumber);
            candidates.push({ displayNumber, before });
        }
        for (const { displayNumber, before } of candidates) {
            const after = await nrpRepository.updateRecord(displayNumber, { processingStatus });
            if (after) {
                updated.push(after);
                await logAudit({ entityType: 'nrp', entityId: displayNumber, action: nrpStatusAuditAction(before.processingStatus, after.processingStatus), createdBy: currentLogin(req), before, after });
            }
        }
        await logAudit({ entityType: 'nrp', entityId: 'bulk_status', action: `bulk_status_${processingStatus}`, createdBy: currentLogin(req), after: { requested: displayNumbers.length, updated: updated.length, skipped: skipped.length, processingStatus } });
        res.json({ success: true, requested: displayNumbers.length, updated: updated.length, skipped, processingStatus });
    } catch (error) {
        console.error('❌ Error in POST /bulk/status:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});

router.get('/:displayNumber/history', async (req, res) => {
    try {
        const displayNumber = (req.params.displayNumber || '').trim();
        const logs = await listAuditLogsForEntity('nrp', displayNumber, 500);
        res.json({ logs });
    } catch (error) {
        console.error('❌ Error in GET /history:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});

router.post('/', async (req, res) => {
    try {
        const validation = validateCreateOrUpdateNrp(req.body || {}, { isUpdate: false });
        if (!validation.valid) {
            return res.status(400).json({ error: 'Некорректные данные', errors: mapValidationErrors(validation.errors) });
        }
        const normalizedBody = { ...(req.body || {}), ...(validation.payload || {}) };
        if (!canAccessCity(req.authUser, normalizedBody.city || 'Москва')) return denyNrpCity(req, res, normalizedBody.city || 'Москва', normalizedBody.displayNumber || '');
        const record = await nrpRepository.createRecord({ ...normalizedBody, createdBy: currentLogin(req) });
        await logAudit({ entityType: 'nrp', entityId: record.displayNumber, action: 'create', createdBy: currentLogin(req), after: record });
        res.json({ success: true, record, version: record.version });
    } catch (error) {
        console.error('❌ Error in POST /:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});

router.put('/:displayNumber', async (req, res) => {
    try {
        const displayNumber = (req.params.displayNumber || '').trim();
        const current = await nrpRepository.findActiveByDisplayNumber(displayNumber);
        if (!current) {
            return res.status(404).json({ error: 'Запись не найдена' });
        }
        assertCanEditNrpRecord(req, current);
        if (!canAccessCity(req.authUser, current.city)) return denyNrpCity(req, res, current.city, displayNumber);
        if (req.body?.city && !canAccessCity(req.authUser, req.body.city)) return denyNrpCity(req, res, req.body.city, displayNumber);

        const validation = validateCreateOrUpdateNrp({ ...current, ...(req.body || {}) }, { isUpdate: true });
        if (!validation.valid) {
            return res.status(400).json({ error: 'Некорректные данные', errors: mapValidationErrors(validation.errors) });
        }
        const sanitizedBody = await sanitizeCreatedByForUpdate(req, req.body || {}, current);
        const body = applyTrackerStatusFromEdit(current, sanitizedBody);
        const expectedVersion = req.body?.version || req.body?.updatedAt || req.get('if-match') || '';
        const updated = await nrpRepository.updateRecord(displayNumber, body, { expectedVersion });
        if (!updated) return res.status(404).json({ error: 'Запись не найдена' });
        const statusAction = nrpStatusAuditAction(current.processingStatus, updated.processingStatus);
        await logAudit({ entityType: 'nrp', entityId: updated.displayNumber, action: statusAction, createdBy: currentLogin(req), before: current, after: updated });
        res.json({ success: true, record: updated, version: updated.version });
    } catch (error) {
        console.error('❌ Error in PUT /:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});

router.delete('/:displayNumber', async (req, res) => {
    try {
        const displayNumber = (req.params.displayNumber || '').trim();
        const before = await nrpRepository.findActiveByDisplayNumber(displayNumber);
        if (!before) {
            return res.status(404).json({ error: 'Запись не найдена' });
        }
        assertCanEditNrpRecord(req, before);
        if (!canAccessCity(req.authUser, before.city)) return denyNrpCity(req, res, before.city, displayNumber);
        const deleted = await nrpRepository.softDeleteRecord(displayNumber, currentLogin(req));
        await logAudit({ entityType: 'nrp', entityId: displayNumber, action: 'soft_delete', createdBy: currentLogin(req), before, after: deleted });
        res.json({ success: true, record: deleted, version: deleted?.version });
    } catch (error) {
        console.error('❌ Error in DELETE /:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});

router.post('/:displayNumber/restore', async (req, res) => {
    try {
        const displayNumber = (req.params.displayNumber || '').trim();
        const before = (await nrpRepository.listAllRecords({ sorted: false })).find((record) => record.displayNumber === displayNumber && record.deletedAt);
        if (!before) return res.status(404).json({ error: 'Удаленная запись не найдена' });
        assertCanEditNrpRecord(req, before);
        if (!canAccessCity(req.authUser, before.city)) return denyNrpCity(req, res, before.city, displayNumber);
        const restored = await nrpRepository.restoreRecord(displayNumber);
        await logAudit({ entityType: 'nrp', entityId: displayNumber, action: 'restore', createdBy: currentLogin(req), before, after: restored });
        res.json({ success: true, record: restored, version: restored?.version });
    } catch (error) {
        console.error('❌ Error in POST /restore:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});

router.post('/upload/preview', upload.single('file'), async (req, res) => timeAsyncOperation('nrp.upload_preview', async () => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Файл не загружен', errors: [{ row: 0, column: 'file', value: '', reason: 'Файл не загружен' }] });
        const importMeta = analyzeImportBuffer(req.file.buffer);
        const headerCheck = validateNrpCsvHeaders(req.file.buffer);
        const parsed = headerCheck.valid ? annotateImportRecordsForCityScope(parseFlexibleBuffer(req.file.buffer), req) : [];
        const rowsWithMissingFields = headerCheck.valid ? findRecordsMissingRequiredFields(parsed) : [];
        const cityWarnings = nrpCityWarnings(parsed);
        const existing = await nrpRepository.listAllRecords({ sorted: false });
        const existingNumbers = new Set(existing.map((record) => record.displayNumber));
        const fileNumbers = new Set();
        let duplicates = 0;
        let added = 0;
        for (const record of parsed) {
            if (existingNumbers.has(record.displayNumber) || fileNumbers.has(record.displayNumber)) duplicates += 1;
            else added += 1;
            fileNumbers.add(record.displayNumber);
        }
        res.json({
            success: headerCheck.valid && rowsWithMissingFields.length === 0 && cityWarnings.unknownCity === 0 && cityWarnings.forbiddenCity === 0,
            columns: headerCheck.fields || [],
            missingHeaders: headerCheck.missing || [],
            missingRows: rowsWithMissingFields.slice(0, 20),
            errors: [...(headerCheck.missing || []).map((item) => ({ row: 1, column: item.title, value: '', reason: 'Обязательная колонка отсутствует' })), ...rowsWithMissingFields.flatMap((item) => item.errors || [])].slice(0, 50),
            uploaded: parsed.length,
            detectedDelimiter: importMeta.delimiter,
            headerMode: importMeta.headerMode,
            added,
            skippedDuplicates: duplicates,
            cityWarnings
        });
    } catch (error) {
        console.error('❌ Error in POST /upload/preview:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
}, { requestId: req.requestId, fileName: req.file?.originalname || '', bytes: req.file?.size || 0 }));

router.post('/upload', upload.single('file'), async (req, res) => timeAsyncOperation('nrp.upload', async () => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'Файл не загружен', errors: [{ row: 0, column: 'file', value: '', reason: 'Файл не загружен' }] });
        }
        
        const importMeta = analyzeImportBuffer(req.file.buffer);
        const headerCheck = validateNrpCsvHeaders(req.file.buffer);
        if (!headerCheck.valid) {
            return res.status(400).json({
                error: `Файл должен содержать обязательные поля: display_number, place_name, address. Не хватает: ${headerCheck.missing.map((item) => item.title).join(', ')}`,
                errors: headerCheck.missing.map((item) => ({ row: 1, column: item.title, value: '', reason: 'Обязательная колонка отсутствует' }))
            });
        }

        const login = currentLogin(req);
        const parsedWithDiagnostics = annotateImportRecordsForCityScope(parseFlexibleBuffer(req.file.buffer), req);
        const cityWarnings = nrpCityWarnings(parsedWithDiagnostics);
        if (cityWarnings.unknownCity > 0) {
            return res.status(400).json({ error: 'В файле есть строки с неизвестным городом', cityWarnings });
        }
        if (cityWarnings.forbiddenCity > 0) {
            recordCityScopeDenied({ module: 'nrp', route: '/upload', city: cityWarnings.forbiddenRows[0]?.city || 'unknown', user: login });
            return res.status(403).json({ error: 'В файле есть строки с недоступным городом', cityWarnings });
        }
        const parsed = stripImportDiagnostics(parsedWithDiagnostics);
        if (!parsed.length) {
            return res.status(400).json({ error: 'В файле нет записей для загрузки', errors: [{ row: 0, column: 'file', value: '', reason: 'В файле нет записей для загрузки' }] });
        }
        const rowsWithMissingFields = findRecordsMissingRequiredFields(parsed);
        if (rowsWithMissingFields.length) {
            return res.status(400).json({
                error: `В файле есть строки без обязательных полей: ${rowsWithMissingFields.slice(0, 5).map((item) => `строка ${item.row}: ${item.missingFields.join(', ')}`).join('; ')}`,
                errors: rowsWithMissingFields.flatMap((item) => item.errors || []).slice(0, 50)
            });
        }
        console.log(`📁 Parsed ${parsed.length} records from file`);
        
        const existing = await nrpRepository.listAllRecords({ sorted: false });
        const { addedCount, duplicateCount, total } = await nrpRepository.appendNewRecords(parsed, login);
        await logAudit({ entityType: 'nrp', entityId: 'bulk_upload', action: 'bulk_upload_append', createdBy: login, after: { uploaded: parsed.length, added: addedCount, skippedDuplicates: duplicateCount } });
        
        if (readBaseRecords().length === 0) {
            saveBaseRecords(existing.filter((record) => !record.deletedAt));
        }
        
        res.json({ success: true, uploaded: parsed.length, added: addedCount, skippedDuplicates: duplicateCount, total });
    } catch (error) {
        console.error('❌ Error in POST /upload:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
}, { requestId: req.requestId, fileName: req.file?.originalname || '', bytes: req.file?.size || 0 }));

router.get('/template.csv', (req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nrp_template.csv"');
    res.send(buildNrpTemplate());
});

router.get('/download', async (req, res) => {

    try {
        const cityScope = scopedCityFilter(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к городу NRP' });
        const filtered = await nrpRepository.listForExport({ tab: 'all', cityScope });
        const cityMeta = nrpCityMeta(req, cityScope, req.query);
        await logAudit({ entityType: 'nrp', entityId: 'download', action: 'export_csv', createdBy: currentLogin(req), after: { tab: 'all', query: '', count: filtered.length, ...cityMeta } });
        const csv = toCsv(filtered, cityMeta);
        const suffix = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="nrp_all_${suffix}.csv"`);
        res.send(csv);
    } catch (error) {
        console.error('❌ Error in GET /download:', error.message);
        sendNrpError(res, error, req.file?.originalname);
    }
});

router.get('/check-db', async (req, res) => {
    try {
        const pool = await getPool();
        if (!pool) {
            const storage = await nrpRepository.getStorageStatus();
            return res.json({ connected: false, error: 'DB not connected', storage });
        }
        const [rows] = await pool.query('SELECT COUNT(*) as count FROM nrp_records');
        const [sample] = await pool.query('SELECT * FROM nrp_records LIMIT 5');
        res.json({ 
            connected: true, 
            count: rows[0].count,
            sample: sample,
            storage: await nrpRepository.getStorageStatus()
        });
    } catch (error) {
        console.error('❌ Error in GET /check-db:', error.message);
        res.json({ connected: false, error: error.message });
    }
});

module.exports = router;
