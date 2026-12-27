import { start } from '../main.ts'
import { execFileSync } from 'node:child_process'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

const dir = mkdtempDisposableSync(join(tmpdir(),'music-formats-'))
const {ctx,close} = await start(join(dir.path,'test.db'),true)
const ff = (...args:string[]) => execFileSync('ffmpeg',['-loglevel','error',...args])
async function sample(label:string) {
  const cpu = process.cpuUsage(), time = performance.now()
  await wait(3000)
  const {user,system} = process.cpuUsage(cpu)
  console.log(label, (process.memoryUsage.rss()/1048576).toFixed(1),'MiB', ((user+system)/(performance.now()-time)/10).toFixed(2),'% CPU')
}
try {
  const image = join(dir.path,'cover.png')
  ff('-f','lavfi','-i','color=red:s=32x32','-frames:v','1',image)
  for (const ext of ['mp3','flac','m4a','ogg','opus','aac']) {
    const path = join(dir.path,'test.'+ext)
    const cover = ext === 'mp3' ? ['-i',image,'-map','0:a','-map','1:v','-c:v','copy','-disposition:v','attached_pic'] : []
    ff('-f','lavfi','-i','sine=duration=1',...cover,'-metadata','title=Song','-metadata','artist=Artist','-metadata','album=Album',path)
    const track = await ctx.sources.resolve('local', path)
    if (ext === 'mp3') {
      assert.deepEqual([track.title,track.artist,track.album],['Song','Artist','Album'])
      assert.ok((await ctx.sources.cover(track))?.data.length)
    }
    await ctx.queue.append(track)
    console.log(ext,track.title,track.duration)
  }
  await sample('idle')
  const ends:string[] = []
  ctx.engine.onEnd(e => ends.push(e.reason))
  await ctx.player.play()
  await sample('playing')
  for(let i=0;i<100 && ends.length<6;i++) await wait(100)
  assert.deepEqual(ends,Array(6).fill('eof'))
} finally { await close(); dir.remove() }
