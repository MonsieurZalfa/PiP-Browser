const fs = require('node:fs');

const DEFAULT_ACCENT = Object.freeze({ id: 'silver', label: 'Argent', color: '#dedfe2' });
const ACCENTS = Object.freeze([
  { id: 'amber', label: 'Ambre Studio', color: '#eca95f' },
  { id: 'mint', label: 'Menthe', color: '#80d8c4' },
  { id: 'lavender', label: 'Lavande', color: '#bda5ff' },
  { id: 'azure', label: 'Azur', color: '#72a9fa' },
  { id: 'coral', label: 'Corail', color: '#ef858d' },
  DEFAULT_ACCENT,
]);

function loadAppearance(file) {
  let accent = DEFAULT_ACCENT;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    accent = ACCENTS.find(item => item.id === saved?.accent) ?? DEFAULT_ACCENT;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Apparence :', error.message);
  }
  return {
    get accent() { return accent; },
    set(id) {
      const next = ACCENTS.find(item => item.id === id);
      if (!next || next === accent) return;
      try {
        fs.writeFileSync(file + '.tmp', JSON.stringify({ accent: next.id }, null, 2));
        fs.renameSync(file + '.tmp', file);
      } catch {
        throw new Error('Impossible d’enregistrer l’apparence.');
      }
      accent = next;
    },
  };
}

function faviconFromPage(urls) {
  // Use only small embedded PNGs already announced by Chromium. The chrome
  // must never fetch an icon from a remote URL on behalf of a visited page.
  const prefix = 'data:image/png;base64,';
  return urls.find(url => {
    if (typeof url !== 'string' || url.length > 32768 || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(url)) return false;
    const bytes = Buffer.from(url.slice(prefix.length), 'base64');
    if (bytes.length < 24 || bytes.toString('ascii', 12, 16) !== 'IHDR') return false;
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    return width > 0 && width <= 128 && height > 0 && height <= 128;
  }) || '';
}

module.exports = { ACCENTS, DEFAULT_ACCENT, loadAppearance, faviconFromPage };
