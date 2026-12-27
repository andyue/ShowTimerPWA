import type { Edit } from '../services/CueEdits'
import ViewerTC from '../components/ViewerTC'
import ClientTools from '../components/ClientTools'
import { useTagFilter } from '../services/useTagFilter'
import { storageKey } from '../services/BuildEnvironment'
import ListeningControls from '../components/ListeningControls'
import { useListening } from '../services/useListening'
import { hearsAttention, readListening, type Listening } from '../../server/listening.mjs'
import { parseAttention, rememberAttention, SCREEN_REMINDER_MS, CUE_REMINDER_MS, type AttentionEvent } from '../services/Attention'
import { broadcastMessage } from '../services/BroadcastMessages'
import AttentionBorder from '../components/AttentionBorder'
import FitTime from '../components/FitTime'
import WallClock from '../components/WallClock'
import ViewerQMarks from '../components/ViewerQMarks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { projectSnapshot, validateSocketUrl, type BroadcastSnapshot } from '../services/Broadcast'
import { clientPath } from '../services/ClientLink'
import { canReceivePush, notificationKey, prepareViewerPush } from '../services/ViewerPush'
import { formatTimerSeconds } from '../services/TimerEngine'

const transparencyKey = storageKey('showtimer-client-alarm-transparency')
function initialTransparency() {
  try {
    const value = Number(localStorage.getItem(transparencyKey) ?? 45)
    if (Number.isFinite(value) && value >= 0 && value <= 100) return value
  } catch { /* Storage may be unavailable. */ }
  return 45
}

