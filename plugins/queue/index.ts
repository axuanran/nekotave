import type { Context } from 'cordis'
import { randomUUID } from 'node:crypto'
import type { Track } from '../sources/index.ts'

const modes = ['order','loop','one','shuffle'] as const
type Mode = typeof modes[number]
const key = (t: Track) => JSON.stringify([t.sourceId,t.trackId])
type State = { mode: Mode; unique: boolean; revision: number; current: string | null; items: (Track & { entryId: string })[] }
declare module 'cordis' { interface Context { queue: Awaited<ReturnType<typeof openQueue>> } }
declare module '@cordisjs/plugin-database' { interface Tables { music_queue: { id: string; data: string } } }
async function openQueue(ctx: Context) {
  ctx.model.extend('music_queue', { id: 'string', data: 'text' }, { primary: 'id' })
  const db = ctx.database
  const [row] = await db.get('music_queue', { id: 'main' })
  let state: State = { mode:'order', unique:false, revision:0, current:null, items:[], ...(row ? JSON.parse(row.data) : {}) }
  let pending = Promise.resolve()
  function commit(edit: (draft: State) => void) {
    const task = pending.then(async () => {
      const draft = structuredClone(state)
      edit(draft); draft.revision++
      await db.upsert('music_queue', [{ id: 'main', data: JSON.stringify(draft) }])
      state = draft
    })
    pending = task.catch(() => {})
    return task
  }
  return {
    policy: (field: string, value: unknown) => commit(s => {
      if (field === 'mode' && modes.includes(value as Mode)) s.mode = value as Mode
      else if (field === 'unique' && typeof value === 'boolean') s.unique = value
      else throw Error('无效队列策略')
    }),
    deduplicate: (revision: number) => commit(s => {
      if (revision !== s.revision) throw Error('队列已更新')
      const current = s.items.find(t => t.entryId === s.current)
      const seen = new Set(current ? [key(current)] : [])
      s.items = s.items.filter(t => {
        if (t === current) return true
        const id = key(t)
        if (seen.has(id)) return false
        seen.add(id)
        return true
      })
    }),
    snapshot: () => structuredClone(state),
    revision: () => state.revision,
    edit: (id: string, delta: number, revision: number) => commit(s => {
      const i = s.items.findIndex(item => item.entryId === id)
      if (revision !== s.revision || i < 0) throw Error('队列已更新')
      if (!Number.isSafeInteger(delta) || i+delta < 0 || i+delta >= s.items.length) throw Error('位置无效')
      if (!delta && s.current === id) throw Error('不能移除当前曲目')
      const [item] = s.items.splice(i,1)
      if (delta) s.items.splice(i+delta,0,item)
    }),
    async insert(track: Track, position: 'next' | 'end') {
      let entryId: string = randomUUID()
      await commit(s => {
        const old = s.unique ? s.items.findIndex(t => key(t) === key(track)) : -1
        if (old >= 0) {
          entryId = s.items[old].entryId
          if (position === 'end' || entryId === s.current) return
          s.items.splice(old,1)
        }
        const index = position === 'end' ? s.items.length : s.items.findIndex(i => i.entryId === s.current) + 1
        s.items.splice(index, 0, { ...track, entryId })
      })
      return entryId
    },
    append: (...tracks: Track[]) => writeTracks(tracks),
    appendUnique: (track: Track, before?: string, revision?: number) => commit(s => {
      if (revision !== undefined && revision !== s.revision) throw Error('队列已更新')
      if (s.items.some(item => key(item) === key(track))) throw Error('歌曲已在队列中')
      const index = before ? s.items.findIndex(i => i.entryId === before) : s.items.length
      if (index < 0) throw Error('位置无效')
      s.items.splice(index, 0, { ...track, entryId: randomUUID() })
    }),
    replace: (tracks: Track[], shuffle: boolean, revision: number) => writeTracks(tracks,{shuffle,revision}),
    select: (id: string) => commit(s => {
      if (!s.items.some(i => i.entryId === id)) throw Error('队列项不存在')
      s.current = id
    }),
    flush: () => pending,
  }
  function writeTracks(tracks: Track[], replace?: {shuffle:boolean;revision:number}) {
    return commit(s => {
      if (replace) {
        if (!tracks.length || replace.revision !== s.revision) throw Error('歌单为空或队列已变化')
        s.items = []
        s.mode = 'order'
      }
      const seen = new Set(s.unique ? s.items.map(key) : [])
      for (const track of tracks) {
        if (s.unique && seen.has(key(track))) continue
        seen.add(key(track))
        s.items.push({ ...track, entryId: randomUUID() })
      }
      if (replace) {
        // One shuffled pass, independent of the persistent random playback policy.
        if (replace.shuffle) for (let i=s.items.length-1; i>0; i--) {
          const j = Math.floor(Math.random()*(i+1))
          ;[s.items[i],s.items[j]] = [s.items[j],s.items[i]]
        }
        s.current = s.items[0].entryId
      }
    })
  }

}
export default { name: 'queue', inject: ['database','model'], async apply(ctx: Context) {
  const queue = await openQueue(ctx)
  ctx.provide('queue'); ctx.set('queue', queue)
} }
