const { app, BrowserWindow, Tray, session, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const output = path.resolve(__dirname, '../.runtime/updates');
const profile = path.join(output, 'profile-' + process.pid);
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.disableHardwareAcceleration();
Object.defineProperty(app, 'isPackaged', { value: true });
app.getVersion = () => require('../package.json').version;
delete process.env.PORTABLE_EXECUTABLE_FILE;

let trayMenu;
const setContextMenu = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (menu) {
  trayMenu = menu;
  return setContextMenu.call(this, menu);
};
let legacyDialogs = 0;
dialog.showMessageBox = async () => { legacyDialogs++; return { response: 1 }; };
let checks = 0, installs = 0, releaseCheck;
autoUpdater.checkForUpdates = () => {
  checks++;
  return new Promise(resolve => {
    releaseCheck = () => {
      autoUpdater.emit('update-available', { version: '0.3.0' });
      resolve();
    };
  });
};
autoUpdater.quitAndInstall = (silent, restart) => {
  assert.equal(silent, false);
  assert.equal(restart, true);
  const saved = JSON.parse(fs.readFileSync(path.join(profile, 'windows.json'), 'utf8'));
  assert.equal(saved[0].url, 'https://www.youtube.com/');
  installs++;
};

app.whenReady().then(() => {
  session.fromPartition('persist:browsing').protocol.handle('https', () => new Response(
    '<!doctype html><title>Lecteur de test</title><body style="background:#141719"></body>',
    { headers: { 'content-type': 'text/html; charset=utf-8' } }
  ));
});
require('../src/main');

const delay = (ms = 45) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let i = 0; i < 120; i++) {
    if (await check()) return;
    await delay();
  }
  throw new Error('Mises à jour : ' + label);
}

app.whenReady().then(async () => {
  try {
    const title = 'Mises à jour - PiP Browser';
    const windows = () => BrowserWindow.getAllWindows().filter(win => win.getTitle() === title);
    const status = state => windows()[0]?.webContents.executeJavaScript('document.documentElement.dataset.status').then(value => value === state);
    const openFromTray = label => {
      const item = trayMenu.items.find(item => item.label === label);
      assert.ok(item?.enabled, 'l’entrée de la zone de notification doit rester accessible');
      item.click();
    };
    const capture = async name => {
      await delay(175);
      const image = await windows()[0].webContents.capturePage();
      fs.writeFileSync(path.join(output, name + '.png'), image.toPNG());
    };
    await until(() => BrowserWindow.getAllWindows()[0]?.contentView.children[0]?.webContents.getTitle() === 'Lecteur de test', 'lecteur prêt');
    const pip = BrowserWindow.getAllWindows()[0].webContents;
    await pip.executeJavaScript("document.getElementById('menu').click()");
    const menu = BrowserWindow.getAllWindows()[0].contentView.children[1].webContents;
    await until(() => menu.executeJavaScript("Boolean(document.querySelector('[data-action=updates]'))"), 'entrée du menu Studio');
    await menu.executeJavaScript("document.querySelector('[data-action=updates]').click()");
    await until(() => status('checking'), 'recherche affichée');
    const js = code => windows()[0].webContents.executeJavaScript(code);
    assert.equal(await js('typeof require'), 'undefined');
    assert.ok(await js('document.querySelector("progress:indeterminate") !== null'));
    windows()[0].minimize();
    await until(() => windows()[0].isMinimized(), 'panneau réduit');
    openFromTray('Recherche de mises à jour…');
    await until(() => !windows()[0].isMinimized(), 'réouverture du panneau réduit');
    assert.equal(windows().length, 1);
    assert.equal(checks, 1);
    releaseCheck();
    await until(() => status('downloading'), 'préparation affichée');
    assert.ok(await js('document.querySelector("progress:indeterminate") !== null'));
    autoUpdater.emit('download-progress', { percent: 38.7 });
    await until(() => js('document.querySelector("progress").value === 38'), '38 % affichés');
    await capture('telechargement');
    await js('document.getElementById("dismiss").click()');
    await until(() => windows().length === 0, 'fermeture du panneau');
    autoUpdater.emit('download-progress', { percent: 73 });
    openFromTray('Afficher le téléchargement…');
    await until(() => status('downloading'), 'réouverture du téléchargement');
    assert.equal(await js('document.querySelector("progress").value'), 73);
    autoUpdater.emit('download-progress', { percent: 100 });
    await until(() => js('document.getElementById("status").textContent.includes("Vérification")'), 'vérification affichée avant installation');
    assert.ok(await js('document.getElementById("primary").hidden'));
    autoUpdater.emit('update-downloaded', { version: '0.3.0' });
    await until(() => status('downloaded'), 'installation proposée sans rouvrir le panneau');
    assert.equal(await js('document.getElementById("primary").textContent'), 'Redémarrer et installer');
    await capture('prete-a-installer');
    await js('document.getElementById("dismiss").click()');
    await until(() => windows().length === 0, 'fermeture avec Plus tard');
    assert.equal(installs, 0);
    openFromTray('Version 0.3.0 prête…');
    await until(() => status('downloaded'), 'installation toujours proposée');
    await js('document.getElementById("primary").click()');
    await until(() => installs === 1 && status('installing'), 'action et sauvegarde avant installation');
    assert.equal(legacyDialogs, 0);
    assert.equal(checks, 1);
    console.log('UPDATES UI OK: Studio and tray entry points, live progress, background continuation, verified download, explicit restart and session save.');
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
setTimeout(() => app.exit(1), 30000).unref();
