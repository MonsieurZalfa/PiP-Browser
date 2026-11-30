// Opt-in, bounded diagnostics. Reports are copied only by a local UI command.
function cleanUrl(value) {
  try { const url = new URL(value); url.username = ''; url.password = ''; url.search = ''; url.hash = ''; return url.href.slice(0, 300); }
  catch { return String(value || '').slice(0, 300); }
}

function sanitize(value, depth = 0) {
  if (depth > 6) return '[truncated]';
  if (typeof value === 'string') return /^(https?|blob):/i.test(value) ? cleanUrl(value) : value.slice(0, 300);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 12).map(item => sanitize(item, depth + 1));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 32)
    .filter(([key]) => !/cookie|token|password|secret|authorization|credential/i.test(key))
    .map(([key, item]) => [key.slice(0, 80), sanitize(item, depth + 1)]));
  return null;
}

function createVideoDiagnostics() {
  let enabled = false, startedAt = Date.now(), dropped = 0, lastSnapshotAt = 0, latest = null, latestAt = null;
  const events = [];
  function record(type, details, at = Date.now()) {
    if (!enabled) return;
    events.push({ ms: Math.max(0, (Number.isFinite(at) ? at : Date.now()) - startedAt), type: String(type).slice(0, 80), details: sanitize(details) });
    while (events.length > 160) { events.shift(); dropped++; }
  }
  function clear() { events.length = 0; dropped = 0; latest = null; latestAt = null; lastSnapshotAt = 0; startedAt = Date.now(); }
  return {
    get enabled() { return enabled; },
    get hasData() { return events.length > 0; },
    start() { clear(); enabled = true; record('diagnostic.start', {}); },
    stop() { record('diagnostic.stop', {}); enabled = false; },
    clear,
    record,
    ingest(packet) {
      if (!enabled || !packet || typeof packet !== 'object') return;
      if (Array.isArray(packet.events)) for (const event of packet.events.slice(-100)) {
        if (event && typeof event.type === 'string') record(event.type, event.details, event.at);
      }
      if (Number.isFinite(packet.dropped)) dropped += Math.max(0, packet.dropped);
      if (packet.snapshot && typeof packet.snapshot === 'object') {
        latest = sanitize(packet.snapshot);
        latestAt = new Date().toISOString();
        if (Date.now() - lastSnapshotAt >= 2000) { lastSnapshotAt = Date.now(); record('page.snapshot', latest); }
      }
    },
    report(environment) {
      const data = { format: 'pip-browser-video-diagnostic-v1', startedAt: new Date(startedAt).toISOString(), exportedAt: new Date().toISOString(), enabled, environment: sanitize(environment), latestAt, latest, droppedEvents: dropped, events: [...events] };
      let text = JSON.stringify(data, null, 2);
      while (text.length > 64000 && data.events.length) { data.events.shift(); data.droppedEvents++; text = JSON.stringify(data, null, 2); }
      return text;
    },
  };
}

