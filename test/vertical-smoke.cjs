// Real decoded MP4 frames, site layout regressions, and simulated portrait metadata.
const { app, BrowserWindow, session, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { BAR_HEIGHT, FRAME_MARGIN } = require('../src/core');
const profile = path.resolve('.runtime/vertical-smoke-profile');
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'windows.json'), JSON.stringify([{ url: 'https://www.youtube.com/shorts/fixture', layoutVersion: 2, width: 160, compact: true, videoOnly: true }]));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let i = 0; i < 150; i++) { if (await check()) return; await delay(50); }
  throw new Error('Timeout: ' + label);
}
app.whenReady().then(() => session.fromPartition('persist:browsing').protocol.handle('https', request => {
  if (new URL(request.url).pathname === '/sample.mp4') return new Response(fs.readFileSync(path.join(__dirname, 'fixtures/flower.mp4')), { headers: { 'content-type': 'video/mp4' } });
  const tiktok = new URL(request.url).hostname === 'www.tiktok.com';
  const shared = new URL(request.url).pathname.endsWith('/shared');
  const video = `<video id="current" autoplay muted loop src="https://www.youtube.com/sample.mp4" style="width:200px;height:300px;${tiktok ? 'opacity:0' : ''}"></video>`;
  return new Response(`<!doctype html><title>Vertical fixture</title><body style="margin:0;background:#123">
    <style>ytd-reel-video-renderer {display:none} ytd-reel-video-renderer[is-active] {display:block}</style>
    ${tiktok ? '<video id="preloaded" style="position:absolute;top:4000px;width:900px;height:900px"></video><div id="tiktok-player" class="tiktok-web-player" style="height:0"><div style="height:0">' + video + '</div></div>' : shared ? '<div id="movie_player" style="display:none"><video></video></div><ytd-reel-video-renderer is-active></ytd-reel-video-renderer><div id="shorts-player" class="html5-video-player"><div class="html5-video-container">' + video + '</div></div>' : '<ytd-reel-video-renderer is-active><div id="movie_player">' + video + '</div></ytd-reel-video-renderer><ytd-reel-video-renderer><div id="inactive">' + video.replace('id="current"', 'id="nextShort"') + '</div></ytd-reel-video-renderer>'}
    <script>window.ratio=9/16;for(const video of document.querySelectorAll('video'))Object.defineProperties(video,{videoWidth:{get:()=>900},videoHeight:{get:()=>900/window.ratio}});</script>
    </body>`, { headers: { 'content-type': 'text/html' } });
}));
require('../src/main');
app.whenReady().then(async () => {
  try {
    await until(() => BrowserWindow.getAllWindows()[0]?.contentView.children[0]?.webContents.getTitle() === 'Vertical fixture', 'initial load');
    const win = BrowserWindow.getAllWindows()[0], view = win.contentView.children[0], wc = view.webContents;
    const js = code => wc.executeJavaScript(code);
    const command = (name, value) => win.webContents.executeJavaScript(`window.pip.command(${JSON.stringify(name)}, ${JSON.stringify(value) ?? 'undefined'})`);
    await until(() => js("Boolean(document.querySelector('[data-pip-browser-player]:popover-open'))"), 'restored small video window');
    assert.equal(win.getContentSize()[0], 160, 'restore the saved video window below the normal toolbar minimum');
    await command('video');
    await command('compact');
    const portrait = ratio => {
      const b = view.getBounds();
      return Math.abs(b.width / b.height - ratio) < .005;
    };
    for (const url of ['https://www.youtube.com/shorts/fixture', 'https://www.youtube.com/shorts/shared', 'https://www.tiktok.com/@fixture/video/123']) {
      await command('navigate', url);
      await until(() => !wc.isLoading() && wc.getURL() === url, 'navigation');
      assert.equal(await js('typeof window.pip'), 'undefined');
      await until(() => js("document.getElementById('current').readyState >= 2 && !document.getElementById('current').paused"), 'decoded playing video');
      await js("window.originalVideo=document.getElementById('current');window.originalTime=window.originalVideo.currentTime");
      assert.ok(!(await command('video'))?.error);
      await until(() => portrait(9 / 16), '9:16 view');
      assert.equal(await js("document.querySelector('[data-pip-browser-player]').id"), url.includes('tiktok') ? 'tiktok-player' : url.endsWith('/shared') ? 'shorts-player' : 'movie_player');
      assert.equal(await js("document.querySelector('[data-pip-browser-player]').matches(':popover-open')"), true);
      assert.equal(await js("document.querySelector('video[data-pip-browser-player]') === null"), true, 'isolate a container, never the video surface');
      await delay(300);
      assert.equal(await js("window.originalVideo === document.getElementById('current') && !window.originalVideo.paused && window.originalVideo.currentTime !== window.originalTime"), true, 'preserve the playing video');
      const image = await wc.capturePage(), pixels = image.toBitmap(), size = image.getSize();
      const center = (Math.floor(size.height / 2) * size.width + Math.floor(size.width / 2)) * 4;
      assert.ok(pixels[center] + pixels[center + 1] + pixels[center + 2] > 100, 'decoded frame must be visible, not a black surface');
      fs.writeFileSync(path.resolve('.runtime/' + (url.includes('tiktok') ? 'tiktok' : url.endsWith('/shared') ? 'shorts-shared' : 'shorts') + '-rendered.png'), image.toPNG());
      await command('compact');
      assert.equal(view.getBounds().y, FRAME_MARGIN);
      for (let i = 0; i < 8; i++) await command('smaller');
      assert.equal(win.getContentSize()[0], 160);
      await until(() => view.getBounds().width <= 160, 'tiny display surface');
      assert.equal(await js('innerWidth >= 640'), url.includes('tiktok'), 'only TikTok retains a desktop layout viewport');
      const tinyImage = await wc.capturePage(), tinyPixels = tinyImage.toBitmap(), tinySize = tinyImage.getSize();
      const tinyCenter = (Math.floor(tinySize.height / 2) * tinySize.width + Math.floor(tinySize.width / 2)) * 4;
      assert.ok(tinyPixels[tinyCenter] + tinyPixels[tinyCenter + 1] + tinyPixels[tinyCenter + 2] > 100, 'decoded video must remain visible at the 160 px minimum');
      await command('reset-size');
      await command('larger');
      assert.ok(portrait(9 / 16));
      assert.ok(win.getBounds().height <= screen.getDisplayMatching(win.getBounds()).workArea.height + 2);
      const beforeResize = win.getBounds();
      await command('resize-start', { edge: 'right', x: 500, y: 300 });
      await command('resize-move', { x: 460, y: 300 });
      await command('resize-end');
      assert.ok(win.getBounds().width <= beforeResize.width + 1);
      assert.ok(portrait(9 / 16));
      await js('window.ratio=3/4');
      await until(() => portrait(url.includes('youtube') ? 9 / 16 : 3 / 4), 'new metadata');
      if (url.includes('youtube') && !url.endsWith('/shared')) {
        await js(`document.querySelector('[is-active]').removeAttribute('is-active'); document.querySelectorAll('ytd-reel-video-renderer')[1].setAttribute('is-active','');`);
        await until(() => js("Boolean(document.querySelector('#inactive[data-pip-browser-player]:popover-open'))"), 'next Short');
      } else if (url.includes('tiktok')) {
        assert.equal(await js("document.getElementById('current').controls"), true);
        await js("const next=document.getElementById('current').cloneNode();next.id='next';next.removeAttribute('popover');next.removeAttribute('data-pip-browser-player');next.controls=false;document.getElementById('current').replaceWith(next);Object.defineProperties(next,{videoWidth:{value:900},videoHeight:{value:1600}});");
        await until(() => js("document.querySelector('#tiktok-player:popover-open video').id === 'next' && document.getElementById('next').controls"), 'replacement TikTok');
      }
      await command('video');
      await command('compact');
      await until(() => portrait(16 / 9), 'normal ratio');
      assert.equal(view.getBounds().y, BAR_HEIGHT);
      assert.equal(await js("Boolean(document.querySelector('[data-pip-browser-player]'))"), false);
      assert.equal(await js("Boolean(document.querySelector('[data-pip-browser-fill]'))"), false, 'restore the site wrappers');
      if (url.includes('tiktok')) assert.equal(await js("document.getElementById('next').controls"), false, 'replacement retains its original controls');
      const click = () => {
        wc.sendInputEvent({ type: 'mouseDown', button: 'right', x: 100, y: 100, clickCount: 1 });
        wc.sendInputEvent({ type: 'mouseUp', button: 'right', x: 100, y: 100, clickCount: 1 });
      };
      click(); await delay(40); click();
      await until(() => portrait(9 / 16) && view.getBounds().y === FRAME_MARGIN, 'double right click enters portrait');
      await delay(500);
      click(); await delay(40); click();
      await until(() => portrait(16 / 9) && view.getBounds().y === BAR_HEIGHT, 'double right click restores browsing');
    }
    console.log('VERTICAL OK: Shorts, TikTok, active player replacement, media ratios, compact, size limits, normal mode, isolated pages.');
    app.quit();
  } catch (error) { console.error(error); app.exit(1); }
});
setTimeout(() => app.exit(1), 25000).unref();
