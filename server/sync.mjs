import { relay, revoke } from './edits.mjs'
import { readListening } from './listening.mjs'
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import { broadcastNotifications, configurePush, readPushSubscription } from './push.mjs'

const handoffLifetimeMs = 120_000
const token = () => randomBytes(24).toString('base64url')
const send = (ws, value) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value)) }

export function validCueMarks(marks) {
  if (marks === undefined) return true // Compatibility with older controllers.
  if (!Array.isArray(marks)) return false
  const ids = new Set()
  return marks.every(mark => {
    if (!mark || typeof mark !== 'object' || typeof mark.id !== 'string' || ids.has(mark.id) ||
      typeof mark.label !== 'string' || typeof mark.segmentId !== 'string' || typeof mark.segmentName !== 'string' ||
      !Number.isInteger(mark.segmentOrder) || mark.segmentOrder < 0 || !['act', 'intermission'].includes(mark.segmentType) ||
      !Number.isFinite(mark.elapsedSeconds) || mark.elapsedSeconds < 0 || typeof mark.note !== 'string' ||
      typeof mark.createdAt !== 'string' || !Number.isFinite(Date.parse(mark.createdAt))) return false
    ids.add(mark.id)
    return true
  })
}

const validIds = ids => Array.isArray(ids) && ids.length <= 32 && ids.every(id => typeof id === 'string' && id.length > 0 && id.length <= 200)
function validAudience(s) {
  if (s.cueMarks?.some(mark => mark.tagIds !== undefined && !validIds(mark.tagIds))) return false
  if (s.cueTags !== undefined && (!Array.isArray(s.cueTags) || s.cueTags.length > 32 ||
      s.cueTags.some(tag => !tag || typeof tag.id !== 'string'))) return false
  const a = s.attention
  return a == null || (typeof a === 'object' && ['active', 'complete'].includes(a.phase) &&
    (a.target === undefined || ['screen', 'cue'].includes(a.target)) &&
    (a.target !== 'cue' || typeof a.cueMarkId === 'string') &&
    (a.cueMarkId === undefined || (typeof a.cueMarkId === 'string' && a.cueMarkId.length > 0 && a.cueMarkId.length <= 200)) &&
    (a.tagIds === undefined || validIds(a.tagIds)))
}
export function validSnapshot(s) {
  if (!s || typeof s.projectName !== 'string' || s.projectName.length > 500 ||
      !['idle', 'running', 'paused', 'finished'].includes(s.status) ||
      !Number.isFinite(s.elapsedMs) || s.elapsedMs < 0 ||
      !Number.isFinite(s.pausedMs) || s.pausedMs < 0 ||
      !Number.isFinite(s.currentPauseMs) || s.currentPauseMs < 0 ||
      !Number.isFinite(s.capturedAtMs) || typeof s.nextSegmentName !== 'string' || !validCueMarks(s.cueMarks) || !validAudience(s)) return false
  return s.segment === null || (s.segment && typeof s.segment.name === 'string' && s.segment.name.length <= 500 &&
    ['act', 'intermission'].includes(s.segment.type) && Number.isFinite(s.segment.plannedSeconds) && s.segment.plannedSeconds >= 0)
}

