import { build } from 'electron-builder'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import pkg from './package.json' with { type: 'json' }

if (process.versions.node.split('.')[0] !== '26') throw Error('Use Node 26')
const root = import.meta.dirname
const temp = await mkdtemp(join(tmpdir(), 'nekotave-stage-'))
const stage = join(temp, 'resources')
try {
  execFileSync(process.execPath, [join(root,'stage.mjs'),stage], {stdio:'inherit'})
  const prefix = process.platform === 'win32' ? dirname(process.execPath) : dirname(dirname(process.execPath))
  const license = await readFile(join(prefix,'LICENSE'),'utf8').catch(async () => {
    const response = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`)
    if (!response.ok) throw Error(`Node license HTTP ${response.status}`)
    return response.text()
  })
  if (!license.includes('Node.js')) throw Error('Invalid Node license')
  await writeFile(join(stage,'runtime','LICENSE.txt'), license)
  await build({ projectDir:join(stage,'app'), publish:'never', config:{
    appId:'io.github.axuanran.nekotave', productName:pkg.productName,
    electronVersion:pkg.devDependencies.electron, npmRebuild:false,
    directories:{output:join(root,'dist')},
    // electron-builder filters node_modules in extraResources. Host uses its own Node ABI.
    afterPack:async ({appOutDir,electronPlatformName})=>{
      const resources = join(appOutDir,electronPlatformName === 'darwin' ? 'Nekotave.app/Contents/Resources' : 'resources')
      for (const name of ['host','runtime']) {
        await cp(join(stage,name),join(resources,name),{recursive:true,verbatimSymlinks:true})
      }
      // The Windows mpv build imports Vulkan. Reuse Electron's loader beside the Host executable.
      if (electronPlatformName === 'win32') await cp(join(appOutDir,'vulkan-1.dll'),join(resources,'runtime','vulkan-1.dll'))
      execFileSync(join(resources,'runtime',process.platform==='win32'?'node.exe':'node'),
        ['-e',"require('koffi'); require.resolve('cordis')"],{cwd:join(resources,'host')})
      if (electronPlatformName === 'darwin') {
        execFileSync('codesign',['--force','--deep','--sign','-',join(appOutDir,'Nekotave.app')])
      }
    },
    artifactName:'Nekotave-${version}-${os}-${arch}.${ext}',
    win:{target:['nsis','portable']},
    portable:{artifactName:'Nekotave-${version}-win-${arch}-portable.exe'},
    mac:{target:['dmg'],category:'public.app-category.music',identity:null},
    linux:{target:['AppImage','deb'],category:'AudioVideo',executableName:'nekotave'},
    deb:{compression:'gz',depends:['libmpv2','libgtk-3-0','libnotify4','libnss3','libxss1','libxtst6','libgbm1','libasound2','xdg-utils','libatspi2.0-0','libuuid1']},
  }})
} finally {
  await rm(temp,{recursive:true,force:true})
}
