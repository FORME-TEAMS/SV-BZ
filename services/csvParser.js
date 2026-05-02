const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const iconv = require('iconv-lite');
const { normalizeZone, isAllowedZone, getShortZoneName } = require('../config/zones');

function detectCsvEncoding(csvPath) {
    const fd = fs.openSync(csvPath, 'r');
    const buffer = Buffer.alloc(4);
    fs.readSync(fd, buffer, 0, 4, 0);
    fs.closeSync(fd);

    if (buffer[0] === 0xFF && buffer[1] === 0xFE) return 'utf16-le';
    if (buffer[0] === 0xFE && buffer[1] === 0xFF) return 'utf16-be';
    if (buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) return 'utf8';
    return 'utf8';
}

// Чтение CSV файла с бронированиями
async function readBookings(csvPath) {
    const bookings = [];
    
    if (!fs.existsSync(csvPath)) {
        console.log('❌ CSV файл не найден:', csvPath);
        return [];
    }
    
    return new Promise((resolve, reject) => {
        let rowIndex = 0;
        
        const encoding = detectCsvEncoding(csvPath);

        fs.createReadStream(csvPath)
            .pipe(iconv.decodeStream(encoding))
            .pipe(csv({
                headers: false,
                separator: '\t',
                skipEmptyLines: true
            }))
            .on('data', (row) => {
                rowIndex++;
                const values = Object.values(row);
                
                if (values.length < 11) return;
                
                const fullname = values[2] ? values[2].trim() : '';
                const status = values[3] ? values[3].trim() : '';
                const zone = values[5] ? values[5].trim() : '';
                const date = values[10] ? values[10].trim() : '';
                const role = values[6] ? values[6].trim() : '';
                
                if (!fullname || !zone || !date) return;
                if (status === 'Отменён') return;
                
                if (isAllowedZone(zone)) {
                    const normalizedZone = normalizeZone(zone);
                    const shortZone = getShortZoneName(normalizedZone);
                    
                    bookings.push({
                        fullname: fullname,
                        zone: shortZone,
                        zoneFull: normalizedZone,
                        date: date,
                        status: status,
                        role: role
                    });
                }
            })
            .on('end', () => {
                console.log(`📊 Загружено ${bookings.length} активных бронирований`);
                resolve(bookings);
            })
            .on('error', reject);
    });
}

module.exports = { readBookings };
