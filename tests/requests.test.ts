import {test} from 'node:test'
import assert from 'node:assert/strict'
import {room} from '../plugins/requests/index.ts'

test('fair rounds, limits, priority and playback-scoped voting',async()=>{
  const items:any[]=[]
  let playId='first', skips=0
  const rules={review:false,seconds:0,limit:2,votes:2,fair:true}
  const r=room({
    player:{snapshot:()=>({playId}),next:(id:string)=>{assert.equal(id,playId);skips++;playId='second'}},
    queue:{snapshot:()=>({items,current:null}),appendUnique:(t:any,before?:string)=>items.splice(before?items.findIndex(x=>x.entryId===before):items.length,0,{...t,entryId:t.title})},
    library:{list:async()=>[]},sources:{list:()=>[{id:'test',capabilities:{search:true}}],search:async()=>['A','B','C','D','E'].map(title=>({title,sourceId:'test',trackId:title}))}
  } as any,rules)
  const a='a'.repeat(16),b='b'.repeat(16),rows=(await r.search('test')).rows!
  for(const i of [0,1])assert.ok((await r.submit(a,rows[i].id)).ok)
  assert.match((await r.submit(a,rows[2].id)).error!,/最多/)
  await r.submit(b,rows[2].id)
  assert.deepEqual(items.map(t=>t.title),['A','C','B'])
  rules.review=true;await r.submit(b,rows[3].id)
  await r.review(r.state().pending[0].id,true,true);assert.equal(items[0].title,'D')
  await r.vote(a,'first');assert.ok((await r.vote(a,'first')).error)
  await r.vote(b,'first');assert.equal(skips,1);assert.equal(r.state().votes,0)
  assert.ok((await r.vote(a,'first')).error);assert.equal(r.state().votes,0)
})
