import { storageKey } from '../services/BuildEnvironment'
import { ATTENTION_CAPABILITY, type AttentionTarget } from '../services/Attention'
import { broadcastMessage } from '../services/BroadcastMessages'
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useShowTimerStore } from './useShowTimerStore'
import { ConnectionsContext } from './ConnectionsContext'
import { makeSnapshot, validateSocketUrl, type BroadcastRoom } from '../services/Broadcast'

import AttentionBorder from '../components/AttentionBorder'
import { toggleAttention, type PersistentAttention } from '../services/PersistentAttention'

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
  const [request, setRequest] = useState<{ url: string; key: string; viewerBaseUrl?: string } | null>(null)
  const [broadcastStatus, setBroadcastStatus] = useState('Not broadcasting')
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
  const publish = useEffectEvent(() => {
    if (joined.current && broadcastSocket.current?.readyState === WebSocket.OPEN) {
      const message = JSON.stringify({ type: 'publish', snapshot: { ...makeSnapshot(store.project, store.timerRun, Date.now(), offset.current), attention } })
      if (new TextEncoder().encode(message).byteLength > 8 * 1024 * 1024) {
        setBroadcastStatus('Broadcast exceeds 8 MB. Export a backup and shorten Q Mark notes. Local timers remain available.')
        return
      }
      broadcastSocket.current.send(message)
    }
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
      setAttentionStatus('Connecting reminder service…')
      setBroadcastStatus('Connecting…')
      const ws = new WebSocket(url!)
      broadcastSocket.current = ws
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
          if (!joined.current) {
            const current = roomRef.current
            ws.send(JSON.stringify(current ? { type: 'join', id: current.id, token: current.hostToken } : { type: 'create', key: request?.key }))
          }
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
        if (data.type === 'error' || data.type === 'ended') {
          terminal = true; joined.current = false
          const message = broadcastMessage(data.error)
          const current = roomRef.current
          if (current) {
            forgetRoom(sessionStorage, current)
            if (data.type === 'ended' || message.startsWith('Broadcast ended or room not found') ||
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
        joined.current = false; setSupportsAttention(false); setAttention(null)
        if (!stopped && !terminal) { setBroadcastStatus('Connection lost. Reconnecting…'); reconnect = setTimeout(connect, retryDelay); retryDelay = Math.min(retryDelay * 2, 15000) }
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

  return <ConnectionsContext.Provider value={{ room, broadcastStatus, oscStatus, canResumeBroadcast: !!recoverableRoom && !room,
    canSendAttention: supportsAttention && broadcastStatus === 'Broadcasting', attentionStatus, sendAttention,
    startBroadcast: (raw, key, viewerBaseUrl) => {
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
