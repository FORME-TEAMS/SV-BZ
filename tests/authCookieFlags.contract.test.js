const assert = require('assert');
const fs = require('fs');

const server = fs.readFileSync('server.js', 'utf8');
assert.ok(server.includes('SameSite=Lax'));
assert.ok(server.includes('HttpOnly'));
assert.ok(server.includes('const SECURE_COOKIES = IS_PRODUCTION || process.env.SECURE_COOKIES === \'true\''));

console.log('authCookieFlags.contract.test.js passed');
