const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pipUpdates', {
  command: name => ipcRenderer.invoke('pip:update-command', name),
  onState: callback => ipcRenderer.on('pip:update-state', (_event, state) => callback(state)),
});
