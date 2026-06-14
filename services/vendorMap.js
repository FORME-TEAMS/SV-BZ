const fs = require('fs');
const path = require('path');

function normalizeName(name) {
    if (!name) return '';
    return String(name).trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
}

const VENDOR_FILE = path.join(__dirname, '../data/salary_vendors.tsv');

function parseVendorRows(raw = '') {
    return String(raw || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const [name, vendor = ''] = line.split('\t');
            return { name: String(name || '').trim(), vendor: String(vendor || '').trim() };
        })
        .filter((row) => row.name);
}

function loadVendorMap() {
    if (!fs.existsSync(VENDOR_FILE)) return new Map();
    const rows = parseVendorRows(fs.readFileSync(VENDOR_FILE, 'utf8'));
    const map = new Map();
    rows.forEach((row) => {
        const normalized = normalizeName(row.name);
        if (!normalized) return;
        map.set(normalized, row.vendor);
        const parts = row.name.split(' ');
        if (parts.length >= 2) {
            const short = normalizeName(`${parts[0]} ${parts[1]}`);
            if (!map.has(short)) map.set(short, row.vendor);
        }
    });
    return map;
}

let VENDOR_MAP = loadVendorMap();

function findVendor(fio) {
    if (!fio) return '';
    return VENDOR_MAP.get(normalizeName(fio)) || '';
}

function reloadVendorMap() {
    VENDOR_MAP = loadVendorMap();
    return VENDOR_MAP.size;
}

module.exports = { findVendor, normalizeName, reloadVendorMap, parseVendorRows };
