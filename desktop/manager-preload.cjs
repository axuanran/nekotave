const {contextBridge,ipcRenderer} = require('electron')
contextBridge.exposeInMainWorld('manage',(action,input)=>ipcRenderer.invoke('sources:manage',action,input))
