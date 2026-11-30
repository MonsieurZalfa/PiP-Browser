const { WebContentsView } = require('electron');
const path = require('node:path');
const { BAR_HEIGHT, DOCK_HEIGHT, FRAME_MARGIN } = require('./core');

const PANELS = {
  menu: { width: 328, height: 364 },
  bookmarks: { width: 332, height: 310 },
  modes: { width: 252, height: 232, dock: true },
  opacity: { width: 264, height: 132, dock: true },
  dimensions: { width: 290, height: 166, dock: true },
  options: { width: 280, height: 184, dock: true },
  appearance: { width: 310, height: 272 },
  diagnostics: { width: 284, height: 192 },
};

function createStudioPanel(win, getState) {
  let view, current, opened = false;
  function update() {
    if (opened && current && !view.webContents.isDestroyed()) {
      view.webContents.send('pip:panel-state', { ...getState(current.kind), kind: current.kind });
    }
  }

  function close(restoreFocus = false) {
    if (!current) return;
    const { launcher } = current;
    current = null;
    view.setVisible(false);
    if (win.isDestroyed()) return;
    if (restoreFocus) win.webContents.focus();
    win.webContents.send('pip:panel-visibility', { launcher, restoreFocus });
  }

  function layout() {
    if (!current) return;
    const [width, height] = win.getContentSize();
    const spec = PANELS[current.kind];
    const panelWidth = Math.min(spec.width, width - FRAME_MARGIN * 2);
    const panelHeight = Math.min(current.height || spec.height, spec.height, height - BAR_HEIGHT - DOCK_HEIGHT);
    if (panelWidth < 1 || panelHeight < 1) { close(); return; }
    const x = Math.max(FRAME_MARGIN, Math.min(width - panelWidth - FRAME_MARGIN, Math.round(current.right) - panelWidth));
    const dock = spec.dock ?? (current.launcher === 'options');
    const y = dock ? height - DOCK_HEIGHT - panelHeight : BAR_HEIGHT;
    view.setBounds({ x, y, width: panelWidth, height: panelHeight });
  }

  function show(kind, right, launcher) {
    if (!Object.hasOwn(PANELS, kind) || !Number.isFinite(right) || win.isDestroyed()) return;
    if (!view) {
      view = new WebContentsView({ webPreferences: {
        preload: path.join(__dirname, 'studio-panel-preload.js'),
        nodeIntegration: false, contextIsolation: true, sandbox: true,
      } });
      view.setBackgroundColor('#00000000');
      view.setVisible(false);
      view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      view.webContents.on('will-navigate', event => event.preventDefault());
      win.contentView.addChildView(view);
      win.once('closed', () => { if (!view.webContents.isDestroyed()) view.webContents.close(); });
      view.webContents.loadFile(path.join(__dirname, 'studio-panel.html')).then(() => {
        opened = true;
        if (current) reveal();
      }).catch(error => { close(true); console.warn('Panneau Studio :', error.message); });
    }
    current = { kind, right, launcher };
    if (opened) reveal();
  }

  function reveal() {
    layout();
    if (!current) return;
    view.setVisible(true);
    view.webContents.focus();
    update();
    view.webContents.send('pip:panel-focus');
    win.webContents.send('pip:panel-visibility', { launcher: current.launcher, open: true });
  }

  return {
    show, close, update,
    measure(kind, height) {
      if (!current || current.kind !== kind || !Number.isFinite(height) || height < 60 || Math.ceil(height) === current.height) return;
      current.height = Math.ceil(height);
      layout();
    },
    get current() { return current; },
    owns(event) { return Boolean(view && event.sender === view.webContents && event.senderFrame === view.webContents.mainFrame); },
  };
}

module.exports = { createStudioPanel };
