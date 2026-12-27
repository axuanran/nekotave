import { h, onMounted, onUnmounted, ref } from 'vue'

export default function(ctx,data) {
  if(location.pathname==='/request') {
    ctx.client.router.slot({type:'root',order:999,component:{setup(){
      const host=ref(null)
      let release
      onMounted(()=>{document.title='点歌 · Nekotave';release=mount(host.value,true)})
      onUnmounted(()=>release?.())
      return ()=>h('div',{ref:host})
    }}})
  } else ctx.inject(['musicUI'],scope=>scope.effect(()=>scope.musicUI.register({
    id:'requests',slot:'home',label:'在线点歌',mount:el=>mount(el,false)
  })))

  if(location.pathname!=='/request')ctx.inject(['musicUI'],scope=>scope.effect(()=>scope.musicUI.register({
    id:'request-settings',slot:'home',label:'点歌设置',mount:el=>mount(el,false,true)
  })))
  function mount(el,guest,settings=false) {
    const root=el.attachShadow({mode:'open'})
    root.innerHTML=`<style>
      :host{display:block;${guest?'position:fixed;inset:0;overflow:auto;background:#f2f5fa;':''}font:15px/1.6 system-ui;color:#1c2840}
      main{max-width:680px;margin:auto;padding:20px 14px 80px}small{color:#65728b}h2{margin:4px 0 16px}h3{font-size:15px;margin:20px 0 6px}
      div,form{display:flex;gap:8px;align-items:center}section,article{background:white;border-radius:16px;padding:14px;margin-bottom:12px}
      section div{padding:10px 0;border-bottom:1px solid #edf0f6}span,input{flex:1;min-width:0;overflow-wrap:anywhere}
      button,input{font:inherit;border:none;border-radius:12px;padding:9px 13px}input{background:#eff3fa;color:inherit}button{cursor:pointer;background:#335ddd;color:white}button.alt{background:#edf2ff;color:#324b96}
      a{display:block;overflow-wrap:anywhere;color:#3155aa}img{width:180px;display:block;margin:auto}output{display:block;color:#85441e;margin:8px 0}[hidden]{display:none}
    </style><main><small>NEKOTAVE　/　REQUESTS</small><h2>${guest?'一起点歌':'在线点歌'}</h2>
    ${guest?'<label hidden>点歌昵称 <input id="nick" maxlength="16" placeholder="访客"></label><form hidden><input placeholder="搜索歌名或歌手" required maxlength="80"><button>搜索</button></form>':'<article><div id="controls"></div><aside hidden><img alt="点歌二维码"><a target="_blank" rel="noopener"></a><small>扫码或分享链接，关闭点歌后邀请失效。仅分享给可信访客。</small></aside></article>'}
    <output role="status"></output><article id="results" hidden></article><footer hidden><small id="rules"></small><div id="vote"></div><h3>等待审核</h3><section id="pending"></section><h3>播放队列</h3><section id="queue"></section><h3>本房间记录</h3><section id="history"></section></footer></main>`
    const $=s=>root.querySelector(s)
    const code=sessionStorage.getItem('nekotave-invite')
    let visitor=localStorage.getItem('nekotave-visitor')
    if(guest&&!visitor){visitor=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');localStorage.setItem('nekotave-visitor',visitor)}
    if(guest){
      $('#nick').value=localStorage.getItem('nekotave-nick')||''
      $('#nick').oninput=e=>localStorage.setItem('nekotave-nick',e.target.value)
    }
    let dead=false,seq=0,previous,opened,interrupted=false,timer
    const message=text=>$('output').textContent=text
    async function call(action,arg=''){
      try {return await (guest?data.value.guest(code,action,visitor,arg,$('#nick').value):data.value.admin(sessionStorage.getItem('nekotave-key'),action,arg))}
      catch{return {error:'连接异常，操作结果请核对房间记录'}}
    }
    if(settings){
      $('h2').textContent='点歌设置'
      $('article').innerHTML=`<form style="display:grid;gap:18px">
        <label><input type="checkbox" name="review"> 新点歌需要审核</label>
        <label><input type="checkbox" name="fair"> 公平排队 · 每人第一首先排，再排第二首</label>
        <label>冷却秒数 <input name="seconds" type="number" min="0" max="3600" required></label>
        <label>每人未播上限 <input name="limit" type="number" min="1" max="30" required></label>
        <label>切歌票数 <input name="votes" type="number" min="0" max="50" required>（0 关闭）</label>
        <small>设置对所有访客生效。已有待审歌曲仍需手动处理。公平排队仅调整新加入歌曲的位置。</small>
        <button disabled>保存设置</button></form>`
      const fields=$('form').elements
      call('settings').then(r=>{
        if(r.error)return message(r.error)
        for(const [k,v] of Object.entries(r.rules))fields[k][typeof v==='boolean'?'checked':'value']=v
        $('button').disabled=false
      })
      $('form').onsubmit=async e=>{
        e.preventDefault()
        const values=Object.fromEntries([...fields].filter(f=>f.name).map(f=>[f.name,f.type==='checkbox'?f.checked:f.valueAsNumber]))
        const r=await call('save',JSON.stringify(values));message(r.error||'设置已保存')
      }
      return ()=>{}
    }
    function button(parent,label,action,alt=false){
      const b=document.createElement('button');b.textContent=label;b.className=alt?'alt':''
      b.onclick=async()=>{b.disabled=true;try{await action()}finally{b.disabled=false}}
      parent.append(b)
    }
    async function change(action,id){
      const result=await call(action,id)
      message(result.error||(result.queued?'已加入播放队列':result.skipped?'已切歌':'')||({vote:'投票成功',submit:'已提交，等待审核',approve:'已加入队尾',reject:'已拒绝'}[action]||''))
      await refresh()
    }
    function list(selector,rows){
      const box=$(selector);box.replaceChildren()
      if(!rows.length)box.textContent='暂无歌曲'
      for(const t of rows){
        const row=document.createElement('div'),text=document.createElement('span')
        text.textContent=(t.current?'▶ ':'')+[t.title,t.artist,t.source].filter(Boolean).join(' · ')
        if(t.nick){const by=document.createElement('small');by.textContent=` · ${t.nick} ${t.result||''}`;text.append(by)}
        row.append(text);box.append(row)
        if(selector==='#results') button(row,'点歌',()=>change('submit',t.id))
        if(selector==='#pending'&&!guest){button(row,'通过',()=>change('approve',t.id));button(row,'优先',()=>change('priority',t.id),true);button(row,'拒绝',()=>change('reject',t.id),true)}
      }
    }
    function offline(){
      ++seq;interrupted=true;previous=opened=undefined
      clearTimeout(timer);timer=setTimeout(refresh,2000)
      message('连接中断，等待恢复…');$('footer').hidden=true
      if(guest){$('label').hidden=$('form').hidden=$('#results').hidden=true}
      else {$('aside').hidden=true;$('#controls').replaceChildren()}
    }
    async function refresh(){
      if(dead)return
      clearTimeout(timer)
      const n=++seq
      let timeout
      try{
        if(!navigator.onLine)return offline()
        const r=await Promise.race([call('state'),new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),8000)})])
        if(dead||n!==seq)return
        if(!r||r.error?.startsWith('连接异常'))return offline()
        if(interrupted){message('连接已恢复');interrupted=false}
        await render(n,r)
      }finally{
        clearTimeout(timeout)
        if(!dead&&seq===n)timer=setTimeout(refresh,2000)
      }
    }
    async function render(n,r){
      if(dead||n!==seq)return
      if(r.error){message(r.error);$('footer').hidden=true;if(guest){$('label').hidden=$('form').hidden=true;$('#results').hidden=true}previous=undefined;return}
      const signature=JSON.stringify(r)
      if(previous===signature)return
      previous=signature
      if(guest)$('label').hidden=$('form').hidden=false
      else {
        $('#controls').replaceChildren()
        button($('#controls'),r.open?'关闭点歌':'开启点歌',()=>change(r.open?'close':'open'),r.open)
        if(!r.open||opened!==r.room){$('aside').hidden=true;$('a').removeAttribute('href');$('a').textContent='';$('img').removeAttribute('src')}
        if(r.open&&opened!==r.room){
          const share=await call('share',location.origin)
          if(dead||n!==seq){previous=undefined;return}
          if(share.error){message(share.error);previous=undefined;return}
          $('aside').hidden=false;$('img').src=share.image;$('a').href=$('a').textContent=share.url
        }
        opened=r.room
      }
      $('footer').hidden=r.open===false
      if(r.open!==false){
        const {seconds,limit,review,fair,votes}=r.rules
        $('#rules').textContent=`间隔 ${seconds} 秒 · 每人最多 ${limit} 首未播 · ${review?'需审核':'免审核'} · ${fair?'公平排队':'按入队顺序'}`
        const vote=$('#vote');vote.replaceChildren()
        if(votes&&r.playing){
          vote.textContent=`切歌票数 ${r.votes}/${votes}`
          if(guest&&!r.voted)button(vote,'投票切歌',()=>change('vote',r.playing))
          else if(r.voted)vote.append(' · 已投票')
        }
        list('#pending',r.pending);list('#queue',r.queue);list('#history',r.history)
      }
    }
    if(guest)$('form').onsubmit=async e=>{
      e.preventDefault();const b=$('form button');b.disabled=true;message('搜索中…')
      const r=await call('search',$('form input').value);b.disabled=false
      message(r.error||(r.partial?'部分音源搜索失败':''));$('#results').hidden=!r.rows;list('#results',r.rows||[])
    }
    window.addEventListener('online',refresh)
    window.addEventListener('offline',offline)
    refresh()
    return ()=>{dead=true;clearTimeout(timer);window.removeEventListener('online',refresh);window.removeEventListener('offline',offline)}
  }
}
