const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const WORKSHIFTS_PREFIX = 'workshifts_';
const WORKSHIFTS_EXTENSIONS = ['.csv', '.cvs'];
const DEFAULT_WORKSHIFTS_DIR = path.join(__dirname, '../data');
const REMOTE_CACHE_DIR = path.join(DEFAULT_WORKSHIFTS_DIR, 'remote_workshifts');

function fileMeta(fullPath = '') {
    if (!fullPath || !fs.existsSync(fullPath)) return { exists: false, path: fullPath || '', name: '', size: 0, mtimeMs: 0, mtime: '' };
    const stat = fs.statSync(fullPath);
    return {
        exists: true,
        path: fullPath,
        name: path.basename(fullPath),
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        mtime: stat.mtime.toISOString()
    };
}

function isWorkshiftsFile(name = '') {
    const lower = String(name || '').toLowerCase();
    return lower.startsWith(WORKSHIFTS_PREFIX) && WORKSHIFTS_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function getLocalCandidateDirs(app = { locals: {} }) {
    const locals = app.locals || {};
    return Array.from(new Set([
        locals.workshiftsDir,
        process.env.WORKSHIFTS_DIR,
        DEFAULT_WORKSHIFTS_DIR
    ].filter(Boolean).map((dir) => path.resolve(dir))));
}

function findNewestLocalWorkshiftsFile(app) {
    const candidateDirs = getLocalCandidateDirs(app);
    let newest = null;

    for (const dir of candidateDirs) {
        if (!fs.existsSync(dir)) continue;
        for (const name of fs.readdirSync(dir)) {
            if (!isWorkshiftsFile(name)) continue;
            const fullPath = path.join(dir, name);
            const stat = fs.statSync(fullPath);
            if (!newest || stat.mtimeMs > newest.mtimeMs) newest = { fullPath, mtimeMs: stat.mtimeMs };
        }
    }

    return newest?.fullPath || '';
}

function getRemoteWorkshiftsUrl() {
    return process.env.WORKSHIFTS_REMOTE_URL || process.env.REMOTE_WORKSHIFTS_URL || process.env.WORKSHIFTS_REMOTE_BASE_URL || '';
}

function fetchRemote(url, { method = 'GET', timeoutMs = 8000 } = {}) {
    return new Promise((resolve, reject) => {
        const client = url.startsWith('https:') ? https : http;
        const req = client.request(url, { method, timeout: timeoutMs }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve({
                statusCode: res.statusCode || 0,
                headers: res.headers || {},
                body: Buffer.concat(chunks)
            }));
        });
        req.on('timeout', () => req.destroy(new Error(`Timeout loading ${url}`)));
        req.on('error', reject);
        req.end();
    });
}

function parseHrefCandidates(html) {
    return Array.from(String(html || '').matchAll(/href=["']?([^"'\s>]+)["']?/gi))
        .map((match) => decodeURIComponent(match[1].split('/').pop() || ''))
        .filter(isWorkshiftsFile);
}

function inferRemoteTime(name, headers = {}) {
    const lastModified = headers['last-modified'];
    if (lastModified) {
        const parsed = Date.parse(lastModified);
        if (!Number.isNaN(parsed)) return parsed;
    }
    const match = String(name || '').match(/(\d{4})[-_](\d{2})[-_](\d{2})[T_ -]?(\d{2})?[_:-]?(\d{2})?/);
    if (!match) return 0;
    const [, y, m, d, hh = '0', mm = '0'] = match;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm));
}

async function findNewestRemoteWorkshiftsFile(remoteUrl) {
    if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl)) return '';
    const directName = decodeURIComponent(remoteUrl.split('/').pop() || '');
    if (isWorkshiftsFile(directName)) return remoteUrl;

    const listing = await fetchRemote(remoteUrl);
    if (listing.statusCode >= 400) return '';

    const base = remoteUrl.endsWith('/') ? remoteUrl : `${remoteUrl}/`;
    const names = Array.from(new Set(parseHrefCandidates(listing.body.toString('utf8'))));
    if (!names.length) return '';

    const candidates = [];
    for (const name of names) {
        const fileUrl = new URL(name, base).toString();
        let headers = {};
        try {
            const head = await fetchRemote(fileUrl, { method: 'HEAD', timeoutMs: 5000 });
            headers = head.headers || {};
        } catch (error) {
            headers = {};
        }
        candidates.push({ name, url: fileUrl, mtimeMs: inferRemoteTime(name, headers) });
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
    return candidates[0]?.url || '';
}

async function downloadRemoteWorkshiftsFile(fileUrl, app) {
    const response = await fetchRemote(fileUrl, { timeoutMs: 15000 });
    if (response.statusCode >= 400 || !response.body.length) {
        throw new Error(`Не удалось скачать файл расписания: HTTP ${response.statusCode}`);
    }
    fs.mkdirSync(REMOTE_CACHE_DIR, { recursive: true });
    const fileName = decodeURIComponent(fileUrl.split('/').pop() || '');
    const safeName = isWorkshiftsFile(fileName) ? fileName : `workshifts_remote_${Date.now()}.csv`;
    const outputPath = path.join(REMOTE_CACHE_DIR, safeName);
    fs.writeFileSync(outputPath, response.body);
    app.locals.lastResolvedCsvPath = outputPath;
    app.locals.lastResolvedCsvSource = 'remote';
    return outputPath;
}

module.exports = {
    WORKSHIFTS_PREFIX,
    WORKSHIFTS_EXTENSIONS,
    DEFAULT_WORKSHIFTS_DIR,
    REMOTE_CACHE_DIR,
    isWorkshiftsFile,
    fileMeta,
    getLocalCandidateDirs,
    findNewestLocalWorkshiftsFile,
    getRemoteWorkshiftsUrl,
    fetchRemote,
    parseHrefCandidates,
    inferRemoteTime,
    findNewestRemoteWorkshiftsFile,
    downloadRemoteWorkshiftsFile,
};
