const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createUpdateManager } = require('../src/updates');

function setup(enabled = true) {
  const updater = new EventEmitter(), events = [], changes = [];
  let checks = 0;
  updater.checkForUpdates = async () => {
    checks++;
    updater.emit('update-not-available');
  };
  updater.quitAndInstall = (...flags) => { events.push(['install', ...flags]); };
  const manager = createUpdateManager({
    app: { getVersion: () => '0.2.0' }, autoUpdater: updater, enabled,
    beforeInstall: () => { events.push(['save']); },
    onChange: state => changes.push(state),
  });
  return { updater, manager, events, changes, get checks() { return checks; } };
}

async function available(x) {
  x.updater.checkForUpdates = async () => { x.updater.emit('update-available', { version: '0.2.1' }); };
  await x.manager.check();
}

test('development and portable builds never check or install', async () => {
  const x = setup(false);
  x.manager.start();
  await x.manager.check();
  x.updater.emit('update-downloaded', { version: '0.2.1' });
  x.manager.install();
  assert.equal(x.manager.state.status, 'disabled');
  assert.equal(x.checks, 0);
  assert.deepEqual(x.events, []);
  x.manager.dispose();
});

test('concurrent checks are deduplicated and normal quit does not install', async () => {
  const x = setup();
  await Promise.all([x.manager.check(), x.manager.check()]);
  assert.equal(x.checks, 1);
  assert.equal(x.manager.state.status, 'up-to-date');
  assert.equal(x.updater.autoDownload, true);
  assert.equal(x.updater.autoInstallOnAppQuit, false);
  assert.deepEqual(x.events, []);
});

test('unknown progress stays indeterminate and 100 percent still requires verification', async () => {
  const x = setup();
  await available(x);
  assert.equal(x.manager.state.installedVersion, '0.2.0');
  assert.equal(x.manager.state.version, '0.2.1');
  assert.equal(x.manager.state.progress, null);
  x.updater.emit('download-progress', { percent: 52.4 });
  assert.equal(x.manager.state.progress, 52);
  x.updater.emit('download-progress', { percent: 40 });
  assert.equal(x.manager.state.progress, 40, 'a fallback download can report a new percentage');
  x.updater.emit('download-progress', { percent: 100 });
  assert.equal(x.manager.state.progress, 100);
  assert.equal(x.manager.state.status, 'downloading');
  x.manager.install();
  assert.deepEqual(x.events, []);
  x.updater.emit('update-downloaded', { version: '0.2.1' });
  assert.equal(x.manager.state.status, 'downloaded');
});

test('installation requires the explicit action, saves the session and ignores repeated clicks', async () => {
  const x = setup();
  await available(x);
  x.updater.emit('update-downloaded', { version: '0.2.1' });
  assert.deepEqual(x.events, []);
  x.manager.install();
  x.manager.install();
  await x.manager.check();
  assert.equal(x.manager.state.status, 'installing');
  assert.deepEqual(x.events, [['save'], ['install', false, true]]);
});

test('search, background download and install failures have separate retry states', async () => {
  const x = setup();
  x.updater.checkForUpdates = async () => { throw new Error('offline'); };
  await x.manager.check();
  assert.equal(x.manager.state.phase, 'check');
  let interruptDownload;
  x.updater.checkForUpdates = async () => {
    x.updater.emit('update-available', { version: '0.2.1' });
    return { downloadPromise: new Promise((_, reject) => { interruptDownload = reject; }) };
  };
  await x.manager.check();
  interruptDownload(new Error('download lost'));
  await Promise.resolve();
  assert.equal(x.manager.state.phase, 'download');
  await available(x);
  x.updater.emit('update-downloaded', { version: '0.2.1' });
  x.updater.quitAndInstall = () => { x.updater.emit('error', new Error('installer unavailable')); };
  x.manager.install();
  assert.equal(x.manager.state.phase, 'install');
  x.updater.checkForUpdates = async () => x.updater.emit('update-not-available');
  await x.manager.check();
  assert.equal(x.manager.state.status, 'up-to-date');
});
