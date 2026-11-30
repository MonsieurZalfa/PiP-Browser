// TikTok cards outside a tiny PiP viewport, photo carousels and loading failures.
const { app, BrowserWindow, session } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const profile = path.resolve('.runtime/tiktok-media-smoke-profile');
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'windows.json'), JSON.stringify([{ url: 'https://www.tiktok.com/' }]));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let i = 0; i < 150; i++) { if (await check()) return; await delay(50); }
  throw Error('Timeout: ' + label);
}
const audioBytes = Buffer.alloc(44 + 48000 * 2 * 3);
audioBytes.write('RIFF'); audioBytes.writeUInt32LE(audioBytes.length - 8, 4); audioBytes.write('WAVEfmt ', 8);
audioBytes.writeUInt32LE(16, 16); audioBytes.writeUInt16LE(1, 20); audioBytes.writeUInt16LE(1, 22);
audioBytes.writeUInt32LE(48000, 24); audioBytes.writeUInt32LE(96000, 28); audioBytes.writeUInt16LE(2, 32); audioBytes.writeUInt16LE(16, 34);
audioBytes.write('data', 36); audioBytes.writeUInt32LE(audioBytes.length - 44, 40);
app.whenReady().then(() => session.fromPartition('persist:browsing').protocol.handle('https', request => {
  const url = new URL(request.url);
  if (url.pathname === '/sample.mp4') return new Response(fs.readFileSync(path.join(__dirname, 'fixtures/flower.mp4')), { headers: { 'content-type': 'video/mp4' } });
  if (url.pathname === '/music.wav') return new Response(audioBytes, { headers: { 'content-type': 'audio/wav' } });
  if (url.pathname.startsWith('/photo')) return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="500"><rect width="300" height="500" fill="${url.pathname.includes('blue') ? '#3040d0' : url.pathname.includes('green') ? '#30c050' : '#d03030'}"/></svg>`, { headers: { 'content-type': 'image/svg+xml' } });
  const photo = '<div class="swiper"><div class="swiper-wrapper" style="display:flex;transform:translateX(0%)"><div class="swiper-slide" style="flex:0 0 100%"><img src="/photo-red.svg"></div><div class="swiper-slide" style="flex:0 0 100%"><img src="/photo-blue.svg"></div></div><button id="next-photo" onclick="nextPhoto()" style="position:absolute;right:0;top:40%;width:30px;height:45px">›</button></div><audio id="music" muted loop src="/music.wav"></audio>';
  return new Response(`<!doctype html><title>TikTok media fixture</title><style>
    body{margin:0} #app{width:100%} #column-list-container{position:fixed;left:72px;top:0;width:calc(100% - 72px);height:100vh;overflow:auto}
    article{height:650px;width:100%} section{position:relative;margin-left:160px;width:300px;height:500px}
    .tiktok-web-player{position:relative;width:100%;height:100%;pointer-events:none} video,.swiper,.swiper-wrapper,.swiper-slide,img{width:100%;height:100%}
    .swiper{position:relative;overflow:hidden} img{object-fit:contain} header{position:fixed;inset:0;background:magenta;z-index:999}
    </style><header>Site interface sentinel</header><div id="app"><div id="column-list-container">${[0, 1, 2, 3, 4].map(i => `<article id="one-column-item-${i}"><section id="media-card-${i}" data-e2e="feed-video">${i === 1 ? photo : i === 3 ? '<p>Loading unsupported media</p>' : `<div id="player${i}" class="tiktok-web-player"><div><video muted loop src="/sample.mp4"></video><tt-vod-sr-wrap style="position:absolute;inset:0;background:magenta">Stale enhancement surface</tt-vod-sr-wrap></div></div>`}</section></article>`).join('')}</div>
    <button data-e2e="feed-navigation-next" onclick="go(1)">Next post</button><button data-e2e="feed-navigation-prev" onclick="go(-1)">Previous post</button></div>
    <script>
      window.index=0;window.photoIndex=0;window.pageErrors=0;window.originalMusic=document.getElementById('music');
      addEventListener('error',()=>window.pageErrors++);
      for(const video of document.querySelectorAll('video'))Object.defineProperties(video,{videoWidth:{get:()=>600},videoHeight:{get:()=>1000}});
      for(const video of document.querySelectorAll('video'))video.style.display='none';
      for(const player of document.querySelectorAll('.tiktok-web-player')){const canvas=document.createElement('canvas');canvas.className='stale-canvas';canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%';canvas.getContext('2d').fillStyle='magenta';canvas.getContext('2d').fillRect(0,0,canvas.width,canvas.height);player.appendChild(canvas);}
      function nextPhoto(){window.photoIndex=1-window.photoIndex;document.querySelector('.swiper-wrapper').style.transform='translateX('+(-100*window.photoIndex)+'%)';}
      function select(){document.getElementById('column-list-container').scrollTop=document.getElementById('one-column-item-'+window.index).offsetTop;for(const video of document.querySelectorAll('video')){if(video.closest('article').id==='one-column-item-'+window.index)video.play().catch(()=>{});else video.pause();}if(window.index===1)window.originalMusic.play().catch(()=>{});else window.originalMusic.pause();}
      document.getElementById('column-list-container').addEventListener('scroll',()=>{const index=Math.max(0,Math.min(4,Math.round(document.getElementById('column-list-container').scrollTop/650)));if(index!==window.index){window.index=index;select();}});
      function go(direction){setTimeout(()=>{window.index=Math.max(0,Math.min(4,window.index+direction));select();},window.navigationDelay||0);}
      select();
    </script>`, { headers: { 'content-type': 'text/html' } });
}));
require('../src/main');
app.whenReady().then(async () => {
  try {
    await until(() => BrowserWindow.getAllWindows()[0]?.contentView.children[0]?.webContents.getTitle() === 'TikTok media fixture', 'load');
    const win = BrowserWindow.getAllWindows()[0], view = win.contentView.children[0], wc = view.webContents;
    const js = code => wc.executeJavaScript(code);
    const command = name => win.webContents.executeJavaScript(`window.pip.command('${name}')`);
    const wheel = deltaY => wc.sendInputEvent({ type: 'mouseWheel', x: 70, y: 100, deltaX: 0, deltaY, canScroll: true });
    const isolated = id => js(`Boolean(document.querySelector('#${id}[data-pip-browser-player]:popover-open'))`);
    async function pixel() { const image = await wc.capturePage(), b = image.toBitmap(), s = image.getSize(), at = (Math.floor(s.height / 2) * s.width + Math.floor(s.width / 2)) * 4; return [b[at + 2], b[at + 1], b[at]]; }
    await until(() => js("document.querySelector('#player0 video').readyState >= 2"), 'decoded video');
    await command('video'); await command('compact');
    for (let i = 0; i < 8; i++) await command('smaller');
    assert.equal(win.getContentSize()[0], 160);
    await until(() => view.getBounds().width <= 160, 'tiny display surface');
    assert.equal(await js("document.getElementById('column-list-container').getBoundingClientRect().height >= 360"), true, 'the hidden feed keeps a usable scroll viewport');
    assert.ok(await js("document.getElementById('media-card-2').getBoundingClientRect().left") > view.getBounds().width, 'the unscaled feed extends beyond the physical display width');
    assert.ok(await js('innerWidth >= 640'), 'the browser viewport covers that unscaled feed');
    assert.equal(await js("getComputedStyle(document.querySelector('tt-vod-sr-wrap')).display"), 'none', 'use the live video rather than an obsolete enhancement canvas');
    assert.equal(await js("getComputedStyle(document.querySelector('.stale-canvas')).display"), 'none', 'also hide enhancement canvases outside their custom wrapper');
    assert.equal(await js("document.elementFromPoint(innerWidth/2,innerHeight/2)?.tagName"), 'VIDEO', 'the transition surface must not intercept input over the playing video');
    let p = await pixel();
    assert.ok(p[0] + p[1] + p[2] > 100 && !(p[0] > 240 && p[2] > 240 && p[1] < 10));
    wheel(-120);
    await until(() => isolated('media-card-1'), 'photo post selected at minimum size');
    assert.equal(await js('window.index'), 1);
    assert.equal(win.getContentSize()[0], 160);
    await until(() => js("document.querySelector('#media-card-1 img').naturalWidth === 300"), 'photo loaded');
    await until(async () => { p = await pixel(); return p[0] > 150 && p[2] < 100; }, 'render the first photo');
    const point = await js("(()=>{const r=document.getElementById('next-photo').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
    const scale = view.getBounds().width / await js('innerWidth');
    point.x = Math.round(point.x * scale); point.y = Math.round(point.y * scale);
    wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point });
    wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
    await until(() => js('window.photoIndex === 1'), 'native carousel controls');
    await until(async () => { p = await pixel(); return p[2] > 150 && p[0] < 100; }, 'render the second photo without resetting the carousel transform');
    assert.equal(await js("window.originalMusic === document.getElementById('music') && !window.originalMusic.paused"), true, 'keep the slideshow audio element playing');
    await delay(650);
    await js('window.navigationDelay=400');
    wheel(-120);
    await until(() => js("!document.querySelector('[data-pip-browser-player]:popover-open')"), 'photo handoff');
    p = await pixel(); assert.ok(p[2] > 150 && p[0] < 100, 'keep the currently visible photo during the transition to video');
    await until(() => isolated('player2'), 'video after slideshow');
    await js('window.navigationDelay=0');
    assert.equal(await js("document.querySelector('#player2 video').paused"), false);
    await delay(650); wheel(120);
    await until(() => isolated('media-card-1'), 'return to the slideshow');
    await js("document.querySelector('[data-e2e=feed-navigation-next]').disabled=true;document.querySelector('[data-e2e=feed-navigation-prev]').disabled=true");
    await delay(650); wheel(-120);
    await until(() => isolated('player2'), 'leave photos when TikTok disables the navigation buttons');
    await delay(650); wheel(120);
    await until(() => isolated('media-card-1'), 'scroll back to photos with disabled navigation buttons');
    await js("document.querySelector('[data-e2e=feed-navigation-next]').disabled=false;document.querySelector('[data-e2e=feed-navigation-prev]').disabled=false");
    await js('go(1)');
    await until(() => isolated('player2'), 'follow a native card change even when the home URL stays the same');
    await delay(650); wheel(-120);
    await until(() => js('window.index === 3'), 'unsupported card');
    await delay(5300); wheel(-120);
    await until(() => isolated('player4'), 'recover navigation after an unsupported card');
    assert.equal(await js('window.pageErrors'), 0);
    await command('video'); await command('compact');
    assert.equal(await js("Boolean(document.querySelector('[data-pip-browser-photo], [data-pip-browser-photo-surface], [data-pip-browser-shield]'))"), false, 'restore photo markers and transition surfaces');
    assert.equal(await js('document.documentElement.style.minWidth'), '', 'restore the native feed layout');
    await js('window.index=1;select()');
    await command('video');
    await until(() => isolated('media-card-1'), 'activate video mode directly on a photo post');
    await js("window.go=()=>setTimeout(()=>{document.querySelector('#media-card-1 img').src='/photo-green.svg';document.querySelector('.swiper-wrapper').style.transform='translateX(0%)';},150);void 0");
    const reusedAt = Date.now();
    wheel(-120);
    try { await until(async () => await isolated('media-card-1') && await js("document.querySelector('#media-card-1 img').currentSrc.includes('green')"), 'photo post reusing its existing container'); }
    catch (error) { console.error(await js("JSON.stringify({index:window.index,state:window[Symbol.for('pip-browser.video-mode')]?.debugState(),src:document.querySelector('#media-card-1 img').currentSrc,viewport:[innerWidth,innerHeight]})")); throw error; }
    assert.ok(Date.now() - reusedAt < 2500, 'detect image changes without waiting for the failed-navigation timeout');
    await until(async () => { p = await pixel(); return p[1] > 150 && p[0] < 100 && p[2] < 100; }, 'render the replacement photo in the reused player');
    await js("const modal=document.createElement('div');modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.style.cssText='position:fixed;left:10px;top:10px;width:160px;height:140px;background:#333;z-index:2000';modal.innerHTML='<button id=close-modal>Close</button>';modal.querySelector('button').onclick=()=>{window.modalClosed=true;modal.remove()};document.body.appendChild(modal);void 0");
    await until(() => win.webContents.executeJavaScript("document.getElementById('video').getAttribute('aria-pressed') === 'false'"), 'reveal the blocking TikTok dialog in browser mode');
    assert.ok(win.getContentSize()[0] >= 384, 'restore enough room for the site dialog');
    const closePoint = await js("(()=>{const r=document.getElementById('close-modal').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
    wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...closePoint });
    wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...closePoint });
    await until(() => js('window.modalClosed === true'), 'the site dialog is interactive after leaving PiP');
    assert.equal(await js("Boolean(document.querySelector('[data-pip-browser-photo], [data-pip-browser-photo-surface], [data-pip-browser-shield]'))"), false);
    console.log('TIKTOK MEDIA OK: tiny offscreen feed, raw video surface, video/photo/video, carousel controls, audio continuity, unsupported-card recovery, cleanup.');
    app.quit();
  } catch (error) { console.error(error); app.exit(1); }
});
setTimeout(() => app.exit(1), 25000).unref();
