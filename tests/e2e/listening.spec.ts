import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { createSyncServer } from '../../server/sync.mjs'

// Real sync server and browser UI; HTTPS transport and OS push use local test adapters.
test('Client groups agree with background subscriptions and clock always bypasses them', async ({ browser }) => {
  const notices: { endpoint: string; body: string }[] = []
  const origin = 'https://andyue.github.io'
  const service = createSyncServer({ port: 0, origins: [origin], push: {
    publicKey: Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString('base64url'),
    send: async (subscription: { endpoint: string }, notice: { body: string }) => { notices.push({ endpoint: subscription.endpoint, body: notice.body }) },
  } })
  await once(service.http, 'listening')
  const port = service.http.address().port
  const host = new WebSocket(`ws://127.0.0.1:${port}`, { origin })
  const receive = (type: string) => new Promise<{ id: string; viewerToken: string }>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('No host response: ' + type)), 4000)
    const handler = (raw: Buffer) => { const m = JSON.parse(raw.toString()); if (m.type === 'error') { clearTimeout(timeout); host.off('message', handler); reject(new Error(m.error)) } else if (m.type === type) { clearTimeout(timeout); host.off('message', handler); resolve(m) } }
    host.on('message', handler)
  })
  await once(host, 'open')
  const created = receive('created'); host.send(JSON.stringify({ type: 'create' })); const room = await created
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } })
  try {
    await context.routeWebSocket('wss://sync.showtimer.test/', socket => {
      const upstream = new WebSocket(`ws://127.0.0.1:${port}`, { origin })
      const queued: (string | Buffer)[] = []
      socket.onMessage(message => { if (upstream.readyState === WebSocket.OPEN) upstream.send(message); else queued.push(message) })
      upstream.on('open', () => { for (const message of queued) upstream.send(message) })
      upstream.on('message', message => socket.send(message.toString()))
      socket.onClose(() => upstream.close())
      upstream.on('error', () => socket.close())
    })
    await context.route('https://andyue.github.io/**', async route => {
      const url = new URL(route.request().url())
      const path = url.pathname.replace(/^\/ShowTimerPWA/, '') || '/'
      const response = await route.fetch({ url: 'http://127.0.0.1:5173' + path + url.search })
      await route.fulfill({ response })
    })
    await context.addInitScript(() => {
      const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/browser-test', options: {},
        toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/browser-test', keys: {
          p256dh: btoa(String.fromCharCode(4) + '\0'.repeat(64)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_'),
          auth: 'AAAAAAAAAAAAAAAAAAAAAA',
        } }) }
      Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => ({ active: {}, pushManager: {
        getSubscription: async () => sessionStorage.getItem('test-push-enabled') ? subscription : null,
        subscribe: async () => { sessionStorage.setItem('test-push-enabled', 'yes'); return subscription },
      } }) } })
      Object.defineProperty(window, 'PushManager', { value: function () {} })
      Object.defineProperty(window, 'Notification', { value: { permission: 'granted' } })
    })
    const page = await context.newPage()
    const link = origin + '/ShowTimerPWA/client/#' + new URLSearchParams({ watch: room.id, token: room.viewerToken, service: 'wss://sync.showtimer.test/' })
    await page.goto(link)
    await expect(page.getByText('Waiting for the controller to broadcast', { exact: true })).toBeVisible()
    const base = { projectName: 'Group test', segment: null, status: 'idle', elapsedMs: 0, pausedMs: 0, currentPauseMs: 0, nextSegmentName: '',
      cueTags: [{ id: 'lights', name: 'Lighting', color: '#ff0000' }, { id: 'sound', name: 'Sound', color: '#0000ff' }],
      cueMarks: ['lights', 'sound'].map((id, index) => ({ id, label: 'Q' + index, segmentId: 'act', segmentType: 'act', segmentOrder: 0, tagIds: [id], elapsedSeconds: index, note: id, segmentName: 'Act', createdAt: new Date().toISOString() })),
    }
    const publish = async (attention: unknown) => { const ack = receive('published'); host.send(JSON.stringify({ type: 'publish', snapshot: { ...base, capturedAtMs: Date.now(), attention } })); await ack }
    await publish(null)
    const tools = page.getByRole('button', { name: 'Tools', exact: true })
    await tools.click()
    const controls = page.getByRole('group', { name: 'Listen to Q groups' })
    await controls.getByLabel('Lighting', { exact: true }).click()
    await page.getByRole('button', { name: 'Enable system notifications' }).click()
    await expect(page.getByText('System notifications on for this broadcast.', { exact: true })).toBeVisible()
    await controls.getByLabel('Sound', { exact: true }).click()
    await expect(controls.getByLabel('Sound', { exact: true })).toBeChecked()
    await controls.getByLabel('Lighting', { exact: true }).click()
    await expect(controls.getByLabel('Lighting', { exact: true })).not.toBeChecked()
    await publish({ phase: 'active', target: 'cue', cueMarkId: 'lights', note: 'Lights only', tagIds: ['lights'] })
    await expect(page.locator('.viewer-note-only')).toHaveCount(0)
    expect(notices).toHaveLength(0)
    await publish({ phase: 'active', target: 'cue', cueMarkId: 'sound', note: 'Sound only', tagIds: ['sound'] })
    await expect(page.locator('.viewer-note-only')).toHaveText('Standby! Sound only')
    expect(notices.map(n => n.body)).toEqual(['🔴 Standby! Sound only'])
    await publish({ phase: 'complete', target: 'cue', cueMarkId: 'sound', note: 'Sound only', tagIds: ['sound'], until: Date.now() + 1000 })
    await expect(page.locator('.attention-complete')).toHaveCount(1)
    expect(notices.at(-1)?.body).toBe('🟢 GO! Sound only')
    await publish(null)
    await controls.getByLabel('Sound', { exact: true }).click()
    await expect(controls.getByLabel('Sound', { exact: true })).not.toBeChecked()
    await publish({ phase: 'active', target: 'screen' })
    await expect(page.locator('.attention-active')).toHaveCount(1)
    expect(notices.at(-1)?.body).toBe('🔴 Standby!')
    await publish({ phase: 'complete', target: 'screen', until: Date.now() + 4000 })
    await expect(page.locator('.attention-complete')).toHaveCount(1)
    expect(notices.at(-1)?.body).toBe('🟢 GO!')
    await publish(null)
    await page.reload()
    await tools.click()
    await expect(page.getByRole('button', { name: 'Turn off system notifications' })).toBeVisible()
    await expect(controls.getByRole('button', { name: 'Listen to all' })).toHaveAttribute('aria-pressed', 'false')
    await expect(controls.getByLabel('Sound', { exact: true })).not.toBeChecked()
    await controls.getByRole('button', { name: 'Listen to all' }).click()
    await expect(controls.getByRole('button', { name: 'Listen to all' })).toHaveAttribute('aria-pressed', 'true')
    await page.screenshot({ path: '/tmp/showtimer-client-listening.png', fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await controls.getByLabel('Lighting', { exact: true }).click()
    await expect(controls.getByLabel('Lighting', { exact: true })).toBeChecked()
    await controls.getByLabel('Sound', { exact: true }).click()
    await expect(controls.getByLabel('Sound', { exact: true })).toBeChecked()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: '/tmp/showtimer-client-listening-mobile.png', fullPage: true })
    notices.length = 0
    await publish({ phase: 'active', target: 'cue', cueMarkId: 'lights', note: 'Both groups', tagIds: ['lights', 'sound'] })
    await expect(page.locator('.viewer-note-only')).toHaveText('Standby! Both groups')
    expect(notices).toHaveLength(1)
  } finally { host.close(); await context.close(); await service.close() }
})
