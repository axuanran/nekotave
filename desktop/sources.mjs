import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, readdir, unlink, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const limit = 4 * 1024 * 1024
const valid = id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(id) && !/^(local|con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(id)
export function repository(input) {
  const match = /^https:\/\/github\.com\/([a-z0-9-]+\/[a-z0-9_-][a-z0-9_.-]*)\/?$/i.exec(String(input).trim())
  if (!match) throw Error('请输入公开 GitHub 仓库首页 HTTPS 地址')
  return match[1].replace(/\.git$/i,'').toLowerCase()
}
export function validate(pkg) {
  if (pkg?.format !== 1 || !valid(pkg.id) || typeof pkg.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(pkg.version) || !pkg.files?.['dist/index.js']) throw Error('音源格式或版本不兼容')
  for (const [name,text] of Object.entries(pkg.files)) {
    if (typeof text !== 'string' || !/^(dist\/index\.js|client\/(manifest\.json|[a-z0-9_-]+\.js))$/.test(name)) throw Error('音源文件不合法')
  }
  return pkg
}
async function bytes(url, request, signal) {
  for (let n=0;n<4;n++) {
    const res = await request(url,{redirect:'manual',signal,headers:{'User-Agent':'Nekotave'}})
    if ([301,302,303,307,308].includes(res.status)) {
      await res.body?.cancel()
      const next = new URL(res.headers.get('location'),url)
      if (!['https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(next.origin) || next.username || next.password) throw Error('非 GitHub 下载地址')
      url = next.href; continue
    }
    if (!res.ok) throw Error(`下载失败 (${res.status})，请检查正式 Release 和附件`)
    const chunks = []; let total = 0
    for await (const chunk of res.body) {
      if ((total += chunk.length) > limit) throw Error('附件超过 4 MiB')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  throw Error('重定向次数过多')
}
export async function download(input, request = fetch) {
  const repo = repository(input), signal = AbortSignal.timeout(30000)
  const release = JSON.parse((await bytes(`https://api.github.com/repos/${repo}/releases/latest`,request,signal)).toString())
  const asset = release.assets?.find(a=>a.name==='nekotave-source.json')
  if (!asset || !Number.isSafeInteger(asset.id) || asset.size > limit) throw Error('未找到合适的 nekotave-source.json 附件')
  const data = await bytes(`https://api.github.com/repos/${repo}/releases/assets/${asset.id}`,(url,opts)=>request(url,{...opts,headers:{...opts.headers,Accept:'application/octet-stream'}}),signal)
  const digest = 'sha256:'+createHash('sha256').update(data).digest('hex')
  if (asset.digest !== digest) throw Error('缺少 GitHub 摘要或附件校验失败')
  return {repo,digest,data:data.toString(),...info(validate(JSON.parse(data)))}
}
const info = ({id,version}) => ({id,version})
function file(dir,id) {
  if (!valid(id)) throw Error('无效的音源 ID')
  return join(dir,id+'.json')
}
export async function installed(dir) {
  await mkdir(dir,{recursive:true,mode:0o700})
  const rows = []
  for (const name of await readdir(dir)) {
    if (!name.endsWith('.json') || !valid(name.slice(0,-5))) continue
    const id = name.slice(0,-5)
    try {
      const row = JSON.parse(await readFile(file(dir,id),'utf8'))
      if (row.id !== id || row.digest !== 'sha256:'+createHash('sha256').update(row.data).digest('hex') || validate(JSON.parse(row.data)).id !== id) throw Error()
      rows.push(row)
    } catch { rows.push({id,broken:true}) }
  }
  return rows
}
export async function install(dir,row) {
  const old = (await installed(dir)).find(x=>x.id===row.id)
  if (old && old.repo!==row.repo) throw Error('音源 ID 已占用，请先移除旧音源')
  const dest = file(dir,row.id), tmp = dest+'.'+randomUUID()
  await writeFile(tmp,JSON.stringify(row),{flag:'wx',mode:0o600})
  await rename(tmp,dest)
}
export const remove = (dir,id) => unlink(file(dir,id))
export async function loadSources(ctx,dir) {
  const failed = [], disposers = []
  for (const row of await installed(dir)) {
    const mark = disposers.length
    try {
      const {files} = validate(JSON.parse(row.data))
      const root = await mkdtemp(join(dir,'run-'))
      disposers.push(()=>rm(root,{recursive:true,force:true}))
      await mkdir(join(root,'dist')); await mkdir(join(root,'client'))
      await writeFile(join(root,'package.json'),'{"type":"module"}')
      for (const [name,text] of Object.entries(files)) await writeFile(join(root,name),text,{flag:'wx'})
      const mod = await import(pathToFileURL(join(root,'dist/index.js')).href)
      const fork = ctx.plugin(mod.default,{})
      disposers.push(()=>fork.dispose())
      await fork
      if (!ctx.sources.list().some(x=>x.id===row.id)) throw Error('未注册音源')
    } catch {
      failed.push(row.id)
      while (disposers.length>mark) await disposers.pop()()
    }
  }
  return {failed,async close(){for (const dispose of disposers.reverse()) await dispose()}}
}
