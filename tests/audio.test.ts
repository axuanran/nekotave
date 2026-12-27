import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from 'cordis'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import plugin, { createEngine, type End } from '@music/engine-libmpv'

function tone(dir: string, hz: number) {
  const file = join(dir, `${hz} Hz.wav`)
  const wav = Buffer.alloc(44 + 96000)
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28)
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  for (let i = 44; i < wav.length; i += 2) wav.writeInt16LE(Math.round(800 * Math.sin((i-44)*Math.PI*hz/48000)), i)
  writeFileSync(file, wav)
  return file
}
async function until(ok: () => boolean) {
  for (let i=0; i<200; i++) { if (ok()) return; await delay(20) }
  assert.fail('timed out: '+ok)
}
test('missing library', () => assert.throws(() => createEngine({library:'/missing/libmpv-test'}), /LIBMPV_PATH/))
test('Cordis: EOF, replace, stop, controls, unload and reload', async t => {
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'music-test-'))
  t.after(() => tmp.remove())
  const dir = tmp.path
  const a = tone(dir, 440), b = tone(dir, 660)
  const ctx = new Context()
  for (let cycle=0; cycle<2; cycle++) {
    const fork = ctx.plugin(plugin, {nullAudio:true})
    await fork
    const audio = ctx.engine
    try {
      const ends: End[] = []
      audio.onEnd(e => ends.push(e))
      const first = audio.load(a)
      await until(() => (audio.position() ?? 0) > 0.1)
      audio.pause(); await delay(80)
      const paused = audio.position(); await delay(120); assert.equal(audio.position(), paused)
      audio.setVolume(25); assert.throws(() => audio.setVolume(101))
      audio.seek(0.6); audio.resume()
      await until(() => ends.length === 1)
      assert.deepEqual(ends[0], {playId:first, reason:'eof'})
      const second = audio.load(b)
      await until(() => ends.length === 2)
      assert.deepEqual(ends[1], {playId:second, reason:'eof'})
      const ids = [audio.load(a),audio.load(b),audio.load(a)]
      audio.stop()
      const last = audio.load(b)
      await until(() => ends.length >= 6)
      assert.deepEqual(ends.slice(2), [...ids.map((playId,i)=>({playId,reason:i===2?'stop':'replaced'})),{playId:last,reason:'eof'}])
      const failed = audio.load(join(dir, 'missing.wav'))
      await until(() => ends.length === 7)
      assert.equal(ends[6].playId, failed)
      assert.equal(ends[6].reason, 'error')
      audio.load(a)
    } finally { await fork.dispose() }
    assert.equal(ctx.engine, undefined)
    audio.dispose(); assert.throws(() => audio.resume(), /closed/)
  }
})

