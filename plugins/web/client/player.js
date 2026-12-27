import { h, onMounted, onUnmounted, ref } from 'vue'
const template = `<style>
*{box-sizing:border-box}:host{display:block;margin:auto;max-width:1190px;background:#f6f5f1;color:#232522;font:15px system-ui,sans-serif;padding:0 5%}header,nav,section,.row,footer,.controls{display:flex;align-items:center;gap:14px}header{height:92px;justify-content:space-between}strong{font-size:23px;letter-spacing:-1px;display:flex;gap:9px;align-items:center}button{font:inherit;border:0;border-radius:12px;color:inherit;background:transparent;cursor:pointer;padding:10px 14px}button:hover{background:#8882}button:disabled{opacity:.35;cursor:default}.active,#play{background:#232522;color:white}small{color:#72756d;display:block;margin-top:4px}section{gap:7%;background:var(--bg);padding:4%;border-radius:26px;transition:background .3s}#art{width:36%;border-radius:14px;box-shadow:0 15px 30px #2223}article,.info{flex:1;min-width:0}h1{font-size:clamp(34px,5vw,63px);line-height:1.12;letter-spacing:-2px;margin:22px 0 12px}p{margin:0 0 28px}label{font-size:12px;letter-spacing:2px}input{width:100%;margin:0;accent-color:#232522}footer{justify-content:space-between;font:13px monospace}.controls{margin-top:14px;justify-content:center}#play{border-radius:50%;width:56px;height:56px}.controls svg{width:22px;vertical-align:middle;fill:currentColor}h2{font-size:21px;margin:30px 0 12px}.row{padding:10px;border-bottom:1px solid #2221}.row img{width:46px;border-radius:7px}.info{text-align:left;padding:4px}.current{background:#fff;border-radius:14px}main{padding-bottom:50px}.row button:not(.info){font-size:14px;padding:10px}.status{font-size:12px;color:#555}#empty{padding:35px;text-align:center}nav{gap:4px}button:focus-visible{outline:3px solid #9470d6}@media(max-width:680px){header{height:auto;flex-wrap:wrap;padding:20px 0}nav{order:3;width:100%}nav button{flex:1}section{flex-direction:column;padding:22px}#art{width:64%;margin-bottom:22px}article{width:100%}h1{margin:8px 0}p{margin-bottom:15px}.row{gap:6px;padding:8px 0}.row button:not(.info){padding:9px}.duration{display:none}.row img{width:36px}.info{font-size:14px}}
:host{height:100dvh;overflow:auto;box-sizing:border-box}h1,.info,p{overflow-wrap:anywhere}#art{aspect-ratio:1;object-fit:cover}#vol{width:90px}.volume{display:flex;justify-content:center;gap:12px;margin-top:16px}</style><header><strong><svg width="33" height="34" viewBox="0 0 36 36"><path fill="#202723" d="M2 4 12 9Q18 7 24 9L34 4V22Q34 34 18 34T2 22Z"/><path d="M8 20h4l2-5 4 12 4-14 2 7h4" stroke="#d4f49d" stroke-width="2" fill="none"/></svg>Nekotave</strong><nav><button class="active">正在播放</button><button>队列管理</button></nav><span class="status">连接中…</span></header>
<section><img id="art" alt="专辑封面"><article><label id="mode"></label><h1 id="title"></h1><p id="artist"></p><input type="range" id="seek" aria-label="播放进度"><footer><span id="now"></span><span id="end"></span></footer><div class="controls"><button aria-label="上一首" id="prev"><svg viewBox="0 0 24 24"><path d="M4 4h3v16H4zm16 0L8 12l12 8z"/></svg></button><button id="play"></button><button aria-label="下一首" id="next"><svg viewBox="0 0 24 24"><path d="M17 4h3v16h-3zM4 4l12 8-12 8z"/></svg></button></div><div class="volume"><select id="playMode" aria-label="播放模式" style="border:none;border-radius:8px;background:#e5f5ee;color:#14604c"><option value="order">顺序播放</option><option value="loop">列表循环</option><option value="one">单曲循环</option><option value="shuffle">随机播放</option></select>音量<input id="vol" type="range" aria-label="音量"></div></article></section><main><h2 id="heading"></h2><div id="rows"></div></main>
`
const colors = [
  ['#d7e4df', '#246265', '#ffb496'],
  ['#f4debb', '#9a4131', '#ffe391'],
  ['#deddf1', '#453977', '#edbbeb'],
  ['#dce5c8', '#28523e', '#dcea92'],
]
function cover(i) {
  i %= 4
  let [bg, c, s] = colors[i],
    album = 'Nekotave'
  return (
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${bg}"/><circle cx="${258 - i * 39}" cy="157" r="105" fill="${s}"/>${Array.from({ length: 33 }, (_, j) => `<path fill="none" stroke="${c}" stroke-width="${2 + j * 0.17}" d="M-5 ${162 + j * 9} Q120 ${75 + j * 13 + i * 22} 215 ${215 + j * 7} T420 ${164 + j * 10}"/>`).join('')}<text x="20" y="33" font-family="serif" fill="${c}" font-size="17">${album}　/　0${i + 1}</text></svg>`,
    )
  )
}
const time = (n) =>
  n == null
    ? '--:--'
    : `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`
