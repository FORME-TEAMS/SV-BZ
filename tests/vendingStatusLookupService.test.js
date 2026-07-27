const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseDelimitedPrefix, readVendingStatusesForDisplays } = require('../services/vendingStatusLookupService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vending-status-'));
const file = path.join(dir, 'vendings.csv');
fs.writeFileSync(file, [
  'ID,ParkID,DisplayNumber,VendingType,CellsTotal,FreeCellsCount,SerialNumber,IMEI,Status,Firmware,HasWiFi,WiFiEnabled,HasDisplay,UseSwallowButton,MNO,ICCID,RAT,Volume,PlacementStatus,LocationID,LocationLatitude,LocationLongitude,City,Disconnections',
  'id-1,park,1001,relink,24,2,serial,,ok,fw,false,false,false,false,mno,iccid,4g,14,unknown,loc,55.7,37.6,Москва,"[{""connection_time"":',
  '""2026-07-27T10:00:00""}]"',
  'id-2,park,1002,relink,24,2,serial,,not_responding,fw,false,false,false,false,mno,iccid,4g,14,unknown,loc,55.8,37.7,Москва,[]',
  'id-3,park,9999,relink,24,2,serial,,ok,fw,false,false,false,false,mno,iccid,4g,14,unknown,loc,55.9,37.8,Москва,[]'
].join('\n'));

(async () => {
  try {
    assert.deepStrictEqual(parseDelimitedPrefix('a,"b,c",d', ',', 2), ['a', 'b,c', 'd']);
    const rows = await readVendingStatusesForDisplays(file, new Set(['1001', '1002']));
    assert.deepStrictEqual(rows, [
      { displayNumber: '1001', status: 'ok', city: 'Москва' },
      { displayNumber: '1002', status: 'not_responding', city: 'Москва' }
    ]);
    assert.ok(!rows.some((row) => row.displayNumber === '9999'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().then(() => console.log('vendingStatusLookupService.test.js passed')).catch((error) => {
  console.error(error);
  process.exit(1);
});
