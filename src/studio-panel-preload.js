const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studioPanel', {
  command: (name, value) => ipcRenderer.invoke('pip:panel-command', name, value),
  onState: callback => ipcRenderer.on('pip:panel-state', (_event, state) => callback(state)),
  onFocus: callback => ipcRenderer.on('pip:panel-focus', () => callback()),
});
