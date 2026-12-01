const { app, BrowserWindow, WebContentsView, ipcMain, globalShortcut, Menu, Tray, screen, dialog, session, shell, safeStorage, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { BAR_HEIGHT, FRAME_MARGIN, chromeHeight, minimumWidth, normalizeUrl, heightForWidth, constrainResize, sanitizeSavedWindow } = require('./core');
const { setPlayerMode, findPlayer } = require('./player-mode');
const { createRightGesture } = require('./native-gestures');
const { createUpdateManager } = require('./updates');
const { createSyncManager, createFileStorage } = require('./sync');
const { parseYoutubeVideo, watchUrl, sanitizeSyncSettings } = require('./sync-core');
const { createBookmarkStore } = require('./bookmarks');
const { createVideoDiagnostics, installPageDiagnostics } = require('./video-diagnostics');
const { ACCENTS, DEFAULT_ACCENT, loadAppearance, faviconFromPage } = require('./studio-appearance');
const { createStudioPanel } = require('./studio-panel');

const windows = new Map();
const favicons = new Map();
const shortcuts = {};
let updateManager, syncManager, bookmarkStore, appearance, syncWin = null, syncTargetId = null;
let updateWin = null;
let tray, lastActive, saveTimer, quitting = false, gameMode = false, allHidden = false;
const shellFile = path.join(__dirname, 'index.html');
const windowIcon = path.join(__dirname, '../assets/icon.ico');
const installedAppId = 'fr.pipbrowser.desktop'; // Same ID as the Windows installer.
// Explorer associates taskbar icons and shortcuts with this identity.
const windowsAppId = app.isPackaged ? installedAppId : `${installedAppId}.Development`;
const isYoutube = url => { try { return /(^|\.)youtube\.com$/.test(new URL(url).hostname); } catch { return false; } };
const isTwitch = url => { try { return /(^|\.)twitch\.tv$/.test(new URL(url).hostname); } catch { return false; } };
const isTiktok = url => { try { return /(^|\.)tiktok\.com$/.test(new URL(url).hostname); } catch { return false; } };
const supportsVideo = url => isYoutube(url) || isTwitch(url) || isTiktok(url);
const playerCode = enable => '(' + setPlayerMode.toString() + ')(' + JSON.stringify(enable) + ', ' + findPlayer.toString() + ')';
const videoCSS = `
  html:has([data-pip-browser-player]:popover-open), html:has([data-pip-browser-player]:popover-open) body,
  html:has([data-pip-browser-shield]:popover-open), html:has([data-pip-browser-shield]:popover-open) body { overflow: hidden !important; }
  [data-pip-browser-player][popover]:popover-open {
    position: fixed !important; inset: 0 !important; margin: 0 !important;
    width: 100vw !important; height: 100vh !important;
    max-width: none !important; max-height: none !important;
    border: 0 !important; padding: 0 !important; transform: none !important;
    background: black !important; overflow: hidden !important;
    display: block !important; opacity: 1 !important; visibility: visible !important;
    pointer-events: auto !important;
  }
  [data-pip-browser-player]:popover-open::backdrop { background: black; }
  [data-pip-browser-player]:popover-open .html5-video-container,
  [data-pip-browser-player]:popover-open .video-player__container,
  [data-pip-browser-player]:popover-open .video-ref {
    position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; max-height: none !important; max-width: none !important;
  }
  [data-pip-browser-player]:popover-open [data-pip-browser-fill] {
    position: absolute !important; inset: 0 !important; margin: 0 !important;
    width: 100% !important; height: 100% !important;
    max-width: none !important; max-height: none !important;
    transform: none !important; opacity: 1 !important; visibility: visible !important;
  }
  [data-pip-browser-player]:popover-open video,
  video[data-pip-browser-player]:popover-open {
    width: 100% !important; height: 100% !important;
    left: 0 !important; top: 0 !important; object-fit: contain !important;
    position: absolute !important; transform: none !important;
    max-width: none !important; max-height: none !important;
    opacity: 1 !important; visibility: visible !important;
  }
  [data-pip-browser-player]:popover-open tt-vod-sr-wrap { display: none !important; }
  [data-pip-browser-player].tiktok-web-player:popover-open canvas,
  [data-pip-browser-player].xgplayer-container:popover-open canvas { display: none !important; }
  [data-pip-browser-player].tiktok-web-player:popover-open video,
  [data-pip-browser-player].xgplayer-container:popover-open video { display: block !important; pointer-events: auto !important; }
  [data-pip-browser-player][data-pip-browser-photo]:popover-open [data-pip-browser-photo-surface] {
    width: 100% !important; height: 100% !important; max-height: none !important;
  }
  [data-pip-browser-player][data-pip-browser-photo]:popover-open img[data-pip-browser-photo-surface] {
    width: 100% !important; height: 100% !important;
    min-width: 0 !important; min-height: 0 !important;
    max-width: 100% !important; max-height: 100% !important; object-fit: contain !important;
  }
`;

function statePath() { return path.join(app.getPath('userData'), 'windows.json'); }
function persist() {
  clearTimeout(saveTimer);
  try {
    const states = [...windows.values()].map(({ win, state, view, beforeGameCompact, size }) => ({
      ...state, ...win.getBounds(), width: size.width, compact: beforeGameCompact ?? state.compact, url: view.webContents.getURL() || state.url,
    }));
    fs.writeFileSync(`${statePath()}.tmp`, JSON.stringify(states, null, 2));
    fs.renameSync(`${statePath()}.tmp`, statePath());
  } catch (error) { console.error('Sauvegarde impossible :', error.message); }
}
function scheduleSave() { if (!quitting) { clearTimeout(saveTimer); saveTimer = setTimeout(persist, 350); } }
function browserState(record) {
  const wc = record.view.webContents;
  return {
    ...record.state,
    url: wc.getURL() || record.state.url,
    title: wc.getTitle(),
    favicon: favicons.get(wc.getURL()),
    loading: wc.isLoadingMainFrame(),
    gameMode,
    accent: appearance.accent,
    bookmarked: bookmarkStore?.has(wc.getURL()) || false,
    canBookmark: (() => { try { normalizeUrl(wc.getURL()); return true; } catch { return false; } })(),
    canGoBack: wc.navigationHistory.canGoBack(),
    youtube: isYoutube(wc.getURL()),
    videoSupported: supportsVideo(wc.getURL()),
    aspectRatio: record.aspectRatio || 16 / 9,
    diagnostics: { enabled: record.diagnostics.enabled, hasData: record.diagnostics.hasData },
    shortcuts,
    updates: updateManager?.state,
    sync: { enabled: Boolean(syncManager?.state.enabled), active: record.win.id === syncTargetId, inRoom: Boolean(syncManager?.state.room) },
  };
}
function update(record) {
  if (record.win.isDestroyed()) return;
  record.win.webContents.send('pip:state', browserState(record));
  record.panel.update();
}
function layout(record) {
  const [width, height] = record.win.getContentSize();
  const top = record.state.compact ? FRAME_MARGIN : BAR_HEIGHT;
  // Fractional Windows display scaling can round native client bounds by 1–2 px.
  // Fit the browser view to the current media ratio inside those bounds.
  const ratio = record.aspectRatio || 16 / 9;
  const videoWidth = Math.max(1, Math.min(width - FRAME_MARGIN * 2, Math.floor(Math.max(1, height - chromeHeight(record.state.compact)) * ratio)));
  const videoHeight = Math.round(videoWidth / ratio);
  record.view.setBounds({ x: Math.floor((width - videoWidth) / 2), y: top, width: videoWidth, height: videoHeight });
  if (record.compactCorners !== record.state.compact) {
    record.compactCorners = record.state.compact;
    record.view.setBorderRadius(record.state.compact ? 0 : 8);
  }
  const wc = record.view.webContents;
  if (!wc.isDestroyed() && record.state.videoOnly && isTiktok(wc.getURL())) {
    // Preserve the browser viewport used by TikTok's visibility observers, not
    // just CSS widths. An overflowing desktop feed is clipped by the actual
    // viewport at small sizes, so its next post never becomes active. Scale a
    // per-view desktop viewport into this window without changing site zoom
    // (which Electron shares between windows of the same origin).
    const virtualWidth = Math.max(videoWidth, record.tiktokViewportWidth || 640);
    const scale = videoWidth / virtualWidth;
    const viewport = { width: virtualWidth, height: Math.round(videoHeight / scale), scale };
    if (JSON.stringify(record.tiktokViewport) !== JSON.stringify(viewport)) {
      wc.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: { width: 0, height: 0 }, viewPosition: { x: 0, y: 0 },
        deviceScaleFactor: 0, viewSize: { width: viewport.width, height: viewport.height }, scale });
      record.tiktokViewport = viewport;
    }
  } else if (!wc.isDestroyed() && record.tiktokViewport) {
    wc.disableDeviceEmulation();
    delete record.tiktokViewport;
    delete record.tiktokViewportWidth;
  }
}
function setWidth(record, requested) {
  const work = screen.getDisplayMatching(record.win.getBounds()).workArea;
  const chrome = chromeHeight(record.state.compact);
  const maxWidth = Math.min(work.width, Math.floor((work.height - chrome) * (record.aspectRatio || 16 / 9)) + FRAME_MARGIN * 2);
  const minWidth = minimumWidth(record.state.compact, record.state.videoOnly);
  const width = Math.round(Math.max(minWidth, Math.min(requested, maxWidth)));
  // On small/high-DPI displays retain room for the toolbar and fit the video
  // inside the remaining height, even when the minimum width is wider than it.
  record.win.setMinimumSize(minWidth, Math.min(work.height, heightForWidth(minWidth, record.state.compact, record.aspectRatio)));
  record.size = { width, height: Math.min(work.height, heightForWidth(width, record.state.compact, record.aspectRatio)) };
  record.win.setContentSize(record.size.width, record.size.height);
  layout(record);
  scheduleSave();
}
function resizeWindow(record, point) {
  const start = record.resizeStart;
  if (!start || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  const proposed = {
    ...start.bounds,
    width: start.bounds.width + (start.edge.includes('left') ? -dx : dx),
    height: start.bounds.height + (start.edge.includes('top') ? -dy : dy),
  };
  const next = constrainResize(start.bounds, proposed, start.edge, record.state.compact, record.aspectRatio, record.state.videoOnly);
  record.size = { width: next.width, height: next.height };
  // Each move is calculated from the pointer-down bounds, never from a rounded
  // intermediate Windows rectangle. This also allows reversing a drag to shrink.
  record.win.setBounds(next);
}
function startMove(record, point) {
  if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) record.moveStart = { ...point, bounds: { ...record.win.getBounds(), ...record.size } };
}
function moveWindow(record, point) {
  if (!record.moveStart || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  const start = record.moveStart;
  // Preserve the requested size instead of reusing rounded Windows bounds.
  record.win.setBounds({ ...start.bounds, x: Math.round(start.bounds.x + point.x - start.x), y: Math.round(start.bounds.y + point.y - start.y) });
}
function setCompact(record, compact) {
  if (compact) record.panel.close();
  if (record.state.compact && record.state.videoOnly && !compact) record.compactVideoWidth = record.size.width;
  record.state.compact = compact;
  const width = compact && record.state.videoOnly ? (record.compactVideoWidth ?? record.size.width) : record.size.width;
  if (compact || !record.state.videoOnly) delete record.compactVideoWidth;
  setWidth(record, width);
  update(record);
  scheduleSave();
}
async function refreshAspectRatio(record) {
  const wc = record.view.webContents;
  if (record.readingRatio || wc.isDestroyed() || record.win.isDestroyed()) return;
  record.readingRatio = true;
  let requiresBrowser = false;
  try {
    const enabled = record.state.videoOnly && supportsVideo(wc.getURL());
    const measured = enabled ? await wc.executeJavaScript(`(() => {
      const mode = window[Symbol.for('pip-browser.video-mode')];
      mode?.repair();
      if (mode?.requiresBrowser?.()) return 'browser-required';
      const video = mode?.video();
      const ratio = mode?.photoRatio?.() ?? (video?.videoWidth && video?.videoHeight ? video.videoWidth / video.videoHeight : null);
      const shorts = /(^|\\.)youtube\\.com$/.test(location.hostname) && location.pathname.startsWith('/shorts');
      return shorts ? 9 / 16 : ratio;
    })()`) : 16 / 9;
    if (record.win.isDestroyed()) return;
    if (measured === 'browser-required') { requiresBrowser = true; return; }
    if (enabled && measured === null) return;
    const ratio = Number.isFinite(measured) && measured >= .25 && measured < 1 ? measured : 16 / 9;
    if (enabled !== Boolean(record.state.videoOnly && supportsVideo(wc.getURL()))) return;
    if (Math.abs(ratio - (record.aspectRatio || 16 / 9)) < .001) return;
    if (ratio < 1 && !record.landscapeWidth) record.landscapeWidth = record.size.width;
    record.aspectRatio = ratio;
    const width = ratio >= 1 ? (record.landscapeWidth || record.size.width) : record.size.width;
    if (ratio >= 1) delete record.landscapeWidth;
    setWidth(record, width);
    const work = screen.getDisplayMatching(record.win.getBounds()).workArea;
    const bounds = record.win.getBounds();
    record.win.setPosition(Math.round(Math.max(work.x, Math.min(bounds.x, work.x + work.width - bounds.width))), Math.round(Math.max(work.y, Math.min(bounds.y, work.y + work.height - bounds.height))));
    update(record);
  } catch { /* Navigation may destroy the execution context before metadata arrives. */ }
  finally {
    record.readingRatio = false;
    if (requiresBrowser && !record.browserRestore && !record.win.isDestroyed()) {
      record.browserRestore = queueModeChange(record, async () => {
        if (record.win.isDestroyed() || !record.state.videoOnly) return;
        record.state.videoOnly = false;
        await applyVideo(record);
        setCompact(record, false);
      }).catch(error => console.warn('Fenêtre TikTok :', error.message)).finally(() => { record.browserRestore = null; });
    }
  }
}
async function applyVideo(record) {
  const wc = record.view.webContents;
  const enable = record.state.videoOnly && supportsVideo(wc.getURL());
  try {
    // The browser top layer escapes YouTube's ancestor clipping/compositing
    // contexts without moving the player node or recreating its video surface.
    if (enable && !record.cssKey) record.cssKey = await wc.insertCSS(videoCSS);
    if (enable && isTiktok(wc.getURL()) && !record.tiktokViewportWidth) {
      record.tiktokViewportWidth = await wc.executeJavaScript('Math.max(640, innerWidth)');
    }
    await wc.executeJavaScript(playerCode(enable), true);
    await refreshAspectRatio(record);
    setWidth(record, record.size.width);
    if (!enable && record.cssKey) { await wc.removeInsertedCSS(record.cssKey); record.cssKey = null; }
  } catch (error) {
    await wc.executeJavaScript(playerCode(false)).catch(() => {});
    if (record.cssKey) { await wc.removeInsertedCSS(record.cssKey).catch(() => {}); record.cssKey = null; }
    record.state.videoOnly = false;
    setWidth(record, record.size.width);
    update(record);
    throw error;
  }
}
function queueModeChange(record, change) {
  const task = (record.modeTask || Promise.resolve()).then(change);
  record.modeTask = task.catch(() => {});
  return task;
}

const diagnosticPageCode = `(() => { (${installPageDiagnostics.toString()})(true); return window[Symbol.for('pip-browser.video-diagnostics')].drain(); })()`;
const stopDiagnosticPageCode = `(${installPageDiagnostics.toString()})(false)`;
async function stopVideoDiagnosticPage(record) {
  if (record.view.webContents.isDestroyed()) return;
  let timeout;
  try {
    await Promise.race([record.view.webContents.executeJavaScript(stopDiagnosticPageCode).catch(() => {}), new Promise(resolve => { timeout = setTimeout(resolve, 1500); })]);
  } finally { clearTimeout(timeout); }
}
async function captureVideoDiagnostic(record) {
  if (!record.diagnostics.enabled || record.view.webContents.isDestroyed()) return;
  if (!record.diagnosticCapture) {
    record.diagnosticCapture = record.view.webContents.executeJavaScript(diagnosticPageCode)
      .then(packet => record.diagnostics.ingest(packet))
      .catch(error => record.diagnostics.record('capture.error', { name: error.name }))
      .finally(() => { record.diagnosticCapture = null; });
  }
  let timeout;
  try {
    await Promise.race([record.diagnosticCapture, new Promise(resolve => {
      timeout = setTimeout(() => { record.diagnostics.record('capture.pending', {}); resolve(); }, 1500);
    })]);
  } finally { clearTimeout(timeout); }
}
async function toggleVideoDiagnostic(record) {
  if (record.diagnostics.enabled) {
    await captureVideoDiagnostic(record);
    record.diagnostics.stop();
    await stopVideoDiagnosticPage(record);
  } else {
    record.diagnostics.start();
    await captureVideoDiagnostic(record);
  }
  update(record); rebuildMenu();
}
async function copyVideoDiagnostic(record) {
  if (!record.diagnostics.enabled && !record.diagnostics.hasData) return { error: 'Active le diagnostic avant de copier un rapport.' };
  await captureVideoDiagnostic(record);
  const report = record.diagnostics.report({ appVersion: app.getVersion(), electron: process.versions.electron, platform: process.platform,
    window: { id: record.win.id, bounds: record.win.getBounds(), size: record.size, viewBounds: record.view.getBounds(), tiktokViewport: record.tiktokViewport || null, compact: record.state.compact, videoOnly: record.state.videoOnly, aspectRatio: record.aspectRatio, gameMode },
    url: record.view.webContents.getURL(), capturePending: Boolean(record.diagnosticCapture) });
  clipboard.writeText(report);
  return { copied: true };
}
async function clearVideoDiagnostic(record) {
  if (record.diagnostics.enabled) await stopVideoDiagnosticPage(record);
  record.diagnostics.clear();
  await captureVideoDiagnostic(record);
  update(record);
  rebuildMenu();
}
function videoDiagnosticMenu(record) {
  if (!record) return [{ label: 'Aucune fenêtre active', enabled: false }];
  const run = action => () => action().catch(error => console.warn('Diagnostic vidéo :', error.message));
  return [
    { label: 'Activer le diagnostic vidéo', type: 'checkbox', checked: record.diagnostics.enabled, click: run(() => toggleVideoDiagnostic(record)) },
    { label: 'Copier le rapport de diagnostic', enabled: record.diagnostics.enabled || record.diagnostics.hasData, click: run(() => copyVideoDiagnostic(record)) },
    { label: 'Effacer le rapport', enabled: record.diagnostics.hasData, click: run(() => clearVideoDiagnostic(record)) },
  ];
}
function toggleVideoCompact(record) {
  return queueModeChange(record, async () => {
    if (gameMode) return;
    const wc = record.view.webContents;
    const hasPlayer = supportsVideo(wc.getURL()) && await wc.executeJavaScript('Boolean((' + findPlayer.toString() + ')())');
    if (!hasPlayer) {
      if (record.state.videoOnly) { record.state.videoOnly = false; await applyVideo(record); }
      setCompact(record, !record.state.compact);
      return;
    }
    const enable = !(record.state.videoOnly && record.state.compact);
    record.state.videoOnly = enable;
    await applyVideo(record);
    setCompact(record, enable);
    update(record);
    scheduleSave();
  });
}
function applyPinned(record) {
  const pinned = gameMode || record.state.pinned;
  record.win.setAlwaysOnTop(pinned, pinned ? 'screen-saver' : 'normal');
}
function setGame(enabled) {
  gameMode = enabled;
  for (const record of windows.values()) {
    if (enabled) {
      record.beforeGameCompact = record.state.compact;
      setCompact(record, true);
    } else if (record.beforeGameCompact !== undefined) {
      setCompact(record, record.beforeGameCompact);
      delete record.beforeGameCompact;
    }
    record.win.setIgnoreMouseEvents(enabled);
    record.win.setFocusable(!enabled);
    applyPinned(record);
  }
  rebuildMenu();
}
function toggleWindows() {
  allHidden = !allHidden;
  for (const record of windows.values()) {
    delete record.moveStart;
    delete record.resizeStart;
    if (allHidden) record.win.hide();
    else record.win.showInactive();
  }
  rebuildMenu();
}
function recover() {
  allHidden = false;
  if (gameMode) setGame(false);
  let offset = 0;
  for (const record of windows.values()) {
    const work = screen.getPrimaryDisplay().workArea;
    record.win.setOpacity(1);
    record.state.opacity = 1;
    setCompact(record, false);
    setWidth(record, 640);
    record.win.setPosition(work.x + 30 + offset, work.y + 30 + offset);
    record.win.showInactive();
    offset += 35;
  }
  scheduleSave();
  rebuildMenu();
}
function targetWindow() { return windows.get(lastActive) || windows.values().next().value; }
function shortcutLabel(name) { return shortcuts[name] ? ` (${shortcuts[name]})` : ' (menu uniquement)'; }
function changeBookmarks(action, record) {
  try {
    action();
    for (const item of windows.values()) update(item);
    rebuildMenu();
  } catch (error) {
    dialog.showMessageBox(record.win, { type: 'error', message: error.message });
  }
}
function openBookmark(record, url, newWindow = false) {
  if (!bookmarkStore.has(url)) return;
  if (newWindow) { createWindow({ url }); return; }
  if (!record || record.win.isDestroyed()) return;
  record.state.url = normalizeUrl(url);
  record.view.webContents.loadURL(record.state.url).catch(() => {});
  scheduleSave();
}
function bookmarkMenu(record) {
  const items = bookmarkStore?.list() || [];
  return items.length ? items.map(item => ({
    label: item.title.replace(/&/g, '&&'),
    sublabel: item.url,
    submenu: [
      { label: 'Ouvrir dans cette fenêtre', enabled: Boolean(record), click: () => openBookmark(record, item.url) },
      { label: 'Ouvrir dans une nouvelle fenêtre', click: () => openBookmark(record, item.url, true) },
      { type: 'separator' },
      { label: 'Supprimer ce favori', click: () => {
        const target = record && !record.win.isDestroyed() ? record : targetWindow();
        if (target) changeBookmarks(() => bookmarkStore.remove(item.url), target);
      } },
    ],
  })) : [{ label: 'Aucun favori - utilise l’étoile pour ajouter une page', enabled: false }];
}
function rebuildMenu() {
  if (!tray) return;
  tray.setToolTip(`PiP Browser${gameMode ? ' - mode jeu' : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Nouvelle fenêtre${shortcutLabel('new')}`, click: () => createWindow() },
    { label: `${allHidden ? 'Afficher' : 'Masquer'} toutes les fenêtres${shortcutLabel('visibility')}`, click: toggleWindows },
    { label: `Mode jeu - clics traversants${shortcutLabel('game')}`, type: 'checkbox', checked: gameMode, click: () => setGame(!gameMode) },
    { label: `Afficher / masquer les commandes${shortcutLabel('compact')}`, click: () => { const r = targetWindow(); if (r && !gameMode) setCompact(r, !r.state.compact); } },
    { label: `Récupérer toutes les fenêtres${shortcutLabel('recover')}`, click: recover },
    { label: 'Synchro guilde…', click: () => openSync(targetWindow()) },
    { label: 'Favoris', submenu: bookmarkMenu(targetWindow()) },
    { label: 'Diagnostic vidéo', submenu: videoDiagnosticMenu(targetWindow()) },
    { type: 'separator' },
    ...[...windows.values()].map(record => ({ label: (record.view.webContents.getTitle() || 'YouTube').slice(0, 70), click: () => {
      if (gameMode) setGame(false);
      setCompact(record, false);
      record.win.show(); record.win.focus();
    } })),
    { type: 'separator' },
    { label: 'PiP Browser ' + app.getVersion(), enabled: false },
    { label: updateManager?.label() || 'Mises à jour…', click: () => openUpdates(targetWindow()) },
    { type: 'separator' },
    { label: 'Quitter', click: () => app.quit() },
  ]));
}

