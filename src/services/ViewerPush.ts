import { clientPath } from './ClientLink'

export function canReceivePush() {
  return window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export async function prepareViewerPush(client = false) {
  const registration = await navigator.serviceWorker.register(import.meta.env.BASE_URL + 'showtimer-push.js', client ? { scope: clientPath() } : undefined)
  if (registration.active) return registration
  const worker = registration.installing ?? registration.waiting
  if (!worker) throw new Error('Notification service is unavailable.')
  await new Promise<void>((resolve, reject) => {
    function check() {
      if (worker?.state !== 'activated' && worker?.state !== 'redundant') return
      worker.removeEventListener('statechange', check)
      if (worker.state === 'activated') resolve()
      else reject(new Error('Notification service could not start.'))
    }
    worker.addEventListener('statechange', check)
    check()
  })
  return registration
}

export function notificationKey(value: string) {
  const padded = value.padEnd(Math.ceil(value.length / 4) * 4, '=')
  return Uint8Array.from(atob(padded.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
}
