import { serve } from '../web.ts'
import { chromium } from 'playwright-core'
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const dir = mkdtempSync(tmpdir() + '/neko-')
const b = Buffer.alloc(480044)
b.write('RIFF')
b.writeUInt32LE(b.length - 8, 4)
b.write('WAVEfmt ', 8)
b.writeUInt32LE(16, 16)
b.writeUInt16LE(1, 20)
b.writeUInt16LE(1, 22)
b.writeUInt32LE(8000, 24)
b.writeUInt32LE(16000, 28)
b.writeUInt16LE(2, 32)
b.writeUInt16LE(16, 34)
b.write('data', 36)
b.writeUInt32LE(b.length - 44, 40)
const files = ['a', 'b', 'c'].map((n) => {
  const path = dir + '/' + n + '.wav'
  writeFileSync(path, b)
  return path
})
const config = JSON.parse(readFileSync(new URL('../music.json',import.meta.url)))
config.find(p=>p.id==='cache').config = {cacheDir:dir+'/cache',downloadDir:dir+'/downloads'}
config.find(p=>p.id==='scan').config = {roots:[dir]}
process.env.MUSIC_CONFIG = dir+'/config.json'
writeFileSync(process.env.MUSIC_CONFIG,JSON.stringify(config))
const app = await serve(files, dir + '/test.db', true, true)
assert.equal(app.ctx.queue.snapshot().items.length,0)
await app.ctx.queue.append(...await app.ctx.library.import('local',files))
let browser
try {
  app.ctx.webui.addEntry({modulePath:'test-page',baseUrl:import.meta.url,manifest:'./page/manifest.json'}, {})
  browser = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  })
  const page = async (width, url = app.url) => {
    const p = await browser.newPage({ viewport: { width, height: 850 } })
    p.setDefaultTimeout(5000)
    p.on('response', (r) => {
      if (r.status() >= 400) console.log(r.url())
    })
    p.on('pageerror', console.error)
    p.on('console', (m) => {
      if (m.type() === 'error') console.error(m.location().url,m.text().slice(0, 180))
    })
    await p.goto(url)
    await p.locator('.status').waitFor()
    await p.getByLabel('控制码').fill(width === 600 ? 'wrong' : app.token)
    await p.getByText('连接', { exact: true }).click()
    return p
  }
  const anon = await page(600)
  await anon.getByText('控制码无效').waitFor()
  await anon.close()
  for (const id of ['demo','broken']) app.ctx.sources.register({
    id,name:id,async locate(){return files[0]},async resolve(){throw Error()},
    async lyrics(){return '[00:00]第一句\n[00:15]第二句'},
    async search(query){
      if(id==='broken') throw Error('unavailable')
      const track={sourceId:id,trackId:'42',title:query+' demo',artist:null,album:null,duration:30}
      return [track,track]
    },
  })
  const a = await page(1280),
    m = await page(390)
  await a.locator('#title').filter({hasText:'a.wav'}).waitFor()
  await m.getByText('下载与存储',{exact:true}).first().click()
  await m.getByText('暂无任务').waitFor()
  await m.getByText('当前曲目不支持下载').waitFor()
  await m.click('#scanFiles')
  await m.locator('#storageMsg').filter({hasText:'新增 0'}).waitFor()
  await m.getByLabel('关闭存储').click()
  await a.selectOption('#playMode','loop')
  await m.locator('#playMode').evaluate(el => new Promise(resolve => {
    const timer = setInterval(() => { if (el.value === 'loop') { clearInterval(timer); resolve() } },50)
  }))
  await a.click('#play')
  await m.getByLabel('暂停', { exact: true }).waitFor()
  await m.click('#play')
  await a.getByText(/已暂停/).waitFor()
  await a.getByRole('button',{name:'队列管理'}).click()
  const rows = a.locator('#rows .row')
  await rows.first().dragTo(rows.last())
  await rows.last().filter({hasText:'a.wav'}).waitFor()
  await m.getByRole('button',{name:'队列管理'}).click()
  await m.locator('#rows .row').last().filter({hasText:'a.wav'}).waitFor()
  assert.equal(app.ctx.player.snapshot().status,'paused')
  await rows.last().dragTo(rows.first())
  await rows.first().filter({hasText:'a.wav'}).waitFor()
  await a.getByRole('button',{name:'正在播放',exact:true}).click()
  await a.getByText('接下来 · 2').waitFor()
  await m.locator('#rows .row').last().filter({hasText:'c.wav'}).waitFor()
  await m.getByLabel('上移').last().click()
  await a.locator('.info').first().filter({ hasText: 'c.wav' }).waitFor()
  await m.getByLabel('移除').last().click()
  await a.getByText('接下来 · 1').waitFor()
  await a.click('#next')
  await m.reload()
  await m.locator('h1').filter({ hasText: 'c.wav' }).waitFor()
  assert.equal(app.ctx.player.snapshot().status, 'playing')
  await m.getByText('音乐库', {exact:true}).first().click()
  await m.getByLabel('选择音源').selectOption('local')
  await m.getByLabel('搜索音乐库').fill('b.wav')
  await m.getByText('＋ 入队').click()
  await m.getByText('已添加到播放队列').waitFor()
  await a.getByText('接下来 · 1').waitFor()
  assert.equal(app.ctx.queue.snapshot().items.at(-1).title,'b.wav')
  assert.equal((await app.ctx.library.list()).length,3)
  await m.locator('summary').click()
  for (const [selector,value] of [['#clickMode','queue.next'],['#scope','all'],['#layout','independent']]) {
    await m.locator(selector).selectOption(value)
    await m.getByText('已保存共享偏好').waitFor()
    assert.equal(await m.locator(selector).inputValue(),value)
    await m.locator('#notice').evaluate(el => el.textContent = '')
  }
  await a.getByText('音乐库',{exact:true}).first().click()
  await a.locator('.song').first().waitFor()
  assert.equal(await a.locator('#clickMode').inputValue(),'queue.next')
  assert.equal(await a.locator('.filters select').inputValue(),'')
  assert.equal(await a.locator('.filters select').isVisible(),false)
  await m.locator('.song [role=button]').click()
  await m.getByText('已执行歌曲操作').waitFor()
  const q = app.ctx.queue.snapshot()
  assert.equal(q.items.length,4)
  assert.equal(q.items[q.items.findIndex(t=>t.entryId===q.current)+1].title,'b.wav')
  await a.locator('#origins').getByText('本地音乐').click()
  await a.getByText(/本地音乐专页 · 3/).waitFor()
  await a.getByText('返回歌曲列表').click()
  assert.equal(await a.locator('.song').count(),3)
  assert.equal(await a.evaluate(() => window.pageDisposed),true)
  await a.getByText('打开音源专页').click()
  await a.getByLabel('搜索音乐库').fill('b.wav')
  await a.getByText(/本地音乐专页 · 1/).waitFor()
  await a.getByText('操作首曲').click()
  await a.getByText('已执行歌曲操作').waitFor()
  await a.getByLabel('搜索音乐库').fill('fail')
  await a.getByText(/专页加载失败/).waitFor()
  await a.getByLabel('搜索音乐库').fill('')
  await a.locator('summary').click()
  await a.locator('#layout').selectOption('unified')
  await a.getByText('已保存共享偏好').waitFor()
  await a.getByLabel('选择音源').selectOption('local')
  assert.equal(await a.locator('#sourceTools button').count(),0)
  assert.equal(await a.locator('.song').count(),3)
  await a.locator('#notice').evaluate(el => el.textContent = '')
  await a.locator('#layout').selectOption('mixed')
  await a.getByText('已保存共享偏好').waitFor()
  await a.getByLabel('选择音源').selectOption('local')
  await a.getByText('打开音源专页').waitFor()
  assert.equal(await a.locator('.song').count(),3)
  await a.getByLabel('选择音源').selectOption('')
  await a.getByLabel('搜索音乐库').fill('moon')
  await a.click('#online')
  await a.getByText('broken · 搜索失败').waitFor()
  assert.equal(await a.locator('#remote .song').count(),1)
  assert.equal((await app.ctx.library.list()).length,3)
  await a.locator('#remote').getByText('＋ 入队').click()
  await a.getByText('已入库并添加到队列').waitFor()
  assert.equal(app.ctx.queue.snapshot().items.at(-1).title,'moon demo')
  await a.getByLabel('选择音源').selectOption('demo')
  await a.getByLabel('搜索音乐库').press('Enter')
  await a.locator('#remote').getByText('播放',{exact:true}).click()
  await a.getByText('已入库并执行播放操作').waitFor()
  assert.equal(await a.locator('#remote h3').count(),2)
  assert.equal((await app.ctx.library.list()).length,4)
  await a.locator('h1').filter({hasText:'moon demo'}).waitFor()
  await a.locator('#remote .star').click()
  await a.getByText('已加入我的收藏',{exact:true}).waitFor()
  await m.getByText('我的收藏',{exact:true}).click()
  await m.locator('#songs .song').filter({hasText:'moon demo'}).waitFor()
  await m.locator('#songs .star[aria-pressed=true]').click()
  await m.getByText(/点击歌曲旁的空心星标/).waitFor()
  await m.getByText('最近播放',{exact:true}).click()
  await m.locator('#songs .song').first().filter({hasText:'moon demo'}).waitFor()
  await a.getByLabel('关闭音乐库').click()
  await a.click('#lyric')
  await a.locator('#verse [aria-current=true]').filter({hasText:'第一句'}).waitFor()
  await a.locator('#verse button').last().click()
  await a.locator('#verse [aria-current=true]').filter({hasText:'第二句'}).waitFor()
  await a.getByText('退出歌词').click()
  for (const slot of ['nav','player','queue']) {
    await a.getByText('测试'+slot,{exact:true}).click()
    assert.equal(await a.evaluate(() => window.clicked),slot)
  }
  await a.getByLabel('默认首页').selectOption('demo.home')
  await a.getByText(/^曲目数量：/).waitFor()
  await a.reload()
  await a.getByText(/^曲目数量：/).waitFor()
  assert.equal(await m.getByLabel('默认首页').inputValue(),'playing')
  await a.evaluate(() => window.removeHome())
  await a.locator('#play').waitFor()
  assert.equal(await a.evaluate(() => window.homeDisposed),true)
  assert.equal(await a.getByLabel('默认首页').inputValue(),'playing')
  const server = createServer((req,res) => {
    if (req.url === '/expired') return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':'audio/wav'}).end(b)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  try {
    const url = `http://127.0.0.1:${server.address().port}`
    let attempts = 0
    const {sources,queue,player,cache} = app.ctx
    sources.register({id:'allowed',name:'授权音源',async resolve(){throw Error()},
      async resource(id){return `${url}/${id}.wav`},
      async locate(id){assert.equal(id,'1'); return ++attempts === 1 ? url+'/expired' : files[0]},
    })
    const tracks = ['1','2'].map(trackId=>({trackId,sourceId:'allowed',title:'音频'+trackId,artist:null,album:null,duration:30}))
    await player.playList(tracks,false,queue.revision())
    for(let i=0;i<100 && !cache.snapshot().bytes;i++) await delay(40)
    assert.equal(attempts,2)
    assert.equal(cache.snapshot().bytes,b.length)
    await player.next()
    assert.match(player.snapshot().quality,/本地副本/)
    await a.getByText('下载与存储',{exact:true}).first().click()
    await a.click('#saveTrack')
    await a.locator('#transfers .row').filter({hasText:/下载.*已完成/}).waitFor()
    a.once('dialog',d=>d.accept())
    await a.click('#clearFiles')
    await a.locator('#usage').filter({hasText:'缓存 0.0 MB'}).waitFor()
    await player.play()
    assert.match(player.snapshot().quality,/本地副本/)
  } finally {server.close()}
  console.log('web OK')
} finally {
  await browser?.close()
  await app.shutdown()
  console.log('closed')
}
