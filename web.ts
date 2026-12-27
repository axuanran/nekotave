import { start } from './main.ts'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import web from './plugins/web/index.ts'
import requests from './plugins/requests/index.ts'
import browser from './plugins/output-browser/index.ts'

export async function serve(files: string[], db?: string, silent?: boolean, libraryOnly = false, source = 'local') {
  const { ctx, close } = await start(db, silent)
  const forks: { dispose(): unknown }[] = []
  const token = randomBytes(24).toString('hex')
  const port = Number(process.env.MUSIC_PORT || 3200)
  async function shutdown() {
    try {
      for (const fork of forks.reverse()) await fork.dispose()
    } finally {
      await close()
    }
  }
  try {
    if (files.length) {
      const tracks = await ctx.library.import(source, files)
      if (!libraryOnly) await ctx.queue.append(...tracks)
    }
    for (const name of ['timer', 'server', 'webui', 'player-ui']) {
      const mod =
        name === 'player-ui' ? web : await import('@cordisjs/plugin-' + name)
      const config =
        name === 'server'
          ? { host: process.env.MUSIC_BIND || '127.0.0.1', port }
          : name === 'player-ui'
            ? { token }
            : {}
      const fork = ctx.plugin(mod.default ?? mod, config)
      forks.push(fork)
      await fork
    }
    if (process.env.MUSIC_BROWSER === 'on') {
      const fork = ctx.plugin(browser)
      forks.push(fork)
      await fork
    }
    if (process.env.MUSIC_REQUESTS !== 'off') {
      const fork = ctx.plugin(requests)
      forks.push(fork)
      await fork
    }
    const address = ctx.server._http.address()
    if (!address || typeof address === 'string') throw Error('无法获取 Web 监听端口')
    return { url: `http://127.0.0.1:${address.port}/music`, port: address.port, token, shutdown, ctx }
  } catch (e) {
    await shutdown()
    throw e
  }
}
if (import.meta.main) {
  const args = process.argv.slice(2)
  const inputs = args.filter(arg => arg !== '--library-only' && !arg.startsWith('--source='))
  const source = args.find(arg => arg.startsWith('--source='))?.slice(9)
  const app = await serve(inputs, process.env.MUSIC_DB, undefined, args.includes('--library-only'), source)
  console.log(
    'Nekotave 本机控制链接（请勿分享）:',
    app.url,
    '控制码:',
    app.token,
  )
  await Promise.race(
    ['SIGINT', 'SIGTERM'].map((signal) => once(process, signal)),
  )
  await app.shutdown()
}
