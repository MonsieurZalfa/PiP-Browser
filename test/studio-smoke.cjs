const { app, BrowserWindow, nativeImage, screen, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { BAR_HEIGHT, DOCK_HEIGHT, FRAME_MARGIN, heightForWidth } = require('../src/core');

const output = path.resolve(__dirname, '../.runtime/studio', process.argv.includes('--capture-dpi-100') ? 'dpi-100' : '');
const profile = path.join(output, 'profile-' + process.pid);
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'windows.json'), JSON.stringify([{ url: 'https://www.youtube.com/' }]));
app.setPath('userData', profile);
app.disableHardwareAcceleration();

const faviconPixels = Buffer.alloc(16 * 16 * 4);
for (let y = 3; y < 13; y++) for (let x = 1; x < 15; x++) {
  const play = x >= 6 && x < 11 && Math.abs(y - 7.5) <= (11 - x) / 2;
  faviconPixels.set(play ? [255, 255, 255, 255] : [69, 48, 237, 255], (y * 16 + x) * 4);
}
const favicon = nativeImage.createFromBitmap(faviconPixels, { width: 16, height: 16 }).toDataURL();
let navigationDelay = 0;
const markup = '<!doctype html><title>PiP Studio - vidéo de test</title><link rel="icon" href="' + favicon + '">' +
  '<style>html,body{margin:0;width:100%;height:100%;background:#101315}#movie_player{width:100%;height:100%;display:grid;place-items:center}video{width:100%;height:100%;object-fit:contain}</style>' +
  '<div id="movie_player"><video muted autoplay loop controls src="/studio.mp4"></video></div>' +
  '<script>document.body.addEventListener("click",()=>window.testClicks=(window.testClicks||0)+1)</script>';
app.whenReady().then(() => {
  const protocols = session.fromPartition('persist:browsing').protocol;
  const fixture = async request => {
    if (new URL(request.url).pathname === '/studio.mp4') {
      return new Response(fs.readFileSync(path.join(__dirname, 'fixtures/flower.mp4')), { headers: { 'content-type': 'video/mp4' } });
    }
    if (navigationDelay) await delay(navigationDelay);
    return new Response(markup, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  };
  protocols.handle('https', fixture);
  protocols.handle('http', fixture);
});
require('../src/main');

const delay = (ms = 60) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return;
    await delay();
  }
  throw new Error('Studio: ' + description);
}

