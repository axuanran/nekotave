const { BrowserWindow, ipcMain, dialog } = require('electron')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
module.exports = (parent,dir) => {
  let win, busy = false
  const url = pathToFileURL(join(__dirname,'manager.html')).href
  ipcMain.handle('sources:manage',async (event,action,input)=>{
    if (!win || event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame || event.senderFrame.url!==url || busy) throw Error('无法操作')
    busy = true
    const owner = win
    try {
      const api = await import('./sources.mjs')
      let message = ''
      if (action==='install' || action==='remove') {
        const row = action==='install' ? await api.download(input) : null
        if (owner.isDestroyed()) return
        const {response} = await dialog.showMessageBox(owner,{type:'warning',buttons:['取消',row?'信任并安装':'确认移除'],defaultId:0,cancelId:0,
          message:row?`安装或替换 ${row.id} v${row.version}？`:`移除 ${input}？`,
          detail:row?`github.com/${row.repo}\n${row.digest}\n\n插件将以本机用户权限运行，可读取文件、登录信息并访问网络。摘要仅校验下载完整性。只安装你信任的代码。`:'移除不会清除账号数据。'})
        if (response===1 && !owner.isDestroyed()) {
          if (row) await api.install(dir,row); else await api.remove(dir,input)
          message = '已保存，请完全退出并重新打开 Nekotave 生效。'
        }
      }
      return {message,rows:(await api.installed(dir)).map(({id,version,repo})=>({id,version,repo}))}
    } finally { busy=false }
  })
  return () => {
    if (win) return win.focus()
    win = new BrowserWindow({parent,modal:true,width:590,height:450,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:join(__dirname,'manager-preload.cjs')}})
    win.setMenu(null)
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.webContents.on('will-navigate',e=>e.preventDefault())
    win.on('closed',()=>{win=null})
    void win.loadURL(url)
  }
}
