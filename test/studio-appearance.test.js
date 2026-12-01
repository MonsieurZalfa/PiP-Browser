const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ACCENTS, loadAppearance, faviconFromPage } = require('../src/studio-appearance');
const { sanitizeSavedWindow } = require('../src/core');

test('Studio defaults to silver and persists only recognized accents', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pip-studio-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'appearance.json');
  const appearance = loadAppearance(file);
  assert.equal(appearance.accent.id, 'silver');
  for (const { id } of ACCENTS) {
    appearance.set(id);
    assert.equal(loadAppearance(file).accent.id, id);
  }
  appearance.set('unknown');
  assert.equal(appearance.accent.id, 'silver');
  appearance.set('amber');
  assert.equal(loadAppearance(file).accent.id, 'amber');
  fs.writeFileSync(file, '{"accent":"unknown"}');
  assert.equal(loadAppearance(file).accent.id, 'silver');
});

test('old windows stay pinned and a saved unpinned window remains unpinned', () => {
  assert.equal(sanitizeSavedWindow({ layoutVersion: 2 }).pinned, true);
  assert.equal(sanitizeSavedWindow({ layoutVersion: 2, pinned: false }).pinned, false);
  assert.equal(sanitizeSavedWindow({ pinned: 'false' }).pinned, true);
});

test('Studio only accepts small embedded PNG favicon data', () => {
  const embedded = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2AAAAAElFTkSuQmCC';
  assert.equal(faviconFromPage(['https://example.test/icon.png', 'data:image/svg+xml,<svg/>', embedded]), embedded);
  assert.equal(faviconFromPage(['https://example.test/icon.png', embedded + 'A'.repeat(32768)]), '');
});
