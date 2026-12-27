import type { Context } from 'cordis'
import { createHash, randomUUID } from 'node:crypto'
import { linkSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, utimesSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'

export interface CacheConfig {
  cacheDir?: string // 默认 .cordis/cache
  downloadDir?: string // 默认 downloads；手动下载不参与淘汰
  limit?: number // 字节，默认 512 MiB，0 禁用预载
  concurrency?: number // 默认 2
}
type Kind = 'download' | 'preload'
type Task = { id: string; title: string; kind: Kind; bytes: number; status: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed' }
type Job = { hash: string; url: URL; task: Task; controller: AbortController }
type Entry = { path: string; bytes: number; time: number }
declare module 'cordis' { interface Context { cache: ReturnType<typeof createCache> } }

function digest(key: string) { return createHash('sha256').update(key).digest('hex') }
const audioExtensions: Record<string, string> = {
  'audio/mpeg': '.mp3', 'audio/flac': '.flac', 'audio/x-flac': '.flac', 'audio/ogg': '.ogg',
  'audio/mp4': '.m4a', 'audio/wav': '.wav', 'audio/aac': '.aac', 'audio/webm': '.webm',
}
function index(dir: string, pattern: RegExp) {
  const entries = new Map<string, Entry>()
  if (!lstatSync(dir, { throwIfNoEntry: false })) return entries
  for (const name of readdirSync(dir)) {
    const hash = pattern.exec(name)?.[1]
    if (!hash) continue
    const path = join(dir, name)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (stat?.isFile() && stat.size) entries.set(hash, { path, bytes: stat.size, time: stat.mtimeMs })
  }
  return new Map([...entries].sort((a, b) => a[1].time - b[1].time))
}

function createCache(ctx: Context, config: CacheConfig) {
  const { limit = 512 * 1024 ** 2, concurrency = 2 } = config
  if (!Number.isSafeInteger(limit) || limit < 0 || !Number.isSafeInteger(concurrency) || concurrency < 1) throw Error('无效缓存配置')
  const cacheDir = resolve(config.cacheDir ?? '.cordis/cache')
  const downloadDir = resolve(config.downloadDir ?? 'downloads')
  if (cacheDir === downloadDir) throw Error('缓存目录和下载目录不能相同')
  const cache = index(cacheDir, /^([a-f0-9]{64})\.audio$/)
  const downloads = index(downloadDir, /--([a-f0-9]{64})\.[a-z0-9]{1,8}$/)
  let bytes = [...cache.values()].reduce((n, entry) => n + entry.bytes, 0)
  let closed = false
  const tasks = new Map<string, Task>()
  const jobs = new Map<string, Job>()
  const active = new Set<Promise<void>>()

  function evict(target: number) {
    for (const [hash, entry] of cache) {
      if (bytes <= target) break
      rmSync(entry.path, { force: true })
      cache.delete(hash)
      bytes -= entry.bytes
    }
  }
  evict(limit)

  function find(hash: string, entries: Map<string, Entry>) {
    const entry = entries.get(hash)
    if (!entry) return
    const stat = lstatSync(entry.path, { throwIfNoEntry: false })
    if (!stat?.isFile() || stat.size !== entry.bytes) {
      entries.delete(hash)
      if (entries === cache) bytes -= entry.bytes
      return
    }
    if (entries === cache) {
      cache.delete(hash)
      cache.set(hash, entry)
      const now = new Date()
      utimesSync(entry.path, now, now)
    }
    return entry
  }

  async function run({ task, url, hash, controller: { signal } }: Job) {
    const manual = task.kind === 'download'
    const dir = manual ? downloadDir : cacheDir
    const tmp = join(dir, `.${task.id}.part`)
    let created = false
    task.status = 'running'
    try {
      const hit = find(hash, downloads) ?? (!manual && find(hash, cache))
      if (hit) {
        task.bytes = hit.bytes
        task.status = 'completed'
        return
      }
      mkdirSync(dir, { recursive: true })
      const file = await open(tmp, 'wx', 0o600)
      created = true
      let mime: string | undefined
      try {
        const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(300_000)]) })
        mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
        if (response.status !== 200 || !response.body || (mime && !mime.startsWith('audio/') && !['application/octet-stream', 'video/mp4', 'application/ogg'].includes(mime)) || (!manual && Number(response.headers.get('content-length')) > limit)) {
          await response.body?.cancel()
          throw Error('无效或过大的音频响应')
        }
        for await (const chunk of response.body) {
          signal.throwIfAborted()
          if (!manual && task.bytes + chunk.length > limit) throw Error('超过缓存容量')
          await file.writeFile(chunk)
          task.bytes += chunk.length
        }
      } finally { await file.close() }
      signal.throwIfAborted()
      if (!task.bytes) throw Error('音频为空')
      const title = Array.from(task.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().replace(/^\.+/, '')).slice(0, 40).join('') || 'track'
      const suffix = extname(url.pathname).toLowerCase()
      const ext = /^\.(mp3|flac|ogg|opus|wav|m4a|aac|webm|mp4|wma|ape)$/.test(suffix) ? suffix : audioExtensions[mime ?? ''] ?? '.audio'
      const path = join(dir, manual ? `${title}--${hash}${ext}` : `${hash}.audio`)
      const entry = { path, bytes: task.bytes, time: Date.now() }
      if (manual) {
        linkSync(tmp, path) // 原子发布，不覆盖用户已有文件
        downloads.set(hash, entry)
      } else {
        evict(limit - task.bytes)
        renameSync(tmp, path)
        cache.set(hash, entry)
        bytes += task.bytes
      }
      task.status = 'completed'
    } catch {
      task.status = signal.aborted ? 'cancelled' : 'failed'
    } finally {
      try { if (created) rmSync(tmp, { force: true }) } catch { task.status = 'failed' }
    }
  }

  function trimHistory() {
    for (const key of tasks.keys()) {
      if (tasks.size <= 100) break
      if (!jobs.has(key)) tasks.delete(key)
    }
  }
  function pump() {
    if (closed) return
    for (const [id, job] of jobs) {
      if (active.size >= concurrency) break
      if (job.task.status !== 'queued') continue
      const done = run(job).finally(() => {
        active.delete(done)
        jobs.delete(id)
        trimHistory()
        pump()
      })
      active.add(done)
    }
  }
  function cancel(id: string) {
    const job = jobs.get(id)
    if (!job || !['queued','running'].includes(job.task.status)) return false
    if (job.task.status === 'queued') jobs.delete(id)
    job.task.status = 'cancelled'
    job.controller.abort()
    trimHistory()
    return true
  }
  ctx.effect(() => async () => {
    closed = true
    for (const id of jobs.keys()) cancel(id)
    await Promise.all(active)
  })
  return {
    lookup(key: string) {
      const hash = digest(key)
      return (find(hash, downloads) ?? find(hash, cache))?.path
    },
    enqueue(key: string, title: string, url: string, kind: Kind): string {
      if (closed) throw Error('缓存服务已关闭')
      const remote = new URL(url)
      if (!key || !['http:', 'https:'].includes(remote.protocol) || !['download','preload'].includes(kind)) throw Error('无效下载任务')
      if (!limit && kind === 'preload') throw Error('缓存已禁用')
      const hash = digest(key)
      for (const job of jobs.values()) {
        if (job.hash === hash && job.task.kind === kind && !job.controller.signal.aborted) return job.task.id
      }
      const task: Task = { id: randomUUID(), title, kind, bytes: 0, status: 'queued' }
      tasks.set(task.id, task)
      jobs.set(task.id, { hash, task, url: remote, controller: new AbortController() })
      pump()
      return task.id
    },
    cancel,
    clear() {
      for (const [id, job] of jobs) if (job.task.kind === 'preload') cancel(id)
      evict(0)
    },
    snapshot: () => ({ bytes, limit, tasks: Array.from(tasks.values(), task => ({ ...task })) }),
  }
}
export default { name: 'cache', apply(ctx: Context, config: CacheConfig = {}) {
  ctx.provide('cache')
  ctx.set('cache', createCache(ctx, config))
} }
