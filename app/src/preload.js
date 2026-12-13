const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('face', {
  onState: (cb) => ipcRenderer.on('face:state', (_e, d) => cb(d)),
  onAppear: (cb) => ipcRenderer.on('face:appear', () => cb()),
  onDisappear: (cb) => ipcRenderer.on('face:disappear', () => cb()),
  dragStart: (pt) => ipcRenderer.send('drag:start', pt),
  dragMove: (pt) => ipcRenderer.send('drag:move', pt),
  dragEnd: () => ipcRenderer.send('drag:end'),
  menu: () => ipcRenderer.send('menu:popup'),
});
