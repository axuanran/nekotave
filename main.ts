import { Context } from 'cordis'
import Loader, { type EntryOptions } from '@cordisjs/plugin-loader'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type {} from '@cordisjs/plugin-database'
import type {} from './plugins/engine-libmpv/index.ts'
import type {} from './plugins/sources/index.ts'
import type {} from './plugins/library/index.ts'
import type {} from './plugins/queue/index.ts'
import type {} from './plugins/player/index.ts'
import type {} from './plugins/cli/index.ts'
import type {} from './plugins/actions/index.ts'
import type {} from './plugins/preferences/index.ts'
import type {} from './plugins/track-actions/index.ts'

// Cordis SQLite resolves its config as a URL. Raw drive letters become URL schemes.
export function sqliteLocation(absolutePath: string, windows = process.platform === 'win32') {
  return pathToFileURL(absolutePath, { windows }).href
}

export async function start(path?: string, nullAudio?: boolean, interactive = false) {
  const entries: EntryOptions[] = JSON.parse(await readFile(process.env.MUSIC_CONFIG ?? new URL('./music.json', import.meta.url), 'utf8'))
  const ctx = new Context()
  ctx.baseUrl = new URL('./', import.meta.url).href
  const fork = ctx.plugin(Loader, {})
  await fork
  let closing: Promise<void> | undefined
  const close = () => closing ??= (async () => {
    await ctx.player?.flush()
    await ctx.queue?.flush()
    await fork.dispose()
  })()
  try {
    for (const entry of entries) {
      if (entry.id === 'cli' && !interactive) continue
      if (entry.id === 'sqlite') entry.config = { ...entry.config, path: sqliteLocation(resolve(path ?? entry.config?.path ?? 'music.db')) }
      if (entry.id === 'engine' && nullAudio !== undefined) entry.config = { ...entry.config, nullAudio }
      await ctx.loader.root.create(entry)
      await Promise.all(ctx.loader.getTasks())
      if (entry.id === 'engine' && !ctx.engine) throw Error('无法启动 libmpv，请检查 LIBMPV_PATH')
    }
    if (!ctx.player) throw Error('播放器未就绪')
    return { ctx, close }
  } catch (err) { await close(); throw err }
}
if (import.meta.main) {
  const {ctx, close} = await start(process.env.MUSIC_DB, undefined, true)
  try {
    if (!ctx.cli) throw Error('命令行入口需要启用 cli 插件')
    await ctx.cli.run(process.argv.slice(2))
  } finally { await close() }
}
