import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sqliteLocation } from '../main.ts'
import {Context} from 'cordis'
import sources from '../plugins/sources/index.ts'
import {repository,validate,download,installed,install,remove,loadSources} from './sources.mjs'
const input='https://github.com/Example/Music.git'
test('Cordis SQLite 保留 Windows 盘符和路径中的特殊字符',()=>{
  for (const [path,windows] of [[String.raw`C:\Users\测试 #1%\music.db`,true],['/tmp/测试 #1%/music.db',false]]) {
    const url = new URL(sqliteLocation(path,windows),'file:///app/')
    assert.equal(fileURLToPath(url,{windows}),path)
  }
})
const pkg={format:1,id:'demo',version:'1.0.0',files:{'dist/index.js':`export default {name:'demo',inject:['sources'],apply(ctx){ctx.effect(()=>ctx.sources.register({id:'demo',name:'Demo',resolve(){},locate(){}}))}}`}}
const data=JSON.stringify(pkg),digest='sha256:'+createHash('sha256').update(data).digest('hex')
const mock=(hash=digest)=>async (url,opts)=>{
  if(url.endsWith('/latest'))return Response.json({assets:[{name:'nekotave-source.json',digest:hash,id:7,size:data.length}]})
  assert.equal(opts.headers.Accept,'application/octet-stream')
  if(url.endsWith('/assets/7'))return Response.redirect('https://release-assets.githubusercontent.com/test')
  return new Response(data)
}
test('限制仓库、文件路径、内置音源及 GitHub 摘要',async()=>{
  assert.equal(repository(input),'example/music')
  for(const url of ['http://github.com/a/b','https://github.com.evil/a/b',input+'?a','https://github.com/a/../x'])assert.throws(()=>repository(url))
  for(const id of ['local','../outside','con'])assert.throws(()=>validate({...pkg,id}))
  assert.throws(()=>validate({...pkg,files:{...pkg.files,'client/../x.js':'1'}}))
  await assert.rejects(download(input,mock('wrong')), /校验失败/)
})
test('下载、安装、同名保护、加载、释放、损坏隔离和移除',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'nt-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const ctx=new Context(), fork=ctx.plugin(sources); await fork
  const row=await download(input,mock()); await install(dir,row)
  await assert.rejects(install(dir,{...row,repo:'other/demo'}))
  const loaded=await loadSources(ctx,dir)
  assert.deepEqual(loaded.failed,[]);assert.equal(ctx.sources.list()[0].id,'demo')
  await loaded.close();assert.equal(ctx.sources.list().length,0)
  await writeFile(join(dir,'demo.json'),'{}')
  assert.deepEqual((await loadSources(ctx,dir)).failed,['demo'])
  await remove(dir,'demo');assert.deepEqual(await installed(dir),[]);await fork.dispose()
})
