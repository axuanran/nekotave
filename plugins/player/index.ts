import type { Track } from '../sources/index.ts'
import type { Context } from 'cordis'
declare module 'cordis' {
  interface Context { player: ReturnType<typeof createPlayer> }
  interface Events { 'player/started'(track: Track): void }
}
function failureReason(err: unknown) {
  const code = (err as {code?:string})?.code
  if (code === 'ENOENT') return '本地文件不存在'
  if (code === 'EACCES') return '文件读取权限不足'
  if (code === 'NO_PLAYABLE_URL') return '音源未提供播放地址，请检查授权或曲目可用性'
  if (code === 'SOURCE_OFFLINE') return '音源连接失败，请检查网络或服务状态'
  if (err instanceof Error && err.message.startsWith('音源不可用:')) return '音源未启用'
  return '无法加载曲目，请检查音源或文件'
}
export function mediaKey(track:Track, quality:string) {
  return JSON.stringify([track.sourceId,track.trackId,quality])
}
function createPlayer(ctx: Context) {
  let cache: Context['cache'] | undefined
  ctx.inject(['cache'], child => {
    cache = child.cache
    child.effect(() => () => { cache = undefined })
  })
  let retryable = false
  async function preload(id:string) {
    const service = cache
    if (!service || !service.snapshot().limit) return
    const {items,mode,current} = queue.snapshot()
    if (mode === 'shuffle' || mode === 'one') return
    const next = items[items.findIndex(t => t.entryId === current)+1] ?? (mode === 'loop' ? items[0] : undefined)
    if (!next || next.entryId === current || !sources.supportsFiles(next.sourceId)) return
    const quality = (await ctx.musicPrefs.read()).quality
    const key = mediaKey(next,quality)
    if (closed || id !== playId || service !== cache || service.lookup(key)) return
    const url = await sources.resource(next,quality,'preload')
    if (url && !closed && id === playId && service === cache && queue.snapshot().current === current)
      service.enqueue(key,next.title,url,'preload')
  }
  const { queue, sources } = ctx
  type Output = Omit<Context['engine'], 'dispose'> & { accepts?(track: Track): boolean }
  let engine: Output = ctx.engine
  let playId: string | undefined
  let quality = '', error = ''
  let selected: Track | undefined
  let resource = '', sourceQuality = ''
  let status: 'idle' | 'playing' | 'paused' | 'loading' = 'idle'
  let pending = Promise.resolve(), closed = false
  function serial(action: () => void | Promise<void>) {
    const task = pending.then(() => { if (!closed) return action() })
    pending = task.catch(() => {})
    return task
  }
  function stop() {
    quality = resource = sourceQuality = ''; selected = undefined
    playId = undefined; status = 'idle'; engine.stop()
  }
  const failed = new Set<string>()
  const played = new Set<string>()
  let active: string | undefined
  async function load(offset: number, reason: 'manual' | 'eof' | 'error' | 'retry' = 'manual') {
    if (reason !== 'error') error = ''
    const { items, current, mode } = queue.snapshot()
    if (reason === 'error' && active) failed.add(active)
    else if (reason !== 'retry') failed.clear()
    if (mode !== 'shuffle' || offset === 0) played.clear()
    const index = items.findIndex(i => i.entryId === current)
    stop()
    let start = Math.max(0, index + offset)
    if (mode === 'loop' && offset < 0 && index === 0) start = items.length - 1
    if (mode === 'one' && reason === 'eof') start = index
    let candidates = items.slice(start)
    if (mode === 'loop') candidates.push(...items.slice(0,start))
    if (mode === 'shuffle' && offset > 0) {
      if (current) played.add(current)
      const pool = items.filter(t => !failed.has(t.entryId) && (t.entryId !== current || items.length === 1))
      candidates = pool.filter(t => !played.has(t.entryId))
      if (!candidates.length) { played.clear(); candidates = pool }
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i+1))
        ;[candidates[i], candidates[j]] = [candidates[j], candidates[i]]
      }
    }
    for (const item of candidates) {
      if (failed.has(item.entryId)) continue
      if (closed) return
      await queue.select(item.entryId)
      if (closed) return
      status = 'loading'
      if (engine.accepts && !engine.accepts(item)) {
        status = 'idle'
        error = '当前输出不支持此音源，请切换输出设备'
        return
      }
      try {
        let actual = ''
        const requested = (await ctx.musicPrefs.read()).quality
        const retry = reason === 'retry' && item.entryId === active
        const cached = !retry && sources.supportsFiles(item.sourceId) && cache?.lookup(mediaKey(item,requested))
        const file = cached || await sources.locate(item, requested, label => {
          if (typeof label === 'string') actual = label.slice(0,40)
        })
        if (closed) return
        playId = engine.load(file)
        resource = file
        selected = item
        retryable = !retry && (!!cached || /^https?:\/\//i.test(file))
        quality = sourceQuality = cached ? '本地副本' : actual
        active = item.entryId
        status = 'playing'
        return
      } catch (err) {
        failed.add(item.entryId)
        status = 'idle'
        error = `《${item.title}》：${failureReason(err)}`
      }
    }
  }
  function next(expected = playId) {
    return serial(() => { if (expected && expected === playId) return load(1) })
  }
  function bind(engine: Output) {
  const offStarted = engine.onStarted((id, format) => {
    if (closed || id !== playId || !selected) return
    quality = [quality, format].filter(Boolean).join(' · ')
    const {sourceId,trackId,title,artist,album,duration} = selected
    void preload(id).catch(() => {})
    ctx.emit('player/started', {sourceId,trackId,title,artist,album,duration})
  })
  const off = engine.onEnd(event => {
    if (event.reason === 'eof' || event.reason === 'error') {
      const reason = event.reason
      serial(() => {
        if (event.playId !== playId) return
        if (reason === 'error' && retryable && queue.snapshot().current === active) return load(0,'retry')
        if (reason === 'error') error = `《${selected?.title}》：音频打开或解码失败（${event.message || '未知错误'}）`
        return load(1, reason)
      }).catch(console.error)
    }
  })
  return () => { offStarted(); off() }
  }
  let unbind = bind(engine)
  ctx.effect(() => () => { closed = true; unbind(); stop() })
  return {
    output: (target: Output, expected: Output, forcePause = false) => serial(() => {
      if (engine !== expected) throw Error('输出设备已变更')
      if (selected && target.accepts && !target.accepts(selected)) throw Error('输出不支持当前音源')
      const at = playId ? engine.position() ?? 0 : 0
      const paused = forcePause || status === 'paused'
      target.setVolume(engine.volume())
      engine.stop(); playId = undefined; unbind(); engine = target; unbind = bind(engine); error = ''
      if (!selected) return
      try {
        playId = engine.load(resource, at, paused)
        quality = sourceQuality
        status = paused ? 'paused' : 'playing'
      } catch (err) { stop(); error = failureReason(err) }
    }),
    snapshot: () => ({ playId, status, quality, error, position: playId ? engine.position() : null, volume: engine.volume() }), next,
    seek: (seconds: number) => serial(() => {
      if (!playId) throw Error('没有正在播放的曲目')
      engine.seek(seconds)
    }),
    setVolume: (value: number) => serial(() => engine.setVolume(value)),
    playList: (tracks: Track[], shuffle: boolean, revision: number) => serial(async () => {
      await queue.replace(tracks,shuffle,revision)
      await load(0)
    }),
    play: () => serial(() => load(0)),
    select: (id: string) => serial(async () => { await queue.select(id); await load(0) }),
    deduplicate: (revision: number) => serial(() => queue.deduplicate(revision)),
    edit: (id: string, delta: number, revision: number) => serial(() => queue.edit(id, delta, revision)),
    previous: () => serial(() => load(-1)),
    stop: () => serial(() => { error = ''; stop() }),
    pause: () => serial(() => { if (playId) { engine.pause(); status = 'paused' } }),
    resume: () => serial(() => { if (playId) { engine.resume(); status = 'playing' } }),
    flush: () => pending,
  }
}
export default { name: 'player', inject: ['engine','queue','sources','musicPrefs'], apply(ctx: Context) {
  ctx.provide('player'); ctx.set('player', createPlayer(ctx))
} }
