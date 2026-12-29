const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('api', {
  paths: () => ipcRenderer.invoke('paths'),
  drives: () => ipcRenderer.invoke('drives'),
  list: d => ipcRenderer.invoke('list', d),
  stat: p => ipcRenderer.invoke('stat', p),
  open: p => ipcRenderer.invoke('open', p),
  showInFolder: p => ipcRenderer.invoke('showInFolder', p),
  mkdir: d => ipcRenderer.invoke('mkdir', d),
  newText: d => ipcRenderer.invoke('newText', d),
  rename: (p, n) => ipcRenderer.invoke('rename', p, n),
  trash: ps => ipcRenderer.invoke('trash', ps),
  deleteForever: ps => ipcRenderer.invoke('deleteForever', ps),
  paste: (ps, d, m) => ipcRenderer.invoke('paste', ps, d, m),
  moveTo: (ps, d) => ipcRenderer.invoke('moveTo', ps, d),
  filePath: f => webUtils.getPathForFile(f),
  openExternal: url => ipcRenderer.invoke('openExternal', url),
  onDownloadDone: cb => ipcRenderer.on('download-done', (_e, p) => cb(p)),
  onUpdateStatus: cb => ipcRenderer.on('update-status', (_e, m) => cb(m)),
  setLang: l => ipcRenderer.invoke('set-lang', l)
});