// Guild synchronisation ---------------------------------------------------------
function syncPath(name) { return path.join(app.getPath('userData'), name); }
function syncConfig() {
  const packaged = require('../package.json').pipSync || {};
  return {
    supabaseUrl: process.env.PIP_SYNC_SUPABASE_URL || packaged.supabaseUrl || '',
    supabaseKey: process.env.PIP_SYNC_SUPABASE_KEY || packaged.supabaseKey || '',
  };
}
function syncRecord() { return windows.get(syncTargetId) || null; }
function windowSyncInfo() {
  const record = syncRecord();
  if (!record) return null;
  const wc = record.view.webContents;
  const videoId = parseYoutubeVideo(wc.getURL());
  const roomVideo = syncManager?.state.room?.videoId;
  return { title: (wc.getTitle() || 'Fenêtre PiP').slice(0, 80), videoId, outOfSync: Boolean(roomVideo) && videoId !== roomVideo };
}
function sendSyncState() {
  if (!syncManager) return;
  if (syncWin && !syncWin.isDestroyed()) syncWin.webContents.send('pip:sync-state', { ...syncManager.state, window: windowSyncInfo(), accent: appearance.accent });
  for (const record of windows.values()) update(record);
}

function setTaskbarDetails(win) {
  if (process.platform !== 'win32') return;
  const executable = app.isPackaged ? process.env.PORTABLE_EXECUTABLE_FILE || process.execPath : process.execPath;
  win.setAppDetails({
    appId: windowsAppId,
    // The Windows shell cannot read the ICO inside Electron's app.asar.
    appIconPath: app.isPackaged ? executable : windowIcon,
    relaunchCommand: app.isPackaged ? `"${executable}"` : `"${executable}" "${app.getAppPath()}"`,
    relaunchDisplayName: 'PiP Browser',
  });
}

