import { storageKey } from '../services/BuildEnvironment'
import { ATTENTION_CAPABILITY, type AttentionTarget } from '../services/Attention'
import { HANDOFF_CAPABILITY, readHandoffState, type HandoffPreview, type HandoffState } from '../services/BroadcastHandoff'
import { broadcastMessage } from '../services/BroadcastMessages'
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useShowTimerStore } from './useShowTimerStore'
import { ConnectionsContext } from './ConnectionsContext'
import { makeSnapshot, validateSocketUrl, viewerUrl, type BroadcastRoom } from '../services/Broadcast'

import AttentionBorder from '../components/AttentionBorder'
import { toggleAttention, type PersistentAttention } from '../services/PersistentAttention'

type BroadcastRequest = { url: string; key?: string; viewerBaseUrl?: string; handoff?: { id: string; code: string } }

const ROOM_STORAGE_KEY = storageKey('showtimer-broadcast')

function readRoom(storage: Storage): BroadcastRoom | null {
  try {
    const room = JSON.parse(storage.getItem(ROOM_STORAGE_KEY) || 'null')
    if (room && typeof room.id === 'string' && typeof room.hostToken === 'string' && typeof room.viewerToken === 'string') {
      validateSocketUrl(room.url); return room
    }
  } catch { /* Ignore invalid settings. */ }
  return null
}

function saveRoom(storage: Storage, room: BroadcastRoom) {
  try { storage.setItem(ROOM_STORAGE_KEY, JSON.stringify(room)) } catch { /* Storage may be unavailable. */ }
}

function forgetRoom(storage: Storage, room: BroadcastRoom) {
  if (readRoom(storage)?.hostToken === room.hostToken) {
    storage.removeItem(ROOM_STORAGE_KEY)
  }
}

