import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Context} from 'cordis'
import Loader, {type EntryOptions} from '@cordisjs/plugin-loader'
import type {} from '../plugins/collections/index.ts'

test('收藏与最近播放：跨源、去重、上限、重启恢复',async t => {
  const dir = await mkdtemp(join(tmpdir(),'nekotave-collections-'))
  t.after(() => rm(dir,{recursive:true,force:true}))
  const entries: EntryOptions[] = JSON.parse(await readFile(new URL('../music.json',import.meta.url),'utf8'))
  async function open() {
    const ctx = new Context()
    ctx.baseUrl = new URL('../',import.meta.url).href
    const fork = await ctx.plugin(Loader,{})
    for (const entry of entries) {
      if (!['database','sqlite','sources','library','collections'].includes(entry.id!)) continue
      if (entry.id === 'sqlite') entry.config = {path:join(dir,'db.sqlite')}
      await ctx.loader.root.create(entry)
      await Promise.all(ctx.loader.getTasks())
    }
    return {ctx,close:() => fork.dispose()}
  }
  const {ctx,close} = await open()
  const track = {sourceId:'local',trackId:'1',title:'测试曲目',artist:null,album:null,duration:null}
  const [a,b] = await ctx.library.save([track,{...track,sourceId:'remote'}])
  const service = ctx.musicCollections
  try {
    await assert.rejects(service.favorite('bad',true))
    await Promise.all([service.favorite(a,true),service.favorite(b,true),service.favorite(a,true)])
    for (let n=1;n<=101;n++) ctx.emit('player/started',{...track,trackId:String(n)})
    const after = await service.read()
    assert.equal(after.recent.length,100)
    assert.ok(!after.recent.includes(a))
    assert.deepEqual(after.favorites,[a,b])
    ctx.emit('player/started',track); ctx.emit('player/started',track)
    await service.favorite(a,false)
  } finally { await close() }
  const next = await open()
  try {
    const snapshot = await next.ctx.musicCollections.read()
    assert.deepEqual(snapshot.favorites,[b])
    assert.equal(snapshot.recent[0],a)
    assert.equal(new Set(snapshot.recent).size,100)
  } finally { await next.close() }
})