export default function (ctx, data) {
  const pages = new Map(), listeners = new Set()
  ctx.provide('musicPages')
  ctx.set('musicPages', {
    register(id, mount, shortcut) {
      if (!id || typeof mount !== 'function' || pages.has(id)) throw Error('音源页无效或重复')
      const entry = { mount, shortcut }
      pages.set(id, entry)
      listeners.forEach(fn => fn(id))
      return () => {
        if (pages.get(id) !== entry) return
        pages.delete(id)
        listeners.forEach(fn => fn(id))
      }
    },
  })
  const extensions = new Map(), observers = new Set()
  ctx.provide('musicUI')
  ctx.set('musicUI', {
    register({ id, slot, label, mount, run, order = 0 }) {
      const page = slot === 'home'
      if (!['home','nav','player','queue'].includes(slot) || !/^[a-z][a-z0-9.-]*$/.test(id || '') ||
          ['playing','manage'].includes(id) || extensions.has(id) || !label?.trim() ||
          typeof (page ? mount : run) !== 'function' || !Number.isFinite(order)) throw Error('界面扩展无效或重复')
      const entry = { id, slot, label, mount, run, order }
      extensions.set(id, entry)
      observers.forEach(refresh => refresh())
      return () => {
        if (extensions.get(id) !== entry) return
        extensions.delete(id)
        observers.forEach(refresh => refresh())
      }
    },
  })
  ctx.client.router.slot({
    type: 'root',
    order: 100,
    component: {
      setup() {
        const host = ref(null)
        let release = () => {}, timer,
          closed = false
        onUnmounted(() => {
          closed = true
          release()
          clearInterval(timer)
        })
        onMounted(() => {
          document.title = 'Nekotave'
          const root = host.value.attachShadow({ mode: 'open' })
          root.innerHTML = template
          const $ = (id) => root.getElementById(id),
            status = root.querySelector('.status')
          let key = sessionStorage.getItem('nekotave-key')
          const login = document.createElement('form')
          login.innerHTML =
            '<input type="password" required aria-label="控制码" placeholder="输入终端显示的控制码" style="width:220px;padding:12px"><button class="active">连接</button>'
          root.querySelector('header').after(login)
          login.onsubmit = (e) => {
            e.preventDefault()
            key = login.firstChild.value.trim()
            call()
          }
          let resetUI = () => {}
          function lock() {
            resetUI()
            root.querySelectorAll('dialog[open]').forEach(el => el.close())
            login.hidden = false
            status.textContent = '请输入本机控制码'
            for (const el of root.querySelectorAll('section,main,nav'))
              el.style.display = 'none'
          }
          lock()
          let q = { revision: -1, items: [] },
            state = {},
            manage = false,
            busy = false,
            k = 0,
            last = '',
            warning = 0
          async function call(action = 'state', id = '', value = 0, expected) {
            if (!key || closed || (busy && action === 'state')) return
            if (busy) {
              await busy
              return call(action, id, value, expected)
            }
            busy = (async () => {
              try {
                const result = await data.value.control(
                  key,
                  action,
                  expected ?? q.revision,
                  id,
                  value,
                )
                if (closed) return
                if (result.denied) {
                  key = null
                  sessionStorage.removeItem('nekotave-key')
                  lock()
                  status.textContent = '控制码无效'
                  return
                }
                if (!login.hidden) {
                  login.hidden = true
                  sessionStorage.setItem('nekotave-key', key)
                  login.reset()
                  queueMicrotask(openRequestedPage)
                  for (const el of root.querySelectorAll('section,main,nav'))
                    el.style.display = ''
                }
                if (result.tracks) {
                  collections = result.collections
                  $('collections').hidden = !collections
                  if (!collections) shelf = ''
                  tracks = result.tracks
                  sources = result.sources
                  providers = new Map(result.sources.map(s => [s.id,s.name]))
                  clickMode.replaceChildren(...result.actions.map(a => new Option(a.label,a.id)))
                  filter.replaceChildren(new Option('全部音源',''))
                  for (const [id,name] of providers) filter.add(new Option(name,id))
                  applyPrefs(result.prefs)
                  if (shelf) filter.value = ''
                  $('notice').textContent = `${tracks.length} 首歌曲`
                  browse()
                  return
                }
                if (result.savedKey) {
                  collections = result.collections
                  $('notice').textContent = value ? '已加入我的收藏' : '已取消收藏'
                  if (shelf === 'favorites') browse()
                  return result.savedKey
                }
                if (action === 'preference' && result.prefs) {
                  applyPrefs(result.prefs)
                  browse()
                  $('notice').textContent = '已保存共享偏好'
                  return
                }
                if (dialog.open && result.error) $('notice').textContent = result.error
                else if (action === 'enqueue') $('notice').textContent = '已添加到播放队列'
                else if (action === 'track') $('notice').textContent = '已执行歌曲操作'
                else if (action === 'hitNext') $('notice').textContent = '已安排下一首'
                else if (action.startsWith('hit')) $('notice').textContent = action === 'hitAdd' ? '已入库并添加到队列' : '已入库并执行播放操作'
                if (result.error) {
                  status.textContent = result.error
                  warning = Date.now() + 2000
                  return
                }
                if (action === 'deduplicate' && result.queue) $('notice').textContent = `已移除 ${q.items.length-result.queue.items.length} 个重复项`
                if (result.queue) q = result.queue
                $('playMode').value = q.mode
                $('unique').checked = q.unique
                state = result.state
                if (Date.now() > warning) status.textContent = '●　主机已连接'
                render()
                syncUI()
                return true
              } catch (e) {
                status.textContent = '连接中断，正在重试'
                console.error(e)
              }
            })()
            const ok = await busy
            busy = false
            return ok
          }
          const select = (i) => {
            if (q.items[i]) call('select', q.items[i].entryId)
          }
          root.querySelectorAll('nav button').forEach(
            (b, i) =>
              (b.onclick = () => {
                navigate(i ? 'manage' : 'playing')
              }),
          )
          const libraryButton = document.createElement('button')
          libraryButton.textContent = '音乐库'
          root.querySelector('nav').append(libraryButton)
          const storageButton = document.createElement('button')
          storageButton.textContent = '下载与存储'
          root.querySelector('nav').append(storageButton)
          const storage = document.createElement('dialog')
          storage.id = 'storage'
          storage.innerHTML = `<button style="float:right" aria-label="关闭存储">关闭</button><h2>下载与存储</h2>
            <p>文件保存在播放主机上</p><div id="usage"></div>
            <button id="saveTrack" disabled>下载当前曲目</button><button id="clearFiles" disabled>清理缓存</button>
            <button id="scanFiles" disabled>扫描本地目录</button><small id="storageMsg" role="status"></small>
            <h3>传输任务</h3><div id="transfers"></div>`
          root.append(storage)
          let refreshing = false, working = false
          const size = bytes => (bytes / 1048576).toFixed(1) + ' MB'
          async function files(action='storage', id='') {
            if (!storage.open || !key || closed || working || refreshing && action === 'storage') return
            const read = action === 'storage'
            if (read) refreshing = true
            else { working = true; $('storageMsg').textContent = '处理中…' }
            try {
              const r = await data.value.control(key,action,q.revision,id,0)
              if (closed || !storage.open || !key) return
              if (r.denied) return lock()
              if (r.error || !read) {
                $('storageMsg').textContent = r.error || r.message
                return
              }
              const s = r.storage
              $('usage').textContent = s ? `音频缓存 ${size(s.bytes)} / ${size(s.limit)}` : '缓存插件未启用'
              $('saveTrack').disabled = !s || !r.target
              $('saveTrack').textContent = r.target ? '下载当前曲目' : '当前曲目不支持下载'
              $('saveTrack').onclick = () => files('download',r.target)
              $('clearFiles').disabled = !s
              $('scanFiles').disabled = !r.scan
              const names = {queued:'等待中',running:'传输中',completed:'已完成',failed:'失败',cancelled:'已取消'}
              const list = $('transfers')
              list.replaceChildren()
              for (const task of s?.tasks || []) {
                const row = document.createElement('div')
                row.className = 'row'
                row.textContent = `${task.kind === 'download' ? '下载' : '预载'} · ${task.title} · ${size(task.bytes)} · ${names[task.status]}`
                if (['running','queued'].includes(task.status)) {
                  const cancel = document.createElement('button')
                  cancel.textContent = '取消'
                  cancel.onclick = () => files('cancelTask',task.id)
                  row.append(cancel)
                }
                list.append(row)
              }
              if (!list.children.length) list.textContent = '暂无任务'
            } catch { if (!closed) $('storageMsg').textContent = '存储服务暂不可用' }
            finally {
              if (read) refreshing = false
              else { working = false; void files() }
            }
          }
          storageButton.onclick = () => { storage.showModal(); void files() }
          storage.firstChild.onclick = () => storage.close()
          $('clearFiles').onclick = () => { if (confirm('清理自动缓存？手动下载将保留。')) void files('clearCache') }
          $('scanFiles').onclick = () => files('scanLocal')
          const dialog = document.createElement('dialog')
          dialog.innerHTML = `<style>
            dialog{width:min(760px,95vw);max-height:90dvh;box-sizing:border-box;background:#fff;color:#203330;border:0;border-radius:24px;padding:24px;box-shadow:0 24px 80px #1233}
            dialog::backdrop{background:#162d3255;backdrop-filter:blur(6px)}
            dialog h2{margin:0 0 18px;display:flex;align-items:center;justify-content:space-between}
            dialog .filters{display:flex;gap:8px;margin-bottom:16px}
            dialog input,dialog select{min-width:0;background:#f3f6f6;border:0;border-radius:12px;padding:12px;font:inherit;color:inherit}
            dialog input{flex:1}dialog select{max-width:42%}
            .song{display:flex;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid #eef1f2}
            .song div{flex:1;min-width:0;overflow-wrap:anywhere}.song small{display:block;opacity:.65;margin-top:4px}
            .song button{background:#e5f5ee;color:#14604c;border-radius:12px;padding:10px}
            #notice{font-size:13px;color:#347566}
            dialog details{margin:0 0 16px;font-size:14px}dialog summary{cursor:pointer}
            dialog label{display:flex;align-items:center;justify-content:space-between;margin-top:8px}
            dialog label select{max-width:62%}#origins{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
            #origins button{padding:7px 12px;border-radius:16px;background:#f1f5f4}
            #origins button[aria-pressed=true]{background:#20534b;color:white}
            #collections{margin-bottom:14px}#collections button{padding:8px 12px;border-radius:14px;font-size:14px}
            #collections button[aria-pressed=true],.song button[aria-pressed=true]{background:#20534b;color:white}
            .song button.star{padding:9px;min-width:36px;font-size:18px}
            .song [role=button]{cursor:pointer}
            @media(max-width:600px){nav button{padding:7px!important;font-size:13px}nav{flex-wrap:wrap}}
          </style><h2>音乐库<button aria-label="关闭音乐库">×</button></h2>
          <div id="collections" hidden><button data-shelf="">全部歌曲</button><button data-shelf="favorites">我的收藏</button><button data-shelf="recent">最近播放</button></div>
          <details><summary>共享偏好</summary>
          <label>新入队歌曲自动去重<input id="unique" type="checkbox"></label>
          <button id="dedup" type="button">整理现有重复项</button>
          <label>点击歌曲<select id="clickMode"></select></label>
          <label>首选音质（下次加载生效）<select id="quality"><option value="standard">标准</option><option value="high">高音质</option><option value="lossless">无损优先</option></select></label>
          <label>默认搜索<select id="scope"><option value="current">当前音源</option><option value="all">全部音源</option></select></label>
          <label>音源布局<select id="layout"><option value="mixed">混合</option><option value="unified">统一</option><option value="independent">独立</option></select></label></details>
          <div id="origins"></div><div class="filters"><input type="search" placeholder="搜索歌曲、歌手、专辑" aria-label="搜索音乐库"><select aria-label="选择音源"></select></div>
          <button id="online" class="active">搜索在线音源</button>
          <div id="notice" role="status"></div><div id="remote" aria-live="polite"></div><div id="sourceTools"></div><div id="songs"></div>`
          root.append(dialog)
          $('playMode').onchange = e => call('policy','mode',e.target.value)
          $('unique').onchange = e => call('policy','unique',e.target.checked)
          $('dedup').onclick = () => {
            if (confirm('按音源和歌曲 ID 去重，优先保留当前曲目。继续吗？')) call('deduplicate')
          }
          dialog.querySelector('button').onclick = () => dialog.close()
          const search = dialog.querySelector('.filters input'), filter = dialog.querySelector('.filters select')
          const clickMode = $('clickMode'), scope = $('scope'), layout = $('layout')
          let currentSource = ''
          function applyPrefs(prefs) {
            clickMode.value = prefs.click
            $('quality').value = prefs.quality
            scope.value = prefs.search
            layout.value = prefs.layout
            if (!providers.has(currentSource)) currentSource = providers.keys().next().value || ''
            filter.value = prefs.search === 'all' ? '' : currentSource
            filter.hidden = prefs.layout === 'independent'
          }
          for (const [id,el] of Object.entries({click:clickMode, search:scope, layout, quality:$('quality')})) {
            el.onchange = () => call('preference',id,el.value)
          }
          let tracks = [], sources = [], providers = new Map(), mode = '', cleanup
          let collections, shelf = ''
          for (const tab of $('collections').children) tab.onclick = () => {
            shelf = tab.dataset.shelf
            search.value = ''; mode = 'list'
            call('library')
          }
          let generation = 0
          const online = $('online'), remote = $('remote')
          search.maxLength = 160
          search.onkeydown = e => {
            if (e.key === 'Enter' && !e.isComposing && !online.hidden) { e.preventDefault(); online.click() }
          }
          online.onclick = () => runSearch(search.value.trim())
          async function runSearch(query) {
            const seq = ++generation
            online.disabled = true
            remote.textContent = '正在搜索…'
            try {
              const result = await data.value.control(key,'search',q.revision,filter.value,query)
              if (seq !== generation) return
              if (!result.groups) { remote.textContent = result.error || '请重新连接'; return }
              remote.replaceChildren()
              for (const group of result.groups) {
                const title = document.createElement('h3')
                title.textContent = `${group.name} · ${group.error || (group.rows.length ? group.rows.length + ' 首' : '无结果')}`
                remote.append(title)
                for (const track of group.rows) renderSong(track,remote,true)
              }
              const local = document.createElement('h3')
              local.textContent = '音乐库'
              remote.append(local)
            } catch {
              if (seq === generation) remote.textContent = '搜索失败，请重试'
            } finally {
              if (seq === generation) online.disabled = false
            }
          }
          function unmount() {
            generation++
            remote.replaceChildren()
            try { cleanup?.() } catch (e) { console.error(e) }
            cleanup = undefined
          }
          let direct = ''
          let requested = new URLSearchParams(location.search).get('source')
          function openRequestedPage() {
            if (!requested || closed || !login.hidden || !pages.has(requested)) return
            direct = requested; requested = null; mode = 'page'; search.value = ''
            libraryButton.click()
          }
          const shortcuts = document.createElement('span')
          libraryButton.after(shortcuts)
          function refreshShortcuts() {
            shortcuts.replaceChildren()
            for (const [id, entry] of pages) if (entry.shortcut) {
              const b = document.createElement('button')
              b.textContent = entry.shortcut
              b.style.cssText='background:#dfefe6;color:#215746;white-space:nowrap'
              b.onclick = () => {
                direct = id; search.value = ''; mode = 'page'
                libraryButton.click()
              }
              shortcuts.append(b)
            }
          }
          refreshShortcuts()
          const changed = id => { refreshShortcuts(); if (dialog.open && filter.value === id) browse(); openRequestedPage() }
          listeners.add(changed)
          release = () => { listeners.delete(changed); unmount() }
          dialog.onclose = () => { dialog.classList.remove('focus-source'); direct = ''; mode = ''; unmount(); $('songs').replaceChildren() }
          function browse() {
            unmount()
            for (const tab of $('collections').children) tab.setAttribute('aria-pressed',String(tab.dataset.shelf === shelf))
            if (direct && providers.has(direct)) {
              filter.value = direct
              dialog.classList.add('focus-source')
            }
            direct = ''
            if (filter.value) currentSource = filter.value
            $('origins').replaceChildren()
            if (layout.value !== 'unified') for (const option of filter.options) {
              const tab = document.createElement('button')
              tab.textContent = option.text
              tab.setAttribute('aria-pressed',String(option.selected))
              tab.onclick = () => { mode = ''; filter.value = option.value; browse() }
              $('origins').append(tab)
            }
            const text = search.value.trim().toLowerCase()
            online.hidden = !!shelf || !sources.some(s => s.capabilities.search && (!filter.value || filter.value === s.id))
            online.disabled = !text
            online.textContent = filter.value ? '搜索当前音源' : '搜索全部在线音源'
            const songs = $('songs')
            songs.replaceChildren()
            const tools = $('sourceTools')
            tools.replaceChildren()
            const source = sources.find(s => s.id === filter.value)
            const page = source && (mode === 'page' || layout.value !== 'unified') && pages.get(source.id)
            if (!shelf && dialog.open && page) {
              const active = mode ? mode === 'page' : layout.value === 'independent'
              const toggle = document.createElement('button')
              toggle.textContent = active ? '返回歌曲列表' : '打开音源专页'
              toggle.onclick = () => { dialog.classList.remove('focus-source'); mode = active ? 'list' : 'page'; browse() }
              tools.append(toggle)
              if (active) {
                const panel = document.createElement('div')
                songs.append(panel)
                dialog.scrollTop = 0
                const rows = tracks.filter(t => t.sourceId === source.id &&
                  [t.title,t.artist,t.album].join(' ').toLowerCase().includes(text))
                const abort = new AbortController()
                try {
                  const dispose = page.mount(panel, {
                    source: structuredClone(source), tracks: structuredClone(rows), query: search.value,
                    signal: abort.signal,
                    openPlaylist: (id,name) => !abort.signal.aborted && openPlaylist(panel,source.id,id,name),
                    search: query => !abort.signal.aborted && runSearch(query),
                    activate: id => !abort.signal.aborted && rows.some(t => t.id === id) && call('track',id),
                    enqueue: id => !abort.signal.aborted && rows.some(t => t.id === id) && call('enqueue',id),
                  })
                  cleanup = () => { abort.abort(); if (typeof dispose === 'function') dispose() }
                  return
                } catch (e) {
                  abort.abort(); panel.remove(); console.error(e)
                  tools.textContent = '专页加载失败，已切换到歌曲列表'
                }
              }
            }
            let visible = tracks
            if (shelf && collections) {
              const byKey = new Map(tracks.map(t => [t.id,t]))
              visible = collections[shelf].map(id => byKey.get(id)).filter(Boolean)
              $('notice').textContent = `${visible.length} 首歌曲 · 主机共享${shelf === 'recent' ? ' · 最近 100 首' : ''}`
            }
            for (const track of visible) {
              if (filter.value && track.sourceId !== filter.value) continue
              if (![track.title, track.artist, track.album].join(' ').toLowerCase().includes(text)) continue
              renderSong(track,songs,false)
            }
            if (!songs.children.length) songs.textContent = visible.length ? '没有匹配的歌曲' : shelf === 'favorites' ? '点击歌曲旁的空心星标即可收藏。' : shelf === 'recent' ? '还没有播放记录。' : '还没有歌曲，请在主机上导入音频。'
          }
          async function openPlaylist(panel,sourceId,id,name) {
            const seq = ++generation
            remote.replaceChildren()
            panel.hidden = true
            const detail = document.createElement('div')
            panel.after(detail)
            const button = (label,run) => {
              const b = document.createElement('button')
              b.textContent = label; b.onclick = run
              return b
            }
            const back = button('返回歌单', () => {
              generation++; detail.remove(); panel.hidden = false
              panel.querySelector('[aria-pressed=true]')?.focus()
            })
            const title = document.createElement('h3'), message = document.createElement('p')
            title.textContent = name; message.textContent = '正在读取歌单…'; message.role = 'status'
            detail.append(back,title,message)
            back.focus(); dialog.scrollTop = 0
            const result = await data.value.control(key,'playlist',q.revision,sourceId,id).catch(()=>null)
            if (seq !== generation) return
            if (!result?.rows) { message.textContent = '无法读取歌单，请返回重试'; return }
            const {rows,handle} = result
            if (!rows.length) { message.textContent = '歌单为空'; return }
            const bar = document.createElement('div')
            bar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap'
            for (const [label,action] of [['播放全部','listPlay'],['打乱播放','listShuffle'],['整单加入队尾','listAppend']]) {
              bar.append(button(label, async () => {
                const append = action === 'listAppend', revision = q.revision
                if (!confirm(`${label} · 共 ${rows.length} 首。${append ? '保留当前队列。' : '将替换当前队列，并按新顺序播放。'}`)) return
                for (const b of bar.children) b.disabled = true
                message.textContent = '正在处理…'
                const ok = await call(action,handle,0,revision)
                for (const b of bar.children) b.disabled = false
                message.textContent = ok ? `已提交 ${rows.length} 首 · ${label}` : '操作未完成，请返回重新打开歌单'
              }))
            }
            const field = document.createElement('input'), count = document.createElement('small'), list = document.createElement('div')
            field.type = 'search'; field.placeholder = '搜索歌单内的歌曲、歌手或专辑'; field.setAttribute('aria-label','歌单内搜索')
            field.style.cssText = 'box-sizing:border-box;width:100%;padding:10px;margin:12px 0;border:1px solid #ddd;border-radius:10px'
            const prev = button('上页',()=>draw(page-1)), next = button('下页',()=>draw(page+1))
            let page = 0
            function draw(n) {
              const query = field.value.trim().toLowerCase()
              const matches = rows.filter(t => [t.title,t.artist,t.album].join(' ').toLowerCase().includes(query))
              page = n
              count.textContent = `${matches.length} / ${rows.length} 首 · 第 ${page+1} 页`
              prev.disabled = !page; next.disabled = (page+1)*30 >= matches.length
              list.replaceChildren()
              for (const t of matches.slice(page*30,page*30+30)) renderSong(t,list,true,true)
              if (!matches.length) list.textContent = '没有匹配的歌曲'
            }
            message.textContent = ''
            field.oninput = () => draw(0)
            detail.append(bar,field,count,prev,next,list); draw(0)
          }
          function renderSong(track,songs,hit,playlist=false) {
              const row = document.createElement('div')
              row.className = 'song'
              const info = document.createElement('div'), meta = document.createElement('small')
              info.textContent = track.title
              meta.textContent = [track.artist, track.album, providers.get(track.sourceId) || '音源已停用', time(track.duration)].filter(Boolean).join(' · ')
              info.append(meta)
              const add = document.createElement('button')
              add.disabled = !providers.has(track.sourceId)
              if (!add.disabled) {
                info.tabIndex = 0
                info.setAttribute('role','button')
                info.onclick = () => call(hit ? 'hit' : 'track',track.id)
                info.onkeydown = e => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); info.click() }
                }
              }
              add.textContent = '＋ 入队'
              add.onclick = async () => {
                add.disabled = true
                await call(hit ? 'hitAdd' : 'enqueue', track.id)
                add.disabled = false
              }
              row.append(info)
              if (collections) {
                const star = document.createElement('button')
                star.className = 'star'
                const mark = () => {
                  const saved = collections.favorites.includes(track.libraryKey || track.id)
                  star.setAttribute('aria-pressed',String(saved))
                  star.title = star.ariaLabel = `${saved ? '取消收藏' : '收藏'} ${track.title}`
                  star.textContent = saved ? '★' : '☆'
                }
                mark()
                star.onclick = async () => {
                  star.disabled = true
                  const savedKey = await call(hit ? 'favoriteHit' : 'favorite',track.id,star.getAttribute('aria-pressed') === 'true' ? 0 : 1)
                  if (savedKey) { track.libraryKey = savedKey; mark() }
                  star.disabled = false
                }
                row.append(star)
              }
              if (hit) {
                const play = document.createElement('button')
                play.textContent = '播放'
                play.onclick = () => call('hitPlay',track.id)
                row.append(play)
              }
              if (playlist) {
                row.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px'
                info.style.cssText = 'flex:1 1 180px;min-width:0;overflow-wrap:anywhere'
                const next = document.createElement('button')
                next.textContent = '下一首'; next.onclick = () => call('hitNext',track.id)
                row.append(next)
              }
              row.append(add)
              songs.append(row)
          }
          search.oninput = browse
          filter.onchange = () => { mode = ''; browse() }
          layout.onchange = () => { mode = ''; call('preference','layout',layout.value) }
          libraryButton.onclick = () => {
            shelf = ''
            if (!dialog.querySelector('.focus-css')) {
              const style=document.createElement('style');style.className='focus-css'
              style.textContent=`dialog.focus-source > :is(details,#origins,.filters,#online,#collections){display:none!important}dialog.focus-source{width:min(800px,94vw);max-height:92dvh}dialog.focus-source #songs{max-height:none;overflow:visible}`
              dialog.append(style)
            }
            dialog.showModal()
            $('notice').textContent = '正在读取音乐库…'
            call('library')
          }
          $('prev').onclick = () => select(k - 1)
          $('next').onclick = () => select(k + 1)
          $('play').onclick = () =>
            call(
              state.status === 'playing'
                ? 'pause'
                : state.status === 'paused'
                  ? 'resume'
                  : 'play',
            )
          for (const [id, action] of [
            ['seek', 'seek'],
            ['vol', 'volume'],
          ]) {
            const el = $(id)
            el.oninput = () => {
              el.dragging = true
              if (id === 'seek') $('now').textContent = time(+el.value)
            }
            el.onchange = async () => {
              await call(action, '', +el.value)
              el.dragging = false
            }
          }
          const lyric = document.createElement('button')
          lyric.id = 'lyric'
          lyric.style.cssText = 'color:#236252;font-size:15px;line-height:1.6;margin:12px 0;overflow-wrap:anywhere'
          $('artist').after(lyric)
          const feedback = document.createElement('p')
          feedback.setAttribute('role','alert')
          feedback.style.cssText = 'color:#963927;overflow-wrap:anywhere'
          lyric.after(feedback)
          const sheet = document.createElement('dialog')
          sheet.id = 'lyricsSheet'
          sheet.setAttribute('aria-label','全屏歌词')
          sheet.innerHTML = `<style>
            #lyricsSheet{width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;border-radius:0;background:var(--bg,#edf3ed);padding:0}
            #lyricsSheet[open]{display:flex;flex-direction:column}
            #lyricsSheet .top{display:flex;align-items:center;justify-content:space-between;padding:20px 5vw;gap:16px}
            #lyricsSheet .top b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
            #lyricsSheet .top button{flex:none;background:#fff9;padding:10px 16px}
            #verse{flex:1;overflow:auto;overscroll-behavior:contain;text-align:center;mask-image:linear-gradient(transparent,#000 15% 85%,transparent)}
            #verse:before,#verse:after{content:'';display:block;height:45%}
            #verse button{display:block;white-space:normal;overflow-wrap:anywhere;width:min(90%,920px);margin:auto;padding:12px 0;font-size:clamp(20px,3vw,38px);font-weight:650;line-height:1.5;color:#52665f;background:none}
            #verse button[aria-current=true]{color:#073c2c;font-weight:850;text-decoration:underline;text-underline-offset:7px}
          </style><div class="top"><b></b><button>退出歌词</button></div><div id="verse"></div>`
          root.append(sheet)
          const verse = $('verse')
          sheet.querySelector('button').onclick = () => sheet.close()
          lyric.ariaLabel = '全屏歌词'
          lyric.onclick = () => { sheet.showModal(); highlight(true) }
          let mediaId, mediaVersion = 0, lines = [], lineIndex = -1, drag
          function highlight(force = false) {
            if (!sheet.open) return
            const index = lines.findLastIndex(row => row.at <= (state.position ?? 0))
            if (!force && index === lineIndex) return
            verse.children[lineIndex]?.removeAttribute('aria-current')
            lineIndex = index
            verse.children[index]?.setAttribute('aria-current','true')
            verse.children[Math.max(0,index)]?.scrollIntoView({block:'center',behavior:force || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
          }
          function syncLine() {
            const now = state.position ?? 0
            const line = lines.findLast(row => row.at <= now)
            const text = line?.text || (lines.length ? '查看歌词' : '')
            highlight()
            if (lyric.textContent !== text) lyric.textContent = text
            lyric.hidden = !text
          }
          function updateMedia(item) {
            const id = item?.entryId || ''
            if (id === mediaId) return
            mediaId = id
            const version = ++mediaVersion
            lines = []
            verse.replaceChildren()
            lineIndex = -1
            sheet.querySelector('b').textContent = item?.title || ''
            verse.textContent = '正在加载歌词…'
            if (!id) sheet.close()
            const img = $('art')
            img.onerror = null
            img.src = cover(k)
            if (!id) return
            const current = () => !closed && version === mediaVersion && login.hidden
            data.value.control(key,'cover',q.revision,id,0).then(result => {
              if (!current() || !result?.art) return
              img.onerror = () => { img.onerror = null; img.src = cover(k) }
              img.src = result.art
            }).catch(() => {})
            data.value.control(key,'lyrics',q.revision,id,0).then(result => {
              if (!current()) return
              lines = result?.lines || []
              verse.replaceChildren(...lines.map(row => {
                const button = document.createElement('button')
                button.textContent = row.text
                button.onclick = () => { if (current() && state.playId) call('seek','',row.at,q.revision) }
                return button
              }))
              if (!lines.length) verse.textContent = '暂无同步歌词'
              syncLine()
            }).catch(() => { if (current()) verse.textContent = '歌词加载失败' })
          }
          function render() {
            if (!state.status) return
            k = Math.max(
              0,
              q.items.findIndex((x) => x.entryId === q.current),
            )
            const item = q.items[k],
              playing = state.status === 'playing'
            updateMedia(item)
            syncLine()
            if (!$('vol').dragging) $('vol').value = state.volume
            if (!$('seek').dragging) {
              $('seek').value = state.position || 0
              $('now').textContent = time(state.position || 0)
            }
            const sig = [q.revision, state.status, manage, state.quality, state.error].join('/')
            if (last === sig) return
            last = sig
            feedback.hidden = !state.error
            feedback.textContent = state.error || ''
            root
              .querySelectorAll('nav > button')
              .forEach((b, i) => b.classList.toggle('active', !activePage && i === +manage))
            host.value.style.setProperty('--bg', colors[k % 4][0])
            $('title').textContent = item?.title || '队列为空'
            $('artist').textContent = item
              ? [item.artist, item.album].filter(Boolean).join(' / ') ||
                item.sourceName
              : '打开音乐库，将歌曲加入播放队列'
            $('mode').textContent =
              {
                playing: '播放中',
                paused: '已暂停',
                idle: '待播放',
                loading: '加载中',
              }[state.status] + `　·　${item ? k + 1 : 0} / ${q.items.length}`
            if (state.quality) $('mode').textContent += `　·　${state.quality}`
            $('seek').max = item?.duration || 0
            $('seek').disabled = !state.playId || !item?.duration
            $('end').textContent = time(item?.duration)
            $('prev').disabled = !k
            $('next').disabled = k + 1 >= q.items.length
            $('play').disabled = !item
            $('play').ariaLabel = playing ? '暂停' : '播放'
            $('play').innerHTML =
              `<svg viewBox="0 0 24 24"><path d="${playing ? 'M5 4h5v16H5zm9 0h5v16h-5z' : 'M6 3l15 9-15 9z'}"/></svg>`
            const rows = $('rows'),
              start = manage ? 0 : k + 1
            rows.replaceChildren()
            $('heading').textContent =
              (manage ? '播放队列' : '接下来') +
              ' · ' +
              Math.max(0, q.items.length - start)
            q.items.forEach((track, i) => {
              if (i < start) return
              const row = document.createElement('div')
              row.className = 'row' + (k === i ? ' current' : '')
              rows.append(row)
              const add = (tag, text = '') => {
                const el = document.createElement(tag)
                el.textContent = text
                row.append(el)
                return el
              }
              const img = add('img')
              img.src = cover(i)
              img.alt = ''
              img.draggable = false
              if (manage) {
                row.draggable = true
                row.style.cursor = 'grab'
                row.ondragstart = e => {
                  drag = {id:track.entryId, index:i, revision:q.revision}
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain',track.title)
                }
                row.ondragend = () => { drag = null }
                row.ondragover = e => {
                  if (!drag || drag.index === i) return
                  e.preventDefault()
                  row.style.boxShadow = `inset 0 ${drag.index < i ? -3 : 3}px #236252`
                }
                row.ondragleave = () => { row.style.boxShadow = '' }
                row.ondrop = e => {
                  e.preventDefault()
                  row.style.boxShadow = ''
                  if (drag && i !== drag.index) call('edit',drag.id,i-drag.index,drag.revision)
                  drag = null
                }
              }
              const title = add('button', (k === i ? '● ' : '') + track.title)
              title.className = 'info'
              title.onclick = () => select(i)
              const artist = document.createElement('small')
              artist.textContent = track.artist || track.sourceName
              title.append(artist)
              add('span', time(track.duration)).className = 'duration'
              if (manage)
                for (const [label, icon, d, disabled] of [
                  ['上移', '↑', -1, !i],
                  ['下移', '↓', 1, i === q.items.length - 1],
                  ['移除', '×', 0, i === k],
                ]) {
                  const b = add('button', icon)
                  b.ariaLabel = label
                  b.disabled = disabled
                  b.onclick = () => call('edit', track.entryId, d)
                }
            })
            if (item && !rows.children.length) {
              const b = document.createElement('button')
              b.textContent = '已到队尾 · 从头播放'
              b.onclick = () => select(0)
              rows.append(b)
            }
          }
          const nav = root.querySelector('nav')
          const section = root.querySelector('section'), main = root.querySelector('main')
          const panelHome = document.createElement('div')
          main.after(panelHome)
          const home = document.createElement('select')
          home.ariaLabel = '默认首页'
          const picker = document.createElement('label')
          picker.append('首页 ', home)
          nav.append(picker)
          const style = document.createElement('style')
          style.textContent = `header,nav,.extension-bar{flex-wrap:wrap}header{height:auto;min-height:92px;padding-block:14px}
            nav{flex:1;justify-content:center}nav label{white-space:nowrap}nav select{max-width:140px;border:0;border-radius:10px;padding:8px;background:#e7ece5;color:inherit}
            .extension-bar:not(:empty){display:flex;gap:5px;justify-content:center}.extension-bar button{font-size:14px;background:#fff9;padding:8px 12px}
            main .extension-bar:not(:empty){justify-content:flex-start;margin-bottom:12px}`
          root.append(style)
          const bars = {}
          for (const [slot, anchor] of [['nav',nav],['player',root.querySelector('article')],['queue',$('heading')]]) {
            const bar = bars[slot] = document.createElement('div')
            bar.className = 'extension-bar'
            if (slot === 'queue') anchor.after(bar)
            else anchor.append(bar)
          }
          const storageKey = 'nekotave.home'
          let activePage, disposeHome, initialized = false, userSelected = false
          const api = {
            snapshot: () => structuredClone({ queue:q, state }),
            openLibrary: () => libraryButton.click(),
            navigate: id => navigate(id),
          }
          function failure(error) {
            console.error(error)
            status.textContent = '界面扩展运行失败'
            warning = Date.now() + 3000
          }
          function detach() {
            const dispose = disposeHome
            activePage = disposeHome = undefined
            try { dispose?.() } catch (error) { failure(error) }
            panelHome.replaceChildren()
          }
          function navigate(id, manual = true) {
            if (closed || !login.hidden) return
            if (manual) userSelected = true
            detach()
            const entry = extensions.get(id)
            manage = id === 'manage'
            if (entry?.slot === 'home') {
              activePage = entry
              try {
                const container = document.createElement('div')
                panelHome.append(container)
                const dispose = entry.mount(container, api)
                if (typeof dispose === 'function') disposeHome = dispose
              } catch (error) { detach(); failure(error) }
            }
            section.style.display = main.style.display = activePage ? 'none' : ''
            for (const b of bars.nav.children) b.classList.toggle('active', b.dataset.page === activePage?.id && !!activePage)
            last = ''
            render()
          }
          function refreshUI() {
            if (!initialized) return
            home.replaceChildren(new Option('正在播放','playing'), new Option('队列管理','manage'))
            for (const bar of Object.values(bars)) bar.replaceChildren()
            for (const entry of [...extensions.values()].sort((a,b) => a.order-b.order || a.id.localeCompare(b.id))) {
              const b = document.createElement('button')
              b.textContent = entry.label
              if (entry.slot === 'home') {
                home.add(new Option(entry.label,entry.id))
                b.dataset.page = entry.id
                b.classList.toggle('active',activePage === entry)
                b.onclick = () => navigate(entry.id)
                bars.nav.append(b)
              } else {
                b.onclick = async () => {
                  try { await entry.run(api) } catch (error) { failure(error) }
                }
                bars[entry.slot].append(b)
              }
            }
            const preferred = localStorage.getItem(storageKey) || 'playing'
            home.value = extensions.get(preferred)?.slot === 'home' || preferred === 'manage' ? preferred : 'playing'
            if (activePage && !extensions.has(activePage.id)) navigate('playing', false)
            if (!userSelected && (activePage?.id || (manage ? 'manage' : 'playing')) !== home.value) navigate(home.value, false)
          }
          home.onchange = () => {
            localStorage.setItem(storageKey,home.value)
            navigate(home.value)
          }
          function syncUI() {
            if (!initialized) { initialized = true; refreshUI() }
            panelHome.firstElementChild?.dispatchEvent(new Event('music-update'))
          }
          resetUI = () => { initialized = userSelected = false; updateMedia(null); detach() }
          observers.add(refreshUI)
          const releaseSource = release
          release = () => { observers.delete(refreshUI); resetUI(); releaseSource() }
          call()
          timer = setInterval(() => { call(); if (storage.open) void files() }, 600)
        })
        return () =>
          h('div', {
            ref: host,
            style: 'position:fixed;inset:0;background:#f6f5f1',
          })
      },
    },
  })
}