export default function ConnectionsProvider({ children }: { children: ReactNode }) {
  const store = useShowTimerStore()
  const [room, setRoom] = useState<BroadcastRoom | null>(() => readRoom(sessionStorage))
  const [recoverableRoom, setRecoverableRoom] = useState<BroadcastRoom | null>(() => readRoom(localStorage))
  const [request, setRequest] = useState<BroadcastRequest | null>(null)
  const [broadcastStatus, setBroadcastStatus] = useState('Not broadcasting')
  const [supportsHandoff, setSupportsHandoff] = useState(false)
  const [handoffCode, setHandoffCode] = useState<{ code: string; expiresAt: number } | null>(null)
  const [handoffPreview, setHandoffPreview] = useState<HandoffPreview | null>(null)
  const [confirmingHandoff, setConfirmingHandoff] = useState(false)
  useEffect(() => {
    if (!handoffCode) return
    const timeout = setTimeout(() => setHandoffCode(null), Math.max(0, handoffCode.expiresAt - Date.now()))
    return () => clearTimeout(timeout)
  }, [handoffCode])
  const [supportsAttention, setSupportsAttention] = useState(false)
  const [attentionStatus, setAttentionStatus] = useState('Start a broadcast to send reminders.')
  const [attention, setAttention] = useState<PersistentAttention | null>(null)
  useEffect(() => {
    if (attention?.phase !== 'complete') return
    const timer = setTimeout(() => setAttention(null), Math.max(0, attention.until! - Date.now() - offset.current))
    return () => clearTimeout(timer)
  }, [attention])
  const [osc, setOsc] = useState<{ url: string; token: string } | null>(null)
  const [oscStatus, setOscStatus] = useState('Disconnected')
  const broadcastSocket = useRef<WebSocket | null>(null)
  const roomRef = useRef(room)
  const offset = useRef(0)
  const joined = useRef(false)
  const pendingHandoffProject = useRef<HandoffState['project'] | null>(null)
  const publish = useEffectEvent(() => {
    if (joined.current && broadcastSocket.current?.readyState === WebSocket.OPEN) {
      if (pendingHandoffProject.current && pendingHandoffProject.current !== store.project) return
      pendingHandoffProject.current = null
      const message = JSON.stringify({ type: 'publish', snapshot: { ...makeSnapshot(store.project, store.timerRun, Date.now(), offset.current), attention } })
      if (new TextEncoder().encode(message).byteLength > 8 * 1024 * 1024) {
        setBroadcastStatus('Broadcast exceeds 8 MB. Export a backup and shorten Q Mark notes. Local timers remain available.')
        return
      }
      broadcastSocket.current.send(message)
    }
  })
  const sendHandoffState = useEffectEvent((socket: WebSocket, challenge: string) => {
    const room = roomRef.current
    if (!joined.current || !room) return
    const state = {
      project: store.project,
      run: store.timerRun,
      viewerBaseUrl: viewerUrl(room),
      senderOffset: offset.current,
      attention,
    }
    const message = JSON.stringify({ type: 'handoff-state', challenge, state })
    if (new TextEncoder().encode(message).byteLength > 8 * 1024 * 1024) {
      socket.send(JSON.stringify({ type: 'handoff-state', challenge }))
      return
    }
    socket.send(message)
  })
  const restoreHandoffState = useEffectEvent((state: HandoffState) => {
    store.restoreBroadcastState(state.project, state.run)
    setAttention(state.attention)
  })
  // nowMs is just a local display tick; publish transitions immediately and heartbeat every 3s.
  const runKey = JSON.stringify({ ...store.timerRun, nowMs: 0 })
  useEffect(() => { publish() }, [runKey, store.project, attention])

  const url = request?.url ?? room?.url
  useEffect(() => {
    if (!url) return
    let stopped = false, terminal = false
    let retryDelay = 1000
    let reconnect: ReturnType<typeof setTimeout>
    let lastPong = Date.now()
    function connect() {
      if (stopped) return
      joined.current = false
      setSupportsAttention(false)
      setSupportsHandoff(false)
      setAttentionStatus('Connecting reminder service…')
      setBroadcastStatus('Connecting…')
      const ws = new WebSocket(url!)
      broadcastSocket.current = ws
      let authenticated = false
      let acceptedState: HandoffState | null = null
      ws.onopen = () => {
        lastPong = Date.now()
        ws.send(JSON.stringify({ type: 'ping', clientNow: Date.now() }))
      }
      ws.onmessage = event => {
        if (stopped) return
        let data
        try { data = JSON.parse(event.data) } catch { return }
        if (data.type === 'pong') {
          lastPong = Date.now()
          const supported = Array.isArray(data.capabilities) && data.capabilities.includes(ATTENTION_CAPABILITY)
          setSupportsAttention(supported)
          if (!supported) setAttentionStatus('Update the sync server to enable broadcast reminders.')
          offset.current = data.serverNow - (Date.now() + data.clientNow) / 2
          const handoffSupported = Array.isArray(data.capabilities) && data.capabilities.includes(HANDOFF_CAPABILITY)
          setSupportsHandoff(handoffSupported)
          if (!authenticated) {
            authenticated = true
            const current = roomRef.current
            if (current) ws.send(JSON.stringify({ type: 'join', id: current.id, token: current.hostToken }))
            else if (!request?.handoff) ws.send(JSON.stringify({ type: 'create', key: request?.key }))
            else if (handoffSupported) ws.send(JSON.stringify({ type: 'handoff-preview', ...request.handoff }))
            else {
              terminal = true
              setBroadcastStatus('This sync server does not support live handoff.')
              setRequest(null)
              ws.close()
            }
          }
        }
        if (data.type === 'handoff-code' && joined.current) {
          setHandoffCode({ code: data.code, expiresAt: data.expiresAt - offset.current })
        }
        if (data.type === 'handoff-state-request') sendHandoffState(ws, data.challenge)
        if (data.type === 'handoff-preview' && request?.handoff && !joined.current) {
          setHandoffPreview(data)
          setBroadcastStatus('Handoff ready to review.')
        }
        if (data.type === 'handoff-state' && request?.handoff && !joined.current) {
          try {
            acceptedState = readHandoffState(data.state, offset.current)
            ws.send(JSON.stringify({ type: 'handoff-ready', challenge: data.challenge }))
          } catch {
            terminal = true
            setHandoffPreview(null)
            setConfirmingHandoff(false)
            setRequest(null)
            setBroadcastStatus('Could not load the show. The original controller still has control.')
            ws.close()
          }
        }
        if (data.type === 'handoff-complete' && acceptedState) {
          const next = { viewerBaseUrl: acceptedState.viewerBaseUrl, viewerServiceUrl: acceptedState.viewerServiceUrl, url: url!, id: data.id, hostToken: data.hostToken, viewerToken: data.viewerToken }
          pendingHandoffProject.current = acceptedState.project
          restoreHandoffState(acceptedState)
          acceptedState = null
          roomRef.current = next
          saveRoom(sessionStorage, next)
          saveRoom(localStorage, next)
          setRoom(next)
          setRecoverableRoom(next)
          setHandoffPreview(null)
          setConfirmingHandoff(false)
          joined.current = true
          setBroadcastStatus('Broadcasting')
          if (data.capabilities?.includes(ATTENTION_CAPABILITY)) setAttentionStatus('Click the large timer or a Q Mark number to remind viewers.')
        }
        if (data.type === 'created') {
          const next = { viewerBaseUrl: request?.viewerBaseUrl, url: url!, id: data.id, hostToken: data.hostToken, viewerToken: data.viewerToken }
          roomRef.current = next; setRoom(next)
        }
        if (data.type === 'published') setBroadcastStatus('Broadcasting')
        if (data.type === 'created' || data.type === 'joined') {
          const current = roomRef.current
          if (current) {
            saveRoom(sessionStorage, current)
            saveRoom(localStorage, current)
            setRecoverableRoom(current)
          }
          retryDelay = 1000; joined.current = true; setBroadcastStatus('Broadcasting'); publish()
          if (data.capabilities?.includes(ATTENTION_CAPABILITY)) setAttentionStatus('Click the large timer or a Q Mark number to remind viewers.')
        }
        if (data.type === 'error' || data.type === 'ended' || data.type === 'handoff-released') {
          terminal = true; joined.current = false
          const released = data.type === 'handoff-released'
          const message = released ? 'Broadcast handed off. The new controller is live.' : broadcastMessage(data.error)
          setHandoffPreview(null)
          setConfirmingHandoff(false)
          setHandoffCode(null)
          const current = roomRef.current
          if (current) {
            forgetRoom(sessionStorage, current)
            if (released || data.type === 'ended' || message.startsWith('Broadcast ended or room not found') ||
                message === 'Invalid viewer link or controller credentials') {
              forgetRoom(localStorage, current)
              setRecoverableRoom(readRoom(localStorage))
            }
            roomRef.current = null
            setRoom(null)
          }
          setRequest(null)
          setBroadcastStatus(message)
          ws.close()
        }
      }
      ws.onerror = () => ws.close()
      ws.onclose = () => {
        if (stopped) return
        joined.current = false; setSupportsAttention(false); setAttention(null); setHandoffCode(null)
        if (!terminal && request?.handoff && !roomRef.current) {
          setHandoffPreview(null)
          setConfirmingHandoff(false)
          setRequest(null)
          setBroadcastStatus('Handoff connection closed. Reopen the invitation to try again.')
          return
        }
        if (!terminal) { setBroadcastStatus('Connection lost. Reconnecting…'); reconnect = setTimeout(connect, retryDelay); retryDelay = Math.min(retryDelay * 2, 15000) }
      }
    }
    connect()
    const heartbeat = setInterval(() => {
      const ws = broadcastSocket.current
      if (ws?.readyState === WebSocket.OPEN) {
        if (Date.now() - lastPong > 12000) { ws.close(); return }
        ws.send(JSON.stringify({ type: 'ping', clientNow: Date.now() })); publish()
      }
    }, 3000)
    const visible = () => { if (!document.hidden) publish() }
    document.addEventListener('visibilitychange', visible)
    return () => {
      stopped = true; clearTimeout(reconnect); clearInterval(heartbeat)
      document.removeEventListener('visibilitychange', visible)
      broadcastSocket.current?.close(); joined.current = false
    }
  }, [url, request])

  const command = useEffectEvent((name: string) => {
    if (document.hidden) { setOscStatus('Command ignored: keep the controller in the foreground'); return }
    switch (name) {
      case 'start': store.startShow(); break
      case 'pause': store.pauseShow(); break
      case 'resume': store.resumeShow(); break
      case 'next': if (store.timerRun.status === 'running') store.nextSegment(); break
      case 'mark': store.addCueMark(); break
    }
    setOscStatus(`Connected · received ${name}`)
  })
  useEffect(() => {
    if (!osc) return
    let stopped = false
    let ws: WebSocket
    let retry: ReturnType<typeof setTimeout>
    let lastPong = Date.now()
    const seen = new Set<string>()
    function connect() {
      setOscStatus('Connecting…'); ws = new WebSocket(osc!.url)
      ws.onopen = () => { lastPong = Date.now(); ws.send(JSON.stringify({ type: 'pair', token: osc!.token })) }
      ws.onmessage = e => {
        if (stopped) return
        let data
        try { data = JSON.parse(e.data) } catch { return }
        if (data.type === 'paired') setOscStatus('Connected · OSC ready')
        if (data.type === 'pong') lastPong = Date.now()
        if (data.type === 'command' && typeof data.id === 'string' && !seen.has(data.id) && Math.abs(Date.now() - data.sentAt) < 2000) {
          if (seen.size > 500) seen.clear()
          seen.add(data.id); command(data.command)
        }
      }
      ws.onerror = () => ws.close()
      ws.onclose = e => {
        if (stopped) return
        if (e.code === 1008) { setOscStatus('Pairing failed: check the pairing code or close the other controller'); return }
        setOscStatus('OSC disconnected. Reconnecting…'); retry = setTimeout(connect, 2000)
      }
    }
    connect()
    const heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        if (Date.now() - lastPong > 10000) ws.close()
        else ws.send(JSON.stringify({ type: 'ping' }))
      }
    }, 3000)
    return () => { stopped = true; clearTimeout(retry); clearInterval(heartbeat); ws.close() }
  }, [osc])

  function sendAttention(target: AttentionTarget, cueMarkId?: string) {
    const socket = broadcastSocket.current
    if (!supportsAttention || !joined.current || socket?.readyState !== WebSocket.OPEN) return
    if (target === 'cue' && !store.project.cueMarks.some(mark => mark.id === cueMarkId)) return
    if (socket.bufferedAmount > 256 * 1024) {
      setAttentionStatus('Network busy. Try again.'); return
    }
    const marks = store.project.cueMarks
    const mark = marks.find(mark => mark.id === cueMarkId)
    setAttention(current => toggleAttention(current, target, cueMarkId, mark?.note ?? '', Date.now() + offset.current))
    setAttentionStatus('Click GO, the large timer or the same Mark number to finish the reminder.')
  }

  const handoffBusy = !!request?.handoff && !room
  return <ConnectionsContext.Provider value={{ room, broadcastStatus, oscStatus,
    canResumeBroadcast: !!recoverableRoom && !room && !handoffBusy,
    handoffAvailable: supportsHandoff && broadcastStatus === 'Broadcasting',
    handoffBusy, handoffCode, handoffPreview, handoffConfirming: confirmingHandoff,
    createHandoff: () => {
      if (joined.current) broadcastSocket.current?.send(JSON.stringify({ type: 'handoff-create' }))
    },
    cancelHandoff: () => {
      if (joined.current) {
        broadcastSocket.current?.send(JSON.stringify({ type: 'handoff-cancel' }))
        setHandoffCode(null)
      } else if (handoffBusy && !confirmingHandoff) {
        setRequest(null)
        setHandoffPreview(null)
        setBroadcastStatus('Handoff cancelled.')
      }
    },
    previewHandoff: (raw, invitation) => {
      if (room || request) return
      const match = /^([A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{32})$/.exec(invitation.trim())
      if (!match) {
        setBroadcastStatus('Enter the complete handoff invitation from the controller.')
        return
      }
      try {
        setRequest({ url: validateSocketUrl(raw), handoff: { id: match[1], code: match[2] } })
      } catch (error) { setBroadcastStatus((error as Error).message) }
    },
    confirmHandoff: () => {
      if (!handoffPreview || confirmingHandoff || broadcastSocket.current?.readyState !== WebSocket.OPEN) return
      setConfirmingHandoff(true)
      setBroadcastStatus('Transferring the show…')
      broadcastSocket.current.send(JSON.stringify({ type: 'handoff-confirm' }))
    },
    canSendAttention: supportsAttention && broadcastStatus === 'Broadcasting', attentionStatus, sendAttention,
    startBroadcast: (raw, key, viewerBaseUrl) => {
      if (handoffBusy) return
      try {
        const validated = validateSocketUrl(raw)
        roomRef.current = null; setRoom(null); sessionStorage.removeItem(ROOM_STORAGE_KEY)
        setRequest({ url: validated, key, viewerBaseUrl })
      } catch (error) { setBroadcastStatus((error as Error).message) }
    },
    resumeBroadcast: () => {
      const current = readRoom(localStorage)
      if (!current) {
        setRecoverableRoom(null)
        setBroadcastStatus('No saved broadcast on this device.')
        return
      }
      roomRef.current = current
      setRoom(current)
      setRequest(null)
    },
    stopBroadcast: () => {
      if (handoffBusy) return
      const socket = broadcastSocket.current
      const canEnd = socket?.readyState === WebSocket.OPEN && joined.current
      if (canEnd) socket.send(JSON.stringify({ type: 'end' }))
      const current = roomRef.current
      if (current) {
        forgetRoom(sessionStorage, current)
        if (canEnd) forgetRoom(localStorage, current)
      }
      setRecoverableRoom(readRoom(localStorage))
      setAttention(null); roomRef.current = null; setRoom(null); setRequest(null)
      setBroadcastStatus(current && !canEnd ? 'Controller disconnected. Resume the broadcast to end the room.' : 'Broadcast stopped'); setSupportsAttention(false); setAttentionStatus('Start a broadcast to send reminders.')
    },
    connectOsc: (raw, token) => {
      try { setOsc({ url: validateSocketUrl(raw, true), token }) } catch (error) { setOscStatus((error as Error).message) }
    },
    disconnectOsc: () => { setOsc(null); setOscStatus('Disconnected') },
  }}>{children}<AttentionBorder attention={attention} />
    {attention?.phase === 'active' && <button type="button" className="attention-go" onClick={() => sendAttention('screen')}>GO</button>}
  </ConnectionsContext.Provider>
}