function sendUpdateState() {
  if (updateWin && !updateWin.isDestroyed()) {
    updateWin.webContents.send('pip:update-state', { ...updateManager.state, accent: appearance.accent });
  }
}

function openUpdates(record) {
  if (!updateManager) return;
  if (updateWin) {
    if (updateWin.isMinimized()) updateWin.restore();
    if (updateWin.isVisible()) updateWin.focus();
  } else {
    const anchor = record?.win;
    const win = new BrowserWindow({
      title: 'Mises à jour - PiP Browser', icon: windowIcon, useContentSize: true,
      width: 420, height: 248, resizable: false, maximizable: false, fullscreenable: false,
      alwaysOnTop: Boolean(anchor?.isAlwaysOnTop()), autoHideMenuBar: true, show: false, backgroundColor: '#141719',
      webPreferences: { preload: path.join(__dirname, 'updates-preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    updateWin = win;
    setTaskbarDetails(win);
    if (anchor?.isAlwaysOnTop()) {
      const bounds = anchor.getBounds();
      const work = screen.getDisplayMatching(bounds).workArea;
      const size = win.getBounds();
      win.setPosition(Math.max(work.x, Math.min(bounds.x + bounds.width + 8, work.x + work.width - size.width)),
        Math.max(work.y, Math.min(bounds.y, work.y + work.height - size.height)));
      win.setAlwaysOnTop(true, 'screen-saver');
    }
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.once('closed', () => { updateWin = null; });
    win.once('ready-to-show', () => win.show());
    win.loadFile(path.join(__dirname, 'updates.html')).catch(error => {
      console.warn('Fenêtre de mise à jour :', error.message);
      if (!win.isDestroyed()) win.close();
    });
  }
  if (['idle', 'up-to-date'].includes(updateManager.state.status)) updateManager.check();
}

// Applies the room state to the synced window. The window only follows a
// change of room video: if its user browses elsewhere, it stays there until
// « Revenir au salon ».
function applySyncTarget(target, force = false) {
  const record = syncRecord();
  if (!record) { sendSyncState(); return; }
  const wc = record.view.webContents;
  if (!target?.videoId) { record.syncVideo = null; wc.send('pip:sync-apply', null); sendSyncState(); return; }
  if (force || target.videoId !== record.syncVideo) {
    record.syncVideo = target.videoId;
    if (parseYoutubeVideo(wc.getURL()) !== target.videoId) {
      wc.loadURL(watchUrl(target.videoId)).catch(() => {});
      sendSyncState();
      return; // did-finish-load sends the target to the new page.
    }
  }
  wc.send('pip:sync-apply', target);
  sendSyncState();
}
function sendSyncTarget(record) {
  if (record.win.id !== syncTargetId || !syncManager) return;
  record.view.webContents.send('pip:sync-apply', syncManager.target());
}
function attachSync(record) {
  if (!record || record.win.id === syncTargetId) return;
  const previous = syncRecord();
  if (previous) { previous.view.webContents.send('pip:sync-apply', null); previous.syncVideo = null; }
  syncTargetId = record.win.id;
  applySyncTarget(syncManager?.target());
}
function openSync(record) {
  if (record) attachSync(record);
  if (syncWin && !syncWin.isDestroyed()) { syncWin.show(); syncWin.focus(); sendSyncState(); return; }
  const anchor = record?.win.getBounds();
  const work = screen.getDisplayMatching(anchor || screen.getPrimaryDisplay().workArea).workArea;
  const width = 440, height = Math.min(700, work.height - 40);
  const x = anchor ? Math.min(anchor.x + anchor.width + 8, work.x + work.width - width - 16) : undefined;
  syncWin = new BrowserWindow({
    icon: windowIcon, title: 'Synchro guilde - PiP Browser',
    width, height, useContentSize: true, minWidth: 360, minHeight: 400, alwaysOnTop: true, autoHideMenuBar: true, show: false,
    ...(anchor ? { x, y: Math.max(work.y, anchor.y) } : {}),
    backgroundColor: '#141719', maximizable: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'sync-preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  setTaskbarDetails(syncWin);
  syncWin.setAlwaysOnTop(true, 'screen-saver');
  syncWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  syncWin.webContents.on('will-navigate', event => event.preventDefault());
  syncWin.on('closed', () => { syncWin = null; });
  syncWin.once('ready-to-show', () => syncWin.show());
  syncWin.loadFile(path.join(__dirname, 'sync.html'));
}
function setupSync() {
  const settingsFile = syncPath('sync.json');
  let settings;
  try { settings = sanitizeSyncSettings(JSON.parse(fs.readFileSync(settingsFile, 'utf8'))); } catch { settings = sanitizeSyncSettings(); }
  const config = syncConfig();
  syncManager = createSyncManager({
    createClient: require('@supabase/supabase-js').createClient,
    config,
    authStorage: createFileStorage(syncPath('sync-session.bin'), safeStorage),
    settings,
    saveSettings: next => { try { fs.writeFileSync(settingsFile, JSON.stringify(next, null, 2)); } catch (error) { console.error('Synchro :', error.message); } },
    openExternal: url => {
      // Only the sign-in page of the configured Supabase project may be opened.
      if (new URL(url).origin !== new URL(config.supabaseUrl).origin) throw new Error('Adresse de connexion inattendue.');
      return shell.openExternal(url);
    },
    onChange: sendSyncState,
    onRoomState: target => applySyncTarget(target),
  });
  syncManager.start();
}

function createWindow(saved) {
  if (windows.size >= 12) return;
  if (gameMode) setGame(false);
  const state = sanitizeSavedWindow(saved);
  const minWidth = minimumWidth(state.compact, state.videoOnly);
  const aspectRatio = state.videoOnly && isYoutube(state.url) && new URL(state.url).pathname.startsWith('/shorts') ? 9 / 16 : 16 / 9;
  const work = screen.getDisplayMatching({ x: state.x ?? 0, y: state.y ?? 0, width: state.width, height: heightForWidth(state.width, state.compact, aspectRatio) }).workArea;
  state.width = Math.max(minWidth, Math.min(state.width, work.width, Math.floor((work.height - chromeHeight(state.compact)) * aspectRatio) + FRAME_MARGIN * 2));
  const height = Math.min(work.height, heightForWidth(state.width, state.compact, aspectRatio));
  const offset = windows.size * 36;
  const x = Math.round(Math.max(work.x, Math.min(state.x ?? work.x + 40 + offset, work.x + work.width - state.width)));
  const y = Math.round(Math.max(work.y, Math.min(state.y ?? work.y + 40 + offset, work.y + work.height - height)));
  const win = new BrowserWindow({
    icon: windowIcon,
    x, y, width: state.width, height, frame: false, thickFrame: false, resizable: false, useContentSize: true,
    minWidth, minHeight: Math.min(work.height, heightForWidth(minWidth, state.compact, aspectRatio)),
    alwaysOnTop: state.pinned, show: false, transparent: true, hasShadow: false, backgroundColor: '#00000000', opacity: state.opacity,
    maximizable: false, fullscreenable: false, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, disableHtmlFullscreenWindowResize: true },
  });
  setTaskbarDetails(win);
  const view = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'surface-preload.js'),
    nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false,
    disableHtmlFullscreenWindowResize: true, partition: 'persist:browsing',
  } });
  const record = { win, view, state, aspectRatio, size: { width: state.width, height }, diagnostics: createVideoDiagnostics() };
  record.panel = createStudioPanel(win, kind => ({
    ...browserState(record),
    content: view.getBounds(),
    window: win.getContentBounds(),
    ...(kind === 'appearance' && { accents: ACCENTS, defaultAccentId: DEFAULT_ACCENT.id }),
    bookmarks: kind === 'bookmarks' ? bookmarkStore.list().map(item => ({ ...item, favicon: favicons.get(item.url) })) : undefined,
  }));
  const ratioTimer = setInterval(() => { refreshAspectRatio(record); captureVideoDiagnostic(record); }, 750);
  ratioTimer.unref();
  win.once('closed', () => clearInterval(ratioTimer));
  windows.set(win.id, record);
  lastActive = win.id;
  win.contentView.addChildView(view);
  layout(record);
  win.loadFile(shellFile);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  const wc = view.webContents;
  function addressShortcut(event, input) {
    if (input.type !== 'keyDown' || !input.control || input.alt || input.shift || input.meta || input.key.toLowerCase() !== 'l' || gameMode) return;
    event.preventDefault();
    record.panel.close();
    if (state.compact) setCompact(record, false);
    win.webContents.focus();
    win.webContents.send('pip:focus-address');
  }
  for (const contents of [win.webContents, wc]) contents.on('before-input-event', addressShortcut);
  const nativeGesture = createRightGesture({
    start: point => startMove(record, point), move: point => moveWindow(record, point),
    end: () => { delete record.moveStart; },
    toggle: () => toggleVideoCompact(record).catch(error => console.warn('Geste Twitch :', error.message)),
  });
  wc.on('blur', nativeGesture.cancel);
  wc.on('before-mouse-event', (event, mouse) => {
    if (mouse.type === 'mouseDown') record.panel.close();
    if (record.diagnostics.enabled && mouse.type === 'mouseWheel') record.diagnostics.record('input.native-wheel', { x: mouse.x, y: mouse.y, deltaX: mouse.deltaX, deltaY: mouse.deltaY });
    if (!gameMode && isTwitch(wc.getURL())) { nativeGesture.handle(event, mouse); return; }
    if (!gameMode && mouse.type === 'contextMenu') event.preventDefault();
  });
  const guardNavigation = (event, url) => { try { normalizeUrl(url); } catch { event.preventDefault(); } };
  wc.on('will-navigate', guardNavigation);
  wc.on('will-redirect', guardNavigation);
  wc.setWindowOpenHandler(({ url }) => {
    try { createWindow({ url: normalizeUrl(url) }); } catch {}
    return { action: 'deny' };
  });
  for (const event of ['did-navigate', 'did-navigate-in-page', 'did-stop-loading']) wc.on(event, () => { layout(record); update(record); scheduleSave(); });
  wc.on('did-start-loading', () => update(record));
  wc.on('page-favicon-updated', (_event, urls) => {
    const url = wc.getURL();
    const favicon = faviconFromPage(urls);
    favicons.delete(url);
    if (favicon) favicons.set(url, favicon);
    if (favicons.size > 64) favicons.delete(favicons.keys().next().value);
    update(record);
  });
  for (const event of ['did-navigate', 'did-navigate-in-page']) wc.on(event, () => record.diagnostics.record('browser.' + event, { url: wc.getURL() }));
  wc.on('page-title-updated', () => { update(record); rebuildMenu(); if (win.id === syncTargetId) sendSyncState(); });
  wc.on('did-navigate-in-page', (_event, _url, isMainFrame) => { if (isMainFrame && win.id === syncTargetId) { sendSyncTarget(record); sendSyncState(); } });
  wc.on('did-finish-load', () => {
    record.cssKey = null;
    // Chromium can reset device emulation on a full document load. Reapply it
    // before measuring/freezing the new feed, even if the native size is equal.
    if (record.state.videoOnly && isTiktok(wc.getURL())) {
      delete record.tiktokViewport;
      layout(record);
    }
    captureVideoDiagnostic(record);
    if (win.id === syncTargetId) sendSyncTarget(record);
    if (record.state.videoOnly) applyVideo(record).catch(error => console.warn('Mode vidéo :', error.message));
  });
  wc.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    record.diagnostics.record('browser.load-failed', { code, url, isMainFrame });
    if (isMainFrame && code !== -3) dialog.showMessageBox(win, { type: 'error', message: 'Impossible de charger la page', detail: `${url}\n${description}\nVérifie ta connexion ou utilise une autre adresse.` });
  });
  wc.on('render-process-gone', (_event, details) => {
    record.diagnostics.record('browser.renderer-gone', { reason: details.reason, exitCode: details.exitCode });
    dialog.showMessageBox(win, { type: 'error', message: 'Le navigateur de cette fenêtre s’est arrêté.', detail: 'Utilise ↻ pour recharger la page.' });
  });
  wc.loadURL(state.url).catch(() => {});
  win.once('ready-to-show', () => { if (!allHidden) win.show(); applyPinned(record); update(record); });
  win.on('show', () => { if (allHidden) { allHidden = false; rebuildMenu(); } });
  win.on('focus', () => { lastActive = win.id; if (state.pinned || gameMode) applyPinned(record); rebuildMenu(); });
  win.on('blur', () => record.panel.close());
  wc.on('focus', () => { lastActive = win.id; rebuildMenu(); });
  win.on('resize', () => { record.panel.close(); layout(record); scheduleSave(); });
  win.on('move', scheduleSave);
  win.on('closed', () => {
    windows.delete(win.id);
    if (syncTargetId === win.id) { syncTargetId = null; sendSyncState(); }
    if (!wc.isDestroyed()) wc.close();
    if (!quitting && windows.size === 0) app.quit();
    else if (!quitting) { scheduleSave(); rebuildMenu(); }
  });
  rebuildMenu(); scheduleSave();
  return record;
}

