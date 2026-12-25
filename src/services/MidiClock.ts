import { Decoder, locate, quarter } from './Mtc25'

type Mode = 'Off' | 'IN' | 'OUT'
let state = { mode: 'Off' as Mode, ports: [] as MIDIPort[], id: '', frame: 0, status: 'Off', playing: false, busy: false }
const listeners = new Set<() => void>()
export const snapshot = () => state
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
function update(change: Partial<typeof state>) {
  state = {...state, ...change}
  listeners.forEach(fn => fn())
}
let access: MIDIAccess | undefined
let input: MIDIInput | undefined
let output: MIDIOutput | undefined
let timer = 0
let origin = 0
let start = 0
function position() { return (start + Math.floor((performance.now()-origin)/40))%2160000 }

export function stop(status = 'Paused') {
  window.clearInterval(timer)
  if (output && state.playing) {
    const port = output
    if ("clear" in port && typeof port.clear === "function") port.clear()
    else {
      update({busy:true})
      void port.close().then(() => { if (output === port) return port.open() })
        .catch(() => update({status:"Disconnected"})).finally(() => update({busy:false}))
    }
  }
  update({playing:false, frame: state.playing ? position() : state.frame, status})
}
function detach() {
  stop('Select port')
  if (input) input.onmidimessage = null
  void input?.close().catch(()=>{})
  void output?.close().catch(()=>{})
  input = output = undefined
  update({id:'', frame:0})
}
function refresh() {
  if (!access) return
  const ports = Array.from(state.mode === 'IN' ? access.inputs.values() as Iterable<MIDIPort> : access.outputs.values())
    .filter(p => p.state === 'connected')
  if (state.id && !ports.some(p => p.id === state.id)) {
    detach()
    update({status:'Disconnected'})
  }
  update({ports})
}
export async function mode(value: Mode) {
  if (access) access.onstatechange = null
  detach()
  update({mode:value, ports:[], status:value === 'Off' ? 'Off' : 'Select port'})
  if (value === 'Off') return
  if (!navigator.requestMIDIAccess) return update({status:'Web MIDI unavailable · Try Chrome over HTTPS'})
  update({busy:true})
  try {
    access ??= await navigator.requestMIDIAccess({sysex:true})
    access.onstatechange = refresh
    refresh()
  } catch { update({status:'Allow MIDI + SysEx and retry',mode:'Off'}) }
  finally { update({busy:false}) }
}
export async function connect(id: string) {
  detach()
  if (!access || !id) return
  update({busy:true,id})
  try {
    if (state.mode === 'IN') {
      input = access.inputs.get(id)
      if (!input) throw Error()
      await input.open()
      const decoder = new Decoder()
      update({status:'Waiting'})
      input.onmidimessage = e => {
        if (!e.data) return
        const frame = decoder.read(e.data)
        if (frame === undefined) return
        window.clearTimeout(timer)
        if (frame === null) return update({status:'Invalid / not 25 fps'})
        const running = e.data[0] === 241
        update({frame,status:running?'Locked':'Located'})
        if (running) timer = window.setTimeout(() => {
          decoder.reset()
          update({status:'Stopped / signal lost'})
        }, 250)
      }
    } else {
      output = access.outputs.get(id)
      if (!output) throw Error()
      await output.open()
      update({status:'Ready'})
    }
  } catch { detach(); update({status:'Port unavailable'}) }
  finally { update({busy:false}) }
}
export function seek(frame: number) {
  if (!output || state.playing) return
  try { output.send(locate(frame)); update({frame,status:'Located'}) }
  catch { stop('Send failed') }
}
export function play() {
  if (!output || state.playing) return
  start = state.frame
  origin = performance.now()
  let tick = 0
  function pump() {
    const now = performance.now()
    if (now > origin + tick*10 + 10) return stop('Timing interruption')
    try {
      // 100 quarter frames/sec. Keep the same label throughout each group.
      while (origin + tick*10 < now + 100) {
        output!.send(quarter(start+2*Math.floor(tick/8),tick%8),origin+tick*10)
        tick++
      }
      const frame = position()
      if (frame !== state.frame) update({frame})
    } catch { stop('Send failed') }
  }
  update({playing:true,status:'Sending'})
  timer = window.setInterval(pump,20)
  pump()
}
window.addEventListener('pagehide', () => { void mode('Off') })

export function sharedTC() {
  const { mode, id, status, frame, playing } = state
  if (mode === 'Off' || !id || state.busy) return
  return { mode, status, frame: playing ? position() : frame, running: playing || status === 'Locked' }
}

// The regular heartbeat corrects drift. Publish transitions and jumps promptly.
export function watchTC(send: () => void) {
  let previous = sharedTC()
  let at = performance.now()
  let pending = 0
  const unsubscribe = subscribe(() => {
    const next = sharedTC()
    const now = performance.now()
    const change = previous?.mode !== next?.mode || previous?.status !== next?.status ||
      (next && previous && (next.running ?
        Math.abs(next.frame - previous.frame - (now-at)/40) > 3 : next.frame !== previous.frame))
    previous = next
    at = now
    if (change && !pending) pending = window.setTimeout(() => { pending = 0; send() }, 60)
  })
  return () => { unsubscribe(); window.clearTimeout(pending) }
}
