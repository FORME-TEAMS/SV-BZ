const assert = require('assert');
const fs = require('fs');

const sharedMenu = fs.readFileSync('public/shared-menu.js', 'utf8');
const style = fs.readFileSync('public/style.css', 'utf8');

assert.ok(sharedMenu.includes("window.matchMedia('(max-width: 768px)').matches"));
assert.ok(sharedMenu.includes("document.getElementById('sharedUserTopBar')?.remove();"));
assert.ok(style.includes('@media (max-width:768px){.shared-user-topbar{display:none !important;}}'));

console.log('sharedUserTopBarMobileGuard.test.js passed');