app.whenReady().then(async () => {
  try {
    await until(() => BrowserWindow.getAllWindows()[0]?.isVisible(), 'window is visible');
    const win = BrowserWindow.getAllWindows()[0];
    const shell = win.webContents;
    const view = win.contentView.children[0];
    const page = view.webContents;
    const js = code => shell.executeJavaScript(code);
    const command = (name, value) => js('window.pip.command(' + JSON.stringify(name) + ', ' + (JSON.stringify(value) ?? 'undefined') + ')');
    const click = id => js('document.getElementById(' + JSON.stringify(id) + ').click()');
    const panel = () => win.contentView.children[1];
    const panelJs = code => panel().webContents.executeJavaScript(code);
    const open = async (launcher, title) => {
      await click(launcher);
      await until(async () => panel()?.getVisible() && await panelJs('document.querySelector("h1").textContent') === title, title);
    };
    const panelClick = selector => panelJs('document.querySelector(' + JSON.stringify(selector) + ').click()');
    const dismiss = async launcher => {
      panel().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      await until(async () => !panel().getVisible() && await js('document.activeElement.id') === launcher, 'Escape restores focus to ' + launcher);
    };

    // BrowserWindow capturePage sees only the shell. Composite its native
    // WebContentsView captures at the live bounds, including fractional DPI.
    async function capture(label) {
      await delay(180);
      const [width, height] = win.getContentSize();
      const baseImage = await shell.capturePage();
      const { width: pxWidth, height: pxHeight } = baseImage.getSize();
      const sx = pxWidth / width;
      const sy = pxHeight / height;
      const bitmap = baseImage.toBitmap();
      for (const layer of win.contentView.children.filter(child => child.getVisible())) {
        const bounds = layer.getBounds();
        const x = Math.round(bounds.x * sx), y = Math.round(bounds.y * sy);
        const w = Math.round((bounds.x + bounds.width) * sx) - x;
        const h = Math.round((bounds.y + bounds.height) * sy) - y;
        const overlay = (await layer.webContents.capturePage()).resize({ width: w, height: h }).toBitmap();
        for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
          const src = (row * w + col) * 4, dst = ((row + y) * pxWidth + x + col) * 4;
          const alpha = overlay[src + 3] / 255;
          if (alpha === 0) continue;
          for (let channel = 0; channel < 3; channel++) bitmap[dst + channel] = overlay[src + channel] + bitmap[dst + channel] * (1 - alpha);
          bitmap[dst + 3] = overlay[src + 3] + bitmap[dst + 3] * (1 - alpha);
        }
      }
      fs.writeFileSync(path.join(output, label + '.png'), nativeImage.createFromBitmap(bitmap, { width: pxWidth, height: pxHeight }).toPNG());
    }

    await until(() => page.executeJavaScript('document.querySelector("video")?.readyState >= 2'), 'fixture video has decoded');
    await js('document.fonts.ready.then(() => true)');
    assert.equal(await js('document.fonts.check("13px Inter")'), true);
    assert.equal(await js('getComputedStyle(document.querySelector("header")).height'), BAR_HEIGHT + 'px');
    assert.equal(await js('getComputedStyle(document.querySelector("footer")).height'), DOCK_HEIGHT + 'px');
    assert.equal(await js('document.querySelector("#back").disabled'), true);
    await until(() => js('!document.querySelector("#favicon").hidden && document.querySelector("#favicon").naturalWidth === 16'), 'embedded favicon displayed');

    await js('document.querySelector("#address").value = "http://example.test/path?q=1"; document.querySelector("#address-form").requestSubmit()');
    await until(() => js('document.querySelector("#address-preview").textContent === "http://example.test/path?q=1"'), 'HTTP is explicit at rest');
    win.focus();
    shell.focus();
    const addressPoint = await js(`(() => {
      const rect = document.getElementById('address').getBoundingClientRect();
      return { x: Math.floor(rect.left + 34), y: Math.floor(rect.top + rect.height / 2), button: 'left', clickCount: 1 };
    })()`);
    const clickAddress = () => {
      shell.sendInputEvent({ type: 'mouseDown', ...addressPoint });
      shell.sendInputEvent({ type: 'mouseUp', ...addressPoint });
    };
    clickAddress();
    await until(() => js('document.activeElement.id === "address" && document.activeElement.selectionStart === 0 && document.activeElement.selectionEnd === document.activeElement.value.length'), 'first click selects the complete address');
    clickAddress();
    await until(() => js('document.activeElement.id === "address" && document.activeElement.selectionStart === document.activeElement.selectionEnd'), 'second click allows precise URL editing');
    page.focus();
    page.sendInputEvent({ type: 'keyDown', keyCode: 'L', modifiers: ['control'] });
    await until(() => js('document.activeElement.id === "address" && document.activeElement.selectionEnd === document.activeElement.value.length'), 'Ctrl+L focuses and selects the full address');
    await click('back');
    await until(() => page.getURL() === 'https://www.youtube.com/', 'Back returns to the fixture');
    navigationDelay = 950;
    await click('reload');
    await until(() => js('document.querySelector("#reload").getAttribute("aria-busy") === "true"'), 'reload shows its loading state');
    await capture('chargement');
    await until(() => js('document.querySelector("#reload").getAttribute("aria-busy") === "false"'), 'reload clears its loading state');
    navigationDelay = 0;
    await until(() => js('!document.querySelector("#bookmark").disabled'), 'favorite button is enabled');
    await click('bookmark');
    await open('bookmarks', 'Favoris');
    assert.equal(await panelJs('document.querySelector(".bookmark-details strong").textContent'), 'PiP Studio - vidéo de test');
    await capture('favoris');
    await panelClick('[data-action="bookmark-remove"]');
    await until(() => panelJs('document.querySelectorAll(".bookmark-list li").length === 0'), 'favorite removed in Studio');
    await dismiss('bookmarks');

    await click('video');
    await until(() => js('document.querySelector("#video").getAttribute("aria-pressed") === "true"'), 'video segment is active');
    await open('menu', 'Menu principal');
    await capture('menu');
    await panelClick('[data-panel="appearance"]');
    await until(() => panelJs('document.querySelector("h1").textContent === "Apparence Studio"'), 'appearance panel');
    assert.equal(await panelJs('document.querySelector("[data-accent=silver]").getAttribute("aria-checked")'), 'true');
    await panelClick('[data-accent="mint"]');
    await until(() => js('document.documentElement.style.getPropertyValue("--accent") === "#80d8c4"'), 'accent applies to the shell');
    assert.equal(JSON.parse(fs.readFileSync(path.join(profile, 'appearance.json'), 'utf8')).accent, 'mint');
    assert.equal(await panelJs('document.querySelector("[data-accent=mint]").getAttribute("aria-checked")'), 'true');
    await capture('apparence-menthe');
    await panelClick('button[data-action="accent"]:last-child:not([role])');
    await until(() => js('document.documentElement.style.getPropertyValue("--accent") === "#dedfe2"'), 'reset restores silver');
    await dismiss('menu');

    await click('pin');
    await until(() => !win.isAlwaysOnTop(), 'pin off');
    await command('game');
    assert.ok(win.isAlwaysOnTop() && !win.isFocusable(), 'game temporarily pins and disables focus');
    await command('game');
    assert.ok(!win.isAlwaysOnTop() && win.isFocusable(), 'game restores the pin preference');
    await click('pin');
    await until(() => win.isAlwaysOnTop(), 'pin restored');

    for (const width of [384, 480, 640, 800, 1024, 1280, 1440]) {
      win.setContentSize(width, heightForWidth(width, false));
      await until(async () => Math.abs(await js('innerWidth') - width) <= 2, 'window ' + width);
      const rect = view.getBounds();
      assert.equal(rect.y, BAR_HEIGHT);
      assert.ok(rect.y + rect.height <= win.getContentSize()[1] - DOCK_HEIGHT + 1);
      assert.ok(await js('document.querySelector("#address").getBoundingClientRect().width >= 36'));
      assert.ok(await js(`[...document.querySelectorAll('.titlebar button, .dock button, .dock input')]
        .filter(node => node.offsetWidth).every(node => {
          const rect = node.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
        })`), 'controls fit at ' + width);
      await delay(100);
      await capture('studio-' + width);
    }

    await command('reset-size');
    await open('dimensions', 'Dimensions et proportions');
    assert.equal(await panelJs('document.querySelector(".sizes dd:last-child").textContent'), '16:9');
    await capture('dimensions');
    const clickCount = await page.executeJavaScript('window.testClicks || 0');
    const point = { x: 24, y: 24, button: 'left', clickCount: 1 };
    page.sendInputEvent({ type: 'mouseDown', ...point });
    page.sendInputEvent({ type: 'mouseUp', ...point });
    await until(async () => !panel().getVisible() && await page.executeJavaScript('window.testClicks || 0') > clickCount, 'web click dismisses the panel and still reaches the media');

    win.setContentSize(384, heightForWidth(384, false));
    await open('opacity-panel', 'Opacité');
    await panelJs('document.querySelector("input").value = 55; document.querySelector("input").dispatchEvent(new Event("input"))');
    await until(() => Math.abs(win.getOpacity() - .55) < .01, 'opacity panel updates native window');
    await panelClick('[data-action="opacity"]');
    await until(() => win.getOpacity() === 1, '100 percent action works');
    await capture('opacite');
    await dismiss('opacity-panel');

    await open('modes', 'Modes');
    await capture('modes');
    await panelClick('[data-action="compact"]');
    await until(() => js('document.documentElement.classList.contains("compact")'), 'Compact hides chrome');
    for (const width of [320, 360, 160]) {
      win.setContentSize(width, heightForWidth(width, true));
      await until(async () => Math.abs(await js('innerWidth') - width) <= 2, 'Compact ' + width);
      assert.equal(view.getBounds().y, FRAME_MARGIN);
      assert.equal(await js('document.querySelector(".dock").offsetHeight'), 0);
      await capture('compact-' + width);
    }
    page.focus();
    page.sendInputEvent({ type: 'keyDown', keyCode: 'L', modifiers: ['control'] });
    await until(() => js('document.activeElement.id === "address" && !document.documentElement.classList.contains("compact")'), 'keyboard recovers controls from Compact');
    await capture('adresse-focus');

    win.setMinimumSize(384, 160);
    win.setContentSize(640, 205);
    await open('dimensions', 'Dimensions et proportions');
    assert.ok(panel().getBounds().y >= BAR_HEIGHT);
    assert.ok(panel().getBounds().y + panel().getBounds().height <= win.getContentSize()[1] - DOCK_HEIGHT);
    await capture('fenetre-basse');
    await dismiss('dimensions');

    await click('sync');
    await until(() => BrowserWindow.getAllWindows().some(window => window !== win && window.isVisible()), 'Synchro opens a separate window');
    const sync = BrowserWindow.getAllWindows().find(window => window !== win);
    await until(() => sync.webContents.executeJavaScript('document.getElementById("off").getBoundingClientRect().height > 0'), 'Synchro panel renders');
    await delay(220);
    fs.writeFileSync(path.join(output, 'synchro.png'), (await sync.capturePage()).toPNG());

    console.log('STUDIO SMOKE OK: navigation, favorites, accents, pin/game, dimensions, opacity, Compact, Synchro and captures. DPI:', screen.getPrimaryDisplay().scaleFactor);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
