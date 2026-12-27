import type { Context } from 'cordis'
import { randomUUID } from 'node:crypto'
import type { Track } from '../sources/index.ts'
import { artwork, parseLyrics } from './media.ts'
import type {} from '@cordisjs/plugin-webui'
import type {} from '../collections/index.ts'
import { libraryKey } from '../library/index.ts'
import { mediaKey } from '../player/index.ts'
import type {} from '../cache/index.ts'
import type {} from '../scan/index.ts'

export default {
  name: 'nekotave-web',
  inject: ['player', 'queue', 'webui', 'library', 'sources', 'musicActions', 'musicPrefs'],
  apply(ctx: Context, { token }: { token: string }) {
    const { player, queue } = ctx
    let cache: Context['cache'] | undefined, scanner: Context['localScanner'] | undefined
    ctx.inject(['cache'], child => {
      cache = child.cache
      child.effect(() => () => { cache = undefined })
    })
    ctx.inject(['localScanner'], child => {
      scanner = child.localScanner
      child.effect(() => () => { scanner = undefined })
    })
    let collections: Context['musicCollections'] | undefined
    ctx.inject(['musicCollections'], child => {
      const service = child.musicCollections
      collections = service
      child.effect(() => () => { if (collections === service) collections = undefined })
    })
    const auth = ctx as any
    auth.provide('musicAccess')
    auth.set('musicAccess', { allowed: (key: string) => !!token && key === token })
    const hits = new Map<string, {track: Track, expires: number}>()
    const lists = new Map<string,{tracks:Track[],expires:number}>()
    function lookup(id: string) {
      const [token,index] = id.split(':')
      const list = lists.get(token)
      return list && index !== undefined ? {track:list.tracks[Number(index)],expires:list.expires} : hits.get(id)
    }
    function remember(track: Track) {
      if (hits.size >= 2000) hits.delete(hits.keys().next().value!)
      const id = randomUUID()
      hits.set(id, {track, expires: Date.now() + 600000})
      const {sourceId,title,artist,album,duration} = track
      return {id,sourceId,title,artist,album,duration,libraryKey:libraryKey(track)}
    }
    async function search(sourceId: string, query: unknown) {
      if (typeof query !== 'string' || !query.trim() || query.length > 160) return {error:'请输入 1–160 个字符'}
      const providers = ctx.sources.list().filter(s => s.capabilities.search && (!sourceId || s.id === sourceId))
      const groups = await Promise.all(providers.map(async ({id,name}) => {
        const signal = AbortSignal.timeout(5000)
        try {
          const rows = await Promise.race([
            ctx.sources.search(id, query, signal),
            new Promise<never>((_,reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true})),
          ])
          const unique = new Map(rows.map(t => [t.trackId,t]))
          return {name, rows:[...unique.values()].slice(0,30).map(remember)}
        } catch {
          return {name, rows:[], error:signal.aborted ? '搜索超时' : '搜索失败'}
        }
      }))
      return {groups}
    }
    ctx.webui.addEntry<{ control: (...args: any[]) => Promise<unknown> }>(
      {
        modulePath: 'nekotave-v43',
        baseUrl: import.meta.url,
        manifest: './client/manifest.json',
        routes: ['/music'],
      },
      {
        async control(
          key: string,
          action: string,
          revision: number,
          id: string,
          value: number,
        ) {
          if (!token || key !== token) return { denied: true }
          try {
            switch (action) {
              case 'scanLocal': {
                if (!scanner) return {error:'扫描插件未启用'}
                const {added,skipped,failed} = await scanner.scan()
                return {message:`新增 ${added} · 跳过 ${skipped} · 失败 ${failed}`}
              }
              case 'download': {
                const service = cache
                const track = queue.snapshot().items.find(t => t.entryId === id)
                if (!track || !service) return {error:'歌曲或下载服务不可用'}
                const quality = (await ctx.musicPrefs.read()).quality
                const url = await ctx.sources.resource(track,quality,'download')
                if (!url || service !== cache) return {error:'音源未提供可下载资源'}
                service.enqueue(mediaKey(track,quality),track.title,url,'download')
                return {message:'已提交下载'}
              }
              case 'cancelTask': return {message:cache?.cancel(id) ? '已取消' : '任务已结束'}
              case 'clearCache':
                cache?.clear()
                return {message:'已清理缓存，保留手动下载'}
              case 'storage': {
                const {items,current} = queue.snapshot()
                const track = items.find(t => t.entryId === current) ?? items[0]
                return {storage:cache?.snapshot(), scan:!!scanner,
                  target: track && ctx.sources.supportsFiles(track.sourceId) ? track.entryId : null}
              }
              case 'cover':
              case 'lyrics': {
                const snapshot = queue.snapshot()
                const track = snapshot.items.find(t => t.entryId === snapshot.current) ?? snapshot.items[0]
                if (!track || track.entryId !== id) return {error:'当前曲目已变化'}
                return action === 'cover' ? {art:artwork(await ctx.sources.cover(track))}
                  : {lines:parseLyrics(await ctx.sources.lyrics(track))}
              }
              case 'playlist': {
                if (typeof value !== 'string') return {error:'歌单标识无效'}
                const tracks = await ctx.sources.playlist(id,value)
                const handle = randomUUID()
                if (lists.size >= 8) lists.delete(lists.keys().next().value!)
                lists.set(handle,{tracks, expires:Date.now()+600000})
                return {handle, rows:tracks.map(({title,artist,album,duration,sourceId},i) =>
                  ({id:`${handle}:${i}`,title,artist,album,duration,sourceId,libraryKey:libraryKey(tracks[i])}))}
              }
              case 'listPlay':
              case 'listShuffle':
              case 'listAppend': {
                const list = lists.get(id)
                if (!list || list.expires <= Date.now()) return {error:'歌单已过期，请重新打开'}
                if (!list.tracks.length) return {error:'歌单为空'}
                if (!ctx.sources.list().some(s => s.id === list.tracks[0].sourceId)) return {error:'音源已停用'}
                if (action === 'listAppend') await queue.append(...list.tracks)
                else await player.playList(list.tracks,action === 'listShuffle',revision)
                break
              }
              case 'search':
                return await search(id,value)
              case 'hit':
              case 'hitNext':
              case 'hitPlay':
              case 'hitAdd': {
                const hit = lookup(id)
                if (!hit?.track || hit.expires <= Date.now()) return {error:'搜索结果已过期，请重新搜索'}
                const op = action === 'hit' ? (await ctx.musicPrefs.read()).click :
                  action === 'hitNext' ? 'queue.next' : action === 'hitAdd' ? 'queue.append' : 'player.play'
                const [key] = await ctx.library.save([hit.track])
                await ctx.musicActions.run('library',op,key)
                break
              }
              case 'favorite':
              case 'favoriteHit': {
                const service = collections
                if (!service) return {error:'收藏插件未启用'}
                if (value !== 0 && value !== 1) return {error:'收藏操作无效'}
                let key = id
                if (action === 'favoriteHit') {
                  const hit = lookup(id)
                  if (!hit?.track || hit.expires <= Date.now()) return {error:'歌曲已过期，请重新打开'}
                  ;[key] = await ctx.library.save([hit.track])
                }
                await service.favorite(key, value === 1)
                return {collections:await service.read(),savedKey:key}
              }
              case 'library':
                return { collections: await collections?.read(), tracks: await ctx.library.list(), sources: ctx.sources.list(),
                  prefs: await ctx.musicPrefs.read(), actions: ctx.musicActions.list('library') }
              case 'preference':
                if (id !== 'click' && id !== 'layout' && id !== 'search' && id !== 'quality') throw Error('未知偏好')
                if (typeof value !== 'string') throw Error('偏好类型错误')
                await ctx.musicPrefs.set(id,value)
                return { prefs: await ctx.musicPrefs.read() }
              case 'track':
                await ctx.musicActions.run('library', (await ctx.musicPrefs.read()).click, id)
                break
              case 'enqueue': {
                await ctx.musicActions.run('library','queue.append',id)
                break
              }
              case 'policy':
                await queue.policy(id,value)
                break
              case 'deduplicate':
                await player.deduplicate(revision)
                break
              case 'state':
                break
              case 'select':
                await player.select(id)
                break
              case 'edit':
                await player.edit(id, value, revision)
                break
              case 'seek':
                await player.seek(value)
                break
              case 'volume':
                await player.setVolume(value)
                break
              case 'pause':
              case 'resume':
              case 'stop':
              case 'play':
                await player[action]()
                break
              default:
                return { error: '无效操作' }
            }
            const state = player.snapshot()
            if (revision === queue.revision()) return { state }
            const labels = new Map(ctx.sources.list().map(s => [s.id,s.name]))
            const q = queue.snapshot()
            return {
              state,
              queue: {
                ...q,
                items: q.items.map(({ sourceId, entryId, title, artist, album, duration }) => ({
                  sourceId, entryId, title, artist, album, duration, sourceName: labels.get(sourceId) ?? sourceId,
                })),
              },
            }
          } catch {
            return { error: '操作未完成，请检查队列和音频文件' }
          }
        },
      },
    )
  },
}
