const { ipcRenderer } = require('electron')
if (process.isMainFrame && location.pathname === '/music') {
  const key = ipcRenderer.sendSync('nekotave:bootstrap')
  if (key) sessionStorage.setItem('nekotave-key', key)
}
