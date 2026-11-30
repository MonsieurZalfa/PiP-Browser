const { app, BrowserWindow, session, clipboard, Tray } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const profile = path.resolve('.runtime/diagnostics-smoke-profile');
fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'windows.json'), JSON.stringify([{ url: 'https://www.tiktok.com/fixture?sessionToken=private-session' }]));
let copied = null, trayMenu = null;
const originalWrite = clipboard.writeText, originalTray = Tray.prototype.setContextMenu;
// Capture export without reading or replacing the user's actual clipboard.
clipboard.writeText = text => { copied = text; };
Tray.prototype.setContextMenu = function (menu) { trayMenu = menu; return originalTray.call(this, menu); };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) { for (let i = 0; i < 120; i++) { if (await check()) return; await delay(50); } throw Error('Timeout: ' + label); }
app.whenReady().then(() => session.fromPartition('persist:browsing').protocol.handle('https', request => {
  if (new URL(request.url).pathname === '/sample.mp4') return new Response(fs.readFileSync(path.join(__dirname, 'fixtures/flower.mp4')), { headers: { 'content-type': 'video/mp4' } });
  return new Response(`<!doctype html><title>Diagnostic fixture</title><style>body{margin:0}#column-list-container{height:360px;overflow:auto}article{height:650px}.tiktok-web-player{width:250px;height:400px}video{width:100%;height:100%}</style>
    <div id="app"><div id="column-list-container">${[0, 1].map(i => `<article id="one-column-item-${i}"><section id="media-card-${i}"><div id="player${i}" class="tiktok-web-player"><video id="v${i}" muted ${i === 0 ? 'autoplay' : ''} loop src="/sample.mp4?signature=private-media"></video></div></section></article>`).join('')}</div><button data-e2e="feed-navigation-next" onclick="next()">Next</button></div>
    <script>document.cookie='session=private-cookie';for(const v of document.querySelectorAll('video'))Object.defineProperties(v,{videoWidth:{get:()=>600},videoHeight:{get:()=>1000}});function next(){document.getElementById('v0').pause();const next=document.getElementById('v1');next.muted=true;next.volume=0;next.pause();document.getElementById('column-list-container').scrollTop=650;}</script>`, { headers: { 'content-type': 'text/html' } });
}));
require('../src/main');
app.whenReady().then(async () => {
  try {
    await until(() => BrowserWindow.getAllWindows()[0]?.contentView.children[0]?.webContents.getTitle() === 'Diagnostic fixture', 'load');
    const win = BrowserWindow.getAllWindows()[0], wc = win.contentView.children[0].webContents;
    const js = code => wc.executeJavaScript(code);
    const command = name => win.webContents.executeJavaScript(`window.pip.command('${name}')`);
    await until(() => js("document.getElementById('v0').readyState >= 2"), 'decoded video');
    assert.equal(await js("Boolean(window[Symbol.for('pip-browser.video-diagnostics')])"), false);
    assert.equal(await js('typeof window.pip'), 'undefined');
    assert.ok((await command('diagnostics-copy')).error);
    assert.equal(copied, null);
    await win.webContents.executeJavaScript("document.getElementById('menu').click()");
    const panel = () => win.contentView.children[1]?.webContents;
    await until(() => panel()?.executeJavaScript('Boolean(document.querySelector(\'[data-panel="diagnostics"]\'))'), 'Studio menu');
    await panel().executeJavaScript('document.querySelector(\'[data-panel="diagnostics"]\').click()');
    await until(() => panel().executeJavaScript('Boolean(document.querySelector(\'[data-action="diagnostics-toggle"][aria-pressed="false"]\'))'), 'diagnostic panel');
    await panel().executeJavaScript('document.querySelector(\'[data-action="diagnostics-toggle"]\').click()');
    await until(() => js("Boolean(window[Symbol.for('pip-browser.video-diagnostics')])"), 'diagnostic attached');
    await command('video'); await command('compact');
    for (let i = 0; i < 8; i++) await command('smaller');
    await until(() => win.contentView.children[0].getBounds().width <= 160, 'tiny display surface');
    wc.sendInputEvent({ type: 'mouseWheel', x: 50, y: 80, deltaX: 0, deltaY: -120, canScroll: true });
    await until(() => js("Boolean(document.querySelector('#player1:popover-open'))"), 'paused next video selected');
    const diagnosticMenu = trayMenu.items.find(item => item.label === 'Diagnostic vidéo').submenu;
    assert.ok(diagnosticMenu.items[1].enabled, 'export remains accessible from the tray in compact mode');
    diagnosticMenu.items[1].click();
    await until(() => Boolean(copied), 'copied report');
    let report = JSON.parse(copied);
    assert.equal(report.environment.window.size.width, 160);
    assert.ok(report.environment.window.tiktokViewport.scale < 1);
    assert.ok(report.latest.viewport.width >= 640);
    assert.equal(report.latest.player.node.id, 'player1');
    assert.equal(report.latest.videos[0].paused, true);
    assert.equal(report.latest.videos[0].muted, true);
    assert.equal(report.latest.videos[0].volume, 0);
    assert.ok(report.events.some(e => e.type === 'input.wheel'));
    assert.ok(report.events.some(e => e.type === 'navigation.request'));
    assert.ok(report.events.some(e => e.type === 'player.selected' && e.details.paused === true));
    assert.ok(!copied.includes('private-session') && !copied.includes('private-media') && !copied.includes('private-cookie'));
    assert.ok(copied.length <= 64000);
    const originalExecute = wc.executeJavaScript;
    let releaseCapture, captureBlocked = false;
    const pendingCapture = new Promise(resolve => { releaseCapture = resolve; });
    wc.executeJavaScript = function (code, ...args) {
      if (code.includes("return window[Symbol.for('pip-browser.video-diagnostics')].drain()")) { captureBlocked = true; return pendingCapture; }
      return originalExecute.call(this, code, ...args);
    };
    try {
      await until(() => captureBlocked, 'simulate a stalled page diagnostic request');
      const beforeCopy = Date.now();
      await command('diagnostics-copy'); report = JSON.parse(copied);
      assert.ok(Date.now() - beforeCopy < 4000, 'a pending page request must not prevent copying the cached report');
      assert.equal(report.environment.capturePending, true);
      assert.equal(report.latest.player.node.id, 'player1');
    } finally { wc.executeJavaScript = originalExecute; releaseCapture({ events: [], dropped: 0 }); }
    await wc.loadURL('https://www.tiktok.com/other?sessionToken=private-navigation');
    await until(() => js("Boolean(window[Symbol.for('pip-browser.video-diagnostics')])"), 'reattach after navigation');
    await command('diagnostics-copy'); report = JSON.parse(copied);
    assert.equal(report.latest.url, 'https://www.tiktok.com/other');
    await command('diagnostics-toggle');
    assert.equal(await js("Boolean(window[Symbol.for('pip-browser.video-diagnostics')])"), false, 'stop removes page listeners');
    await command('diagnostics-copy'); assert.equal(JSON.parse(copied).enabled, false, 'stopped recording remains exportable');
    await command('compact');
    await until(() => win.webContents.executeJavaScript('innerWidth >= 384'), 'toolbar restored');
    assert.equal(await win.webContents.executeJavaScript("[...document.querySelectorAll('.titlebar button')].every(b=>b.getBoundingClientRect().right<=innerWidth)"), true, 'diagnostic menu fits the toolbar');
    console.log('DIAGNOSTICS OK: opt-in, toolbar/tray export, paused/muted evidence, URL redaction, navigation, stop, bounded report, no clipboard side effects.');
    app.quit();
  } catch (error) { console.error(error); app.exitCode = 1; app.exit(1); }
  finally { clipboard.writeText = originalWrite; Tray.prototype.setContextMenu = originalTray; }
});
setTimeout(() => app.exit(1), 30000).unref();
