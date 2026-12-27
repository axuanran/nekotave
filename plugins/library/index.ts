import type { Context } from 'cordis'
import type { Track } from '../sources/index.ts'
import { createHash } from 'node:crypto'

type Row = { id: string; data: string }
export function libraryKey(track: Track): string {
  return createHash('sha256').update(JSON.stringify([track.sourceId,track.trackId])).digest('hex')
}
declare module '@cordisjs/plugin-database' { interface Tables { music_library: Row } }
declare module 'cordis' { interface Context { library: ReturnType<typeof library> } }
function library(ctx: Context) {
  const db = ctx.database
  return {
    async save(tracks: Track[]) {
      const rows = new Map<string,Row>()
      for (const track of tracks) {
        const id = libraryKey(track)
        rows.set(id, {id, data:JSON.stringify(track)})
      }
      if (rows.size) await db.upsert('music_library', [...rows.values()])
      return [...rows.keys()]
    },
    async import(source: string, inputs: string[]) {
      const tracks = await Promise.all(inputs.map(input => ctx.sources.resolve(source,input)))
      await this.save(tracks)
      return tracks
    },
    async get(id: string): Promise<Track> {
      if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw Error('无效曲目')
      const [row] = await db.get('music_library',{id})
      if (!row) throw Error('曲目不存在')
      return JSON.parse(row.data)
    },
    async list() {
      return (await db.get('music_library',{})).map(({id,data}) => {
        const {sourceId,title,artist,album,duration}: Track = JSON.parse(data)
        return {id,sourceId,title,artist,album,duration}
      })
    },
  }
}
export default {name:'library', inject:['sources','database','model'], apply(ctx: Context) {
  ctx.model.extend('music_library',{id:'string',data:'text'},{primary:'id'})
  ctx.provide('library'); ctx.set('library',library(ctx))
} }
