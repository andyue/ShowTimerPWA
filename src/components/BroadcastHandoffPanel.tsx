import { useState } from 'react'
import { formatTimerSeconds } from '../services/TimerEngine'
import { useConnections } from '../stores/ConnectionsContext'

export default function BroadcastHandoffPanel({ serviceUrl }: { serviceUrl: string }) {
  const {
    room, broadcastStatus, handoffAvailable, handoffCode, handoffBusy, handoffConfirming, handoffPreview,
    createHandoff, cancelHandoff, previewHandoff, confirmHandoff,
  } = useConnections()
  const [invitation, setInvitation] = useState('')
  const [copyStatus, setCopyStatus] = useState('')

  if (room) return <div>
    <p className="section-note">Room {room.id}</p>
    {handoffAvailable && <details>
      <summary>Hand off broadcast</summary>
      {handoffCode ? <>
        <p>The invitation expires in two minutes. Share it privately with the next controller.</p>
        <label className="field"><span>Handoff invitation</span>
          <input readOnly value={room.id + '.' + handoffCode.code} onFocus={event => event.currentTarget.select()} />
        </label>
        <div className="button-row">
          <button onClick={async () => {
            try {
              await navigator.clipboard.writeText(room.id + '.' + handoffCode.code)
              setCopyStatus('Invitation copied.')
            } catch { setCopyStatus('Select and copy the invitation above.') }
          }}>Copy handoff invitation</button>
          <button onClick={() => { cancelHandoff(); setCopyStatus('') }}>Cancel handoff</button>
        </div>
        <span role="status">{copyStatus}</span>
      </> : <button onClick={() => { setCopyStatus(''); createHandoff() }}>Create handoff invitation</button>}
      <p className="section-note">Keep this controller connected until the other device takes over.</p>
    </details>}
  </div>

  return <details open={handoffBusy || undefined}>
    <summary>Take over a broadcast</summary>
    {handoffPreview ? <>
      <p><strong>{handoffPreview.projectName || 'Untitled Show'}</strong></p>
      <p>{handoffPreview.segment || 'No active segment'} · {handoffPreview.status} · {formatTimerSeconds(handoffPreview.elapsedMs / 1000)} elapsed at preview</p>
      <p>Taking over loads this show in place of the current local project. The audience keeps the same viewer link.</p>
      <div className="button-row">
        <button disabled={handoffConfirming} onClick={confirmHandoff}>Confirm takeover</button>
        <button disabled={handoffConfirming} onClick={cancelHandoff}>Cancel takeover</button>
      </div>
    </> : <>
      <label className="field"><span>Handoff invitation</span>
        <input type="password" autoComplete="off" value={invitation} disabled={handoffBusy} onChange={event => setInvitation(event.target.value)} />
      </label>
      <div className="button-row">
        <button disabled={!invitation.trim() || !serviceUrl || handoffBusy || broadcastStatus === 'Connecting…'} onClick={() => {
          previewHandoff(serviceUrl, invitation)
          setInvitation('')
        }}>Preview takeover</button>
        {handoffBusy && <button onClick={cancelHandoff}>Cancel takeover</button>}
      </div>
    </>}
  </details>
}
