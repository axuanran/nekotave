import type {} from '@cordisjs/plugin-server'
import type { Context } from 'cordis'
import { randomUUID } from 'node:crypto'
import qrcode from 'qrcode-generator'
import type { Track } from '../sources/index.ts'
import { libraryKey } from '../library/index.ts'

const brief = ({title,artist}:Track) => ({title,artist})
const defaults = { review:true, fair:true, seconds:30, limit:3, votes:0 }
type Rules = typeof defaults
declare module '@cordisjs/plugin-database' { interface Tables { request_rules: {id:string,data:string} } }
function valid(r:Rules) {
  const bounded=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
  return r && typeof r.review==='boolean' && typeof r.fair==='boolean' && bounded(r.seconds,0,3600) && bounded(r.limit,1,30) && bounded(r.votes,0,50)
}
type Request = {track:Track,visitor:string,nick:string}
export function room(ctx:Context,rules={...defaults}) {
  const code = randomUUID()
  const lifetime = new AbortController()
  const pending = new Map<string,Request>()
  const owners = new Map<string,{visitor:string,nick:string,priority:boolean}>()
  const history: {title:string,artist:Track['artist'],nick:string,result:string}[]=[]
  const voters = new Set<string>()
  let playing=ctx.player.snapshot().playId, skipping=false
  function sync(){
    const id=ctx.player.snapshot().playId
    if(id!==playing){playing=id;voters.clear()}
  }
  async function vote(visitor:string,id:string){
    sync()
    if(!rules.votes||!playing||id!==playing||skipping)return {error:'当前无法投票，请刷新'}
    if(voters.has(visitor))return {error:'本曲已投票'}
    voters.add(visitor)
    if(voters.size<rules.votes)return {ok:true}
    skipping=true
    try {await ctx.player.next(playing);return {skipped:true}}
    catch {return {error:'切歌失败'}}
    finally {skipping=false;voters.clear()}
  }
  function upcoming(s:ReturnType<typeof ctx.queue.snapshot>){
    const keys=new Set(s.items.map(t=>t.entryId))
    for(const key of owners.keys())if(!keys.has(key))owners.delete(key)
    return s.items.slice(s.items.findIndex(t=>t.entryId===s.current)+1)
  }
  const hits = new Map<string,{track:Track,expires:number}>()
  const cooldown = new Map<string,number>()
  const busy = new Set<string>()
  let searches = 0, windowStart = Date.now()
  function state(visitor='') {
    sync()
    const {items,current} = ctx.queue.snapshot()
    return {rules:{...rules},history,playing,votes:voters.size,voted:voters.has(visitor),
      pending:Array.from(pending,([id,t])=>({id,...brief(t.track),nick:t.nick})),
      queue:items.map(t=>({...brief(t),nick:owners.get(t.entryId)?.nick,current:t.entryId===current}))}
  }
  async function search(q:string) {
    if (!q || q.length>80) return {error:'请输入 1–80 个字符'}
    if (Date.now()-windowStart>=60000) { searches=0; windowStart=Date.now() }
    if (++searches>60) return {error:'本房间搜索频繁，请稍后重试'}
    const signal=AbortSignal.any([lifetime.signal,AbortSignal.timeout(6000)])
    const sources=ctx.sources.list().filter(s=>s.capabilities.search)
    const online = await Promise.allSettled(sources.map(s=>Promise.race([
      ctx.sources.search(s.id,q,signal),
      new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
    ])))
    lifetime.signal.throwIfAborted()
    const matches=(await ctx.library.list()).filter(t=>[t.title,t.artist,t.album].some(v=>v?.toLowerCase().includes(q.toLowerCase()))).slice(0,20)
    lifetime.signal.throwIfAborted()
    const tracks=await Promise.all(matches.map(t=>ctx.library.get(t.id)))
    for(const result of online) if(result.status==='fulfilled') tracks.push(...result.value.slice(0,15))
    const rows=Array.from(new Map(tracks.map(t=>[libraryKey(t),t])).values()).slice(0,60).map(track=>{
      if(hits.size>=1500) hits.delete(hits.keys().next().value!)
      const id=randomUUID()
      hits.set(id,{track,expires:Date.now()+300000})
      return {id,...brief(track),source:track.sourceId}
    })
    return {rows,partial:online.some(r=>r.status==='rejected')}
  }
  async function submit(visitor:string,id:string,name='') {
    if(!/^[a-z0-9-]{16,64}$/i.test(visitor)) return {error:'访客标识无效'}
    const nick=name.replace(/[\p{C}]/gu,'').trim().slice(0,16)||'访客'
    const hit=hits.get(id)
    if(!hit || hit.expires<Date.now()) return {error:'请重新搜索'}
    const {track}=hit
    const duplicate=(t:Track)=>libraryKey(t)===libraryKey(track)
    if(Array.from(pending.values()).some(r=>duplicate(r.track))||ctx.queue.snapshot().items.some(duplicate)) return {error:'已在审核或播放队列中'}
    const now=Date.now()
    for(const [key,end] of cooldown) if(end<=now) cooldown.delete(key)
    if(cooldown.has(visitor)) return {error:`请等 ${Math.ceil((cooldown.get(visitor)!-now)/1000)} 秒再点歌`}
    if(pending.size>=30) return {error:'待审核已满'}
    const count=Array.from(pending.values()).filter(r=>r.visitor===visitor).length + upcoming(ctx.queue.snapshot()).filter(t=>owners.get(t.entryId)?.visitor===visitor).length
    if(count>=rules.limit)return {error:`每人最多 ${rules.limit} 首未播歌曲`}
    const requestId=randomUUID()
    pending.set(requestId,{track,visitor,nick})
    cooldown.set(visitor,now+rules.seconds*1000)
    if(rules.review)return {ok:true}
    const result=await review(requestId,true)
    if(result.error){pending.delete(requestId);cooldown.delete(visitor)}
    return result
  }
  async function review(id:string,approve:boolean,priority=false) {
    const req=pending.get(id)
    if(!req || busy.has(id)) return {error:'请求已处理或处理中'}
    const {track,visitor,nick}=req
    busy.add(id)
    try {
      if(approve){
        const s=ctx.queue.snapshot(), rest=upcoming(s)
        let before=priority?rest[0]:undefined
        if(!priority && rules.fair){
          const round=1+rest.filter(t=>owners.get(t.entryId)?.visitor===visitor).length
          const counts=new Map<string,number>()
          before=rest.find(t=>{
            const owner=owners.get(t.entryId)
            if(!owner)return false
            const n=(counts.get(owner.visitor)||0)+1
            counts.set(owner.visitor,n)
            return !owner.priority && n>round
          })
        }
        await ctx.queue.appendUnique(track,before?.entryId,s.revision)
        const entry=ctx.queue.snapshot().items.find(t=>libraryKey(t)===libraryKey(track))
        if(entry)owners.set(entry.entryId,{visitor,nick,priority})
      }
      pending.delete(id)
      history.unshift({...brief(track),nick,result:!approve?'已拒绝':priority?'优先入队':'已入队'})
      if(history.length>100)history.pop()
      return {ok:true,queued:approve}
    } catch {return {error:'队列已变化或歌曲重复，请重试'}}
    finally {busy.delete(id)}
  }
  return {code,state,search,submit,review,vote,close:()=>lifetime.abort(),resetCooldown:()=>cooldown.clear(),resetVotes:()=>voters.clear()}
}

