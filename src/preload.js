const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pip', {
  command: (name, value) => ipcRenderer.invoke('pip:command', name, value),
  onState: callback => ipcRenderer.on('pip:state', (_event, state) => callback(state)),
  onFocusAddress: callback => ipcRenderer.on('pip:focus-address', () => callback()),
  onPanelVisibility: callback => ipcRenderer.on('pip:panel-visibility', (_event, state) => callback(state)),
});
