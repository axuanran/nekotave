import type { Context } from 'cordis'

type Action = { id: string; label: string; target: string; run: (id: string) => Promise<void> }
declare module 'cordis' { interface Context { musicActions: ReturnType<typeof registry> } }
function registry() {
  const actions = new Map<string, Action>()
  return {
    register(owner: Context, action: Action) {
      const { id } = action
      if (!/^[a-z][a-z0-9.-]{1,79}$/.test(id) || actions.has(id)) throw Error('无效或重复动作')
      actions.set(id, { ...action })
      owner.effect(() => () => { actions.delete(id) })
    },
    list(target: string) {
      return [...actions.values()].filter(a => a.target === target).map(({id,label}) => ({id,label}))
    },
    async run(target: string, action: string, id: string) {
      const item = actions.get(action)
      if (!item || item.target !== target || typeof id !== 'string') throw Error('动作不可用')
      await item.run(id)
    },
  }
}
export default { name: 'actions', apply(ctx: Context) {
  ctx.provide('musicActions'); ctx.set('musicActions', registry())
} }
