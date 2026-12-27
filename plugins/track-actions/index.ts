import type { Context } from 'cordis'
export default { name: 'track-actions', inject: ['musicActions','player','library','sources','queue'], apply(ctx: Context) {
  for (const [id,label] of [['player.play','立即播放，保留队列'],['queue.next','下一首播放'],['queue.append','添加到队尾']]) {
    ctx.musicActions.register(ctx, {id,label,target:'library', async run(key) {
      const track = await ctx.library.get(key)
      if (!ctx.sources.list().some(s => s.id === track.sourceId)) throw Error('音源已停用')
      const entry = await ctx.queue.insert(track, id === 'queue.append' ? 'end' : 'next')
      if (id === 'player.play') await ctx.player.select(entry)
    }})
  }
} }
