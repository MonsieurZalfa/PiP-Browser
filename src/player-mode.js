function findPlayer() {
  const host = location.hostname;
  const pinned = window[Symbol.for('pip-browser.video-mode')]?.pinnedPlayer?.();
  if (pinned) return pinned;
  const visibleArea = video => {
    const r = video.getBoundingClientRect();
    return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  };
  const visibleVideo = (root = document) => [...root.querySelectorAll('video')].filter(video => {
    const r = video.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && getComputedStyle(video).visibility !== 'hidden';
  }).sort((a, b) => Number(a.paused) - Number(b.paused) || visibleArea(b) - visibleArea(a))[0];
  if (/(^|\.)youtube\.com$/.test(host)) {
    const reel = document.querySelector('ytd-reel-video-renderer[is-active], ytd-reel-video-renderer[active]');
    if (location.pathname.startsWith('/shorts') || reel) {
      // Shorts can keep a shared player outside the active reel, and newer
      // layouts no longer use #movie_player. Always isolate a container.
      const shared = document.querySelector('#shorts-player video');
      const rect = shared?.getBoundingClientRect();
      // The frozen feed may extend beyond the narrower PiP viewport. Its shared
      // Shorts player remains authoritative even when its original slot is out
      // of view; a hidden classic #movie_player must never replace it.
      const video = (rect?.width > 0 && rect.height > 0 ? shared : null) || (reel && visibleVideo(reel)) || visibleVideo();
      return video?.closest('.html5-video-player, #movie_player') || video?.parentElement || null;
    }
    return document.querySelector('#movie_player video')?.closest('#movie_player') || null;
  }
  if (/(^|\.)tiktok\.com$/.test(host)) {
    // Judge cards against their scrolling viewport, not the much smaller PiP
    // viewport. Photo posts have no playable video and must remain selectable.
    const feed = document.querySelector('#column-list-container');
    const bounds = feed?.getBoundingClientRect();
    const cards = [...(feed || document).querySelectorAll(feed ? 'article' : 'article[id^="one-column-item-"], [data-e2e="recommend-list-item-container"]')];
    if (bounds && cards.length) {
      const overlap = card => { const r = card.getBoundingClientRect(); return Math.max(0, Math.min(r.bottom, bounds.bottom) - Math.max(r.top, bounds.top)); };
      const card = cards.filter(card => overlap(card) > 0).sort((a, b) => overlap(b) - overlap(a))[0];
      if (card) {
        const media = card.querySelector('[id^="media-card-"], [data-e2e="feed-video"], [data-e2e="image-mode-player"]') || card;
        const video = media.querySelector('video');
        const photos = [...media.querySelectorAll('img')].some(img => {
          const r = img.getBoundingClientRect();
          return r.width > 64 && r.height > 64 && (img.naturalWidth > 64 || !img.complete);
        });
        if (photos && !(video?.videoWidth > 1 && video?.videoHeight > 1)) return media;
        return video?.closest('.tiktok-web-player, .xgplayer-container') || (video ? video.parentElement : null);
      }
    }
    const photoPlayer = document.querySelector('[data-e2e="image-mode-player"], [data-e2e="photo-container"], [class*="DivPhotoModeContainer"]');
    if (photoPlayer?.querySelector('img')) return photoPlayer;
    const video = visibleVideo();
    return video?.closest('.tiktok-web-player, .xgplayer-container') || video?.parentElement || null;
  }
  if (/(^|\.)twitch\.tv$/.test(host)) {
    const video = [...document.querySelectorAll('video')].sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)[0];
    return video?.closest('[data-a-target="video-player"], .video-player') || document.querySelector('iframe[src*="player.twitch.tv"]') || null;
  }
  return null;
}

