import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from 'cordis'
import type {} from '@cordisjs/plugin-database'
import Loader, { type EntryOptions } from '@cordisjs/plugin-loader'
import scanner from '../plugins/scan/index.ts'

test('扫描仅使用配置目录，跳过链接、重复曲目和重叠目录，隔离单项失败', async t => {
  const dir = await mkdtemp(join(await realpath(tmpdir()),'music-scan-'))
  t.after(() => rm(dir,{recursive:true,force:true}))
  const root = join(dir,'音乐'), sub = join(root,'专辑'), outside = join(dir,'outside')
  await mkdir(sub,{recursive:true})
  await mkdir(outside)
  const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000','hex')
  await writeFile(join(root,'a.wav'),wav)
  await writeFile(join(sub,'b.WAV'),wav)
  await writeFile(join(outside,'private.wav'),wav)
  await writeFile(join(root,'notes.txt'),'')
  await writeFile(join(root,'bad.flac'),'bad')
  await symlink(root,join(sub,'loop'),'dir')
  await symlink(join(outside,'private.wav'),join(root,'link.wav'))
  const linkedRoot = join(dir,'linked')
  await symlink(outside,linkedRoot,'dir')

  const ctx = new Context()
  ctx.baseUrl = new URL('../',import.meta.url).href
  const loader = await ctx.plugin(Loader,{})
  const entries: EntryOptions[] = JSON.parse(await readFile(new URL('../music.json',import.meta.url),'utf8'))
  try {
    for (const entry of entries) {
      if (!['database','sqlite','sources','library','local'].includes(entry.id!)) continue
      if (entry.id === 'sqlite') entry.config = {path:join(dir,'db.sqlite')}
      await ctx.loader.root.create(entry)
      await Promise.all(ctx.loader.getTasks())
    }
    const empty = await ctx.plugin(scanner,{})
    assert.deepEqual(await ctx.localScanner.scan(),{added:0,skipped:0,failed:0})
    await empty.dispose()
    const fork = await ctx.plugin(scanner,{roots:[root,sub,linkedRoot,join(dir,'missing')]})
    try {
      const results = await Promise.all([ctx.localScanner.scan(),ctx.localScanner.scan()])
      for (const result of results) assert.deepEqual(result,{added:2,skipped:5,failed:2})
      assert.deepEqual(await ctx.localScanner.scan(),{added:0,skipped:7,failed:2})
      assert.deepEqual((await ctx.library.list()).map(row => row.title).sort(),['a.wav','b.WAV'])
    } finally { await fork.dispose() }
  } finally { await loader.dispose() }
})
