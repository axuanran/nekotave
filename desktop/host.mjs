import { join } from 'node:path'
import { serve } from '../web.ts'
import { loadSources } from './sources.mjs'

if (!process.send) throw Error('Desktop IPC required')
process.env.MUSIC_BIND = '127.0.0.1'
process.env.MUSIC_PORT = '0'
process.env.MUSIC_REQUESTS = 'off'
process.env.NEKOTAVE_STATE_DIR = process.cwd()
delete process.env.MUSIC_CONFIG
let closing = false, pending = Promise.resolve()
const startup = serve([], join(process.cwd(), 'music.db'), process.argv.includes('--smoke') ? true : undefined).then(async app => {
  if (process.argv.includes('--no-sources')) return {...app,failedSources:[]}
  const sources = await loadSources(app.ctx,join(process.cwd(),'sources'))
  return {...app, failedSources:sources.failed, async shutdown(){try {await sources.close()} finally {await app.shutdown()}}}
})
async function shutdown() {
  if (closing) return
  closing = true
  try { await pending; await (await startup).shutdown(); process.exit(0) } catch { process.exit(1) }
}
process.once('disconnect', shutdown)
async function add(files) {
  const {ctx} = await startup
  const tracks = []
  for (const file of files) {
    if (closing) return
    try { tracks.push(await ctx.sources.resolve('local',file)) } catch {}
  }
  if (tracks.length) {
    await ctx.library.save(tracks)
    await ctx.queue.append(...tracks)
    if (ctx.player.snapshot().status === 'idle') {
      const first = ctx.queue.snapshot().items.find(item => item.sourceId === 'local' && item.trackId === tracks[0].trackId)
      if (first) await ctx.player.select(first.entryId)
    }
  }
  if (process.argv.includes('--smoke')) {
    for (let i=0;i<60 && !(ctx.engine.position()>0);i++) await new Promise(resolve=>setTimeout(resolve,100))
  }
  if (!closing) process.send({failed:files.length-tracks.length,playing:ctx.engine.position()>0})
}
process.on('message', msg => {
  if (msg === 'stop') return void shutdown()
  if (!closing && Array.isArray(msg?.files)) pending = pending.then(()=>add(msg.files)).catch(()=>{
    if (!closing) process.send({failed:msg.files.length})
  })
})
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
try {
  const { port, token, failedSources } = await startup
  if (!closing) process.send({ port, token, failedSources })
} catch (error) {
  console.error('Nekotave Host:', error.message)
  if (process.connected) await new Promise(resolve => process.send({startupError:error.message},resolve))
  await shutdown()
}