async function runCommand(record, name, value) {
  const { win } = record;
  try {
    const wc = record.view.webContents;
    record.diagnostics.record('app.command', { name });
    switch (name) {
      case 'diagnostics-toggle': await toggleVideoDiagnostic(record); break;
      case 'diagnostics-copy': return await copyVideoDiagnostic(record);
      case 'diagnostics-clear': await clearVideoDiagnostic(record); break;
      case 'updates': openUpdates(record); break;
      case 'ready': update(record); break;
      case 'pin': record.state.pinned = !record.state.pinned; applyPinned(record); update(record); break;
      case 'bookmark':
        bookmarkStore.toggle(wc.getURL(), wc.getTitle());
        for (const item of windows.values()) update(item);
        rebuildMenu();
        break;
      case 'bookmarks': Menu.buildFromTemplate(bookmarkMenu(record)).popup({ window: win }); break;
      case 'navigate': record.state.url = normalizeUrl(value); wc.loadURL(record.state.url).catch(() => {}); break;
      case 'back': if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); break;
      case 'reload': wc.reload(); break;
      case 'new': createWindow(); break;
      case 'visibility': toggleWindows(); break;
      case 'recover': recover(); break;
      case 'sync': openSync(record); break;
      case 'close': win.close(); break;
      case 'smaller': setWidth(record, record.size.width * .8); break;
      case 'larger': setWidth(record, record.size.width * 1.25); break;
      case 'reset-size': setWidth(record, 640); break;
      case 'resize-start':
        if (value && ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(value.edge) && Number.isFinite(value.x) && Number.isFinite(value.y)) {
          record.resizeStart = { ...value, bounds: win.getBounds() };
        }
        break;
      case 'resize-move': resizeWindow(record, value); break;
      case 'resize-end': delete record.resizeStart; break;
      case 'move-start':
        startMove(record, value);
        break;
      case 'move-move':
        moveWindow(record, value);
        break;
      case 'move-end': delete record.moveStart; break;
      case 'opacity': if (typeof value === 'number' && Number.isFinite(value)) { record.state.opacity = Math.max(.2, Math.min(1, value)); win.setOpacity(record.state.opacity); update(record); } break;
      case 'compact': if (!gameMode) setCompact(record, !record.state.compact); break;
      case 'game': setGame(!gameMode); break;
      case 'video': if (supportsVideo(wc.getURL())) await queueModeChange(record, async () => { record.state.videoOnly = !record.state.videoOnly; await applyVideo(record); update(record); }); break;
    }
    scheduleSave();
  } catch (error) { return { error: error.message }; }
}

