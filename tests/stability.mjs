import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { serve } from '../web.ts'
import requests from '../plugins/requests/index.ts'

process.env.MUSIC_REQUESTS='off'
const dir=await mkdtemp('/tmp/nekotave-stability-')
const app=await serve([],dir+'/music.db',true)
const {ctx,token}=app
const entry=()=>Object.values(ctx.webui.entries).find(e=>e.files.modulePath?.startsWith('nekotave-requests-'))
const started=Promise.withResolvers()
try {
  ctx.sources.register({id:'mock',name:'mock',async locate(){throw Error()},async resolve(){throw Error()},async search(q){
    if(q==='slow'){started.resolve();return new Promise(()=>{})}
    return Array.from({length:15},(_,i)=>({sourceId:'mock',trackId:String(i),title:q+i,artist:null,album:null,duration:null}))
  }})
  for(let i=0;i<10;i++){
    const fork=ctx.plugin(requests);await fork
    for(let n=0;n<100&&!entry();n++)await new Promise(resolve=>setTimeout(resolve,10))
    assert.ok(entry(),'WebUI entry did not mount')
    const {admin,guest}=entry().data
    const {room}=await admin(token,'open')
    const who='guest-00000000000000'
    if(!i){
      const {rules}=await admin(token,'settings')
      await admin(token,'save',JSON.stringify({...rules,review:false,seconds:0,limit:3}))
      const {rows}=await guest(room,'search',who,'song')
      const batch=await Promise.all(rows.flatMap((row,j)=>Array.from({length:4},()=>guest(room,'submit',who+Math.floor(j/5),row.id))))
      assert.equal(batch.filter(r=>r.queued).length,9)
      const items=ctx.queue.snapshot().items
      assert.equal(items.length,9);assert.equal(new Set(items.map(t=>t.trackId)).size,9)
      for(let k=0;k<1000;k++)assert.equal((await guest(room,'state',who)).history.length,9)
      const inflight=guest(room,'search',who,'slow');await started.promise
      await fork.dispose();assert.match((await inflight).error,/失效/)
    }else{
      assert.equal((await admin(token,'settings')).rules.review,false)
      await fork.dispose()
    }
    assert.equal(entry(),undefined)
    assert.ok((await guest(room,'state',who)).error)
    assert.ok((await admin(token,'open')).error)
  }
  console.log('stability OK')
}finally{await app.shutdown()}
