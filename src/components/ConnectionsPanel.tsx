import { clientPath } from '../services/ClientLink'
import { storageKey } from '../services/BuildEnvironment'
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import BroadcastHandoffPanel from './BroadcastHandoffPanel'
import OpenViewerLink from './OpenViewerLink'
import { useConnections } from '../stores/ConnectionsContext'
import { viewerUrl } from '../services/Broadcast'

const SERVICE_STORAGE_KEY = storageKey('showtimer-service')

interface LanConfig {
  mode: 'lan'
  key: string
  serviceUrl: string
  viewerBases: { name: string; address: string; url: string }[]
}

export default function ConnectionsPanel() {
  const { handoffCode,editing,allowEditing,supportsEditing,attentionStatus, room, broadcastStatus, startBroadcast, handoffBusy, canResumeBroadcast, resumeBroadcast, stopBroadcast } = useConnections()
  const defaultSyncUrl = import.meta.env.VITE_SYNC_URL || 'wss://sync.bearwowo.party'
  const [url, setUrl] = useState(() => {
    const saved = localStorage.getItem(SERVICE_STORAGE_KEY)
    // Replace the retired trial endpoint while preserving custom servers.
    return !saved || saved === 'wss://original-trackback-relate-screensaver.trycloudflare.com'
      ? defaultSyncUrl : saved
  })
  const [key, setKey] = useState('')
  const [config, setLan] = useState<LanConfig | null>(null)
  const lan = import.meta.env.MODE === 'lan' ? config : null
  const [viewerBase, setViewerBase] = useState('')
  useEffect(() => {
    if (import.meta.env.MODE !== 'lan') return
    if (location.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(location.hostname)) return
    const controller = new AbortController()
    fetch('/lan-config.json', { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) return
      const config = await response.json() as LanConfig
      if (config.mode === 'lan' && Array.isArray(config.viewerBases)) {
        setLan(config); setViewerBase(config.viewerBases[0]?.url || '')
      }
    }).catch(() => {})
    return () => controller.abort()
  }, [])
  const [qr, setQr] = useState<{ link: string; src: string } | null>(null)
  const [copyStatus, setCopyStatus] = useState('')
  const lamp = broadcastStatus === 'Broadcasting' ? 'live'
    : ['Not broadcasting', 'Broadcast stopped'].includes(broadcastStatus) ? 'off'
    : 'warning'
  const link = room ? viewerUrl(room) : ''
  useEffect(() => {
    let cancelled = false
    if (link) QRCode.toDataURL(link, { width: 240, margin: 2 }).then(value => { if (!cancelled) setQr({ link, src: value }) }).catch(() => {})
    return () => { cancelled = true }
  }, [link])
  return <>
    <section className="connection-panel">
      {!lan && <CopyClientLink />}
      {link && qr?.link === link && (
        <img className="broadcast-qr" width="240" height="240" src={qr.src} alt="Broadcast viewer QR code" />
      )}
      {!lan && !room && <OpenViewerLink />}
      {lan && <h3>LAN broadcast</h3>}
      <p className="broadcast-lamp" data-state={lamp} role="status">{broadcastStatus}</p>
      {lamp==='live' && supportsEditing && <div className="edit-access">
        <label><input type="checkbox" checked={editing} disabled={!!handoffCode}
          onChange={e=>allowEditing(e.target.checked)} /> Allow Client Editing</label>
        <small>{editing?'Everyone with the room link can edit and delete Q Marks.':'Clients are read-only.'}</small>
      </div>}
      {lamp === 'live' && (attentionStatus.startsWith('Network busy') || attentionStatus.startsWith('Update the sync server')) &&
        <p className="section-note" role="status">{attentionStatus}</p>}
      {lan ? <>
        <p>Connect viewers to the same Wi-Fi, start broadcasting, then scan the QR code.</p>
        {lan.viewerBases.length > 0 ? <label className="field"><span>LAN address for viewers</span>
          <select value={room?.viewerBaseUrl || viewerBase} disabled={!!room} onChange={e => setViewerBase(e.target.value)}>
            {lan.viewerBases.map(a => <option key={a.url} value={a.url}>{a.address}（{a.name}）</option>)}
          </select>
        </label> : <p role="alert">No LAN address found. Connect to Wi-Fi or Ethernet, then restart the LAN service.</p>}
        <div className="button-row">
          <button disabled={!viewerBase || !!room || handoffBusy || broadcastStatus === 'Connecting…'} onClick={() => startBroadcast(lan.serviceUrl, lan.key, viewerBase)}>Start LAN broadcast</button>
          {canResumeBroadcast && <button disabled={broadcastStatus === 'Connecting…'} onClick={resumeBroadcast}>Resume last broadcast</button>}
          <button disabled={handoffBusy || (!room && broadcastStatus !== 'Connecting…')} onClick={stopBroadcast}>Stop broadcast</button>
        </div>
        <p className="section-note">Keep the controller and host running. After changing Wi-Fi or IP, restart and share a new QR code. Choose an address on the viewers network.</p>
      </> : <>
      <label className="field"><span>Room creation key</span><input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} /></label>
      <details><summary>Advanced connection settings</summary>
        <label className="field"><span>Sync service URL</span><input disabled={!!room} placeholder={defaultSyncUrl} value={url} onChange={e => setUrl(e.target.value)} /></label>
        <button disabled={!!room} onClick={() => { setUrl(defaultSyncUrl); localStorage.removeItem(SERVICE_STORAGE_KEY) }}>Restore default service</button>
      </details>
      <div className="button-row">
        <button disabled={!url || !!room || handoffBusy || broadcastStatus === 'Connecting…'} onClick={() => { localStorage.setItem(SERVICE_STORAGE_KEY, url); startBroadcast(url, key) }}>Start broadcast</button>
        {canResumeBroadcast && <button disabled={broadcastStatus === 'Connecting…'} onClick={resumeBroadcast}>Resume last broadcast</button>}
        <button disabled={handoffBusy || (!room && broadcastStatus !== 'Connecting…')} onClick={stopBroadcast}>Stop broadcast</button>
      </div>
      </>}
      <BroadcastHandoffPanel serviceUrl={lan?.serviceUrl ?? url} />
      {link && <div className="broadcast-share">
        <input className="share-link" aria-label="Viewer link" readOnly value={link} onFocus={e => e.target.select()} />
        <a href={link} target="_blank" rel="noreferrer">Open read-only viewer</a>
        <button onClick={async () => { try { await navigator.clipboard.writeText(link); setCopyStatus('Copied') } catch { setCopyStatus('Select and copy the link above') } }}>Copy viewer link</button>
        <span role="status">{copyStatus}</span>
      </div>}
    </section>
    {import.meta.env.MODE === 'lan' && <LocalOscPanel />}
  </>
}

