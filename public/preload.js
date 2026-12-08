// Only the local quote cache crosses the preload boundary.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const cacheFile = () => path.join(window.utools.getPluginLocalDataPath(), 'rates-v1.json');
window.currencyCalculatorCache = {
  read() {
    try {
      return fs.readFileSync(cacheFile(), 'utf8');
    } catch {
      return null;
    }
  },
  write(text) {
    if (typeof text !== 'string' || text.length > 4_000_000) return false;
    const file = cacheFile();
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(temp, text, 'utf8');
      fs.renameSync(temp, file);
      return true;
    } finally {
      fs.rmSync(temp, { force: true });
    }
  },
};
