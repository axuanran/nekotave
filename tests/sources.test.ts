import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registry, type Source } from '../plugins/sources/index.ts'

const track = { sourceId:'demo', trackId:'1', title:'Demo', artist:null, album:null, duration:2.5 }
const demo: Source = { id:'demo', name:'示例', async resolve(){ return {...track, extra:'private'} }, async locate(){ return '/demo.wav' } }

test('封面与歌词并发合并，失败可重试，卸载失效', async () => {
  const r = registry()
  let covers = 0, lyrics = 0
  const source = {...demo,
    async cover(){ covers++; return {format:'image/png',data:new Uint8Array([1])} },
    async lyrics(){ if (++lyrics === 1) throw Error('retry'); return 'song' },
  }
  const dispose = r.register(source)
  await Promise.all([r.cover(track),r.cover(track)])
  await assert.rejects(r.lyrics(track),/retry/)
  await Promise.all([r.lyrics(track),r.lyrics(track)])
  await r.lyrics(track)
  assert.deepEqual([covers,lyrics],[1,2])
  dispose(); r.register(source)
  await r.cover(track); await r.lyrics(track)
  assert.deepEqual([covers,lyrics],[2,3])
})

test('注册、重复注册、卸载和同实例重载', async () => {
  const r = registry()
  const dispose = r.register(demo)
  assert.throws(() => r.register(demo), /重复/)
  assert.deepEqual(await r.resolve('demo','1'), track)
  assert.equal(await r.cover(track), null)
  dispose()
  await assert.rejects(r.locate(track), /不可用/)
  r.register(demo)
  dispose()
  assert.equal(await r.locate(track), '/demo.wav')
})

test('拒绝无效来源、跨源元数据和空播放地址', async () => {
  const r = registry()
  assert.throws(() => r.register({...demo,name:' '}))
  for (const patch of [{sourceId:'other'}, {duration:NaN}, {title:' '}, {trackId:''}]) {
    const off = r.register({...demo, async resolve(){return {...track,...patch}}})
    await assert.rejects(r.resolve('demo','1'), /无效/)
    off()
  }
  r.register({...demo, async locate(){return ''}})
  await assert.rejects(r.locate(track), /地址无效/)
})
test('搜索能力、字段白名单、跨源拒绝与卸载', async () => {
  const r = registry()
  const off = r.register({...demo, async search(q){ return [{...track, sourceId:q, private:true}] }})
  assert.deepEqual(r.list()[0].capabilities,{search:true,cover:false,playlist:false,lyrics:false})
  assert.deepEqual(await r.search('demo',' demo '),[track])
  await assert.rejects(r.search('demo','other'),/无效/)
  await assert.rejects(r.search('demo','demo',AbortSignal.abort()),/abort/i)
  const pending = r.search('demo','demo')
  off()
  r.register(demo)
  await assert.rejects(pending,/变更/)
  await assert.rejects(r.search('demo','demo'),/不支持/)
})

test('歌单只接受本音源曲目并检查加载期间的卸载', async () => {
  const r = registry()
  const off = r.register({...demo, async playlist(id){ return [{...track,sourceId:id, private:true}] }})
  assert.deepEqual(await r.playlist('demo','demo'),[track])
  await assert.rejects(r.playlist('demo','other'),/无效/)
  const pending = r.playlist('demo','demo'); off()
  await assert.rejects(pending,/变更/)
})