// This function is serialized into the remote page. It has no Electron access.
function setPlayerMode(enable, findPlayer) {
  const key = Symbol.for('pip-browser.video-mode');
  const describe = element => element ? { tag: element.tagName, id: element.id, card: element.closest?.('article')?.id } : null;
  const trace = (type, details) => { try { window[Symbol.for('pip-browser.video-diagnostics')]?.record(type, details); } catch { /* Diagnostics must not change playback. */ } };
  trace('mode.request', { enable });
  const existing = window[key];
  if (!enable) {
    existing?.stop();
    delete window[key];
    return;
  }
  if (existing) { existing.repair(); return; }
  if (!findPlayer()) throw new Error('Ouvre une vidéo compatible ou un diaporama TikTok avant d’activer ce mode.');

  let active = true;
  let saved = null;
  let timer = null;
  const tiktok = /(^|\.)tiktok\.com$/.test(location.hostname);
  const shortFeed = tiktok || /(^|\.)youtube\.com$/.test(location.hostname) && location.pathname.startsWith('/shorts');
  const frozen = new Map();
  let feedGeometry = null;
  let tiktokFeedGeometry = null;
  const tiktokCards = new Map();
  const tiktokCardHeights = {};
  const tiktokPageWidth = Math.max(640, innerWidth);
  let transition = null;
  let browserRequired = false;
  let wheelAmount = 0, wheelAt = 0, wheelDirection = 0, wheelLatched = false, navigationAt = -Infinity;
  let touch = null;
  let lastWheelTrace = 0;
  // The player must temporarily leave the top layer so the site's own feed can
  // advance. Keep an opaque surface underneath it throughout that handoff.
  const shield = shortFeed ? document.createElement('div') : null;
  const frame = shield ? document.createElement('canvas') : null;
  if (shield) {
    shield.setAttribute('data-pip-browser-shield', '');
    shield.setAttribute('popover', 'manual');
    shield.setAttribute('aria-hidden', 'true');
    shield.style.cssText = 'position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;border:0!important;padding:0!important;background:black!important;opacity:1!important;visibility:visible!important;pointer-events:auto!important;';
    frame.style.cssText = 'display:block!important;width:100%!important;height:100%!important;object-fit:contain!important;';
    shield.appendChild(frame);
  }
  function ensureShield() {
    if (!shield) return false;
    if (!shield.isConnected) document.documentElement.appendChild(shield);
    if (shield.matches(':popover-open')) return false;
    try { shield.showPopover(); return true; } catch { return false; }
  }
  function freeze(node, property, value) {
    if (!node) return;
    if (!frozen.has(node)) frozen.set(node, new Map());
    const properties = frozen.get(node);
    if (!properties.has(property)) properties.set(property, [node.style.getPropertyValue(property), node.style.getPropertyPriority(property)]);
    if (node.style.getPropertyValue(property) !== value || node.style.getPropertyPriority(property) !== 'important') node.style.setProperty(property, value, 'important');
  }
  function stabilizeTiktokFeed() {
    if (!tiktok) return;
    // Keep the site's desktop feed dimensions for its own navigation, observers
    // and lazy loading. Only the isolated media uses the tiny PiP viewport.
    freeze(document.documentElement, 'min-width', tiktokPageWidth + 'px');
    for (const node of [document.body, document.getElementById('app')]) if (node) {
      freeze(node, 'width', tiktokPageWidth + 'px');
      freeze(node, 'min-width', tiktokPageWidth + 'px');
    }
    const feed = document.getElementById('column-list-container');
    if (feed) {
      const rect = feed.getBoundingClientRect();
      tiktokFeedGeometry ??= { width: rect.width || tiktokPageWidth, height: Math.max(360, rect.height) };
      freeze(feed, 'width', tiktokFeedGeometry.width + 'px');
      freeze(feed, 'min-width', tiktokFeedGeometry.width + 'px');
      freeze(feed, 'max-width', tiktokFeedGeometry.width + 'px');
      freeze(feed, 'height', tiktokFeedGeometry.height + 'px');
      freeze(feed, 'min-height', tiktokFeedGeometry.height + 'px');
      freeze(feed, 'max-height', tiktokFeedGeometry.height + 'px');
      freeze(feed, 'position', 'fixed');
      freeze(feed, 'left', '0px');
      freeze(feed, 'top', '0px');
      freeze(feed, 'transform', 'none');
      freeze(feed, 'overflow-anchor', 'none');
      // TikTok uses viewport-height cards, including its unloaded placeholders.
      // Freezing just the scrollport lets a portrait resize stretch those cards
      // beyond that scrollport. Its visibility tracking then keeps the previous
      // post playing while the next (preloaded, paused) post is selected here.
      const initialCards = tiktokCards.size === 0;
      for (const card of feed.querySelectorAll('article')) {
        const kind = card.id || card.querySelector('video, [id^="media-card-"], [data-e2e="image-mode-player"]') ? 'media' : 'placeholder';
        let geometry = tiktokCards.get(card);
        if (!geometry || geometry.kind !== kind) {
          const measured = card.getBoundingClientRect().height;
          const height = (initialCards ? measured : tiktokCardHeights[kind]) || measured || tiktokFeedGeometry.height;
          if (measured > 0) tiktokCardHeights[kind] ??= measured;
          geometry = { kind, height };
          tiktokCards.set(card, geometry);
        }
        freeze(card, 'box-sizing', 'border-box');
        freeze(card, 'height', geometry.height + 'px');
        freeze(card, 'min-height', geometry.height + 'px');
        freeze(card, 'max-height', geometry.height + 'px');
      }
    }
  }
  stabilizeTiktokFeed();
  // Keep the hidden feed at its browsing dimensions while the PiP viewport
  // changes. Otherwise Shorts can snap to the next item on a resize.
  if (shortFeed && /(^|\.)youtube\.com$/.test(location.hostname)) {
    const slot = document.querySelector('ytd-shorts .reel-video-in-sequence-new');
    if (slot) feedGeometry = slot.getBoundingClientRect();
    for (const node of document.querySelectorAll('ytd-shorts #shorts-container, ytd-shorts .reel-video-in-sequence-new')) {
      const rect = node.getBoundingClientRect();
      if (rect.height > 0) {
        freeze(node, 'height', rect.height + 'px');
        freeze(node, 'width', rect.width + 'px');
      }
      freeze(node, 'overflow-anchor', 'none');
    }
  }
  const schedule = (delay = 0) => {
    if (!active || timer !== null) return;
    timer = setTimeout(() => { timer = null; repair(); }, typeof delay === 'number' ? delay : 0);
  };
  const resizeObserver = new ResizeObserver(schedule);
  function restore() {
    if (!saved) return;
    const { player, attribute, marker, photoMarker, media, wrappers, photoNodes } = saved;
    for (const [video, controls] of media) video.controls = controls;
    for (const [node, value] of wrappers) {
      if (value === null) node.removeAttribute('data-pip-browser-fill');
      else node.setAttribute('data-pip-browser-fill', value);
    }
    for (const [node, value] of photoNodes) {
      if (value === null) node.removeAttribute('data-pip-browser-photo-surface');
      else node.setAttribute('data-pip-browser-photo-surface', value);
    }
    if (photoMarker === null) player.removeAttribute('data-pip-browser-photo');
    else player.setAttribute('data-pip-browser-photo', photoMarker);
    saved = null;
    player.removeEventListener('toggle', schedule);
    resizeObserver.unobserve(player);
    if (player.matches(':popover-open')) player.hidePopover();
    if (attribute === null) player.removeAttribute('popover');
    else player.setAttribute('popover', attribute);
    if (marker === null) player.removeAttribute('data-pip-browser-player');
    else player.setAttribute('data-pip-browser-player', marker);
  }
  function blockingTiktokDialog() {
    if (!tiktok) return false;
    const media = saved?.player || findPlayer();
    return [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some(dialog => {
      const r = dialog.getBoundingClientRect();
      return !dialog.contains(media) && r.width > 0 && r.height > 0 && getComputedStyle(dialog).visibility !== 'hidden';
    });
  }
  function repair() {
    if (!active) return;
    if (blockingTiktokDialog()) {
      if (!browserRequired) trace('mode.browser-required', { player: describe(saved?.player) });
      browserRequired = true; return;
    }
    const shieldRaised = ensureShield();
    stabilizeTiktokFeed();
    if (feedGeometry?.height > 0) {
      // Newly appended Shorts must use the same slot size as the existing feed.
      for (const node of document.querySelectorAll('ytd-shorts .reel-video-in-sequence-new')) {
        freeze(node, 'height', feedGeometry.height + 'px');
        freeze(node, 'width', feedGeometry.width + 'px');
      }
    }
    const player = findPlayer();
    if (!player?.isConnected) {
      // Unsupported/loading cards must not lock all later navigation forever.
      if (transition && performance.now() - transition.at >= 5000) { trace('navigation.timeout-no-player', {}); transition = null; }
      else if (transition) schedule(50);
      return;
    }
    if (transition) {
      const video = player.querySelector('video');
      const image = tiktok ? player.querySelector('img') : null;
      const shorts = /(^|\.)youtube\.com$/.test(location.hostname) && location.pathname.startsWith('/shorts');
      const id = shorts ? location.pathname.split('/')[2] : null;
      const changed = player !== transition.player || video !== transition.video || video?.currentSrc !== transition.src || image !== transition.image || image?.currentSrc !== transition.imageSrc || location.href !== transition.url;
      let settled = changed;
      if (shorts && typeof player.getVideoData === 'function') {
        // YouTube updates the address before its shared player has switched
        // media. Do not uncover/reuse the old Short during that interval.
        try { settled = id !== transition.id && player.getVideoData()?.video_id === id && video?.readyState >= 2; }
        catch { settled = false; }
      }
      if (!settled && (location.href !== transition.url || performance.now() - transition.at < 5000)) {
        if (!transition.lastTrace || performance.now() - transition.lastTrace > 1000) {
          transition.lastTrace = performance.now();
          trace('navigation.wait', { elapsed: Math.round(performance.now() - transition.at), player: describe(player), changed, ready: video?.readyState, paused: video?.paused, muted: video?.muted, volume: video?.volume });
        }
        schedule(50); return;
      }
      trace('navigation.settled', { elapsed: Math.round(performance.now() - transition.at), player: describe(player), changed, paused: video?.paused, muted: video?.muted, volume: video?.volume });
      transition = null;
    }
    if (saved?.player !== player) {
      const selectedVideo = player.querySelector('video');
      trace('player.selected', { previous: describe(saved?.player), player: describe(player), paused: selectedVideo?.paused, muted: selectedVideo?.muted, ready: selectedVideo?.readyState });
      restore();
      saved = { player, attribute: player.getAttribute('popover'), marker: player.getAttribute('data-pip-browser-player'), photoMarker: player.getAttribute('data-pip-browser-photo'), media: new Map(), wrappers: new Map(), photoNodes: new Map() };
      saved.url = location.href;
      if (shortFeed) {
        const parent = player.parentElement;
        const rect = parent?.getBoundingClientRect();
        if (rect?.height > 0) {
          freeze(parent, 'height', rect.height + 'px');
          freeze(parent, 'width', rect.width + 'px');
        }
      }
      player.addEventListener('toggle', schedule);
      resizeObserver.observe(player);
    }
    const video = player.querySelector('video');
    const photos = tiktok && !(video?.videoWidth > 1 && video?.videoHeight > 1) ? [...player.querySelectorAll('img')].filter(img => {
      const r = img.getBoundingClientRect();
      return r.width > 64 && r.height > 64 && (img.naturalWidth > 64 || !img.complete);
    }) : [];
    if (photos.length) {
      if (!player.hasAttribute('data-pip-browser-photo')) player.setAttribute('data-pip-browser-photo', '');
      for (const img of photos) for (let node = img; node && node !== player; node = node.parentElement) {
        if (!saved.photoNodes.has(node)) saved.photoNodes.set(node, node.getAttribute('data-pip-browser-photo-surface'));
        if (!node.hasAttribute('data-pip-browser-photo-surface')) node.setAttribute('data-pip-browser-photo-surface', '');
      }
    } else if (saved.photoMarker === null) player.removeAttribute('data-pip-browser-photo');
    if (video) {
      if (!saved.media.has(video)) saved.media.set(video, video.controls);
      if (tiktok && !photos.length) video.controls = true;
      for (let node = photos.length ? null : video.parentElement; node && node !== player; node = node.parentElement) {
        if (!saved.wrappers.has(node)) saved.wrappers.set(node, node.getAttribute('data-pip-browser-fill'));
        if (!node.hasAttribute('data-pip-browser-fill')) node.setAttribute('data-pip-browser-fill', '');
      }
    }
    if (!player.hasAttribute('data-pip-browser-player')) player.setAttribute('data-pip-browser-player', '');
    if (player.getAttribute('popover') !== 'manual') player.setAttribute('popover', 'manual');
    // YouTube reparents/replaces its player at responsive breakpoints. Removing
    // a popover from the DOM closes it even if it is inserted again immediately.
    if (shieldRaised && player.matches(':popover-open')) player.hidePopover();
    if (!player.matches(':popover-open')) {
      try { player.showPopover(); } catch (error) { trace('popover.error', { name: error.name, player: describe(player) }); }
    }
    if (frame && player.matches(':popover-open')) { frame.width = 1; frame.height = 1; }
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['popover', 'hidden', 'is-active', 'active'] });
  window.addEventListener('resize', schedule);
  function tiktokScrollAction(direction) {
    if (!tiktok) return null;
    // A login/age dialog can disable all navigation. Do not scroll the feed
    // behind it; a photo viewer containing the current media is not a blocker.
    if (blockingTiktokDialog()) { browserRequired = true; return null; }
    const feed = document.getElementById('column-list-container');
    if (!feed) return null;
    const bounds = feed.getBoundingClientRect();
    const cards = [...feed.querySelectorAll('article')];
    const overlap = card => { const r = card.getBoundingClientRect(); return Math.max(0, Math.min(r.bottom, bounds.bottom) - Math.max(r.top, bounds.top)); };
    const current = cards.filter(card => overlap(card) > 0).sort((a, b) => overlap(b) - overlap(a))[0];
    const index = cards.indexOf(current);
    const target = index >= 0 ? cards[index + Math.sign(direction)] : null;
    trace('navigation.scroll-target', { current: describe(current), target: describe(target), index, count: cards.length, scrollTop: feed.scrollTop });
    if (!target) return null;
    return () => {
      const top = feed.scrollTop + target.getBoundingClientRect().top - feed.getBoundingClientRect().top;
      feed.scrollTo({ top, behavior: 'instant' });
    };
  }
  function navigate(direction) {
    if (!shortFeed || transition || performance.now() - navigationAt < 600) {
      trace('navigation.ignored', { direction, reason: !shortFeed ? 'not-feed' : transition ? 'transition' : 'cooldown' });
      return;
    }
    stabilizeTiktokFeed();
    const next = direction > 0;
    const button = /(^|\.)tiktok\.com$/.test(location.hostname)
      ? document.querySelector(`[data-e2e="feed-navigation-${next ? 'next' : 'prev'}"]`)
      : document.querySelector(`#navigation-button-${next ? 'down' : 'up'} button, ytd-shorts button[aria-label="${next ? 'Next video' : 'Previous video'}"], ytd-shorts button[aria-label="${next ? 'Vidéo suivante' : 'Vidéo précédente'}"]`);
    const buttonRect = button?.getBoundingClientRect();
    // TikTok keeps enabled desktop buttons in the DOM at responsive widths
    // where their handlers no longer advance the feed. Use its scrollport then.
    const useButton = button && !button.disabled && button.getAttribute('aria-disabled') !== 'true' &&
      (!tiktok || buttonRect.width > 0 && buttonRect.height > 0);
    const action = useButton ? () => button.click() : tiktokScrollAction(direction);
    if (!action) { trace('navigation.no-action', { direction, button: describe(button), disabled: button?.disabled, browserRequired }); return; }
    trace('navigation.request', { direction, action: useButton ? 'button' : 'scroll', player: describe(saved?.player) });
    navigationAt = performance.now();
    const video = saved?.player.querySelector('video');
    if (frame) {
      frame.width = 1; frame.height = 1;
      const photo = [...(saved?.player.querySelectorAll('img') || [])].find(img => {
        const r = img.getBoundingClientRect();
        return img.complete && img.naturalWidth > 64 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
      });
      const source = video?.readyState >= 2 && video.videoWidth && video.videoHeight ? video : photo;
      const width = source === video ? video?.videoWidth : photo?.naturalWidth;
      const height = source === video ? video?.videoHeight : photo?.naturalHeight;
      if (source && width && height) {
        const scale = Math.min(1, 1280 / Math.max(width, height));
        frame.width = Math.max(1, Math.round(width * scale));
        frame.height = Math.max(1, Math.round(height * scale));
        try { frame.getContext('2d').drawImage(source, 0, 0, frame.width, frame.height); }
        catch { frame.width = 1; frame.height = 1; }
      }
    }
    const image = tiktok ? saved?.player.querySelector('img') : null;
    transition = { player: saved?.player, video, src: video?.currentSrc, image, imageSrc: image?.currentSrc, url: location.href, id: location.pathname.split('/')[2], at: performance.now() };
    restore();
    action();
    schedule();
  }
  function wheel(event) {
    if (performance.now() - lastWheelTrace > 150) {
      lastWheelTrace = performance.now();
      trace('input.wheel', { deltaX: event.deltaX, deltaY: event.deltaY, deltaMode: event.deltaMode, ctrl: event.ctrlKey, latched: wheelLatched, target: describe(event.target) });
    }
    if (!shortFeed || event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const now = performance.now();
    if (now - wheelAt > 200 || Math.sign(event.deltaY) !== wheelDirection) { wheelAmount = 0; wheelLatched = false; }
    wheelAt = now;
    wheelDirection = Math.sign(event.deltaY);
    if (wheelLatched) return;
    wheelAmount += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
    if (Math.abs(wheelAmount) >= 45) { navigate(Math.sign(wheelAmount)); wheelAmount = 0; wheelLatched = true; }
  }
  function touchStart(event) { touch = shortFeed && event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null; }
  function touchMove(event) {
    if (!touch || event.touches.length !== 1) return;
    const dx = event.touches[0].clientX - touch.x, dy = event.touches[0].clientY - touch.y;
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) event.preventDefault();
  }
  function touchEnd(event) {
    if (!touch) return;
    const point = event.changedTouches[0], dx = point.clientX - touch.x, dy = point.clientY - touch.y;
    touch = null;
    if (Math.abs(dy) >= 60 && Math.abs(dy) > Math.abs(dx)) { event.preventDefault(); event.stopImmediatePropagation(); navigate(dy < 0 ? 1 : -1); }
  }
  function touchCancel() { touch = null; }
  window.addEventListener('wheel', wheel, { capture: true, passive: false });
  window.addEventListener('touchstart', touchStart, { capture: true, passive: true });
  window.addEventListener('touchmove', touchMove, { capture: true, passive: false });
  window.addEventListener('touchend', touchEnd, { capture: true, passive: false });
  window.addEventListener('touchcancel', touchCancel, true);
  window[key] = {
    repair,
    requiresBrowser: () => browserRequired,
    debugState: () => ({ active, tiktok, shortFeed, player: describe(saved?.player), browserRequired,
      transition: transition ? { elapsed: Math.round(performance.now() - transition.at), from: describe(transition.player) } : null,
      wheel: { amount: wheelAmount, latched: wheelLatched, direction: wheelDirection },
      navigationElapsed: Number.isFinite(navigationAt) ? Math.round(performance.now() - navigationAt) : null,
      feedGeometry: tiktokFeedGeometry || (feedGeometry ? { width: feedGeometry.width, height: feedGeometry.height } : null) }),
    video: () => saved?.player.querySelector('video'),
    photoRatio: () => {
      if (!saved?.player.hasAttribute('data-pip-browser-photo')) return null;
      const img = saved.player.querySelector('img[data-pip-browser-photo-surface]');
      const ratio = img?.naturalWidth && img?.naturalHeight ? img.naturalWidth / img.naturalHeight : null;
      return ratio > 0 && ratio < 1 ? ratio : 9 / 16;
    },
    pinnedPlayer: () => {
      // TikTok keeps the home URL while its selected card changes. Once the
      // feed has a stable viewport, its scroll position is authoritative.
      if (tiktok && document.getElementById('column-list-container')) return null;
      const reel = document.querySelector('ytd-reel-video-renderer[is-active], ytd-reel-video-renderer[active]');
      if (reel?.querySelector('video') && !reel.contains(saved?.player)) return null;
      return shortFeed && !transition && saved?.url === location.href && saved.player.isConnected && !saved.player.querySelector('video')?.ended ? saved.player : null;
    },
    stop() {
      trace('mode.stop', { player: describe(saved?.player) });
      active = false;
      clearTimeout(timer);
      observer.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('wheel', wheel, true);
      window.removeEventListener('touchstart', touchStart, true);
      window.removeEventListener('touchmove', touchMove, true);
      window.removeEventListener('touchend', touchEnd, true);
      window.removeEventListener('touchcancel', touchCancel, true);
      restore();
      shield?.remove();
      for (const [node, properties] of frozen) for (const [property, [value, priority]] of properties) {
        if (value) node.style.setProperty(property, value, priority);
        else node.style.removeProperty(property);
      }
    },
  };
  trace('mode.started', { tiktok, shortFeed, viewport: { width: innerWidth, height: innerHeight } });
  repair();
}

module.exports = { setPlayerMode, findPlayer };