export function createSyncServer({ port = 8787, host = '127.0.0.1', origins = ['http://localhost:5173', 'http://127.0.0.1:5173', 'https://andyue.github.io'], createKey = '', handleRequest, allowRequest = () => true, dataFile = '', ttlMs = 24 * 3600_000, push } = {}) {
  const capabilities = ['attention-v1', 'handoff-v1', 'edit-v1', ...(push ? ['push-v1', 'push-groups-v1'] : [])]
  const rooms = new Map()
  if (dataFile && existsSync(dataFile)) {
    for (const [id, saved] of JSON.parse(readFileSync(dataFile, 'utf8'))) {
      if (saved.expiresAt > Date.now()) rooms.set(id, { ...saved, host: null, viewers: new Set(), subscriptions: new Map(saved.subscriptions ?? []) })
    }
  }
  function persist() {
    if (!dataFile) return
    mkdirSync(dirname(dataFile), { recursive: true })
    const saved = [...rooms].map(([id, room]) => [id, {
      hostToken: room.hostToken, viewerToken: room.viewerToken, snapshot: room.snapshot,
      revision: room.revision, updatedAt: room.updatedAt, expiresAt: room.expiresAt,
      subscriptions: [...room.subscriptions],
    }])
    writeFileSync(dataFile + '.tmp', JSON.stringify(saved), { mode: 0o600 })
    renameSync(dataFile + '.tmp', dataFile)
  }
  const http = createServer(handleRequest ?? ((req, res) => {
    res.writeHead(req.url === '/health' ? 200 : 404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ service: 'ShowTimer sync', ok: req.url === '/health' }))
  }))
  const wss = new WebSocketServer({ server: http, maxPayload: 8 * 1024 * 1024, verifyClient: ({ origin, req }) => origins.includes(origin) && allowRequest(req) })
  function broadcast(room) {
    const message = { type: 'snapshot', snapshot: room.snapshot, serverNow: Date.now(), hostOnline: !!room.host,
      updatedAt: room.updatedAt, revision: room.revision }
    for (const viewer of room.viewers) send(viewer, message)
  }
  function clearHandoff(room, error) {
    const candidate = room.handoff?.candidate
    delete room.handoff
    if (candidate) {
      send(candidate, { type: 'error', error })
      candidate.close()
    }
  }
  function requestHandoffState(room) {
    room.handoff.challenge = token()
    delete room.handoff.revision
    send(room.host, { type: 'handoff-state-request', challenge: room.handoff.challenge })
  }
  function removeRoom(id, room) {
    clearHandoff(room, 'Broadcast ended')
    for (const ws of [...room.viewers, ...(room.host ? [room.host] : [])]) {
      send(ws, { type: 'ended' }); ws.close(1000, 'Room ended')
    }
    rooms.delete(id); persist()
  }
  wss.on('connection', (ws, request) => {
    let session = null
    let handoffRoom = null
    let rateStart = Date.now(), count = 0
    ws.alive = true
    ws.on('pong', () => { ws.alive = true })
    ws.on('message', raw => {
      if (Date.now() - rateStart > 1000) { rateStart = Date.now(); count = 0 }
      if (++count > 30) { ws.close(1008, 'Rate limit'); return }
      let message
      try { message = JSON.parse(raw.toString()) } catch { return ws.close(1008, 'Invalid JSON') }
      if (!message || typeof message !== 'object') return
      const fail = error => send(ws, { type: 'error', error })
      if (message.type === 'ping') return send(ws, { type: 'pong', clientNow: message.clientNow, serverNow: Date.now(), capabilities })
      if (message.type === 'handoff-preview' && !session && !handoffRoom) {
        const room = rooms.get(message.id)
        const offer = room?.handoff
        if (!offer || offer.expiresAt <= Date.now() || offer.code !== message.code ||
            room.host?.readyState !== WebSocket.OPEN || !room.snapshot) return fail('Invalid or expired handoff code.')
        if (offer.candidate) return fail('Another device is already opening this handoff.')
        offer.candidate = ws
        handoffRoom = message.id
        const { projectName, segment, status, elapsedMs } = room.snapshot
        return send(ws, { type: 'handoff-preview', projectName, segment: segment?.name, status, elapsedMs })
      }
      if (handoffRoom) {
        const room = rooms.get(handoffRoom)
        const offer = room?.handoff
        if (!offer || offer.expiresAt <= Date.now() || offer.candidate !== ws ||
            room.host?.readyState !== WebSocket.OPEN) return fail('Handoff is no longer available.')
        if (message.type === 'handoff-confirm' && !offer.challenge) return requestHandoffState(room)
        if (message.type !== 'handoff-ready' || !offer.challenge || message.challenge !== offer.challenge ||
            offer.revision === undefined) return fail('Invalid handoff confirmation.')
        if (offer.revision !== room.revision) return requestHandoffState(room)

        if(room.editKey)revoke(room,send)
        const previousHost = room.host
        const previousToken = room.hostToken
        room.host = ws
        room.hostToken = token()
        try { persist() } catch {
          room.host = previousHost
          room.hostToken = previousToken
          return clearHandoff(room, 'Unable to save the new controller. The original controller still has control.')
        }
        session = { id: handoffRoom, role: 'host' }
        handoffRoom = null
        delete room.handoff
        send(ws, { type: 'handoff-complete', id: session.id, hostToken: room.hostToken, viewerToken: room.viewerToken, capabilities })
        send(previousHost, { type: 'handoff-released' })
        previousHost.close()
        return
      }
      if (message.type === 'create' && !session) {
        if (createKey && message.key !== createKey) return fail('Invalid room creation key')
        if (rooms.size >= 100) return fail('Room limit reached. Try again later.')
        const id = token(), hostToken = token(), viewerToken = token()
        const room = { hostToken, viewerToken, host: ws, viewers: new Set(), subscriptions: new Map(), snapshot: null, revision: 0,
          updatedAt: Date.now(), expiresAt: Date.now() + ttlMs }
        rooms.set(id, room); persist(); session = { id, role: 'host' }
        return send(ws, { type: 'created', id, hostToken, viewerToken, capabilities })
      }
      if (message.type === 'join' && !session) {
        const room = rooms.get(message.id)
        if (!room || room.expiresAt < Date.now()) return fail('Broadcast ended or room not found. Get a new link from the controller.')
        if (message.token === room.hostToken) {
          if (room.host && room.host !== ws) return fail('Another controller is connected. Close it first.')
          room.host = ws; session = { id: message.id, role: 'host' }
          send(ws, { type: 'joined', role: 'host', capabilities }); broadcast(room)
        } else if (message.token === room.viewerToken) {
          ws.actor = token().slice(0,10)
          ws.lastSeq = 0
          room.viewers.add(ws); session = { id: message.id, role: 'viewer' }
          send(ws, { type: 'joined', role: 'viewer', capabilities, editKey:room.editKey, pushPublicKey: push?.publicKey }); broadcast(room)
        } else fail('Invalid viewer link or controller credentials')
        return
      }
      const room = session && rooms.get(session.id)
      if (!room) return fail('Join a room first')
      if (['edit-access','edit','edit-result'].includes(message.type)) {
        return relay(room,ws,message,send,raw.length)
      }
      if (['push-status', 'push-subscribe', 'push-unsubscribe', 'push-preferences'].includes(message.type)) {
        const error = reason => send(ws, { type: 'push-error', reason })
        if (!push || session.role !== 'viewer') return error('Notifications are unavailable.')
        const subscription = readPushSubscription(message.subscription)
        if (!subscription) return error('This browser’s push service is unavailable.')
        const { endpoint } = subscription
        const existing = room.subscriptions.get(endpoint)
        if (existing && (existing.subscription.keys.auth !== subscription.keys.auth ||
            existing.subscription.keys.p256dh !== subscription.keys.p256dh)) return error('Invalid subscription keys.')
        ws.pushEndpoint = endpoint
        if (message.type === 'push-preferences') {
          const entry = room.subscriptions.get(endpoint)
          const listening = readListening(message.listening)
          if (!entry || !listening || message.listening === undefined) return error('Invalid listening settings or subscription.')
          const previous = entry.listening
          entry.listening = listening
          try { persist() } catch { entry.listening = previous; return error('Could not save listening settings.') }
        }
        if (message.type === 'push-subscribe') {
          const listening = readListening(message.listening ?? room.subscriptions.get(endpoint)?.listening)
          if (!listening) return error('Invalid listening settings.')
          if (!room.subscriptions.has(endpoint) && room.subscriptions.size >= 100) {
            return error('This room has reached its notification subscription limit.')
          }
          let link
          try {
            if (typeof message.link !== 'string' || message.link.length > 4096) throw new Error()
            link = new URL(message.link)
            const params = new URLSearchParams(link.hash.slice(1))
            if (link.protocol !== 'https:' || link.origin !== request.headers.origin || link.username || link.password ||
                params.get('watch') !== session.id || params.get('token') !== room.viewerToken) throw new Error()
          } catch { return error('Invalid notification link.') }
          const previous = room.subscriptions.get(endpoint)
          room.subscriptions.set(endpoint, { subscription, link: link.href, listening })
          try { persist() } catch {
            if (previous) room.subscriptions.set(endpoint, previous)
            else room.subscriptions.delete(endpoint)
            return error('Could not save notifications.')
          }
        } else if (message.type === 'push-unsubscribe' && room.subscriptions.delete(endpoint)) persist()
        const result = { type: 'push-status', subscribed: room.subscriptions.has(endpoint), listening: readListening(room.subscriptions.get(endpoint)?.listening) }
        if (message.type === 'push-status') send(ws, result)
        else for (const viewer of room.viewers) if (viewer.pushEndpoint === endpoint) send(viewer, result)
        return
      }
      if (message.type === 'handoff-create' || message.type === 'handoff-cancel' || message.type === 'handoff-state') {
        if (session.role !== 'host' || room.host !== ws) return fail('Only the current controller can hand off this room.')
        if (message.type === 'handoff-create') {
          clearHandoff(room, 'The controller replaced this handoff code.')
          if(room.editKey){revoke(room,send)
          send(ws,{type:'edit-access',key:null})}
          room.handoff = { code: token(), expiresAt: Date.now() + handoffLifetimeMs }
          return send(ws, { type: 'handoff-code', code: room.handoff.code, expiresAt: room.handoff.expiresAt })
        }
        if (message.type === 'handoff-cancel') {
          clearHandoff(room, 'The controller cancelled this handoff.')
          return
        }
        const offer = room.handoff
        if (!offer || offer.expiresAt <= Date.now() || !offer.candidate ||
            !offer.challenge || offer.challenge !== message.challenge || offer.revision !== undefined) return
        if (!message.state || typeof message.state !== 'object') return clearHandoff(room, 'The controller could not send the show state.')
        offer.revision = room.revision
        return send(offer.candidate, { type: 'handoff-state', challenge: offer.challenge, state: message.state })
      }
      if (message.type === 'attention') {
        const reject = error => send(ws, { type: 'attention-error', id: message.id, error })
        if (session.role !== 'host' || room.host !== ws) return reject('Only the controller can send reminders')
        const now = Date.now()
        if (typeof message.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(message.id) ||
            !['screen', 'cue'].includes(message.target) || !Number.isFinite(message.sentAtMs) ||
            Math.abs(now - message.sentAtMs) > 2000) return reject('Invalid or expired reminder')
        if (message.target === 'cue' && (typeof message.cueMarkId !== 'string' ||
            !room.snapshot?.cueMarks?.some(mark => mark.id === message.cueMarkId))) return reject('Q Mark is not available in the broadcast')
        room.attentionIds ??= new Set()
        if (room.attentionIds.has(message.id)) return reject('Duplicate reminder ignored')
        if (now - (room.lastAttentionAt ?? 0) < 1500) return reject('Please wait before sending another reminder')
        room.lastAttentionAt = now
        room.attentionIds.add(message.id)
        if (room.attentionIds.size > 256) room.attentionIds.delete(room.attentionIds.values().next().value)
        const event = { id: message.id, target: message.target, sentAtMs: now, expiresAtMs: now + 2500,
          ...(message.target === 'cue' ? { cueMarkId: message.cueMarkId } : {}) }
        // Transient only: never persist, snapshot, or replay this event on join/reconnect.
        let viewers = 0
        for (const viewer of room.viewers) {
          if (viewer.readyState === WebSocket.OPEN) { send(viewer, { type: 'attention', event }); viewers++ }
        }
        send(ws, { type: 'attention-sent', id: message.id, target: message.target, viewers })
        return
      }
      if (message.type === 'publish') {
        if (session.role !== 'host' || room.host !== ws) return fail('Viewers cannot control broadcasts')
        if (!validSnapshot(message.snapshot)) return fail('Invalid broadcast data')
        const previousSnapshot = room.snapshot
        room.snapshot = message.snapshot; room.updatedAt = Date.now(); room.expiresAt = Date.now() + ttlMs; room.revision++
        persist(); broadcast(room); send(ws, { type: 'published', revision: room.revision })
        for (const [endpoint, entry] of push ? room.subscriptions : []) {
          for (const notification of broadcastNotifications(previousSnapshot, message.snapshot, entry.listening)) {
            void push.send(entry.subscription, {
              body: notification.body,
              cueNote: notification.cueNote,
              tag: session.id + '-' + notification.group,
              timestamp: room.updatedAt,
              link: entry.link,
            }).catch(error => {
              if (![404, 410].includes(error.statusCode) || room.subscriptions.get(endpoint) !== entry) return
              room.subscriptions.delete(endpoint)
              try { persist() } catch { /* Retry persistence on the next update. */ }
            })
          }
        }
        return
      }
      if (message.type === 'end' && session.role === 'host' && room.host === ws) removeRoom(session.id, room)
    })
    ws.on('close', () => {
      const pending = handoffRoom && rooms.get(handoffRoom)?.handoff
      if (pending?.candidate === ws) {
        delete pending.candidate
        delete pending.challenge
        delete pending.revision
      }
      const room = session && rooms.get(session.id)
      if (!room) return
      if (room.host === ws) {
        if(room.editKey)revoke(room,send)
        room.host = null
        clearHandoff(room, 'The controller disconnected before the handoff completed.')
        broadcast(room)
      } else if (room.viewers.delete(ws)) broadcast(room)
    })
    ws.on('error', () => {})
  })
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate()
      else { ws.alive = false; ws.ping() }
    }
    const now = Date.now()
    for (const [id, room] of rooms) {
      if (room.expiresAt < now) removeRoom(id, room)
      else if (room.handoff?.expiresAt <= now) clearHandoff(room, 'The handoff code expired.')
    }
  }, 10_000)
  http.listen(port, host)
  return { http, rooms, close: () => { clearInterval(heartbeat); for (const ws of wss.clients) ws.terminate(); wss.close(); return new Promise(resolve => http.close(resolve)) } }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.NODE_ENV === 'production' && !process.env.CREATE_KEY) throw new Error('Production requires CREATE_KEY')
  const service = createSyncServer({ port: Number(process.env.PORT || 8787), host: process.env.HOST || '127.0.0.1',
    origins: (process.env.ALLOWED_ORIGINS || 'https://andyue.github.io,http://localhost:5173,http://127.0.0.1:5173').split(','),
    createKey: process.env.CREATE_KEY || '', dataFile: process.env.DATA_FILE || '', push: await configurePush(process.env) })
  service.http.on('listening', () => console.log('ShowTimer sync listening', service.http.address()))
}