export default function ViewerPage({ client = false }: { client?: boolean }) {
  const params = new URLSearchParams(location.hash.slice(1))
  const [filter, setFilter] = useTagFilter(`viewer:${params.get('watch')}`)
  const [transparency, setTransparency] = useState(initialTransparency)
  function changeTransparency(value: number) {
    setTransparency(value)
    try { localStorage.setItem(transparencyKey, String(value)) } catch { /* Keep the session value. */ }
  }
  const [listening, saveListening] = useListening(`${params.get('service')}:${params.get('watch')}`)
  const [screenReminder, setScreenReminder] = useState<AttentionEvent | null>(null)
  const [cueReminder, setCueReminder] = useState<AttentionEvent | null>(null)
  const [snapshot, setSnapshot] = useState<BroadcastSnapshot | null>(null)
  const [status, setStatus] = useState('Connecting…')
  const [clock, setClock] = useState(() => ({ offset: 0, now: Date.now() }))
  const [awake, setAwake] = useState(false)
  const [wakeStatus, setWakeStatus] = useState('')
  const [access,setAccess]=useState<string|null>(null)
  const editSocket=useRef<WebSocket|null>(null)
  const sequence=useRef(0)
  const pending=useRef<{seq:number;finish:(ok:boolean)=>void}|null>(null)
  const submit=useCallback((op:Edit):Promise<boolean>=>{
    const socket=editSocket.current
    if(!access||!status.startsWith('Synced')||socket?.readyState!==WebSocket.OPEN||pending.current)return Promise.resolve(false)
    const seq=++sequence.current
    return new Promise(resolve=>{
      const timer=window.setTimeout(()=>pending.current?.finish(false),12000)
      pending.current={seq,finish(ok){
        window.clearTimeout(timer)
        pending.current=null
        resolve(ok)
      }}
      socket.send(JSON.stringify({type:'edit',seq,key:access,op}))
    })
  },[access,status])
  const editor=useMemo(()=>snapshot?{enabled:!!access && status.startsWith('Synced'),submit,show:snapshot,offset:clock.offset}:undefined,
    [snapshot,access,status,submit,clock.offset])
  const pushSocket = useRef<WebSocket | null>(null)
  const pushSubscription = useRef<PushSubscription | null>(null)
  const [pushSetup, setPushSetup] = useState<{ registration: ServiceWorkerRegistration; key: string } | null>(null)
  const [pushOffered, setPushOffered] = useState(false)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [groupPushSupported, setGroupPushSupported] = useState(false)
  const [pushStatus, setPushStatus] = useState('')
  useEffect(() => {
    const params = new URLSearchParams(location.hash.slice(1))
    let stopped = false, terminal = false, hostOnline = false, lastReceived = 0, revision = -1
    let ws: WebSocket
    let retryDelay = 1000
    let reconnect: ReturnType<typeof setTimeout>
    let offset = 0
    const received = new Set<string>()
    let screenTimeout: ReturnType<typeof setTimeout>, cueTimeout: ReturnType<typeof setTimeout>
    function clearReminders() {
      clearTimeout(screenTimeout); clearTimeout(cueTimeout)
      setScreenReminder(null); setCueReminder(null)
    }
    function connect() {
      let url
      try { url = validateSocketUrl(params.get('service') || '') } catch {
        setStatus('Invalid viewer link. Scan the controller QR code again.'); return
      }
      setStatus('Connecting…'); ws = new WebSocket(url)
      ws.onopen = () => {
        revision = -1; lastReceived = Date.now()
        ws.send(JSON.stringify({ type: 'join', id: params.get('watch'), token: params.get('token') }))
        ws.send(JSON.stringify({ type: 'ping', clientNow: Date.now() }))
      }
      ws.onmessage = e => {
        if (stopped) return
        let data
        try { data = JSON.parse(e.data) } catch { return }
        if(data.type==='joined'||data.type==='edit-access'){
          editSocket.current=ws
          pending.current?.finish(false)
          setAccess((data.type==='joined'?data.editKey:data.key)||null)
        }
        if(data.type==='edit-result' && pending.current?.seq===data.seq)pending.current?.finish(data.ok===true)
        if (data.type === 'joined') setGroupPushSupported(data.capabilities?.includes('push-groups-v1') === true)
        if (data.type === 'joined' && typeof data.pushPublicKey === 'string') {
          const connected = ws
          pushSocket.current = connected
          setPushOffered(true)
          if (canReceivePush()) {
            const key = data.pushPublicKey as string
            prepareViewerPush(client).then(async registration => {
              const subscription = await registration.pushManager.getSubscription()
              if (stopped || pushSocket.current !== connected) return
              pushSubscription.current = subscription
              setPushSetup({ registration, key })
              if (subscription) connected.send(JSON.stringify({ type: 'push-status', subscription }))
            }).catch(() => {
              if (!stopped && pushSocket.current === connected) setPushStatus('Could not start notifications on this device.')
            })
          }
        }
        if (data.type === 'push-status') {
          setPushEnabled(data.subscribed === true)
          if (data.subscribed === true) saveListening(readListening(data.listening) ?? { mode: 'all', tagIds: [], untagged: false })
          setPushBusy(false)
          setPushStatus(data.subscribed ? 'System notifications on for this broadcast.' : '')
        }
        if (data.type === 'push-error') {
          setPushBusy(false)
          setPushStatus(typeof data.reason === 'string' ? data.reason : 'Could not update notifications.')
        }
        if (data.type === 'attention' && !document.hidden) {
          const event = parseAttention(data.event, Date.now() + offset)
          if (event && rememberAttention(received, event.id)) {
            if (event.target === 'screen') {
              clearTimeout(screenTimeout); setScreenReminder(event)
              screenTimeout = setTimeout(() => setScreenReminder(null), SCREEN_REMINDER_MS)
            } else {
              clearTimeout(cueTimeout); setCueReminder(event)
              cueTimeout = setTimeout(() => setCueReminder(null), CUE_REMINDER_MS)
            }
          }
        }
        if (data.type === 'pong') offset = data.serverNow - (Date.now() + data.clientNow) / 2
        if (data.type === 'snapshot' && data.revision >= revision) {
          retryDelay = 1000; revision = data.revision; lastReceived = Date.now(); hostOnline = data.hostOnline
          setSnapshot(data.snapshot)
          setStatus(!hostOnline ? 'Controller offline. Time is approximate.' : data.snapshot ? 'Synced · read-only viewer' : 'Waiting for the controller to broadcast')
        }
        if (data.type === 'ended' || data.type === 'error') {
          terminal = true; setStatus(broadcastMessage(data.error)); setSnapshot(null); ws.close()
        }
      }
      ws.onerror = () => ws.close()
      ws.onclose = () => {
        if(editSocket.current===ws){editSocket.current=null;pending.current?.finish(false);setAccess(null)}
        if (pushSocket.current === ws) pushSocket.current = null
        if (!stopped) setPushBusy(false)
        clearReminders()
        if (!stopped && !terminal) { setStatus('Disconnected · approximate time · reconnecting'); reconnect = setTimeout(connect, retryDelay); retryDelay = Math.min(retryDelay * 2, 15000) }
      }
    }
    connect()
    const tick = setInterval(() => {
      setClock({ offset, now: Date.now() })
      if (!terminal && lastReceived && Date.now() - lastReceived > 10000) {
        setStatus('Sync lost. Time is approximate.')
      }
    }, 250)
    const heartbeat = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', clientNow: Date.now() }))
      if (!terminal && lastReceived && Date.now() - lastReceived > 15000 && hostOnline) ws?.close()
    }, 3000)
    const visible = () => { clearReminders(); if (!document.hidden && ws?.readyState === WebSocket.OPEN) ws.close() }
    document.addEventListener('visibilitychange', visible)
    return () => { pending.current?.finish(false); editSocket.current=null; stopped = true; pushSocket.current = null; clearReminders(); clearInterval(tick); clearInterval(heartbeat); clearTimeout(reconnect); ws?.close(); document.removeEventListener('visibilitychange', visible) }
  }, [client, saveListening])
  useEffect(() => {
    if (!awake) return
    let lock: WakeLockSentinel | undefined
    let stopped = false
    const request = async () => {
      if (document.hidden) return
      try {
        if (!navigator.wakeLock) throw new Error('unsupported')
        const acquired = await navigator.wakeLock.request('screen')
        if (stopped) { await acquired.release(); return }
        lock = acquired; setWakeStatus('Screen will stay awake')
        lock.addEventListener('release', () => { if (!stopped) setWakeStatus('Screen wake lock released') })
      } catch { setWakeStatus('Screen wake lock unavailable. Adjust your device auto-lock settings.') }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => { pending.current?.finish(false); editSocket.current=null; stopped = true; void lock?.release(); document.removeEventListener('visibilitychange', request) }
  }, [awake])
  useEffect(() => {
    if (!pushBusy) return
    const timeout = setTimeout(() => {
      setPushStatus('Settings not confirmed. Reconnecting to check the saved settings…')
      pushSocket.current?.close()
      setPushBusy(false)
    }, 8000)
    return () => clearTimeout(timeout)
  }, [pushBusy])
  function changeListening(value: Listening) {
    if (!pushEnabled) { saveListening(value); return }
    const socket = pushSocket.current
    if (!groupPushSupported || pushBusy || socket?.readyState !== WebSocket.OPEN || !pushSubscription.current) return
    setPushBusy(true)
    setPushStatus('Saving listening groups…')
    socket.send(JSON.stringify({ type: 'push-preferences', subscription: pushSubscription.current, listening: value }))
  }
  async function togglePush() {
    const socket = pushSocket.current
    if (!pushSetup || socket?.readyState !== WebSocket.OPEN) return
    setPushBusy(true)
    setPushStatus('')
    try {
      if (!pushEnabled && Notification.permission === 'denied') throw new Error('Allow notifications in your browser or device settings.')
      let subscription = pushSubscription.current
      if (!pushEnabled && (!subscription || subscription.options.applicationServerKey &&
          String(new Uint8Array(subscription.options.applicationServerKey)) !== String(notificationKey(pushSetup.key)))) {
        if (subscription) await subscription.unsubscribe()
        subscription = await pushSetup.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: notificationKey(pushSetup.key),
        })
        pushSubscription.current = subscription
      }
      if (!subscription || socket.readyState !== WebSocket.OPEN) throw new Error('Reconnect to the broadcast and try again.')
      socket.send(JSON.stringify({ type: pushEnabled ? 'push-unsubscribe' : 'push-subscribe', subscription, link: location.href, listening }))
    } catch (error) {
      setPushBusy(false)
      setPushStatus(error instanceof Error && error.name === 'Error' ? error.message : 'Notification permission or the push service is unavailable.')
    }
  }
  const times = snapshot ? projectSnapshot(snapshot, clock.now + clock.offset) : null
  const elapsed = (times?.elapsedMs ?? 0) / 1000
  const display = snapshot?.segment?.type === 'intermission' ? Math.max(0, snapshot.segment.plannedSeconds - Math.floor(elapsed)) : elapsed
  const persistent = status.startsWith('Synced') && snapshot && clock.now + clock.offset - snapshot.capturedAtMs < 10000 ? snapshot.attention : null
  const attention = persistent && hearsAttention(listening, persistent, snapshot) && (persistent.phase === 'active' || (persistent.until ?? 0) > clock.now + clock.offset) ? persistent : null
  if (!client && attention?.cueMarkId) return <main className="viewer-note-only">
    <AttentionBorder attention={attention} />
    <div className="viewer-cue-note">{attention.note}</div>
  </main>
  const controls = <>
    <div className="viewer-controls"><button disabled={!window.isSecureContext} onClick={() => { setAwake(!awake); setWakeStatus('') }}>{awake ? 'Allow screen sleep' : 'Keep screen awake'}</button>
      <button onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}) }}>Fullscreen</button></div>
    {wakeStatus && <small>{wakeStatus}</small>}
    <ListeningControls preference={listening} tags={snapshot?.cueTags} onChange={changeListening} disabled={pushBusy || (pushEnabled && (!groupPushSupported || !status.startsWith('Synced')))} />
    {client && <button onClick={() => { location.hash = '' }}>Join another room</button>}
    {pushOffered && !groupPushSupported && <small role="status">This server needs an update for grouped system notifications. All-listening notifications remain available.</small>}
    {pushOffered && (canReceivePush() ? <>
      <button disabled={!pushSetup || pushBusy || !status.startsWith('Synced') || (!pushEnabled && listening.mode === 'groups' && !groupPushSupported)} onClick={() => void togglePush()}>
        {pushEnabled ? 'Turn off system notifications' : 'Enable system notifications'}
      </button>
      {pushStatus && <small role="status">{pushStatus}</small>}
    </> : <small>For iPhone or iPad notifications, add {client ? 'ShowTimer Client' : <a href={clientPath()}>ShowTimer Client</a>} to the Home Screen. Open it, then scan or paste this viewer link.</small>)}
  </>
  const cue = client ? attention : null
  const note = cue?.cueMarkId && cue.target !== 'screen' ? cue.note?.trim() : ''
  return <main className={`viewer-page viewer-with-marks ${client ? 'client-viewer' : ''} ${snapshot?.status === 'paused' ? 'viewer-paused' : ''}`}>
    {screenReminder && <div key={screenReminder.id} className="viewer-screen-reminder" aria-hidden="true" />}
    <AttentionBorder attention={attention ?? null} />
    {client && <ClientTools tags={snapshot?.cueTags} filter={filter} setFilter={setFilter}
      transparency={transparency} onTransparency={changeTransparency} alarm={!!cue}>
      {controls}
    </ClientTools>}
    {cue && <div className="viewer-note-only client-alarm" role="alert"
      style={{ backgroundColor: `rgb(0 0 0 / ${100 - transparency}%)` }}>
      <div key={cue.phase} className="viewer-cue-note" data-phase={cue.phase}>
        {cue.phase === 'active' ? 'Standby!' : 'GO!'}{note && ` ${note}`}
      </div>
    </div>}
    <section className="viewer-timer-panel">
    <p className={status.startsWith('Synced') ? 'viewer-connected' : 'viewer-warning'} role="status">{access && status.startsWith('Synced')?'Synced · Editing enabled':status}</p>
    <h1>{snapshot?.projectName || 'ShowTimer'}</h1>
    <h2>{snapshot?.status === 'finished' ? 'Show completed' : snapshot?.segment?.name || 'Waiting for broadcast'}</h2>
    <WallClock />
    {snapshot?.mtc && <ViewerTC tc={snapshot.mtc} captured={snapshot.capturedAtMs} offset={clock.offset} online={status.startsWith('Synced')} />}
    <div className="viewer-time"><FitTime>{formatTimerSeconds(display)}</FitTime></div>
    {snapshot?.status === 'paused' && <div className="pause-banner"><strong>Show paused</strong><span>Current pause {formatTimerSeconds((times?.currentPauseMs ?? 0) / 1000)}</span></div>}
    {snapshot?.status === 'idle' && <p>Ready</p>}
    {snapshot && <p>Total paused {formatTimerSeconds((times?.pausedMs ?? 0) / 1000)}</p>}
    {snapshot?.nextSegmentName && snapshot.status !== 'finished' && <p>Next: {snapshot.nextSegmentName}</p>}
    {!client && controls}
    </section>
    <ViewerQMarks editor={editor} reminder={cueReminder && hearsAttention(listening, cueReminder, snapshot) ? cueReminder : null} marks={snapshot?.cueMarks} tags={snapshot?.cueTags} filter={filter} setFilter={client ? undefined : setFilter} />
  </main>
}
