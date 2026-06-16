const assert = require('assert');
const fs = require('fs');

const sharedMenu = fs.readFileSync('public/shared-menu.js', 'utf8');
const style = fs.readFileSync('public/style.css', 'utf8');
const removedId = ['shared', 'User', 'Top', 'Bar'].join('');
const removedClass = ['shared', 'user', 'top', 'bar'].join('-');

assert.ok(sharedMenu.includes('shared-user-box'));
assert.ok(sharedMenu.includes('sharedUserLogin'));
assert.ok(sharedMenu.includes('sharedLogoutBtn'));
assert.ok(!sharedMenu.includes(removedId));
assert.ok(!sharedMenu.includes('render' + removedId.replace('shared', '')));
assert.ok(!style.includes(removedId));
assert.ok(!style.includes(removedClass));

console.log('sharedUserBoxOnly.test.js passed');