// Serialized into the remote page. No Electron, file or clipboard access.
function installPageDiagnostics(enable) {
  const key = Symbol.for('pip-browser.video-diagnostics');
  if (!enable) { window[key]?.stop(); delete window[key]; return; }
  if (window[key]) return;
  let events = [], dropped = 0;
  const clean = value => { try { const u = new URL(value); u.username = ''; u.password = ''; u.search = ''; u.hash = ''; return u.href.slice(0, 300); } catch { return ''; } };
  const node = element => element ? { tag: element.tagName, id: element.id?.slice(0, 100), role: element.getAttribute?.('data-e2e')?.slice(0, 100) } : null;
  const rect = element => {
    const r = element?.getBoundingClientRect();
    return r ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null;
  };
  const media = video => {
    const style = getComputedStyle(video);
    return { node: node(video), card: node(video.closest('article')), paused: video.paused, muted: video.muted, defaultMuted: video.defaultMuted, volume: video.volume,
      time: Math.round(video.currentTime * 100) / 100, duration: Number.isFinite(video.duration) ? Math.round(video.duration) : null,
      ready: video.readyState, network: video.networkState, ended: video.ended, error: video.error?.code || null,
      width: video.videoWidth || 0, height: video.videoHeight || 0, source: clean(video.currentSrc), rect: rect(video),
      display: style.display, visibility: style.visibility, opacity: style.opacity, pointerEvents: style.pointerEvents };
  };
  function record(type, details) {
    events.push({ at: Date.now(), type, details });
    while (events.length > 100) { events.shift(); dropped++; }
  }
  function snapshot() {
    const mode = window[Symbol.for('pip-browser.video-mode')];
    const player = document.querySelector('[data-pip-browser-player]');
    const feed = document.getElementById('column-list-container') || document.getElementById('shorts-container');
    const selected = player?.querySelector('video');
    const videos = [...new Set([selected, ...document.querySelectorAll('video')].filter(Boolean))].slice(0, 4);
    const cards = feed ? [...feed.querySelectorAll('article, .reel-video-in-sequence-new')].sort((a, b) => Math.abs(a.getBoundingClientRect().top - feed.getBoundingClientRect().top) - Math.abs(b.getBoundingClientRect().top - feed.getBoundingClientRect().top)).slice(0, 5) : [];
    return { url: clean(location.href), viewport: { width: innerWidth, height: innerHeight }, visibility: document.visibilityState, focus: document.hasFocus(), activation: { active: navigator.userActivation?.isActive, ever: navigator.userActivation?.hasBeenActive },
      mode: mode?.debugState?.() || null, player: { node: node(player), open: player?.matches(':popover-open') || false, photo: player?.hasAttribute('data-pip-browser-photo') || false, rect: rect(player) },
      top: node(document.elementFromPoint(innerWidth / 2, innerHeight / 2)), shield: Boolean(document.querySelector('[data-pip-browser-shield]:popover-open')),
      feed: feed ? { node: node(feed), rect: rect(feed), scrollTop: Math.round(feed.scrollTop), scrollHeight: feed.scrollHeight, clientHeight: feed.clientHeight } : null,
      cards: cards.map(card => ({ node: node(card), rect: rect(card), videos: card.querySelectorAll('video').length, images: card.querySelectorAll('img').length })),
      videos: videos.map(media),
      audio: [...document.querySelectorAll('audio')].slice(0, 2).map(media),
      photos: [...(player?.querySelectorAll('img') || [])].filter(img => img.naturalWidth > 64).slice(0, 2).map(img => ({ source: clean(img.currentSrc), complete: img.complete, width: img.naturalWidth, height: img.naturalHeight, rect: rect(img) })),
      navigation: [...document.querySelectorAll('[data-e2e^="feed-navigation"], #navigation-button-down button, #navigation-button-up button')].slice(0, 4).map(button => ({ node: node(button), disabled: Boolean(button.disabled), ariaDisabled: button.getAttribute('aria-disabled'), rect: rect(button) })),
      dialogs: [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].slice(0, 4).map(dialog => ({ node: node(dialog), rect: rect(dialog), containsPlayer: dialog.contains(player), visibility: getComputedStyle(dialog).visibility })) };
  }
  const types = ['play', 'playing', 'pause', 'volumechange', 'waiting', 'stalled', 'loadedmetadata', 'emptied', 'ended', 'error'];
  function onMedia(event) { if (event.target instanceof HTMLMediaElement) record('media.' + event.type, media(event.target)); }
  function onError(event) { record('page.error', { name: event.error?.name || 'Error', file: clean(event.filename), line: event.lineno, column: event.colno }); }
  function onRejection(event) { record('page.rejection', { name: event.reason?.name || typeof event.reason }); }
  for (const type of types) window.addEventListener(type, onMedia, true);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  window[key] = {
    record,
    drain() { const packet = { events, dropped, snapshot: snapshot() }; events = []; dropped = 0; return packet; },
    stop() {
      for (const type of types) window.removeEventListener(type, onMedia, true);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      events = [];
    },
  };
  record('page.attach', { url: clean(location.href) });
}

module.exports = { createVideoDiagnostics, installPageDiagnostics };
