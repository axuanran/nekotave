import test from 'node:test'
import assert from 'node:assert/strict'
import plugin from '../plugins/output-browser/index.ts'

test('浏览器租约：切换等待静音确认，旧凭据和旧进度不能触发 EOF',async()=>{
  let sync:any,dispose:any,output:any,ends=0
  const engine={}
  const player={output(target:any){
    if(target===engine)return
    if(!output)target.onEnd(()=>ends++)
    output=target;target.load('/test.wav')
  },flush:async()=>{}}
  plugin.apply({player,engine,musicAccess:{allowed:(k:string)=>k==='ok'},effect:(fn:any)=>{dispose=fn()},server:{get(){}},webui:{addEntry(_:any,api:any){sync=api.sync}}} as any)
  try {
    assert.deepEqual(await sync('bad','list'),{denied:true})
    const a=await sync('ok','join','',{name:'A'}), b=await sync('ok','join','',{name:'B'})
    const poll=(d:any,r={})=>sync('ok','poll',d.secret,{key:d.key,...r})
    const select=(d:any)=>sync('ok','switch','',{to:d.key})
    await select(a)
    const old=await poll(a)
    assert.ok(old.ticket)
    const switching=select(b)
    assert.equal((await select(b)).busy,true)
    assert.equal((await poll(b)).ticket,undefined)
    assert.equal((await poll(a)).silence,true)
    await sync('ok','silent',a.secret,{key:a.key,ticket:old.ticket})
    await switching
    const current=await poll(b)
    assert.notEqual(current.ticket,old.ticket)
    const eof={id:current.id,version:0,end:'eof',ticket:old.ticket}
    await poll(a,eof);await poll(b,eof)
    output.seek(4)
    await poll(b,{...eof,ticket:current.ticket,position:0})
    assert.equal(output.position(),4);assert.equal(ends,0)
    await poll(b,{...eof,ticket:current.ticket,version:1});assert.equal(ends,1)
    await sync('ok','leave',b.secret,{key:b.key});assert.equal((await poll(b)).denied,true)
  }finally{await dispose()}
})
