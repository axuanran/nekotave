import type { Context } from 'cordis'

export interface Track {
  sourceId: string
  trackId: string
  title: string
  artist: string | null
  album: string | null
  duration: number | null
}
export interface Source {
  id: string
  name: string
  resolve(input: string): Promise<Track>
  locate(trackId: string, quality?: string, reportQuality?: (actual: string) => void): Promise<string>
  resource?(trackId:string, quality:string, purpose:'download'|'preload'): Promise<string | null>
  lyrics?(trackId: string): Promise<string | null>
  search?(query: string, signal: AbortSignal): Promise<Track[]>
  playlist?(id: string, signal: AbortSignal): Promise<Track[]>
  cover?(trackId: string): Promise<{data: Uint8Array; format: string} | null>
}
const text = (value: unknown) => typeof value === 'string' && !!value.trim() && !value.includes('\0')
// Per-registration LRU. Coalesce simultaneous clients, never retain a failed request.
function cached<T>(limit: number, accept: (value:T) => boolean) {
  const entries = new Map<string,{expires:number; result:Promise<T|null>}>()
  return (id:string, load:()=>Promise<T|null>) => {
    const hit = entries.get(id)
    entries.delete(id)
    if (hit && hit.expires > Date.now()) {
      entries.set(id,hit)
      return hit.result
    }
    if (entries.size >= limit) entries.delete(entries.keys().next().value!)
    const result = Promise.resolve().then(load)
    const discard = () => { if (entries.get(id)?.result === result) entries.delete(id) }
    entries.set(id,{expires:Date.now()+300000,result})
    result.then(value => { if (!value || !accept(value)) discard() },discard)
    return result
  }
}
export function registry() {
  function registration(source: Source) {
    const covers = cached<{data:Uint8Array;format:string}>(8, v => v.data instanceof Uint8Array && v.data.byteLength <= 2097152)
    const lyrics = cached<string>(64, v => v.length <= 128000)
    return { source,
      cover: (id:string) => source.cover ? covers(id, () => source.cover!(id)) : null,
      lyrics: (id:string) => source.lyrics ? lyrics(id, () => source.lyrics!(id)) : null,
    }
  }
  const providers = new Map<string, ReturnType<typeof registration>>()
  function entryFor(id: string) {
    const source = providers.get(id)
    if (!source) throw Error(`音源不可用: ${id}`)
    return source
  }
  const get = (id:string) => entryFor(id).source
  return {
    register(source: Source) {
      const id = source.id
      if (!text(id) || providers.has(id)) throw Error(`音源标识无效或重复: ${id}`)
      if (!text(source.name) || typeof source.resolve !== 'function' || typeof source.locate !== 'function' ||
          [source.resource,source.cover,source.lyrics,source.search,source.playlist].some(fn => fn !== undefined && typeof fn !== 'function')) throw Error('音源接口无效')
      const entry = registration(source)
      providers.set(id, entry)
      return () => { if (providers.get(id) === entry) providers.delete(id) }
    },
    list: () => Array.from(providers, ([id,{source}]) => ({id,name:source.name,
      capabilities: {playlist: !!source.playlist, lyrics: !!source.lyrics, cover: !!source.cover, search: !!source.search} })),
    async playlist(id: string, listId: string, signal = AbortSignal.timeout(60000)) {
      const source = get(id), entry = providers.get(id)
      if (!source.playlist || !text(listId) || listId.length > 256) throw Error('歌单不可用')
      signal.throwIfAborted()
      const rows = await source.playlist(listId, signal)
      signal.throwIfAborted()
      if (entry !== providers.get(id)) throw Error('音源已变更')
      if (!Array.isArray(rows) || rows.length > 10000) throw Error('歌单无效')
      return rows.map(t => normalize(id,t))
    },
    async search(id: string, query: string, signal = new AbortController().signal) {
      const source = get(id)
      if (!source.search) throw Error('音源不支持搜索')
      if (!text(query)) throw Error('搜索内容无效')
      signal.throwIfAborted()
      const entry = providers.get(id)
      const results = await source.search(query.trim(), signal)
      signal.throwIfAborted()
      if (providers.get(id) !== entry) throw Error('音源已变更')
      if (!Array.isArray(results)) throw Error('搜索结果无效')
      return results.map(track => normalize(id, track))
    },
    async resolve(id: string, input: string) {
      return normalize(id, await get(id).resolve(input))
    },
    supportsFiles: (id:string) => !!providers.get(id)?.source.resource,
    async resource(track: Track, quality:string, purpose:'download'|'preload') {
      const entry = entryFor(track.sourceId)
      const url = await entry.source.resource?.(track.trackId,quality,purpose)
      if (providers.get(track.sourceId) !== entry || !url || !/^https?:\/\//i.test(url)) return null
      return url
    },
    async locate(track: Track, quality = 'standard', reportQuality?: (actual: string) => void) {
      const location = await get(track.sourceId).locate(track.trackId, quality, reportQuality)
      if (!text(location)) throw Error('音源返回的播放地址无效')
      return location
    },
    cover: async (track: Track) => entryFor(track.sourceId).cover(track.trackId),
    lyrics: async (track: Track) => entryFor(track.sourceId).lyrics(track.trackId),
  }
}
function normalize(id: string, track: Track): Track {
  if (track?.sourceId !== id || !text(track.trackId)) throw Error('音源返回的曲目标识无效')
  const { trackId, title, artist, album, duration } = track
  if (!text(title) || ![artist, album].every(v => v === null || typeof v === 'string') ||
      (duration !== null && (!Number.isFinite(duration) || duration < 0))) throw Error('音源返回的曲目元数据无效')
  return {sourceId:id, trackId, title, artist, album, duration}
}
declare module 'cordis' { interface Context { sources: ReturnType<typeof registry> } }
export default { name:'sources', apply(ctx: Context) {
  ctx.provide('sources'); ctx.set('sources', registry())
} }
