const { app, BrowserWindow, dialog, ipcMain, Menu } = require('electron')
const { fork } = require('node:child_process')
const { join } = require('node:path')
const { mkdirSync, mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { setTimeout: delay } = require('node:timers/promises')
const smoke = process.argv.includes('--smoke')
if (smoke) app.setPath('userData', mkdtempSync(join(tmpdir(), 'nekotave-smoke-')))
let host, win, quitting = false, hostExit
let stage = 'Electron startup'
function trace(message) {
  if (smoke && process.env.NEKOTAVE_SMOKE_TRACE)
    require('node:fs').appendFileSync(process.env.NEKOTAVE_SMOKE_TRACE, `${message}\n`)
}
function phase(name) { stage = name; trace(name) }
function finish(code = 0) {
  if (quitting) return
  quitting = true
  if (win && !win.isDestroyed()) win.destroy()
  if (!host || host.exitCode !== null || host.signalCode) return app.exit(code)
  const timer = setTimeout(() => host.kill('SIGKILL'), 8000)
  if (host.connected) host.send('stop', () => {})
  hostExit.then(status => {
    clearTimeout(timer)
    if (smoke && status === 0 && !code) {
      console.log('Nekotave desktop shutdown OK')
      if (process.env.NEKOTAVE_SMOKE_MARKER) writeFileSync(process.env.NEKOTAVE_SMOKE_MARKER,'OK',{flag:'wx'})
    }
    app.exit(status === 0 ? code : 1)
  })
}
function fail(error) {
  if (quitting) return
  if (smoke) { trace(`${stage}: ${error.stack ?? error}`); console.error(error) }
  else dialog.showErrorBox('Nekotave', '本机播放器运行失败。\n' + error.message)
  finish(1)
}
async function run() {
  await app.whenReady()
  const cwd = join(app.getPath('userData'), 'host')
  mkdirSync(cwd, { recursive: true, mode: 0o700 })
  const script = app.isPackaged ? join(process.resourcesPath, 'host/desktop/host.mjs') : join(__dirname, 'host.mjs')
  // Electron's bundled FFmpeg can collide with the FFmpeg required by libmpv.
  const node = process.platform === 'win32' ? 'node.exe' : 'node'
  const execPath = app.isPackaged ? join(process.resourcesPath, 'runtime', node) : process.env.npm_node_execpath || node
  const args = smoke ? ['--smoke'] : process.argv.includes('--no-sources') ? ['--no-sources'] : []
  const env = { ...process.env }
  if (process.platform === 'win32' && app.isPackaged && !env.LIBMPV_PATH) {
    phase('libmpv setup')
    const library = await require('./win-mpv.cjs').resolveMpv(join(cwd,'libmpv'),dialog,
      (...args) => require('electron').net.fetch(...args),smoke)
    if (!library || quitting) return finish()
    env.LIBMPV_PATH = library
  }
  if (process.platform === 'darwin' && !env.LIBMPV_PATH) {
    const prefix = process.arch === 'arm64' ? '/opt/homebrew' : '/usr/local'
    const library = join(prefix, 'opt/mpv/lib/libmpv.2.dylib')
    if (require('node:fs').existsSync(library)) env.LIBMPV_PATH = library
  }
  phase('Host startup')
  host = fork(script, args, { cwd, execPath, execArgv: [], env, silent: smoke })
  if (smoke) {
    host.stdout.resume()
    host.stderr.on('data', chunk => trace(String(chunk)))
  }
  hostExit = new Promise(resolve => host.once('close', (code,signal) => {
    resolve(code)
    if (!quitting) fail(Error(`本机服务已退出（${signal ?? code}）`))
  }))
  host.on('error', fail)
  const deadline = setTimeout(() => fail(Error('启动超时')), 30000)
  const { port, token, failedSources, startupError } = await new Promise(resolve => host.once('message', resolve))
  clearTimeout(deadline)
  if (quitting) return
  if (startupError) throw Error(startupError)
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) throw Error('无效的 Host 响应')
  const url = `http://127.0.0.1:${port}/music`
  phase('WebUI startup')
  win = new BrowserWindow({ width: 1160, height: 780, minWidth: 380, minHeight: 540,
    show: false, title: 'Nekotave',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), nodeIntegration: false,
      contextIsolation: true, sandbox: true, partition: 'nekotave-local' },
  })
  const wc = win.webContents
  const openFiles = async () => {
    const result = await dialog.showOpenDialog(win, {
      title: '添加到播放队列', properties: ['openFile','multiSelections'],
      filters: [{name:'本地音乐',extensions:['wav','mp3','flac','ape','aac','m4a','ogg','opus']}],
    })
    if (!result.canceled && !quitting) host.send({ files: result.filePaths })
  }
  const manage = require('./manager.cjs')(win,join(cwd,'sources'))
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{role:'appMenu'}] : []),
    {label:'文件',submenu:[{label:'添加音乐到队列…',accelerator:'CmdOrCtrl+O',click:openFiles},{role:'close'}]},
    {label:'音源',submenu:[{label:'管理第三方音源…',click:manage}]},
    {role:'editMenu'}, {role:'viewMenu',submenu:[{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
  ]))
  host.on('message', msg => {
    if (msg.failed && !quitting && !smoke) void dialog.showMessageBox(win,{type:'warning',message:`有 ${msg.failed} 个文件无法导入，请检查格式和访问权限。`})
  })
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  for (const name of ['will-navigate','will-redirect','will-frame-navigate','will-attach-webview']) wc.on(name, event => event.preventDefault())
  wc.session.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  wc.session.setPermissionCheckHandler(() => false)
  wc.session.on('will-download', e => e.preventDefault())
  ipcMain.on('nekotave:bootstrap', event => {
    event.returnValue = !quitting && event.sender === wc && event.senderFrame === wc.mainFrame && wc.mainFrame.url === url ? token : null
  })
  win.on('closed', () => finish())
  wc.on('render-process-gone', () => fail(Error('界面进程已退出')))
  await win.loadURL(url)
  win.show()
  if (failedSources?.length) void dialog.showMessageBox(win,{type:'warning',message:`以下音源加载失败，可在音源管理中移除：${failedSources.join('、')}`})
  if (smoke) {
    for (let i = 0; i < 100; ++i) {
      const ready = await wc.executeJavaScript(`typeof require==='undefined' && !!sessionStorage.getItem('nekotave-key') && [...document.querySelectorAll('*')].some(el => el.shadowRoot?.querySelector('form')?.hidden && el.shadowRoot.querySelector('#play'))`)
      if (ready) {
        phase('local playback')
        console.log('Nekotave desktop WebUI authenticated')
        const file = join(cwd,'smoke.wav'), wav = Buffer.alloc(80044)
        wav.write('RIFF');wav.write('WAVEfmt ',8);wav.write('data',36)
        for (const [offset,value] of [[4,80036],[16,16],[20,1],[22,1],[24,8000],[28,16000],[32,2],[34,16],[40,80000]])
          wav.writeUIntLE(value,offset,[20,22,32,34].includes(offset)?2:4)
        writeFileSync(file,wav)
        const result = new Promise(resolve=>host.once('message',resolve))
        host.send({files:[file]})
        const report = await Promise.race([result, delay(10000).then(()=>null)])
        if (!report?.playing || report.failed) throw Error('本地音频播放验证失败')
        phase('shutdown');console.log('Nekotave desktop playback OK');win.close();return
      }
      await delay(100)
    }
    throw Error('WebUI not ready')
  }
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win && !win.isDestroyed()) { win.restore(); win.focus() } })
  app.on('before-quit', e => { e.preventDefault(); finish() })
  process.on('SIGTERM', () => finish())
  process.on('SIGINT', () => finish())
  run().catch(fail)
}
