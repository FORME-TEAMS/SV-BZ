const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const publicDir = path.join(root, 'public');
const versions = {}, planned = new Map();
for (const name of fs.readdirSync(publicDir).sort()) {
  if (/\.(js|css)$/.test(name) && fs.statSync(path.join(publicDir, name)).isFile()) {
    versions[name] = crypto.createHash('sha256').update(fs.readFileSync(path.join(publicDir, name))).digest('hex').slice(0, 12);
  }
}
planned.set('config/assetVersions.json', JSON.stringify(versions, null, 2) + '\n');
const releaseTags = /<meta name="site-release" content="[^"]*"><script defer src="\/site-update\.js[^"]*"><\/script>/g;
for (const name of fs.readdirSync(publicDir).filter(name => name.endsWith('.html'))) {
  planned.set('public/' + name, fs.readFileSync(path.join(publicDir, name), 'utf8').replace(releaseTags, '').replace(/((?:src|href)=["'])(\/?)([\w.-]+\.(?:js|css))(?:\?[^"']*)?(["'])/g,
    (match, prefix, slash, asset, quote) => versions[asset] ? prefix + slash + asset + '?v=' + versions[asset] + quote : match));
}
function walk(directory) {
  if (!fs.existsSync(path.join(root, directory))) return [];
  return fs.readdirSync(path.join(root, directory), { withFileTypes: true }).filter(entry => !entry.name.startsWith('.')).flatMap(entry => {
    const file = directory + '/' + entry.name;
    return entry.isDirectory() ? walk(file) : entry.isFile() ? [file] : [];
  });
}
// A release depends on deployed source and dependencies, never vending, uploads,
// runtime JSON, tests, timestamps or the generated release metadata itself.
const files = [...new Set(['server.js', 'package.json', 'package-lock.json', ...['public', 'routes', 'services', 'config', 'migrations', 'scripts'].flatMap(walk), ...planned.keys()])].filter(file => file !== 'config/siteRelease.json').sort();
const hash = crypto.createHash('sha256');
for (const file of files) {
  hash.update(file + '\0'); hash.update(planned.has(file) ? planned.get(file) : fs.readFileSync(path.join(root, file))); hash.update('\0');
}
const version = hash.digest('hex').slice(0, 16);
planned.set('config/siteRelease.json', JSON.stringify({ version }, null, 2) + '\n');
for (const [file, content] of planned) if (file.startsWith('public/') && file.endsWith('.html')) {
  planned.set(file, content.replace(/<head(?:\s[^>]*)?>/i, head => head + `<meta name="site-release" content="${version}"><script defer src="/site-update.js?v=${versions['site-update.js']}"></script>`));
}
const changes = [];
for (const [file, content] of planned) {
  const target = path.join(root, file);
  if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') === content) continue;
  changes.push(file);
  if (!process.argv.includes('--check')) fs.writeFileSync(target, content);
}
if (process.argv.includes('--check') && changes.length) { console.error('Outdated assets or release:', changes.join(', ')); process.exitCode = 1; }
else console.log('Assets and release ' + version + ':', changes.length ? changes.join(', ') : 'current');
