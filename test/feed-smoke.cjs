// Native wheel/touch input and a resize-sensitive short-video feed.
const { app, BrowserWindow, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const profile = path.resolve('.runtime/feed-smoke-profile');
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'windows.json'), JSON.stringify([{ url: 'https://www.youtube.com/shorts/item1', layoutVersion: 2 }]));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let i = 0; i < 100; i++) { if (await check()) return; await delay(50); }
  throw Error('Timeout: ' + label);
}
app.whenReady().then(() => session.fromPartition('persist:browsing').protocol.handle('https', request => {
  if (new URL(request.url).pathname === '/sample.mp4') return new Response(fs.readFileSync(path.join(__dirname, 'fixtures/flower.mp4')), { headers: { 'content-type': 'video/mp4' } });
  const tiktok = new URL(request.url).hostname === 'www.tiktok.com';
  return new Response(`<!doctype html><title>Feed fixture</title>
    <style>body{margin:0} #shorts-container{height:calc(100vh - 56px);overflow:auto;scroll-snap-type:y mandatory} .reel-video-in-sequence-new{height:calc(100vh - 56px);scroll-snap-align:start} video{width:200px;height:280px}</style>
    <header style="position:fixed;inset:0;background:#ff00ff;z-index:2147483647">Site interface sentinel</header>
    <ytd-shorts><div id="shorts-container">${[0, 1, 2].map(i => `<div class="reel-video-in-sequence-new"><ytd-reel-video-renderer><div id="player${i}" class="html5-video-player tiktok-web-player"><div><video ${tiktok ? 'autoplay muted loop src="https://www.tiktok.com/sample.mp4"' : ''}></video></div></div></ytd-reel-video-renderer></div>`).join('')}</div>
    <div id="navigation-button-up"><button data-e2e="feed-navigation-prev" onclick="go(-1)">Previous</button></div>
    <div id="navigation-button-down"><button data-e2e="feed-navigation-next" onclick="go(1)">Next</button></div></ytd-shorts>
    <script>
      window.index=1;window.mediaIndex=1;window.mediaReady=true;window.navigations=0;window.ratio=9/16;
      const container=document.getElementById('shorts-container');
      const items=[...document.querySelectorAll('.reel-video-in-sequence-new')];
      for(const [i,video] of [...document.querySelectorAll('video')].entries())Object.defineProperties(video,{videoWidth:{get:()=>900},videoHeight:{get:()=>900/window.ratio},paused:{get:()=>i!==window.index}});
      ${tiktok ? '' : "for(const player of document.querySelectorAll('.html5-video-player')){player.getVideoData=()=>({video_id:'item'+window.mediaIndex});Object.defineProperty(player.querySelector('video'),'readyState',{get:()=>window.mediaReady?4:0});}"}
      function select(i){window.index=Math.max(0,Math.min(2,i));history.replaceState({},'',${tiktok ? "'/@fixture/video/'" : "'/shorts/item'"}+window.index);}
      function go(direction){window.navigations++;setTimeout(()=>{select(window.index+direction);window.mediaReady=false;container.scrollTop=items[window.index].offsetTop;setTimeout(()=>{window.mediaIndex=window.index;window.mediaReady=true;},window.mediaDelay||0);},window.navigationDelay||0);}
      container.scrollTop=items[1].offsetTop;
      addEventListener('resize',()=>select(Math.round(container.scrollTop/items[0].getBoundingClientRect().height)));
    </script>`, { headers: { 'content-type': 'text/html' } });
}));
require('../src/main');
app.whenReady().then(async () => {
  try {
    await until(() => BrowserWindow.getAllWindows()[0]?.contentView.children[0]?.webContents.getTitle() === 'Feed fixture', 'load');
    const win = BrowserWindow.getAllWindows()[0], view = win.contentView.children[0], wc = view.webContents;
    const js = code => wc.executeJavaScript(code);
    const command = (name, value) => win.webContents.executeJavaScript(`window.pip.command(${JSON.stringify(name)}, ${JSON.stringify(value) ?? 'undefined'})`);
    const selected = () => js('window.index');
    const wheel = deltaY => wc.sendInputEvent({ type: 'mouseWheel', x: 100, y: 150, deltaY, deltaX: 0, canScroll: true });
    for (const url of ['https://www.youtube.com/shorts/item1', 'https://www.tiktok.com/@fixture/video/1']) {
      await wc.loadURL(url);
      await delay(100);
      if (url.includes('tiktok')) await until(() => js("document.querySelector('#player1 video').readyState >= 2"), 'decoded transition frame');
      const before = wc.getURL();
      await command('video');
      await command('compact');
      await delay(300);
      assert.equal(await selected(), 1, 'entry and portrait resize must preserve the middle item');
      assert.equal(wc.getURL(), before, 'entry must preserve the URL');
      assert.equal(await js("document.querySelector('[data-pip-browser-player]').id"), 'player1');
      for (let i = 0; i < 6; i++) wheel(-80);
      // Trackpad inertia can continue beyond the navigation cooldown.
      for (let i = 0; i < 8; i++) { await delay(100); wheel(-10); }
      await until(async () => await selected() === 2, 'wheel next');
      await until(() => js("document.querySelector('[data-pip-browser-player]')?.id === 'player2'"), 'isolate next player');
      assert.equal(await js('window.navigations'), 1, 'one wheel burst advances exactly once');
      await delay(650);
      await js('window.navigationDelay=600');
      if (url.includes('youtube')) await js('window.mediaDelay=1800');
      wheel(120);
      await until(() => js('window.navigations === 2'), 'delayed navigation started');
      assert.equal(await js("Boolean(document.querySelector('[data-pip-browser-player]:popover-open'))"), false, 'exercise the gap between players');
      const image = await wc.capturePage(), pixels = image.toBitmap(), size = image.getSize();
      const center = (Math.floor(size.height / 2) * size.width + Math.floor(size.width / 2)) * 4;
      if (url.includes('tiktok')) {
        assert.ok(pixels[center] + pixels[center + 1] + pixels[center + 2] > 100, 'retain the last decoded frame during the handoff');
        assert.ok(!(pixels[center] > 240 && pixels[center + 1] < 8 && pixels[center + 2] > 240), 'the magenta site interface must not appear through the frozen frame');
      } else {
        assert.ok(pixels[center] < 8 && pixels[center + 1] < 8 && pixels[center + 2] < 8, 'cover the site even when no decoded frame is available');
      }
      fs.writeFileSync(path.resolve('.runtime/feed-transition-' + (url.includes('tiktok') ? 'tiktok' : 'shorts') + '.png'), image.toPNG());
      assert.equal(await js("Boolean(document.querySelector('[data-pip-browser-shield]:popover-open'))"), true);
      await until(async () => await selected() === 1, 'wheel previous');
      if (url.includes('youtube')) {
        wheel(-120);
        await delay(1000);
        assert.equal(await js('window.navigations'), 2, 'do not request the next Short while the shared player is still loading');
        assert.equal(await js("Boolean(document.querySelector('[data-pip-browser-player]:popover-open'))"), false, 'do not uncover the old shared media after the URL changes');
        await until(() => js("Boolean(document.querySelector('#player1:popover-open'))"), 'shared media ready');
        await js('window.mediaDelay=0');
      }
      await js('window.navigationDelay=0');
      await delay(650);
      wc.debugger.attach('1.3');
      try {
        await wc.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 250 }] });
        await wc.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 100, y: 100 }] });
        await wc.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally { wc.debugger.detach(); }
      await until(async () => await selected() === 2, 'touch swipe next');
      await until(() => js("document.querySelector('[data-pip-browser-player]')?.id === 'player2'"), 'isolate touch selection');
      await delay(650);
      await js("document.querySelector('[data-e2e=feed-navigation-next]').disabled=true");
      wheel(-120);
      await delay(150);
      assert.equal(await js('window.navigations'), 3, 'disabled site navigation is respected');
      if (url.includes('youtube')) {
        await js('window.ratio=16/9');
        await delay(850);
        const bounds = view.getBounds();
        assert.ok(Math.abs(bounds.width / bounds.height - 9 / 16) < .005, 'landscape-encoded Shorts retain a portrait viewport');
      }
      for (let i = 0; i < 8; i++) await command('smaller');
      assert.equal(win.getContentSize()[0], 160, 'video + compact may shrink well below the toolbar width');
      assert.ok(win.getContentSize()[1] <= 277, 'small portrait PiP fits in a corner');
      const small = win.getContentSize();
      await js('window.ratio=3/4');
      await delay(850);
      if (url.includes('youtube')) assert.deepEqual(win.getContentSize(), small, 'Shorts keep the selected size when the media aspect changes');
      await command('resize-start', { edge: 'right', x: 400, y: 200 });
      await command('resize-move', { x: 300, y: 200 });
      await command('resize-end');
      assert.equal(win.getContentSize()[0], 160, 'resize handles respect the smaller minimum');
      await command('compact');
      assert.ok(win.getContentSize()[0] >= 384, 'showing the toolbar keeps its controls accessible');
      await command('compact');
      assert.equal(win.getContentSize()[0], 160, 'hiding the toolbar restores the chosen compact size');
      await command('video');
      await command('compact');
      assert.equal(await js("Boolean(document.querySelector('[data-pip-browser-shield]'))"), false, 'remove the shield when leaving video mode');
      assert.equal(await js("document.querySelector('#shorts-container').style.height"), '', 'restore feed styles');
      await js('window.navigations=0');
      wheel(-120);
      await delay(150);
      assert.equal(await js('window.navigations'), 0, 'normal browsing removes the wheel handler');
    }
    console.log('FEED OK: stable middle item, native wheel burst, previous video, touch swipe, selected player, portrait fallback, listener/style cleanup.');
    app.quit();
  } catch (error) { console.error(error); app.exit(1); }
});
setTimeout(() => app.exit(1), 25000).unref();
