import type { Context } from 'cordis'
import type { Track } from '../sources/index.ts'

declare module '@cordisjs/plugin-database' {
  interface Tables { music_collections: { id: string; data: string } }
}
declare module 'cordis' { interface Context { musicCollections: ReturnType<typeof collections> } }

export function collections(ctx: Context) {
  const db = ctx.database
  let pending = Promise.resolve()
  function serial<T>(action: () => Promise<T>) {
    const task = pending.then(action)
    pending = task.then(() => {}, () => {})
    return task
  }
  async function ids(id: string): Promise<string[]> {
    const [row] = await db.get('music_collections',{id})
    return row ? JSON.parse(row.data) : []
  }
  async function update(id: string, key: string, include: boolean) {
    const list = (await ids(id)).filter(k => k !== key)
    if (include) list.unshift(key)
    if (id === 'recent' && list.length > 100) list.length = 100
    await db.upsert('music_collections',[{id,data:JSON.stringify(list)}])
  }
  return {
    record: (track: Track) => serial(async () => {
      // Queue entries can carry playback-only fields. Persist only track metadata.
      const {sourceId,trackId,title,artist,album,duration} = track
      const [key] = await ctx.library.save([{sourceId,trackId,title,artist,album,duration}])
      await update('recent',key,true)
    }),
    favorite: (key: string, include: boolean) => serial(async () => {
      await ctx.library.get(key)
      await update('favorites',key,include)
    }),
    read: () => serial(async () => ({favorites:await ids('favorites'),recent:await ids('recent')})),
    flush: () => pending,
  }
}

export default {name:'collections',inject:['database','model','library'],apply(ctx: Context) {
  ctx.model.extend('music_collections',{id:'string',data:'text'},{primary:'id'})
  const service = collections(ctx)
  ctx.provide('musicCollections'); ctx.set('musicCollections',service)
  ctx.on('player/started',(track: Track) => service.record(track).catch(() => console.warn('无法保存最近播放')))
  ctx.effect(() => () => service.flush())
} }
