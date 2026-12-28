import { mkdir, copyFile, lstat, readFile } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
const root = resolve(import.meta.dirname,'..')
if (!process.argv[2]) throw Error('请指定不存在的 resources 输出目录')
const out = resolve(process.argv[2])
await mkdir(out)
async function copy(src,dest) {
  if (!(await lstat(src)).isFile()) throw Error(`不是普通文件: ${src}`)
  await mkdir(dirname(dest),{recursive:true})
  await copyFile(src,dest)
}
const host = join(out,'host')
for (const name of ['main.cjs','win-mpv.cjs','manager.cjs','manager.js','manager.html','manager-preload.cjs','preload.cjs','sources.mjs','package.json'])
  await copy(join(import.meta.dirname,name),join(out,'app',name))
const plugins = 'actions cache cli collections engine-libmpv library output-browser player preferences queue requests scan source-local sources track-actions web'.split(' ')
const files = ['desktop/host.mjs','desktop/sources.mjs','main.ts','web.ts','music.json','package.json','package-lock.json',
  ...plugins.map(p=>`plugins/${p}/index.ts`),'plugins/engine-libmpv/package.json','plugins/web/media.ts',
  ...['web/player','requests/requests','output-browser/output'].flatMap(pair=>{
    const [p,name] = pair.split('/')
    return [`plugins/${p}/client/manifest.json`,`plugins/${p}/client/${name}.js`]
  })]
for (const file of files) await copy(join(root,file),join(host,file))
const config = JSON.parse(await readFile(join(host,'music.json'),'utf8'))
for (const entry of config) if (!['@cordisjs/plugin-database','@cordisjs/plugin-database-sqlite',...plugins.map(p=>`./plugins/${p}/index.ts`)].includes(entry.name)) throw Error('配置包含外部插件')
await copy(process.execPath,join(out,'runtime',process.platform==='win32'?'node.exe':'node'))
execFileSync(process.execPath,[process.env.npm_execpath,'ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],{cwd:host,stdio:'inherit'})