ipcMain.handle('pip:command', (event, name, value) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const record = win && windows.get(win.id);
  if (!record || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return;
  if (name === 'open-panel') {
    if (gameMode || record.state.compact) return;
    const { kind, right, launcher } = value ?? {};
    if (record.panel.current?.kind === kind) record.panel.close(true);
    else {
      record.panel.close();
      record.panel.show(kind, right, launcher);
    }
    return;
  }
  if (name === 'dismiss-panel') { record.panel.close(); return; }
  return runCommand(record, name, value);
});

const panelActions = {
  menu: ['new', 'pin', 'visibility', 'recover', 'updates'],
  options: ['smaller', 'larger', 'reset-size', 'visibility', 'recover'],
  modes: ['video', 'compact', 'game', 'sync'],
  dimensions: ['smaller', 'larger', 'reset-size'],
  opacity: ['opacity'],
  diagnostics: ['diagnostics-toggle', 'diagnostics-copy', 'diagnostics-clear'],
};
const linkedPanels = { menu: ['appearance', 'diagnostics', 'bookmarks'], options: ['appearance'] };
ipcMain.handle('pip:panel-command', (event, name, value) => {
  const record = [...windows.values()].find(item => item.panel.owns(event));
  const { kind, right, launcher } = record?.panel.current ?? {};
  if (!kind || gameMode) return;
  if (name === 'measure') { record.panel.measure(value?.kind, value?.height); return; }
  if (name === 'dismiss') { record.panel.close(true); return; }
  if (name === 'open' && linkedPanels[kind]?.includes(value)) {
    record.panel.show(value, right, launcher);
    return;
  }
  if (kind === 'appearance' && name === 'accent') {
    try { appearance.set(value); sendSyncState(); sendUpdateState(); }
    catch (error) { return { error: error.message }; }
    return;
  }
  if (kind === 'bookmarks' && bookmarkStore.has(value)) {
    if (name === 'bookmark-remove') changeBookmarks(() => bookmarkStore.remove(value), record);
    if (name === 'bookmark-open' || name === 'bookmark-new') {
      record.panel.close(true);
      openBookmark(record, value, name === 'bookmark-new');
    }
    return;
  }
  if (!panelActions[kind]?.includes(name)) return;
  if (kind !== 'opacity' && kind !== 'diagnostics' && name !== 'video' && name !== 'pin') record.panel.close(true);
  return runCommand(record, name, value);
});

