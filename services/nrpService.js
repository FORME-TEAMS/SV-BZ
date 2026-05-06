const fs = require('fs');
const path = require('path');
const { getPool } = require('./db');

const MASTER_FILE = process.env.MASTER_APPARATUS_FILE || process.env.MASTER_APPARATUS_JSON || path.join(__dirname, '../data/apparatus_master.cvs');

async function readNrpRecords() {
    try {
        const pool = await getPool();
        if (!pool) return [];
        
        const [rows] = await pool.query('SELECT * FROM nrp_records ORDER BY created_at DESC');
        
        return rows.map((row) => normalizeRecord({
            placeName: row.place_name,
            address: row.address,
            displayNumber: row.display_number,
            vendingType: row.vending_type,
            cellsTotal: row.cells_total,
            lastDisconnection: row.last_disconnection,
            daysOffline: row.days_offline,
            franchiseeName: row.franchisee_name,
            b2b: row.b2b,
            reason: row.reason,
            tracker: row.tracker,
            status: row.status,
            reportDate: row.report_date,
            isNew: row.is_new,
            isImportant: row.is_important,
            isTrackerTask: row.is_tracker_task,
            isObserved: row.is_observed,
            createdBy: row.created_by
        }));
    } catch (error) {
        console.error('❌ Error reading records:', error.message);
        return [];
    }
}

async function saveNrpRecords(records) {
    try {
        const pool = await getPool();
        if (!pool) return false;

        if (!records.length) return true;

        const values = records.map((r) => [
            r.displayNumber,
            r.placeName || '',
            r.address || '',
            r.vendingType || '',
            r.cellsTotal || '',
            r.lastDisconnection || '',
            r.daysOffline || '',
            r.franchiseeName || '',
            r.b2b || '',
            r.reason || '',
            r.tracker || '',
            r.status || '',
            r.reportDate || '',
            Number(Boolean(r.isNew)),
            Number(Boolean(r.isImportant)),
            Number(Boolean(r.isTrackerTask)),
            Number(Boolean(r.isObserved)),
            r.createdBy || ''
        ]);

        await pool.query(
            `INSERT INTO nrp_records (
                display_number, place_name, address, vending_type, cells_total, 
                last_disconnection, days_offline, franchisee_name, b2b, reason, 
                tracker, status, report_date, is_new, is_important, is_tracker_task, is_observed, created_by
            ) VALUES ?
            ON DUPLICATE KEY UPDATE
                place_name = VALUES(place_name),
                address = VALUES(address),
                vending_type = VALUES(vending_type),
                cells_total = VALUES(cells_total),
                last_disconnection = VALUES(last_disconnection),
                days_offline = VALUES(days_offline),
                franchisee_name = VALUES(franchisee_name),
                b2b = VALUES(b2b),
                reason = VALUES(reason),
                tracker = VALUES(tracker),
                status = VALUES(status),
                report_date = VALUES(report_date),
                is_new = VALUES(is_new),
                is_important = VALUES(is_important),
                is_tracker_task = VALUES(is_tracker_task),
                is_observed = VALUES(is_observed),
                created_by = COALESCE(NULLIF(VALUES(created_by), ''), created_by)
            `,
            [values]
        );

        console.log(`✅ Saved/updated ${records.length} records`);
        return true;
    } catch (error) {
        console.error('❌ Error saving records:', error.message);
        return false;
    }
}

async function clearAllRecords() {
    try {
        const pool = await getPool();
        if (!pool) return false;

        await pool.query('DELETE FROM nrp_records');
        console.log('🗑️ All records cleared');
        return true;
    } catch (error) {
        console.error('❌ Error clearing:', error.message);
        return false;
    }
}

function normalizeRecord(record) {
    return {
        placeName: (record.placeName || '').trim(),
        address: (record.address || '').trim(),
        displayNumber: (record.displayNumber || '').toString().trim(),
        vendingType: (record.vendingType || '').trim(),
        cellsTotal: (record.cellsTotal || '').toString().trim(),
        lastDisconnection: (record.lastDisconnection || '').trim(),
        daysOffline: (record.daysOffline || '').toString().trim(),
        franchiseeName: (record.franchiseeName || '').trim(),
        b2b: (record.b2b || '').trim(),
        reason: (record.reason || '').trim(),
        tracker: (record.tracker || '').trim(),
        status: (record.status || '').trim().toLowerCase(),
        reportDate: (record.reportDate || '').trim(),
        isNew: Boolean(record.isNew),
        isImportant: Boolean(record.isImportant),
        isTrackerTask: Boolean(record.isTrackerTask),
        isObserved: Boolean(record.isObserved),
        createdBy: (record.createdBy || '').trim()
    };
}

function sortNrpRecords(records) {
    return [...records].sort((a, b) => {
        const aRed = Boolean(a.isNew || a.isImportant);
        const bRed = Boolean(b.isNew || b.isImportant);
        if (aRed !== bRed) return aRed ? 1 : -1;

        const aTracker = (a.tracker || '').trim();
        const bTracker = (b.tracker || '').trim();
        const aReason = (a.reason || '').trim();
        const bReason = (b.reason || '').trim();

        const aPriority = aTracker ? 0 : (aReason ? 1 : 2);
        const bPriority = bTracker ? 0 : (bReason ? 1 : 2);
        if (aPriority !== bPriority) return aPriority - bPriority;

        return (a.displayNumber || '').localeCompare((b.displayNumber || ''), 'ru');
    });
}

module.exports = {
    readNrpRecords,
    saveNrpRecords,
    clearAllRecords,
    normalizeRecord,
    sortNrpRecords
};