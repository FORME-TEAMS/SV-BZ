const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const publicDir = path.join(root, 'public');
const versions = {};
for (const name of fs.readdirSync(publicDir).sort()) {
  if (/\.(js|css)$/.test(name) && fs.statSync(path.join(publicDir, name)).isFile()) {
    versions[name] = crypto.createHash('sha256').update(fs.readFileSync(path.join(publicDir, name))).digest('hex').slice(0, 12);
  }
}
const changes = [];
function update(file, content) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === content) return;
  changes.push(path.relative(root, file));
  if (!process.argv.includes('--check')) fs.writeFileSync(file, content);
}
update(path.join(root, 'config/assetVersions.json'), JSON.stringify(versions, null, 2) + '\n');
for (const name of fs.readdirSync(publicDir).filter(name => name.endsWith('.html'))) {
  const file = path.join(publicDir, name);
  update(file, fs.readFileSync(file, 'utf8').replace(/((?:src|href)=["'])(\/?)([\w.-]+\.(?:js|css))(?:\?[^"']*)?(["'])/g,
    (match, prefix, slash, asset, quote) => versions[asset] ? prefix + slash + asset + '?v=' + versions[asset] + quote : match));
}
if (process.argv.includes('--check') && changes.length) { console.error('Outdated asset versions:', changes.join(', ')); process.exitCode = 1; }
else console.log('Asset versions:', changes.length ? changes.join(', ') : 'current');
