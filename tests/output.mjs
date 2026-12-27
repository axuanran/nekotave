import {serve} from '../web.ts'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
const wav=Buffer.alloc(160044)
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
for(const [offset,value] of [[16,16],[20,1],[22,1],[24,8000],[28,16000],[32,2],[34,16],[40,wav.length-44]])wav.writeUIntLE(value,offset,offset===40?4:2)
wav.write('data',36)
const files=['/tmp/first.wav','/tmp/second.wav'];files.forEach(f=>writeFileSync(f,wav))
process.env.MUSIC_BROWSER='on'
const app=await serve(files,'/tmp/output.db',true)
const {player,engine,queue}=app.ctx
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']})
async function until(fn){for(let i=0;i<50;i++){if(fn())return;await wait(100)}throw Error(JSON.stringify(player.snapshot()))}
async function page(name,mobile=false){
 const p=await browser.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{});p.setDefaultTimeout(6000);p.on('pageerror',console.error)
 await p.goto(app.url);await p.getByLabel('控制码').fill(app.token);await p.getByText('连接',{exact:true}).click()
 await p.getByRole('button',{name:'播放输出'}).click();await p.getByLabel('设备名称').fill(name);await p.getByText('允许此页接收播放').click();return p
}
try {
 assert.equal((await fetch(new URL('/nekotave/audio',app.url))).status,403)
 await player.play();await until(()=>engine.position()>0)
 const a=await page('电脑'), b=await page('手机',true)
 await player.pause();await player.seek(3);await until(()=>engine.position()>=2.9)
 const before=queue.snapshot(), original=player.snapshot().playId
 await a.getByText('在此浏览器播放').click();await a.getByText('当前输出：此浏览器').waitFor()
 assert.equal(player.snapshot().status,'paused');assert.equal(engine.position(),null)
 await wait(1100);assert.ok(Math.abs(player.snapshot().position-3)<0.2)
 await player.resume();await until(()=>player.snapshot().position>3.2)
 const old=player.snapshot().playId
 await a.getByText('转到 手机').click();await b.getByText('当前输出：此浏览器').waitFor()
 assert.notEqual(player.snapshot().playId,old);await player.next(old);await player.next(original)
 await until(()=>player.snapshot().position>4);assert.deepEqual(queue.snapshot(),before)
 await player.pause();await player.seek(5);await wait(800)
 await a.getByText('切回主机').click();await until(()=>engine.position()>=4.9)
 assert.equal(player.snapshot().status,'paused');assert.deepEqual(queue.snapshot(),before)
 await b.getByText('在此浏览器播放').click();await b.getByText('当前输出：此浏览器').waitFor()
 await player.seek(9);await wait(900);assert.ok(player.snapshot().position>=8.9)
 await player.resume();await until(()=>queue.snapshot().current===queue.snapshot().items[1].entryId)
 await until(()=>player.snapshot().position>0.5);await b.close();await wait(7000)
 assert.equal(player.snapshot().status,'paused');assert.ok(engine.position()>0.3)
 await a.getByText('当前输出：主机').waitFor();await a.getByText('转到 手机').waitFor({state:'detached'})
 await player.resume();await until(()=>engine.position()>1.5);console.log('browser output OK')
}finally{await browser.close();await app.shutdown()}
