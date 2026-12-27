import type { Context } from 'cordis'
import { realpath, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { parseFile, selectCover } from 'music-metadata'

const formats = new Set(['.wav','.mp3','.flac','.ape','.aac','.m4a','.ogg','.opus'])
export function isLocalAudio(file: string) {
  return formats.has(extname(file).toLowerCase())
}
async function locate(file: string) {
  const path = await realpath(file)
  if (!isLocalAudio(path) || !(await stat(path)).isFile()) throw Error(`不支持的本地音频: ${file}`)
  return path
}
async function resolve(file: string) {
  const path = await locate(file)
  const {common,format} = await parseFile(path, {duration:true,skipCovers:true})
  // Some parsers return empty metadata instead of throwing for truncated files.
  if (!format.container && !format.codec && !format.sampleRate) throw Error('无法识别本地音频')
  return { sourceId:'local', trackId:path, title:common.title || basename(path),
    artist:common.artist ?? null, album:common.album ?? null, duration:format.duration ?? null }
}
async function cover(file: string) {
  const {common} = await parseFile(await locate(file))
  return selectCover(common.picture) ?? null
}
const local = { resolve, locate, cover }
export default { name: 'source-local', inject: ['sources'], apply(ctx: Context) {
  ctx.effect(() => ctx.sources.register({ id:'local', name:'本地音乐', ...local }))
} }
