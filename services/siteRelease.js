const release = require('../config/siteRelease.json');
const versions = require('../config/assetVersions.json');
function releaseHead() {
  return `<meta name="site-release" content="${release.version}"><script defer src="/site-update.js?v=${versions['site-update.js']}"></script>`;
}
function sendSiteVersion(_req, res) {
  res.set({ 'Cache-Control': 'no-store, no-cache, must-revalidate', 'Surrogate-Control': 'no-store', Pragma: 'no-cache' }).json({ version: release.version });
}
module.exports = { releaseHead, sendSiteVersion };
