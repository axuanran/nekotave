import type { Context } from 'cordis'
import type { End } from '../engine-libmpv/index.ts'
import { randomUUID } from 'node:crypto'
import { open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { EventEmitter } from 'node:events'

export default {
  name:'browser-output', inject:['engine','player','server','webui','musicAccess'],
  apply(ctx:Context) {
    const { player,engine } = ctx
    const events = new EventEmitter()
    let owner='', device='', expires=0, closed=false, changing=false
    const devices=new Map<string,{name:string, secret:string, seen:number}>()
    let acknowledge:(()=>void)|undefined
    let file='', id='', paused=false, position=0, volume=100, seek=0, version=0, started=false
    const output = {
      accepts:(track:{sourceId:string})=> track.sourceId==='local',
      load(path:string, at=0, hold=false){
        if(!isAbsolute(path)) throw Error('local files only')
        file=path; position=seek=at; version=0; paused=hold; started=false
        return id=randomUUID()
      },
      stop(){ file=id='' },
      pause(){paused=true},resume(){paused=false},
      seek(value:number){if(!Number.isFinite(value)||value<0) throw RangeError();position=seek=value; version++},
      position:()=>position, volume:()=>volume,
      setVolume(value:number){if(!Number.isFinite(value)||value<0||value>100) throw RangeError();volume=value},
      onStarted(fn:(id:string,format:string)=>void){events.on('start',fn);return ()=>{events.off('start',fn)}},
      onEnd(fn:(event:End)=>void){events.on('end',fn);return ()=>{events.off('end',fn)}},
    }
    async function transfer(to:string, lost=false){
      if(changing||to===device)return {busy:true}
      if(to&&!devices.has(to))return {offline:true}
      changing=true
      try {
        // Never activate a replacement until the old tab has silenced its audio.
        if(owner&&!lost)await new Promise<void>(resolve=>{
          const timeout=setTimeout(()=>{lost=true;resolve()},Math.max(0,expires-Date.now()))
          acknowledge=()=>{clearTimeout(timeout);resolve()}
        })
        if(to&&!devices.has(to))lost=true
        if(closed||lost)to=''
        await player.output(to?output:engine,owner?output:engine,lost||closed)
        device=to; owner=to?randomUUID():''; expires=Date.now()+6000
        return {ok:true,device}
      } catch {return {unsupported:true}}
      finally {changing=false;acknowledge=undefined}
    }
    const timer=setInterval(()=>{
      const now=Date.now()
      for(const [key,d] of devices)if(now-d.seen>6000)devices.delete(key)
      if(owner&&now>=expires&&!changing)void transfer('',true)
    },500)
    ctx.effect(()=>async()=>{
      closed=true;clearInterval(timer);acknowledge?.()
      while(changing)await new Promise(resolve=>setTimeout(resolve,10))
      if(owner)await transfer('',true)
      devices.clear()
    })
    ctx.server.get('/nekotave/audio',async req=>{
      const ticket=req.headers.get('authorization'), track=req.headers.get('x-play-id')
      const valid=()=>!closed&&!changing&&owner&&id&&ticket===`Bearer ${owner}`&&id===track&&Date.now()<expires
      if(!valid())return new Response(null,{status:403})
      const handle=await open(file,'r')
      try {
        const stat=await handle.stat()
        if(!stat.isFile()||stat.size>32*1024*1024)return new Response(null,{status:413})
        const bytes=await handle.readFile()
        if(!valid())return new Response(null,{status:403})
        return new Response(new Uint8Array(bytes),{headers:{'cache-control':'no-store','content-type':'application/octet-stream','x-content-type-options':'nosniff'}})
      } finally {await handle.close()}
    })
    ctx.webui.addEntry<{sync:(...args:any[])=>Promise<unknown>}>({modulePath:'nekotave-output-v2',baseUrl:import.meta.url,manifest:'./client/manifest.json'}, {
      async sync(key:string,action:string,secret:string,report:any){
        if(closed||!(ctx as any).musicAccess.allowed(key))return {denied:true}
        const now=Date.now()
        const list=()=>({device,devices:Array.from(devices,([key,d])=>({key,name:d.name})),changing})
        if(action==='list')return list()
        if(action==='join'){
          if(devices.size>=32)return {busy:true}
          const key=randomUUID(), secret=randomUUID()
          const name=String(report?.name||'浏览器').trim().slice(0,24)||'浏览器'
          devices.set(key,{secret,name,seen:now})
          return {key,secret}
        }
        if(action==='switch'&&typeof report?.to==='string')return transfer(report.to)
        const d=devices.get(report?.key)
        if(!d||d.secret!==secret||now-d.seen>=6000)return {denied:true}
        if(action==='leave'){
          devices.delete(report.key)
          if(device===report.key){
            if(changing)acknowledge?.()
            else await transfer('',true)
          }
          return {ok:true}
        }
        d.seen=now
        if(device!==report.key||!owner||now>=expires)return list()
        if(changing){
          if(action==='silent'&&report.ticket===owner)acknowledge?.()
          return {...list(),silence:true,ticket:owner}
        }
        if(action!=='poll')return list()
        expires=now+6000
        if(report.ticket===owner&&id&&report?.id===id&&report.version===version){
          if(Number.isFinite(report.position)&&report.position>=0)position=report.position
          if(report.started&&!started){started=true;events.emit('start',id,'浏览器')}
          if(report.end==='eof'||report.end==='error'){
            const lease=owner
            events.emit('end',{playId:id,reason:report.end});await player.flush()
            if(owner!==lease||changing)return list()
          }
        }
        return {...list(),ticket:owner,id,paused,volume,version,seek}
      }
    })
  }
}
