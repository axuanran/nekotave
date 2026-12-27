import type { Context } from 'cordis'
import { createInterface } from 'node:readline'
declare module 'cordis' { interface Context { cli: {run(files: string[]): Promise<void>} } }
export default { name: 'cli', inject: ['player','queue','library'], apply(ctx: Context) {
  ctx.provide('cli')
  ctx.set('cli', { async run(files: string[]) {
    if (files.length) {
      const tracks = await ctx.library.import('local', files)
      await ctx.queue.append(...tracks)
    }
    const rl = createInterface({input: process.stdin})
    const quit = () => rl.close()
    process.once('SIGTERM', quit); process.once('SIGINT', quit); rl.on('SIGINT', quit)
    const help = 'play pause resume next previous stop list status seek <秒> volume <0-100> quit'
    console.log('已就绪：'+help)
    try {
      for await (const line of rl) {
        const [op,arg,...rest] = line.trim().split(/\s+/)
        if (op === 'quit') break
        try {
          if (op === 'list') console.log(ctx.queue.snapshot(), ctx.player.snapshot())
          else if (op === 'status') console.log(ctx.player.snapshot())
          else if (op === 'seek' || op === 'volume') {
            if (!arg || rest.length) throw Error(help)
            if (op === 'seek') await ctx.player.seek(Number(arg))
            else await ctx.player.setVolume(Number(arg))
          } else if (op === 'play' || op === 'pause' || op === 'resume' || op === 'next' || op === 'previous' || op === 'stop') await ctx.player[op]()
          else console.log(help)
        } catch (err) { console.error(err instanceof Error ? err.message : err) }
      }
    } finally { rl.close(); process.off('SIGTERM', quit); process.off('SIGINT', quit) }
  } })
} }
