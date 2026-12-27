import type { Context } from 'cordis'
const defaults = { click: 'player.play', search: 'current', layout: 'mixed', quality: 'standard' }
type Key = keyof typeof defaults
declare module '@cordisjs/plugin-database' { interface Tables { music_preferences: { id: string; value: string } } }
declare module 'cordis' { interface Context { musicPrefs: ReturnType<typeof preferences> } }
function preferences(ctx: Context) {
  function valid(key: Key, value: string) {
    switch (key) {
      case 'quality': return ['standard','high','lossless'].includes(value)
      case 'click': return ctx.musicActions.list('library').some(a => a.id === value)
      case 'search': return ['current','all'].includes(value)
      case 'layout': return ['mixed','unified','independent'].includes(value)
      default: return false
    }
  }
  return {
    async read() {
      const result = { ...defaults }
      for (const {id,value} of await ctx.database.get('music_preferences', {})) {
        if (valid(id as Key,value)) result[id as Key] = value
      }
      return result
    },
    async set(id: Key, value: string) {
      if (!valid(id,value)) throw Error('无效设置')
      await ctx.database.upsert('music_preferences', [{id,value}])
    },
  }
}
export default { name: 'preferences', inject: ['database','model','musicActions'], apply(ctx: Context) {
  ctx.model.extend('music_preferences',{id:'string',value:'string'},{primary:'id'})
  ctx.provide('musicPrefs'); ctx.set('musicPrefs', preferences(ctx))
} }
