const { createHash } = require('node:crypto')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { mkdir, mkdtemp, readFile, rename, rm, writeFile } = require('node:fs/promises')
const { join } = require('node:path')

const dll = 'libmpv-2.dll'
const digest = '0cdea144d82472c0fa7b74e6184d30cbea123d2bcad9f4f8dec9bded4fccb62a'
function verify(bytes, expected, name) {
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw Error(`${name} SHA-256 校验失败`)
}
async function download(fetch, dir, file, url, expected) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
  if (!response.ok) throw Error(`${file} HTTP ${response.status}`)
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 40 * 1024 * 1024) throw Error(`${file} 超出大小限制`)
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  verify(bytes, expected, file)
  await writeFile(join(dir, file), bytes, {flag:'wx'})
}
async function install(dir, fetch, run = promisify(execFile)) {
  await mkdir(dir, {recursive:true})
  const temp = await mkdtemp(join(dir,'install-'))
  try {
    await download(fetch,temp,'7zr.exe','https://github.com/ip7z/7zip/releases/download/26.06/7zr.exe',
      'e80db2dad715a6c5adabe292d31ed54e11f4e9b99ca349827b50573b175891bc')
    await download(fetch,temp,'mpv.7z','https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261210/mpv-dev-x86_64-20261210-git-afd386480c.7z',
      '9f7cb0c52e4e1297aa5ab2e33fe59273b81646a8d93b9361042d8d4c875d3af5')
    await run(join(temp,'7zr.exe'),['e','mpv.7z',dll],{cwd:temp,windowsHide:true,timeout:60000})
    verify(await readFile(join(temp,dll)),digest,dll)
    await rename(join(temp,dll),join(dir,dll))
    return join(dir,dll)
  } finally { await rm(temp,{recursive:true,force:true}) }
}
async function resolveMpv(dir, dialog, fetch, smoke) {
  const path = join(dir,dll)
  try {
    verify(await readFile(path),digest,dll)
    return path
  } catch (err) { if (err.code !== 'ENOENT' && !err.message.includes('SHA-256')) throw err }
  const saved = join(dir,'custom-path.txt')
  const custom = await readFile(saved,'utf8').catch(()=>null)
  if (custom && require('node:fs').existsSync(custom)) return custom
  if (!smoke) {
    const {response} = await dialog.showMessageBox({type:'question',title:'Nekotave',message:'首次播放需要 libmpv',
      detail:'从 GitHub 下载 Windows x64 播放库（shinchiro，约 31 MB）及 7-Zip 官方解压工具，校验后运行解压工具。仅安装到当前用户目录。也可选择可信的本地 DLL。',
      buttons:['下载并启动','选择本地 DLL…','退出'],cancelId:2})
    if (response === 2) return null
    if (response === 1) {
      const {filePaths,canceled} = await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'libmpv x64',extensions:['dll']}]})
      if (canceled) return null
      await mkdir(dir,{recursive:true})
      await writeFile(saved,filePaths[0])
      return filePaths[0]
    }
  }
  try { return await install(dir,fetch) }
  catch (err) { throw Error(`libmpv 安装失败：${err.message}\n请重试或选择本地 x64 libmpv-2.dll。`) }
}
module.exports = { resolveMpv, install }
