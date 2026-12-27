import koffi from 'koffi'
import type { Context } from 'cordis'
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'

// mpv/client.h: only read the stable prefix of each native structure.
const Event = koffi.struct({ id: 'int', error: 'int', userdata: 'uint64_t', data: 'void *' })
const EndFile = koffi.struct({ reason: 'int', error: 'int', entry: 'int64_t' })
type Config = { library?: string; nullAudio?: boolean }
export type End = { playId: string; reason: 'eof' | 'stop' | 'replaced' | 'error'; message?: string }
declare module 'cordis' { interface Context { engine: ReturnType<typeof createEngine> } }

export function createEngine(config: Config = {}) {
  const path = config.library ?? process.env.LIBMPV_PATH ??
    (process.platform === 'win32' ? 'mpv-2.dll' : process.platform === 'darwin' ? 'libmpv.2.dylib' : 'libmpv.so.2')
  let lib: ReturnType<typeof koffi.load>
  try { lib = koffi.load(path) } catch (cause) {
    throw new Error(`无法加载 ${path}，请安装 libmpv 或设置 LIBMPV_PATH 指向动态库`, { cause })
  }
  const create = lib.func('void *mpv_create(void)')
  const init = lib.func('int mpv_initialize(void *)')
  const destroy = lib.func('void mpv_terminate_destroy(void *)')
  const option = lib.func('int mpv_set_option_string(void *, const char *, const char *)')
  const command = lib.func('int mpv_command(void *, const char **)')
  const get = lib.func('int mpv_get_property(void *, const char *, int, _Out_ double *)')
  const getId = lib.func('int mpv_get_property(void *, const char *, int, _Out_ int64_t *)')
  const wait = lib.func('void *mpv_wait_event(void *, double)')
  const error = lib.func('const char *mpv_error_string(int)')
  function check(code: number) { if (code < 0) throw new Error(error(code)) }
  const handle = create()
  if (!handle) throw new Error('mpv_create failed')
  const events = new EventEmitter()
  let current: { playId: string; entry: bigint; started?: boolean } | undefined
  // PLAYBACK_RESTART has no entry id. Pair it with the preceding START_FILE.
  let opening: bigint | undefined
  let closed = false
  let timer: NodeJS.Timeout | undefined
  function active() { if (closed) throw new Error('engine closed'); return handle }
  function run(...args: string[]) { check(command(active(), [...args, null])) }
  function finish(end: End) { queueMicrotask(() => events.emit('end', end)) }
  function poll() {
    for (let i = 0; i < 64 && current; i++) {
      const event = koffi.decode(wait(handle, 0), Event)
      if (!event.id) return
      if (event.id === 6) opening = BigInt(koffi.decode(event.data, 'int64_t'))
      if (event.id === 21 && opening === current.entry && !current.started) {
        current.started = true
        const {playId} = current
        const rate = [0], bitrate = [0]
        const parts = []
        if (get(handle,'audio-params/samplerate',5,rate) >= 0 && rate[0] > 0) parts.push(`${rate[0]/1000} kHz`)
        if (get(handle,'audio-bitrate',5,bitrate) >= 0 && bitrate[0] > 0) parts.push(`${Math.round(bitrate[0]/1000)} kbps`)
        const quality = parts.join(' · ')
        queueMicrotask(() => events.emit('started',playId,quality))
      }
      if (event.id !== 7) continue // MPV_EVENT_END_FILE
      const data = koffi.decode(event.data, EndFile)
      if (BigInt(data.entry) !== current.entry) continue
      const { playId } = current
      current = undefined
      clearInterval(timer)
      if (data.reason === 0) finish({ playId, reason: 'eof' })
      else finish({ playId, reason: 'error', message: data.error < 0 ? error(data.error) : `mpv end reason ${data.reason}` })
    }
  }
  function dispose() {
    if (closed) return
    closed = true
    current = undefined
    clearInterval(timer)
    events.removeAllListeners()
    destroy(handle)
  }
  try {
    check(option(handle, 'vid', 'no'))
    check(option(handle, 'config', 'no'))
    if (config.nullAudio) check(option(handle, 'ao', 'null'))
    check(init(handle))
  } catch (err) { dispose(); throw err }
  return {
    dispose,
    onStarted(listener: (playId: string, quality: string) => void) {
      active()
      events.on('started', listener)
      return () => { events.off('started', listener) }
    },
    onEnd(listener: (event: End) => void) {
      active()
      events.on('end', listener)
      return () => { events.off('end', listener) }
    },
    load(file: string, at = 0, paused = false) {
      if (!file || file.includes('\0')) throw new Error('invalid resource')
      if (!Number.isFinite(at) || at < 0) throw new RangeError('invalid position')
      run('set', 'start', at ? String(at) : 'none')
      run('set', 'pause', paused ? 'yes' : 'no')
      run('loadfile', file, 'replace')
      if (current) finish({ playId: current.playId, reason: 'replaced' })
      current = undefined
      clearInterval(timer)
      try {
        const entry = [0]
        check(getId(handle, 'playlist/0/id', 4, entry)) // MPV_FORMAT_INT64
        current = { playId: randomUUID(), entry: BigInt(entry[0]) }
        timer = setInterval(poll, 20)
        return current.playId
      } catch (err) { run('stop'); throw err }
    },
    pause: () => run('set', 'pause', 'yes'),
    resume: () => run('set', 'pause', 'no'),
    stop() {
      run('stop')
      if (current) finish({ playId: current.playId, reason: 'stop' })
      current = undefined
      clearInterval(timer)
    },
    seek(seconds: number) {
      if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('invalid position')
      run('seek', String(seconds), 'absolute+exact')
    },
    setVolume(value: number) {
      if (!Number.isFinite(value) || value < 0 || value > 100) throw new RangeError('invalid volume')
      run('set', 'volume', String(value))
    },
    volume() {
      const out = [0]
      check(get(active(), 'volume', 5, out))
      return out[0]
    },
    position(): number | null {
      const out = [0]
      const code = get(active(), 'time-pos', 5, out)
      if (code === -10) return null
      check(code)
      return out[0]
    },
  }
}
export default {
  name: 'engine-libmpv',
  apply(ctx: Context, config: Config) {
    const engine = createEngine(config)
    ctx.effect(() => engine.dispose)
    ctx.provide('engine')
    ctx.set('engine', engine)
  },
}
