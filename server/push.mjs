import { hearsAttention } from './listening.mjs'
import { createHash } from 'node:crypto'

const supportedHost = hostname =>
  hostname === 'fcm.googleapis.com' ||
  hostname === 'updates.push.services.mozilla.com' ||
  hostname.endsWith('.push.apple.com') ||
  hostname.endsWith('.notify.windows.com')

export function readPushSubscription(value) {
  if (!value || typeof value.endpoint !== 'string' || value.endpoint.length > 2048) return null
  let url
  try { url = new URL(value.endpoint) } catch { return null }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || !supportedHost(url.hostname)) return null
  const { p256dh, auth } = value.keys ?? {}
  if (typeof p256dh !== 'string' || !/^[\w-]{87}$/.test(p256dh) ||
      Buffer.from(p256dh, 'base64url')[0] !== 4 ||
      typeof auth !== 'string' || !/^[\w-]{22}$/.test(auth)) return null
  return { endpoint: url.href, keys: { p256dh, auth } }
}

function cueNote(alarm) {
  return alarm?.target !== 'screen' && alarm?.cueMarkId && typeof alarm.note === 'string'
    ? alarm.note.trim() : ''
}

export function broadcastNotifications(previous, current, listening) {
  const messages = []
  const alarm = current.attention
  const before = previous?.attention
  const heardBefore = hearsAttention(listening, before, previous)
  const hearNow = hearsAttention(listening, alarm, current)
  if (alarm?.phase === 'active' && hearNow &&
      (before?.phase !== 'active' || before.cueMarkId !== alarm.cueMarkId || !heardBefore)) {
    const note = cueNote(alarm)
    messages.push(note ? { group: 'alarm', cueNote: true, body: `🔴 Standby! ${note}` }
      : { group: 'alarm', body: '🔴 Standby!' })
  } else if (alarm?.phase === 'complete' && hearNow && before?.phase === 'active') {
    // A clock GO reaches everyone, even if it completes a group cue.
    const note = alarm.target !== 'screen' && heardBefore && alarm.cueMarkId === before.cueMarkId
      ? cueNote(before) : ''
    messages.push(note ? { group: 'alarm', cueNote: true, body: `🟢 GO! ${note}` }
      : { group: 'alarm', body: '🟢 GO!' })
  } else if (before?.phase === 'active' && heardBefore && (!alarm || !hearNow)) {
    // Switching from a selected Q to an unselected Q clears the old audience.
    messages.push({ group: 'alarm', body: 'Q Alarm cleared.' })
  }

  if (current.status !== 'running' || !current.segment) return messages
  const wasActive = previous?.status === 'running' || previous?.status === 'paused'
  const sameSegment = wasActive && previous.segment &&
    (previous.segment.id && current.segment.id ? previous.segment.id === current.segment.id :
      previous.segment.name === current.segment.name && previous.segment.type === current.segment.type)
  if (!sameSegment) {
    messages.push({ group: 'timer', body: current.segment.type === 'act' ? 'Act started.' : 'Intermission started.' })
  } else if (current.segment.type === 'intermission') {
    const remaining = current.segment.plannedSeconds * 1000 - current.elapsedMs
    const before = previous.segment.plannedSeconds * 1000 - previous.elapsedMs
    if (remaining > 0 && remaining <= 60_000 && before > 60_000) {
      messages.push({ group: 'timer', body: 'Intermission: 1 minute remaining.' })
    }
  }
  return messages
}

// Leave space for Web Push encryption and count escaped JSON in UTF-8.
function pushPayload(message) {
  const payload = JSON.stringify(message)
  if (!message.cueNote || Buffer.byteLength(payload) <= 3900) return payload
  let remaining = 3900 - Buffer.byteLength(JSON.stringify({ ...message, body: '…' }))
  let body = ''
  for (const char of message.body) {
    remaining -= Buffer.byteLength(JSON.stringify(char)) - 2
    if (remaining < 0) break
    body += char
  }
  return JSON.stringify({ ...message, body: body + '…' })
}

export async function configurePush(env) {
  const { VAPID_SUBJECT: subject, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env
  if (!subject && !publicKey && !privateKey) return undefined
  if (!subject || !publicKey || !privateKey) throw new Error('Web Push requires all three VAPID settings')
  const { sendNotification, setVapidDetails } = await import('web-push')
  setVapidDetails(subject, publicKey, privateKey)
  return {
    publicKey,
    send: (subscription, message) => sendNotification(subscription, pushPayload(message), {
      TTL: 15,
      timeout: 5000,
      urgency: 'high',
      topic: createHash('sha256').update(message.tag).digest('base64url').slice(0, 32),
    }),
  }
}
