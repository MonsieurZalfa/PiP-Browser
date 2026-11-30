// Reproduce the diagnostic: viewport-sized cards inside a frozen scrollport,
// preloaded paused/muted videos, and enabled but hidden navigation buttons.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const profile = path.resolve('.runtime/tiktok-layout-smoke-profile');
fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'windows.json'), JSON.stringify([{ url: 'https://www.tiktok.com/' }]));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) { for (let i = 0; i < 120; i++) { if (await check()) return; await delay(50); } throw Error('Timeout: ' + label); }
app.whenReady().then(() => session.fromPartition('persist:browsing').protocol.handle('https', request => {
  const url = new URL(request.url);
  if (url.pathname === '/sample.mp4') return new Response(fs.readFileSync(path.join(__dirname, 'fixtures/flower.mp4')), { headers: { 'content-type': 'video/mp4' } });
  if (url.pathname === '/photo.svg') return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="500"><rect width="300" height="500" fill="#30c050"/></svg>', { headers: { 'content-type': 'image/svg+xml' } });
  return new Response(`<!doctype html><title>TikTok layout fixture</title><style>
    body{margin:0}#app{padding-left:72px}#column-list-container{height:100vh;width:100%;overflow:auto;overflow-anchor:none}
    article{height:max(651px,100vh);position:relative}article:not([id]){height:100vh}
    section{width:300px;height:500px;margin-left:160px}.tiktok-web-player,video,img{width:100%;height:100%}
    [data-e2e^=feed-navigation]{display:none}
    </style><div id="app"><div id="column-list-container">${[0,1,2,3].map(i => `<article id="one-column-item-${i}"><section id="media-card-${i}">${i === 2 ? '<img src="/photo.svg">' : `<div class="tiktok-web-player" id="player${i}"><video muted loop preload="auto" src="/sample.mp4"></video></div>`}</section></article>`).join('')}<article></article></div>
    <button data-e2e="feed-navigation-prev" onclick="hiddenNavigation(-1)">Previous</button><button data-e2e="feed-navigation-next" onclick="hiddenNavigation(1)">Next</button></div>
    <script>
      window.activeIndex=-1;window.hiddenClicks=0;window.activations=[];
      const feed=document.getElementById('column-list-container');
      for(const v of document.querySelectorAll('video'))Object.defineProperties(v,{videoWidth:{get:()=>600},videoHeight:{get:()=>1000}});
      const observer=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.intersectionRatio<.5)continue;const index=Number(entry.target.id.split('-').pop());window.activeIndex=index;window.activations.push(index);for(const v of document.querySelectorAll('video')){const selected=v.closest('article')===entry.target;v.muted=!selected;v.style.opacity=selected?'1':'0';if(selected)v.play().catch(()=>{});else v.pause();}}},{threshold:[.5]});
      for(const card of feed.querySelectorAll('article[id]'))observer.observe(card);
      function hiddenNavigation(direction){window.hiddenClicks++;feed.scrollTop=document.getElementById('one-column-item-'+Math.max(0,Math.min(3,window.activeIndex+direction))).offsetTop;}
      window.appendCard=()=>{const card=document.createElement('article');card.id='one-column-item-4';card.innerHTML='<section id="media-card-4"><img src="/photo.svg"></section>';feed.lastElementChild.replaceWith(card);observer.observe(card);};
    </script>`, { headers: { 'content-type': 'text/html' } });
}));
require('../src/main');
app.whenReady().then(async () => {
  let js;
  try {
    await until(() => BrowserWindow.getAllWindows()[0]?.contentView.children[0]?.webContents.getTitle() === 'TikTok layout fixture', 'load');
    const win=BrowserWindow.getAllWindows()[0], wc=win.contentView.children[0].webContents;
    const peer=new BrowserWindow({show:false,width:800,height:600,webPreferences:{partition:'persist:browsing',sandbox:true}});
    await peer.loadURL('https://www.tiktok.com/');
    const peerWidth=await peer.webContents.executeJavaScript('innerWidth');
    js=code=>wc.executeJavaScript(code);
    const command=name=>win.webContents.executeJavaScript(`window.pip.command('${name}')`);
    const wheel=direction=>wc.sendInputEvent({type:'mouseWheel',x:70,y:100,deltaX:0,deltaY:direction*120,canScroll:true});
    const selected=index=>js(`Boolean(document.querySelector('#media-card-${index} [data-pip-browser-player]:popover-open, #media-card-${index}[data-pip-browser-player]:popover-open')) && window.activeIndex===${index}`);
    await until(()=>js("window.activeIndex===0 && !document.querySelector('#player0 video').paused && document.querySelector('#player1 video').readyState>=2"),'native first video and preloaded muted next');
    assert.equal(await js("document.querySelector('#player1 video').paused && document.querySelector('#player1 video').muted"),true);
    const originalHeight=await js("document.querySelector('article').getBoundingClientRect().height");
    await command('video');await command('compact');
    await until(()=>selected(0),'portrait entry preserves native active post');
    assert.equal(await js("document.querySelector('article').getBoundingClientRect().height"),originalHeight,'portrait resize preserves card geometry');
    wheel(-1);await until(()=>selected(1),'next selects the post TikTok actually activated');
    await until(()=>js("!document.querySelector('#player1 video').paused && !document.querySelector('#player1 video').muted && document.querySelector('#player0 video').paused"),'native playback and sound move to next video');
    for(let i=0;i<8;i++)await command('smaller');
    await until(()=>win.contentView.children[0].getBounds().width<=160,'tiny display surface');
    assert.ok(await js('innerWidth>=640'),'TikTok keeps a desktop viewport inside the tiny display surface');
    assert.equal(await peer.webContents.executeJavaScript('innerWidth'),peerWidth,'scaling one view leaves another TikTok window unchanged');
    peer.destroy();
    await delay(650);wheel(-1);await until(()=>selected(2),'photo post at minimum size');
    await delay(650);wheel(-1);await until(()=>selected(3),'leave the photo post');
    await until(()=>js("!document.querySelector('#player3 video').paused && !document.querySelector('#player3 video').muted"),'native next video plays with sound');
    await js('window.appendCard()');
    await until(()=>js("document.querySelector('#one-column-item-4').getBoundingClientRect().height===651"),'newly loaded card keeps browsing geometry');
    await delay(650);wheel(-1);await until(()=>selected(4),'new photo post');
    await delay(650);wheel(1);await until(()=>selected(3),'previous native video');
    assert.equal(await js('window.hiddenClicks'),0,'enabled invisible buttons are not used');
    assert.equal(await js('window[Symbol.for("pip-browser.video-mode")].debugState().transition'),null);
    await wc.reload();
    await until(()=>selected(0),'restore video mode after reload at minimum size');
    await delay(650);wheel(-1);await until(()=>selected(1),'native navigation after reload at minimum size');
    await command('video');
    await until(async()=>Math.abs(await js('innerWidth')-win.contentView.children[0].getBounds().width)<3,'restore the native viewport');
    assert.equal(await js("[...document.querySelectorAll('article')].every(card=>card.style.height==='' && card.style.minHeight==='' && card.style.maxHeight==='' && card.style.boxSizing==='')"),true,'restore existing and dynamically added cards');
    console.log('TIKTOK LAYOUT OK: responsive cards, native visibility activation, paused/muted preload, hidden buttons, tiny video/photo navigation, dynamic cards, cleanup.');app.quit();
  }catch(error){if(js)console.error(await js("JSON.stringify({index:window.activeIndex,activations:window.activations,mode:window[Symbol.for('pip-browser.video-mode')]?.debugState(),cards:[...document.querySelectorAll('article')].map(e=>({id:e.id,rect:e.getBoundingClientRect().toJSON()}))})").catch(()=>''));console.error(error);app.exit(1);}
});
setTimeout(()=>app.exit(1),30000).unref();
