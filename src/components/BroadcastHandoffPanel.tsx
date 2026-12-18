import { useState } from 'react'
import { makeHandoffInvitation } from '../services/BroadcastHandoff'
import { useConnections } from '../stores/ConnectionsContext'

export default function BroadcastHandoffPanel({ serviceUrl }: { serviceUrl: string }) {
  const {
    room, broadcastStatus, handoffAvailable, handoffCode, handoffBusy,
    createHandoff, cancelHandoff, takeOverBroadcast,
  } = useConnections()
  const [invitation, setInvitation] = useState('')
  const [copyStatus, setCopyStatus] = useState('')

  const outgoing = room && handoffCode ? makeHandoffInvitation(room.id, handoffCode.code, room.url) : ''

  if (room) return <div>
    <p className="section-note">Room {room.id}</p>
    {handoffAvailable && <details>
      <summary>Hand off broadcast</summary>
      {handoffCode ? <>
        <p>The invitation expires in two minutes. Share it privately with the next controller.</p>
        <label className="field"><span>Handoff invitation</span>
          <input readOnly value={outgoing} onFocus={event => event.currentTarget.select()} />
        </label>
        <div className="button-row">
          <button onClick={async () => {
            try {
              await navigator.clipboard.writeText(outgoing)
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

  return <details>
    <summary>Take over a broadcast</summary>
    <label className="field"><span>Handoff invitation</span>
      <input type="password" autoComplete="off" value={invitation} disabled={handoffBusy} onChange={event => setInvitation(event.target.value)} />
    </label>
    <p className="section-note">Taking over loads the current show in place of this device’s project and starts broadcasting immediately.</p>
    <button disabled={!invitation.trim() || handoffBusy || broadcastStatus === 'Connecting…'} onClick={() => {
      takeOverBroadcast(serviceUrl, invitation)
    }}>Take over broadcast</button>
  </details>
}
