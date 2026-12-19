self.addEventListener('push', event => {
  let notice
  try { notice = event.data?.json() } catch { return }
  if (!notice || typeof notice.body !== 'string' || typeof notice.tag !== 'string' || !Number.isFinite(notice.timestamp)) return

  event.waitUntil((async () => {
    const existing = await self.registration.getNotifications({ tag: notice.tag })
    if (existing.some(notification => notification.timestamp > notice.timestamp)) return
    await self.registration.showNotification(notice.cueNote ? 'ShowTimer｜Q Alarm' : 'ShowTimer', {
      body: notice.body,
      tag: notice.tag,
      timestamp: notice.timestamp,
      data: { link: notice.link },
    })
  })())
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    let link
    try { link = new URL(event.notification.data?.link) } catch { return }
    const scope = new URL(self.registration.scope)
    if (link.origin !== scope.origin || link.pathname !== scope.pathname) return
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find(client => client.url === link.href)
    if (existing) await existing.focus()
    else await self.clients.openWindow(link.href)
  })())
})
