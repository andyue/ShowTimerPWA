import { TimecodeCalls, timedCues } from '../services/TimecodeCalls'
import { readTCSettings } from '../services/TimecodeSettings'
import { sharedTC, subscribe, watchTC } from '../services/MidiClock'
import { useLocalOsc } from './useLocalOsc'
import { storageKey } from '../services/BuildEnvironment'
import { ATTENTION_CAPABILITY, type AttentionTarget } from '../services/Attention'
import { HANDOFF_CAPABILITY, readHandoffInvitation, readHandoffState, type HandoffState } from '../services/BroadcastHandoff'
import { broadcastMessage } from '../services/BroadcastMessages'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import { useShowTimerStore } from './useShowTimerStore'
import { ConnectionsContext } from './ConnectionsContext'
import { makeSnapshot, validateSocketUrl, viewerUrl, type BroadcastRoom } from '../services/Broadcast'

import AttentionBorder from '../components/AttentionBorder'
import { toggleAttention, type PersistentAttention } from '../services/PersistentAttention'

const useOsc = import.meta.env.MODE === 'lan' ? useLocalOsc : () => ({})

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
  const oscControls = useOsc()
  const broadcastSocket = useRef<WebSocket | null>(null)
  const roomRef = useRef(room)
  const offset = useRef(0)
  const joined = useRef(false)
  const [supportsEditing,setSupportsEditing]=useState(false)
  const [editing,setEditing]=useState(false)
  const access=useRef<{key:string;show:string}|null>(null)
  function allowEditing(enabled:boolean) {
    const socket=broadcastSocket.current
    if (!joined.current || socket?.readyState!==WebSocket.OPEN || !supportsEditing) return
    access.current=enabled?{key:crypto.randomUUID(),show:store.project.projectId}:null
    setEditing(false)
    socket.send(JSON.stringify({type:'edit-access',key:access.current?.key??null}))
  }
  const processEdit=useEffectEvent((socket:WebSocket,message:{key:string;seq:number;actor:string;op:import('../services/CueEdits').Edit})=>{
    const {key,seq,actor,op}=message
    if(socket!==broadcastSocket.current || !joined.current || !key || access.current?.key!==key ||
        access.current.show!==store.project.projectId)return
    let ok=false
    try {
      const protectedCue=attention?.phase==='active' && 'id' in op && op.id===attention.cueMarkId
      if(!protectedCue)ok=store.receiveEdit(op,'Client '+actor.slice(0,6))
    } catch { /* Local storage full or invalid operation. Do not acknowledge a write. */ }
    socket.send(JSON.stringify({type:'edit-result',actor,key,seq,ok}))
  })
  const checkShow=useEffectEvent(()=>{
    if(access.current && access.current.show!==store.project.projectId)allowEditing(false)
  })
  useEffect(()=>{checkShow()},[store.project.projectId])
  const pendingHandoffProject = useRef<HandoffState['project'] | null>(null)
  const publish = useEffectEvent(() => {
    if (joined.current && broadcastSocket.current?.readyState === WebSocket.OPEN) {
      if (pendingHandoffProject.current && pendingHandoffProject.current !== store.project) return
      pendingHandoffProject.current = null
      const message = JSON.stringify({ type: 'publish', snapshot: { ...makeSnapshot(store.project, store.timerRun, Date.now(), offset.current), mtc: sharedTC(), attention } })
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
  useEffect(() => watchTC(() => publish()), [])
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
      access.current=null;setEditing(false)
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
        if(data.type==='edit')return processEdit(ws,data)
        if(data.type==='edit-access'){
          if(!data.key)access.current=null
          setEditing(!!data.key && access.current?.key===data.key)
          return
        }
        if (data.type === 'pong') {
          setSupportsEditing(data.capabilities?.includes('edit-v1')===true)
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
          setBroadcastStatus('Transferring the show…')
          ws.send(JSON.stringify({ type: 'handoff-confirm' }))
        }
        if (data.type === 'handoff-state' && request?.handoff && !joined.current) {
          try {
            acceptedState = readHandoffState(data.state, offset.current)
            ws.send(JSON.stringify({ type: 'handoff-ready', challenge: data.challenge }))
          } catch {
            terminal = true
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
        access.current=null; setEditing(false); setSupportsEditing(false)
        joined.current = false; setSupportsAttention(false); setAttention(null); setHandoffCode(null)
        if (!terminal && request?.handoff && !roomRef.current) {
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


  const cues = useMemo(()=>timedCues(store.project.cueMarks),[store.project.cueMarks])
  const seenHistory=useRef(store.historyVersion)
  const onTC = useEffectEvent((calls:TimecodeCalls)=>{
    const socket = broadcastSocket.current
    if (!supportsAttention || !joined.current || socket?.readyState !== WebSocket.OPEN ||
        socket.bufferedAmount > 256*1024) return calls.disarm()
    const {seconds,follow} = readTCSettings(store.project.timecodeSettings)
    if(seenHistory.current!==store.historyVersion){
      seenHistory.current=store.historyVersion
      calls.skipWindow(sharedTC(),cues,seconds)
    }
    const current = attention ? (attention.phase === 'active' ? attention.cueMarkId ?? '' : '') : null
    const call = calls.tick(sharedTC(),cues,seconds,follow,current)
    if (!call) return
    const mark = store.project.cueMarks.find(m=>m.id===call.id)
    if (!mark) return
    const now = Date.now()+offset.current
    const tags = (mark.tagIds ?? []).filter(id=>store.project.cueTags?.some(tag=>tag.id===id))
    setAttention(previous=>{
      if (call.action==='standby') return previous ?? toggleAttention(null,'cue',call.id,mark.note,now,tags)
      if (previous?.phase!=='active' || previous.cueMarkId!==call.id) return previous
      return {...previous,phase:'complete',until:now+4000}
    })
  })
  const projectId = store.project.projectId
  const roomId = room?.id
  useEffect(()=>{
    const calls = new TimecodeCalls()
    return subscribe(()=>onTC(calls))
  },[projectId,roomId])

  function sendAttention(target: AttentionTarget, cueMarkId?: string) {
    const socket = broadcastSocket.current
    if (!supportsAttention || !joined.current || socket?.readyState !== WebSocket.OPEN) return
    if (target === 'cue' && !store.project.cueMarks.some(mark => mark.id === cueMarkId) &&
        !(attention?.phase === 'active' && attention.cueMarkId === cueMarkId)) return
    if (socket.bufferedAmount > 256 * 1024) {
      setAttentionStatus('Network busy. Try again.'); return
    }
    const marks = store.project.cueMarks
    const mark = marks.find(mark => mark.id === cueMarkId)
    setAttention(current => toggleAttention(current, target, cueMarkId, mark?.note ?? '', Date.now() + offset.current, (mark?.tagIds ?? []).filter(id => store.project.cueTags?.some(tag => tag.id === id))))
    setAttentionStatus('Click GO, the large timer or the same Mark number to finish the reminder.')
  }

  const handoffBusy = !!request?.handoff && !room
  return <ConnectionsContext.Provider value={{ room, broadcastStatus, ...oscControls,
    supportsEditing,editing,allowEditing,
    canResumeBroadcast: !!recoverableRoom && !room && !handoffBusy,
    handoffAvailable: supportsHandoff && broadcastStatus === 'Broadcasting',
    handoffBusy, handoffCode,
    createHandoff: () => {
      if (joined.current) broadcastSocket.current?.send(JSON.stringify({ type: 'handoff-create' }))
    },
    cancelHandoff: () => {
      if (joined.current) {
        broadcastSocket.current?.send(JSON.stringify({ type: 'handoff-cancel' }))
        setHandoffCode(null)
      }
    },
    takeOverBroadcast: (raw, invitation) => {
      if (room || request) return
      try {
        const { serviceUrl, id, code } = readHandoffInvitation(invitation, raw)
        setRequest({ url: validateSocketUrl(serviceUrl), handoff: { id, code } })
      } catch (error) { setBroadcastStatus((error as Error).message) }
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
      access.current=null;setEditing(false)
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
  }}>{children}<AttentionBorder attention={attention} />
    {attention?.phase === 'active' && <button type="button" className="attention-go" onClick={() => sendAttention(attention.cueMarkId ? 'cue' : 'screen', attention.cueMarkId)}>GO</button>}
  </ConnectionsContext.Provider>
}
