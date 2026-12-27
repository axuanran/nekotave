export default function(ctx,data) {
  ctx.inject(['musicUI'],scope=>scope.effect(()=>{
    const audio=new Audio(), panel=document.createElement('dialog')
    panel.innerHTML=`<form method="dialog"><strong>播放输出</strong><p aria-live="polite"></p><section></section><hr><label>设备名称 <input maxlength="24" style="width:9em"></label><div><button type="button">允许此页接收播放</button></div><button type="button" hidden>授权播放</button><small>仅本地音频，最大 32 MiB。允许后，其他控制端可选此页播放。掉线后主机暂停保留进度。</small><hr><output></output> <button>关闭</button></form>`
    panel.style.cssText='width:min(78vw,360px);border:0;border-radius:16px;padding:24px;color:#25304a;box-shadow:0 12px 60px #0002;overflow-wrap:anywhere'
    document.body.append(panel)
    const el=s=>panel.querySelector(s), name=el('input'), list=el('section'), note=el('output')
    const [join,unlock]=panel.querySelectorAll('button')
    name.value=(/Mobile|Android/.test(navigator.userAgent)?'手机':'桌面')+' · '+Math.random().toString(36).slice(2,6)
    let key='',secret='',ticket='',id='',url='',version=-1,started=false,end='',controller,watchdog,busy=false,disposed=false,last='',epoch=0
    const call=(action,report)=>data.value.sync(sessionStorage.getItem('nekotave-key'),action,secret,{key,ticket,...report})
    function reset(){
      controller?.abort();audio.pause();audio.removeAttribute('src');audio.load()
      if(url)URL.revokeObjectURL(url)
      url=id=end='';version=-1;started=false;unlock.hidden=true
    }
    function leave(){
      epoch++;clearTimeout(watchdog);reset();key=secret=ticket=last='';name.disabled=false;join.textContent='允许此页接收播放'
      note.textContent='已断开，请重新允许此页接收播放'
    }
    async function fetchTrack(track){
      controller=new AbortController()
      try {
        const res=await fetch('/nekotave/audio',{headers:{Authorization:'Bearer '+ticket,'X-Play-Id':track},signal:controller.signal})
        if(!res.ok)throw Error()
        const blob=await res.blob()
        if(track===id)audio.src=url=URL.createObjectURL(blob)
      }catch{if(track===id)end='error'}
    }
    audio.onplaying=()=>{if(url)started=true}
    audio.onended=()=>{if(url)end='eof'}
    audio.onerror=()=>{if(url)end='error'}
    async function switchTo(to){
      note.textContent='切换中…'
      try {
        const r=await call('switch',{to})
        note.textContent=r.unsupported?'当前音源不支持浏览器输出':r.busy?'正在切换，请稍后再试':r.ok&&r.device===to?'':'设备离线或授权已过期'
      }catch{note.textContent='切换失败，请检查连接'}
    }
    function render(s){
      const state=JSON.stringify([s.device,s.devices,s.changing,key])
      if(state===last)return
      last=state;list.replaceChildren()
      for(const d of [{key:'',name:'主机'},...s.devices]){
        const label=d.key&&d.key===key?'此浏览器':d.name
        if(s.device===d.key){el('p').textContent='当前输出：'+label;continue}
        const b=document.createElement('button');b.type='button';b.disabled=s.changing
        b.textContent=!d.key?'切回主机':d.key===key?'在此浏览器播放':'转到 '+label
        b.style.cssText='display:block;width:100%;padding:10px;margin:6px 0;border:0;border-radius:9px;background:#edf2fc;color:#234678;cursor:pointer'
        b.onclick=()=>switchTo(d.key);list.append(b)
      }
    }
    async function tick(){
      if(disposed||busy||(!key&&!panel.open))return
      const generation=epoch, sent=performance.now()
      busy=true
      try {
        const s=await call(key?'poll':'list',{id,version,position:audio.currentTime,started,end})
        if(generation!==epoch||disposed)return
        if(s.denied||performance.now()-sent>3500)return leave()
        render(s)
        if(s.silence){reset();ticket='';clearTimeout(watchdog);await call('silent',{ticket:s.ticket});return}
        if(!s.ticket){if(ticket){reset();ticket='';clearTimeout(watchdog)}return}
        ticket=s.ticket;clearTimeout(watchdog);watchdog=setTimeout(leave,3500-(performance.now()-sent))
        if(id!==s.id){reset();id=s.id;if(id)void fetchTrack(id)}
        if(end==='error'){version=s.version;return}
        if(!url||end||audio.readyState<1)return
        audio.volume=s.volume/100
        if(version!==s.version){audio.currentTime=s.seek;version=s.version}
        if(s.paused){audio.pause();unlock.hidden=true}
        else if(audio.paused&&!audio.ended&&unlock.hidden)audio.play().catch(e=>{
          if(e.name==='NotAllowedError'&&id===s.id&&ticket){unlock.hidden=false;if(!panel.open)panel.showModal()}
        })
      }catch{}finally{busy=false}
    }
    unlock.onclick=async()=>{try{await audio.play();unlock.hidden=true}catch{note.textContent='播放失败，请检查浏览器权限'}}
    join.onclick=async()=>{
      if(key){void call('leave').catch(()=>{});leave();return}
      join.disabled=true
      try {
        const r=await call('join',{name:name.value})
        if(!r.key){note.textContent='无法注册，请检查连接或设备上限';return}
        epoch++;key=r.key;secret=r.secret;name.disabled=true;join.textContent='停止接收播放';note.textContent='';void tick()
      }catch{note.textContent='注册失败'}finally{join.disabled=false}
    }
    const off=scope.musicUI.register({id:'browser.output',slot:'player',label:'播放输出',run:()=>{panel.showModal();void tick()}})
    const timer=setInterval(tick,300)
    window.addEventListener('pagehide',leave)
    return ()=>{disposed=true;off();clearInterval(timer);window.removeEventListener('pagehide',leave);leave();panel.remove()}
  }))
}