export default {
  name:'nekotave-requests', inject:['server','webui','musicAccess','queue','sources','library','player','database','model'],
  async apply(ctx:Context) {
    ctx.model.extend('request_rules',{id:'string',data:'text'},{primary:'id'})
    const [saved]=await ctx.database.get('request_rules',{id:'main'})
    const rules={...defaults}
    if(saved){const value=JSON.parse(saved.data);if(valid(value))Object.assign(rules,value)}
    let tail=Promise.resolve(), disposed=false
    function serial<T>(work:()=>Promise<T>){
      const task=tail.then<T|{error:string}>(()=>disposed?{error:'点歌插件已停用'}:work())
      tail=task.then(()=>{},()=>{})
      return task
    }
    // WebUI normalizes the URL before loading client modules. Keep invitations out of HTTP logs.
    ctx.server.get('/invite', async () => new Response(`<!doctype html><meta charset="utf-8"><script>
      sessionStorage.setItem('nekotave-invite',location.hash.slice(1));location.replace('/request')
    </script>`, {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}}))
    let active:ReturnType<typeof room>|undefined
    ctx.effect(()=>()=>{
      disposed=true
      active?.close()
      active=undefined
      return tail
    })
    ctx.webui.addEntry<{admin: (...args:any[])=>Promise<unknown>, guest:(...args:any[])=>Promise<unknown>}>(
      {modulePath:'nekotave-requests-v3',baseUrl:import.meta.url,manifest:'./client/manifest.json',routes:['/request']}, {
        async admin(key:string, action:string,id:string) {
          if(disposed||!(ctx as any).musicAccess.allowed(key)) return {error:'请重新连接播放器'}
          return serial(async()=>{
          if(action==='settings')return {rules:{...rules}}
          if(action==='save'){
            const value=JSON.parse(id)
            if(!valid(value))return {error:'设置超出范围'}
            const {review,fair,seconds,limit,votes}=value
            const next={review,fair,seconds,limit,votes}
            await ctx.database.upsert('request_rules',[{id:'main',data:JSON.stringify(next)}])
            if(votes!==rules.votes)active?.resetVotes()
            if(seconds!==rules.seconds)active?.resetCooldown()
            Object.assign(rules,next)
            return {ok:true}
          }
          if(action==='open') active??=room(ctx,rules)
          if(action==='close'){active?.close();active=undefined}
          if(!active) return {open:false}
          if(['approve','reject','priority'].includes(action)) return active.review(id,action!=='reject',action==='priority')
          if(action==='share') {
            const origin=new URL(id)
            if(!['http:','https:'].includes(origin.protocol)||origin.origin!==id||id.length>256) return {error:'地址无效'}
            const url=`${origin.origin}/invite#${active.code}`
            const qr=qrcode(0,'M');qr.addData(url);qr.make()
            return {url,image:qr.createDataURL(5)}
          }
          return {open:true,room:active.code,...active.state()}
          })
        },
        async guest(code:string, action:string,visitor:string,arg:string,nick='') {
          const session=active
          if(!session||session.code!==code) return {error:'点歌已关闭或邀请已失效'}
          if(typeof visitor!=='string'||!/^[a-z0-9-]{16,64}$/i.test(visitor))return {error:'访客标识无效'}
          if(action==='submit'||action==='vote')return serial<unknown>(async()=>{
            if(active!==session)return {error:'邀请已失效'}
            if(action==='vote')return session.vote(visitor,arg)
            return session.submit(visitor,arg,typeof nick==='string'?nick:'')
          })
          if(action==='search') {
            try {const result=await session.search(arg.trim()); if(active===session) return result}
            catch {if(active===session)return {error:'搜索失败，请稍后重试'}}
            return {error:'邀请已失效'}
          }
          return session.state(visitor)
        },
      })
  },
}