function CopyClientLink() {
  const [result, setResult] = useState<'idle' | 'copied' | 'manual'>('idle')
  const href = new URL(clientPath(), location.origin).href
  async function copy() {
    try {
      await navigator.clipboard.writeText(href)
      setResult('copied')
    } catch {
      setResult('manual')
    }
  }

  return <div className="client-share">
    <button type="button" onClick={copy}>
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="7" y="7" width="10" height="11" rx="2" />
        <path d="M13 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2" />
      </svg>
      Copy Client PWA
    </button>
    {result === 'copied' && <small role="status">Client PWA link copied.</small>}
    {result === 'manual' && <label className="field">
      <span>Copy this Client PWA link</span>
      <input readOnly value={href} onFocus={event => event.target.select()} />
    </label>}
  </div>
}

function LocalOscPanel() {
  const { oscStatus, connectOsc, disconnectOsc } = useConnections()
  const [oscUrl, setOscUrl] = useState('ws://127.0.0.1:8788')
  const [token, setToken] = useState('')
  if (!connectOsc || !disconnectOsc) return null
  return <section className="connection-panel">
      <h2>OSC Control · TouchOSC / QLab</h2>
      <p role="status">{oscStatus}</p>
      <label className="field"><span>Local bridge URL</span><input value={oscUrl} onChange={e => setOscUrl(e.target.value)} /></label>
      <label className="field"><span>Pairing code from the bridge</span><input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} /></label>
      <div className="button-row"><button disabled={!token} onClick={() => connectOsc(oscUrl, token)}>Connect OSC</button><button onClick={disconnectOsc}>Disconnect OSC</button></div>
      <p className="section-note">Run Start-OSC-Windows.cmd on Windows or Start-OSC-Mac.command on Mac. Paste the pairing code above and keep the controller in the foreground. Connect TouchOSC to the same LAN and send to the host IP on UDP 53001.</p>
      <details><summary>TouchOSC / QLab commands</summary><p>Use 127.0.0.1:53001 for QLab on this computer, or the host LAN IP:53001 for a phone. Send 1 on press; release value 0 is ignored. Messages without arguments are supported.</p>
        <code>/showtimer/start<br />/showtimer/pause<br />/showtimer/resume<br />/showtimer/next<br />/showtimer/mark</code>
        <p className="section-note">Next is ignored while paused. Duplicate commands within 0.5 seconds are ignored. Viewers cannot control the show.</p>
      </details>
    </section>
}
