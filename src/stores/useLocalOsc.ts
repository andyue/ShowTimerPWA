import { useEffect, useEffectEvent, useState } from 'react'
import { validateSocketUrl } from '../services/Broadcast'
import { useShowTimerStore } from './useShowTimerStore'

export function useLocalOsc() {
  const store = useShowTimerStore()
  const [osc, setOsc] = useState<{ url: string; token: string } | null>(null)
  const [oscStatus, setOscStatus] = useState('Disconnected')
  const command = useEffectEvent((name: string) => {
    if (document.hidden) { setOscStatus('Command ignored: keep the controller in the foreground'); return }
    switch (name) {
      case 'start': store.startShow(); break
      case 'pause': store.pauseShow(); break
      case 'resume': store.resumeShow(); break
      case 'next': if (store.timerRun.status === 'running') store.nextSegment(); break
      case 'mark': if (store.timerRun.status === 'running') store.addCueMark(); break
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
  return { oscStatus,
    connectOsc: (raw: string, token: string) => {
      try { setOsc({ url: validateSocketUrl(raw, true), token }) } catch (error) { setOscStatus((error as Error).message) }
    },
    disconnectOsc: () => { setOsc(null); setOscStatus('Disconnected') },
  }
}