ipcMain.handle('pip:update-command', (event, name) => {
  if (!updateWin || updateWin.isDestroyed() || event.sender !== updateWin.webContents || event.senderFrame !== updateWin.webContents.mainFrame) return;
  switch (name) {
    case 'ready': sendUpdateState(); break;
    case 'check': updateManager.check(); break;
    case 'install': updateManager.install(); break;
    case 'close': updateWin.close(); break;
  }
});

ipcMain.on('pip:surface-drag', (event, phase, point) => {
  const record = [...windows.values()].find(item => item.view.webContents === event.sender);
  if (!record || event.senderFrame !== record.view.webContents.mainFrame || gameMode) return;
  if (phase === 'start') startMove(record, point);
  else if (phase === 'move') moveWindow(record, point);
  else if (phase === 'end') delete record.moveStart;
  else if (phase === 'toggle') toggleVideoCompact(record).catch(error => console.warn('Double clic droit :', error.message));
});

ipcMain.handle('pip:sync-command', async (event, name, value) => {
  if (!syncWin || syncWin.isDestroyed() || event.sender !== syncWin.webContents || event.senderFrame !== syncWin.webContents.mainFrame || !syncManager) return;
  const text = typeof value === 'string' ? value.slice(0, 2048) : '';
  switch (name) {
    case 'ready': break;
    case 'enable': await syncManager.setEnabled(value === true); break;
    case 'sign-in': await syncManager.signIn(); break;
    case 'sign-out': await syncManager.signOut(); break;
    case 'retry': await syncManager.retry(); break;
    case 'refresh-rooms': await syncManager.refreshRooms(); break;
    case 'create-room': if (!syncRecord()) attachSync(targetWindow()); await syncManager.createRoom(text); break;
    case 'join-room': if (!syncRecord()) attachSync(targetWindow()); await syncManager.joinRoom(text); break;
    case 'leave-room': await syncManager.leaveRoom(); break;
    case 'enqueue': await syncManager.enqueue(text); break;
    case 'remove-item': await syncManager.removeItem(value); break;
    case 'play-item': await syncManager.playItem(value); break;
    case 'next': await syncManager.next(); break;
    case 'copy-code': if (syncManager.state.room) clipboard.writeText(syncManager.state.room.id); break;
    case 'resync': applySyncTarget(syncManager.target(), true); break;
    case 'share': {
      // Adds the synced window's video to the waiting list: the video
      // currently watched by the room is never interrupted.
      const record = syncRecord();
      const videoId = record && parseYoutubeVideo(record.view.webContents.getURL());
      if (videoId) await syncManager.enqueue(watchUrl(videoId));
      break;
    }
  }
  sendSyncState();
});

