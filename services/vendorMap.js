const fs = require('fs');
const path = require('path');

function normalizeName(name) {
    if (!name) return '';
    return String(name)
        .trim()
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/[.,;:"'`«»“”()\[\]{}]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function nameTokens(name) {
    return normalizeName(name)
        .split(' ')
        .map((part) => part.trim())
        .filter(Boolean);
}

function compactInitial(token = '') {
    return String(token || '').trim().slice(0, 1);
}

function addVariant(variants, parts = []) {
    const value = normalizeName(parts.filter(Boolean).join(' '));
    if (value) variants.add(value);
}

function nameVariants(name) {
    const tokens = nameTokens(name);
    const variants = new Set();
    addVariant(variants, tokens);
    if (tokens.length >= 2) {
        tokens.forEach((left, leftIndex) => {
            tokens.forEach((right, rightIndex) => {
                if (leftIndex === rightIndex) return;
                addVariant(variants, [left, right]);
                addVariant(variants, [left, compactInitial(right)]);
                addVariant(variants, [compactInitial(left), right]);
            });
        });
    }
    if (tokens.length >= 3) {
        const [first, second, third] = tokens;
        addVariant(variants, [first, second, third]);
        addVariant(variants, [first, compactInitial(second), compactInitial(third)]);
        addVariant(variants, [second, first, third]);
        addVariant(variants, [second, first, compactInitial(third)]);
        addVariant(variants, [second, compactInitial(first), compactInitial(third)]);
        addVariant(variants, [third, first, second]);
        addVariant(variants, [third, first, compactInitial(second)]);
        addVariant(variants, [third, compactInitial(first), compactInitial(second)]);
    }
    return [...variants];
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

function buildVendorMap(rows = []) {
    const map = new Map();
    rows.forEach((row) => {
        const vendor = String(row.vendor || '').trim();
        if (!vendor) return;
        nameVariants(row.name).forEach((variant) => {
            if (!map.has(variant)) map.set(variant, vendor);
        });
    });
    return map;
}

function loadVendorMap() {
    if (!fs.existsSync(VENDOR_FILE)) return new Map();
    return buildVendorMap(parseVendorRows(fs.readFileSync(VENDOR_FILE, 'utf8')));
}

let VENDOR_MAP = loadVendorMap();

function findVendorInMap(fio, map = VENDOR_MAP) {
    if (!fio) return '';
    for (const variant of nameVariants(fio)) {
        const vendor = map.get(variant);
        if (vendor) return vendor;
    }
    return '';
}

function findVendor(fio) {
    return findVendorInMap(fio, VENDOR_MAP);
}

function findVendorInRows(fio, rows = []) {
    return findVendorInMap(fio, buildVendorMap(rows));
}

function reloadVendorMap() {
    VENDOR_MAP = loadVendorMap();
    return VENDOR_MAP.size;
}

module.exports = { findVendor, findVendorInRows, findVendorInMap, normalizeName, nameTokens, nameVariants, buildVendorMap, reloadVendorMap, parseVendorRows };
