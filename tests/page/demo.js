export default function (ctx) {
  ctx.inject(['musicUI'], scope => {
    scope.effect(() => {
      const off = scope.musicUI.register({ id:'demo.home', slot:'home', label:'测试首页', mount(el, api) {
        el.textContent = '曲目数量：' + api.snapshot().queue.items.length
        return () => { window.homeDisposed = true }
      } })
      window.removeHome = off
      return off
    })
    for (const slot of ['nav','player','queue']) scope.effect(() => scope.musicUI.register({
      id:'demo.'+slot, slot, label:'测试'+slot, run: () => { window.clicked = slot },
    }))
  })
  ctx.inject(['musicPages'], scope => {
    scope.effect(() => scope.musicPages.register('local', (el, { tracks, source, activate, query }) => {
      if (query === 'fail') throw Error('expected page failure')
      el.textContent = `${source.name}专页 · ${tracks.length}`
      const button = document.createElement('button')
      button.textContent = '操作首曲'
      button.onclick = () => activate(tracks[0]?.id)
      el.append(button)
      return () => { window.pageDisposed = true }
    }))
  })
}
