import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { Context } from 'cordis'
import Cache from '../plugins/cache/index.ts'

async function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'music-cache-'))
  const cacheDir = join(root, 'cache'), downloadDir = join(root, 'downloads')
  const server = createServer((req, res) => {
    if (req.url === '/missing') return res.writeHead(404).end()
    res.setHeader('content-type', 'audio/mpeg')
    res.write('abc')
    if (req.url !== '/slow') res.end(req.url === '/large' ? '123456' : 'd')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = `http://127.0.0.1:${address.port}`
  const open = async (limit = 8) => {
    const ctx = new Context()
    const fork = ctx.plugin(Cache, { cacheDir, downloadDir, limit, concurrency: 1 })
    await fork
    return { cache: ctx.cache, close: () => fork.dispose() }
  }
  const service = await open()
  t.after(async () => {
    await service.close()
    server.close()
    server.closeAllConnections()
    rmSync(root, { recursive: true, force: true })
  })
  return { ...service, open, url, cacheDir, downloadDir }
}

async function wait(cache: Context['cache'], id: string, status: string) {
  for (let i = 0; i < 500; i++) {
    const task = cache.snapshot().tasks.find(t => t.id === id)
    if (task?.status === status && (status !== 'running' || task.bytes)) return task
    await delay(10)
  }
  assert.fail(JSON.stringify(cache.snapshot()))
}

test('LRU respects lookups, persists across reload, clear preserves downloads and unrelated files', async t => {
  const { cache, url, open, close, cacheDir, downloadDir } = await setup(t)
  const load = (key: string) => wait(cache, cache.enqueue(key, key, url, 'preload'), 'completed')
  await load('a'); await load('b')
  assert.equal(readFileSync(cache.lookup('a')!, 'utf8'), 'abcd')
  await load('c')
  assert.equal(cache.lookup('b'), undefined)
  assert.ok(cache.lookup('a'))
  assert.equal(cache.snapshot().bytes, 8)
  const download = cache.enqueue('d', '../../track', url + '/song.mp3', 'download')
  assert.equal((await wait(cache, download, 'completed')).bytes, 4)
  assert.equal(dirname(cache.lookup('d')!), downloadDir)
  writeFileSync(join(cacheDir, 'other'), 'untouched')
  await close()
  const second = await open(4)
  try {
    assert.equal(second.cache.snapshot().bytes, 4)
    second.cache.clear()
    assert.deepEqual(readdirSync(cacheDir), ['other'])
    assert.equal(readFileSync(second.cache.lookup('d')!, 'utf8'), 'abcd')
    assert.equal(second.cache.snapshot().bytes, 0)
  } finally { await second.close() }
})

test('coalesce, cancel queued and running work, dispose removes partial files', async t => {
  const { cache, close, url, cacheDir, downloadDir } = await setup(t)
  const slow = cache.enqueue('a', 'A', url + '/slow', 'preload')
  assert.equal(cache.enqueue('a', 'A', url, 'preload'), slow)
  await wait(cache, slow, 'running')
  const queued = cache.enqueue('b', 'B', url, 'download')
  assert.equal(cache.cancel(queued), true)
  assert.equal(cache.cancel(queued), false)
  const download = cache.enqueue('d', 'D', url + '/slow', 'download')
  cache.clear()
  await wait(cache, slow, 'cancelled')
  await wait(cache, download, 'running')
  assert.deepEqual(readdirSync(cacheDir), [])
  await close()
  assert.deepEqual(readdirSync(downloadDir), [])
  assert.throws(() => cache.enqueue('x', 'X', url, 'download'))
})

test('reject invalid URLs, HTTP errors and oversized chunked responses without evicting existing cache', async t => {
  const { cache, url, cacheDir } = await setup(t)
  assert.throws(() => cache.enqueue('x', 'X', 'file:///tmp/x', 'download'))
  await wait(cache, cache.enqueue('a', 'A', url, 'preload'), 'completed')
  for (const name of ['missing','large']) {
    await wait(cache, cache.enqueue(name, name, `${url}/${name}`, 'preload'), 'failed')
    assert.equal(cache.lookup(name), undefined)
  }
  assert.ok(cache.lookup('a'))
  assert.equal(readdirSync(cacheDir).length, 1)
  assert.equal(cache.snapshot().bytes, 4)
})

test('zero capacity still allows explicit downloads from extensionless URLs', async t => {
  const { close, open, url } = await setup(t)
  await close()
  const service = await open(0)
  try {
    const { cache } = service
    assert.throws(() => cache.enqueue('x', 'X', url, 'preload'))
    await wait(cache, cache.enqueue('x', 'X', url, 'download'), 'completed')
    assert.match(cache.lookup('x')!, /\.mp3$/)
    assert.equal(cache.snapshot().bytes, 0)
  } finally { await service.close() }
})