import { start } from '../main.ts'
test('M1: WAV queue, EOF vs next, restart idle', async t => {
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'music-m1-'))
  t.after(() => tmp.remove())
  const path = join(tmp.path, 'queue.db')
  const {ctx, close} = await start(path, true)
  try {
    const tracks = await Promise.all([440,550,660].map(hz => ctx.sources.resolve('local', tone(tmp.path,hz))))
    assert.equal(tracks[0].duration, 1)
    assert.equal(await ctx.sources.cover(tracks[0]), null)
    await ctx.player.setVolume(32)
    assert.equal(ctx.player.snapshot().volume,32)
    await assert.rejects(ctx.player.setVolume(101))
    await assert.rejects(ctx.player.seek(1))
    await Promise.all(tracks.map(track => ctx.queue.append(track)))
    const [a,b,c] = ctx.queue.snapshot().items
    const started:string[] = []
    ctx.on('player/started',track=>{started.push(track.trackId)})
    await ctx.player.play()
    const first = ctx.player.snapshot().playId!
    await until(() => ctx.player.snapshot().position !== null)
    await until(() => started.length === 1)
    assert.match(ctx.player.snapshot().quality,/kHz/)
    await ctx.player.seek(0.5)
    assert.equal(ctx.queue.snapshot().current, a.entryId)
    await until(() => ctx.queue.snapshot().current === b.entryId && ctx.player.snapshot().status === 'playing')
    assert.equal(started.filter(id=>id===a.trackId).length,1)
    await ctx.player.next(first)
    assert.equal(ctx.queue.snapshot().current,b.entryId)
    await ctx.player.previous()
    const again = ctx.player.snapshot().playId!
    const off = ctx.engine.onEnd(e => { if (e.playId === again) void ctx.player.next(again) })
    await until(() => ctx.queue.snapshot().current === b.entryId && ctx.player.snapshot().status === 'playing')
    await ctx.player.flush(); off()
    assert.equal(ctx.queue.snapshot().current,b.entryId)
    await ctx.player.pause(); await ctx.player.resume()
    await ctx.player.next()
    assert.equal(ctx.queue.snapshot().current,c.entryId)
    await until(() => ctx.player.snapshot().status === 'idle')
    await ctx.queue.policy('mode','loop')
    await ctx.player.select(c.entryId); await ctx.player.next()
    assert.equal(ctx.queue.snapshot().current,a.entryId)
    await ctx.player.previous()
    assert.equal(ctx.queue.snapshot().current,c.entryId)
    await ctx.queue.policy('mode','one')
    const before = ctx.player.snapshot().playId
    await until(() => !!ctx.player.snapshot().playId && ctx.player.snapshot().playId !== before)
    assert.equal(ctx.queue.snapshot().current,c.entryId)
    await ctx.queue.policy('mode','shuffle')
    await ctx.player.next(); const second = ctx.queue.snapshot().current
    await ctx.player.next()
    assert.equal(new Set([c.entryId,second,ctx.queue.snapshot().current]).size,3)
    await ctx.player.stop()
    await ctx.queue.append(tracks[0])
    await ctx.queue.select(a.entryId)
    await ctx.player.deduplicate(ctx.queue.revision())
    await ctx.queue.policy('unique',true)
    await Promise.all([ctx.queue.append(tracks[0]),ctx.queue.insert(tracks[1],'end')])
    assert.equal(ctx.queue.snapshot().items.length,3)
    await assert.rejects(ctx.queue.policy('mode','invalid'))
    const saved = ctx.queue.snapshot()
    assert.equal((await ctx.musicPrefs.read()).click,'player.play')
    await assert.rejects(ctx.musicPrefs.set('click','unknown'))
    await ctx.musicPrefs.set('search','all')
    await close()
    const restarted = await start(path,true)
    try {
      assert.deepEqual(restarted.ctx.queue.snapshot(),saved)
      assert.equal((await restarted.ctx.musicPrefs.read()).search,'all')
      assert.equal(restarted.ctx.player.snapshot().status,'idle')
      assert.equal(restarted.ctx.engine.position(),null)
      const {sources, library, queue, player} = restarted.ctx
      const alternate = {...tracks[0], sourceId:'test'}
      let located = false
      const provider = {id:'test', name:'测试音源', resolve:async () => alternate,
        locate:async () => { located = true; return tracks[0].trackId }}
      const unregister = sources.register(provider)
      assert.throws(() => sources.register(provider))
      const savedIds = await library.save([tracks[0], alternate, alternate])
      assert.equal(savedIds.length,2)
      assert.equal((await library.list()).filter(row => savedIds.includes(row.id)).length,2)
      await queue.append(alternate)
      await player.select(queue.snapshot().items.at(-1)!.entryId)
      assert.ok(located)
      await assert.rejects(player.playList([],false,queue.revision()))
      await assert.rejects(player.playList(tracks,true,-1))
      await player.playList([...tracks,tracks[0]],true,queue.revision())
      const shuffled = queue.snapshot()
      assert.equal(shuffled.items.length,3)
      assert.equal(shuffled.current,shuffled.items[0].entryId)
      assert.equal(player.snapshot().status,'playing')
      unregister()
      await assert.rejects(sources.locate(alternate), /音源不可用/)
      await player.playList([alternate],false,queue.revision())
      assert.match(player.snapshot().error,/音源未启用/)
      assert.equal(player.snapshot().quality,'')
      await player.playList(shuffled.items,false,queue.revision())
      assert.equal(player.snapshot().error,'')
      assert.equal(player.snapshot().status,'playing')
    } finally { await restarted.close() }
  } finally { await close() }
})
