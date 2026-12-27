import type { Context } from 'cordis'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { libraryKey } from '../library/index.ts'
import { isLocalAudio } from '../source-local/index.ts'

type Result = { added:number; skipped:number; failed:number }
declare module 'cordis' { interface Context { localScanner: {scan(): Promise<Result>} } }

async function scan(ctx: Context, roots: string[]): Promise<Result> {
  const result = {added:0, skipped:0, failed:0}
  if (!roots.length) return result
  const known = new Set((await ctx.library.list()).map(row => row.id))
  const visited = new Set<string>()
  async function visit(dir: string) {
    try {
      if (visited.has(dir) || (await lstat(dir)).isSymbolicLink() || await realpath(dir) !== dir) {
        result.skipped++
        return
      }
      visited.add(dir)
      for (const entry of await readdir(dir,{withFileTypes:true})) {
        const file = join(dir,entry.name)
        if (entry.isDirectory()) await visit(file)
        else if (!entry.isFile() || !isLocalAudio(file)) result.skipped++
        else {
          try {
            const track = await ctx.sources.resolve('local',file)
            const id = libraryKey(track)
            if (known.has(id) || track.trackId !== file) { result.skipped++; continue }
            await ctx.library.save([track])
            known.add(id)
            result.added++
          } catch { result.failed++ }
        }
      }
    } catch { result.failed++ }
  }
  for (const root of roots) await visit(root)
  return result
}

export default { name:'scan', inject:['library','sources'], apply(ctx: Context, config: {roots?:string[]} = {}) {
  const {roots = []} = config
  if (!Array.isArray(roots) || roots.some(root => typeof root !== 'string' || !root.trim())) throw Error('扫描目录配置无效')
  const dirs = roots.map(root => resolve(root))
  let running: Promise<Result> | undefined
  ctx.provide('localScanner')
  ctx.set('localScanner',{scan() {
    return running ??= scan(ctx,dirs).finally(() => { running = undefined })
  }})
} }
