const BAR_HEIGHT = 48;
const DOCK_HEIGHT = 54;
const FRAME_MARGIN = 6;
const MIN_WIDTH = 384;
const MIN_VIDEO_WIDTH = 160;
const DEFAULT_URL = 'https://www.youtube.com/';

function normalizeUrl(input) {
  if (typeof input !== 'string' || !input.trim()) throw new Error('Saisis une adresse internet.');
  const value = input.trim();
  const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Seules les adresses HTTP et HTTPS sans identifiants sont autorisées.');
  }
  return url.href;
}

function heightForWidth(width, compact, aspectRatio = 16 / 9) {
  return Math.round((width - FRAME_MARGIN * 2) / aspectRatio) + chromeHeight(compact);
}

function chromeHeight(compact) {
  return compact ? FRAME_MARGIN * 2 : BAR_HEIGHT + DOCK_HEIGHT;
}

function minimumWidth(compact, videoOnly) {
  return compact && videoOnly ? MIN_VIDEO_WIDTH : MIN_WIDTH;
}

// Preserve the opposite edge while resizing from a top or left handle.
function constrainResize(current, proposed, edge, compact, aspectRatio = 16 / 9, videoOnly = false) {
  const vertical = edge === 'top' || edge === 'bottom';
  const chrome = chromeHeight(compact);
  const width = Math.max(minimumWidth(compact, videoOnly), Math.round(vertical ? (proposed.height - chrome) * aspectRatio + FRAME_MARGIN * 2 : proposed.width));
  const height = heightForWidth(width, compact, aspectRatio);
  return {
    x: edge.includes('left') ? current.x + current.width - width : proposed.x,
    y: edge.includes('top') ? current.y + current.height - height : proposed.y,
    width,
    height,
  };
}

function sanitizeSavedWindow(saved = {}) {
  if (!saved || typeof saved !== 'object') saved = {};
  let url = DEFAULT_URL;
  try { url = normalizeUrl(saved.url); } catch {}
  return {
    url,
    width: Math.round(Math.max(minimumWidth(saved.layoutVersion === 2 && saved.compact === true, saved.videoOnly === true), Math.min(saved.layoutVersion === 2 ? 1600 : 800, Number(saved.width) || 640))),
    x: Number.isFinite(saved.x) ? saved.x : undefined,
    y: Number.isFinite(saved.y) ? saved.y : undefined,
    opacity: Math.max(0.2, Math.min(1, Number(saved.opacity) || 1)),
    pinned: saved.pinned !== false,
    compact: saved.layoutVersion === 2 && saved.compact === true,
    videoOnly: saved.videoOnly === true,
    layoutVersion: 2,
  };
}

module.exports = { BAR_HEIGHT, DOCK_HEIGHT, FRAME_MARGIN, MIN_WIDTH, MIN_VIDEO_WIDTH, minimumWidth, DEFAULT_URL, normalizeUrl, heightForWidth, chromeHeight, constrainResize, sanitizeSavedWindow };
