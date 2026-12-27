const form = document.querySelector('form'), list = document.querySelector('section'), statusLine = document.querySelector('output')
async function run(action,input) {
  document.querySelectorAll('button').forEach(b=>b.disabled=true)
  statusLine.textContent = action==='install'?'正在获取最新发布版本…':''
  try {
    const {rows,message} = await window.manage(action,input)
    statusLine.textContent = message
    list.textContent = rows.length?'':'尚未安装第三方音源'
    for (const {id,version,repo} of rows) {
      const item = document.createElement('article'), button = document.createElement('button')
      item.textContent = `${id} · ${version?`v${version} · ${repo}`:'文件损坏'}`
      button.textContent='移除'; button.onclick=()=>run('remove',id)
      item.append(button); list.append(item)
    }
  } catch (e) { statusLine.textContent = e.message }
  finally { document.querySelectorAll('button').forEach(b=>b.disabled=false) }
}
form.onsubmit = event => {event.preventDefault();run('install',form.querySelector('input').value)}
run('list')