ipcMain.on('pip:sync-media', (event, report) => {
  const record = syncRecord();
  if (!record || event.sender !== record.view.webContents || event.senderFrame !== record.view.webContents.mainFrame) return;
  syncManager?.handleMedia(report);
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', recover);
  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId(windowsAppId);
    appearance = loadAppearance(path.join(app.getPath('userData'), 'appearance.json'));
    bookmarkStore = createBookmarkStore(path.join(app.getPath('userData'), 'bookmarks.json'));
    session.fromPartition('persist:browsing').setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.fromPartition('persist:browsing').setPermissionCheckHandler(() => false);
    session.fromPartition('persist:browsing').on('will-download', event => event.preventDefault());
    tray = new Tray(path.join(__dirname, '../assets/tray.png'));
    tray.on('double-click', recover);
    const bindings = [
      ['new', ['Ctrl+Alt+N', 'Ctrl+Alt+Shift+N'], () => createWindow()],
      ['visibility', ['Ctrl+Alt+H', 'Ctrl+Alt+Shift+H'], toggleWindows],
      ['game', ['Ctrl+Alt+G', 'Ctrl+Alt+Shift+G'], () => setGame(!gameMode)],
      ['compact', ['Ctrl+Alt+B', 'Ctrl+Alt+Shift+B'], () => { const r = targetWindow(); if (r && !gameMode) setCompact(r, !r.state.compact); }],
      ['recover', ['Ctrl+Alt+Shift+R', 'Ctrl+Shift+F12'], recover],
    ];
    for (const [name, candidates, handler] of bindings) {
      shortcuts[name] = candidates.find(key => globalShortcut.register(key, handler)) || null;
    }
    updateManager = createUpdateManager({
      app, autoUpdater: require('electron-updater').autoUpdater,
      enabled: app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE,
      beforeInstall: persist,
      onChange: () => { sendUpdateState(); for (const record of windows.values()) update(record); rebuildMenu(); },
    });
    updateManager.start();
    setupSync();
    let saved;
    try { saved = JSON.parse(fs.readFileSync(statePath(), 'utf8')); } catch {}
    createWindow(Array.isArray(saved) ? saved[0] : undefined);
  });
  app.on('before-quit', () => {
    if (!quitting && updateManager?.state.status !== 'installing') persist();
    quitting = true;
    clearTimeout(saveTimer);
  });
  app.on('will-quit', () => { updateManager?.dispose(); syncManager?.dispose(); globalShortcut.unregisterAll(); });
  app.on('window-all-closed', () => app.quit());
}

module.exports = { recover };
