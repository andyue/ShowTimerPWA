import { useState, useSyncExternalStore } from 'react'
import * as midi from '../services/MidiClock'
import { formatTC, parseTC } from '../services/Mtc25'

export default function MtcPanel() {
  const { mode, ports, id, frame, status, playing, busy } = useSyncExternalStore(midi.subscribe, midi.snapshot)
  const [target,setTarget] = useState('01:00:00:00')
  const position = parseTC(target)
  return <details className="mtc-panel">
    <summary>MTC {mode} · 25 fps {mode !== 'Off' && <><strong>{formatTC(frame)}</strong> {status}</>}</summary>
    <div>
      {(['Off','IN','OUT'] as const).map(value =>
        <button key={value} type="button" disabled={busy || playing} aria-pressed={mode===value}
          onClick={() => midi.mode(value)}>{value === 'Off' ? value : 'MTC '+value}</button>)}
      {mode === 'Off' ? <small>{status === 'Off' ? 'Local MIDI · Independent of show timer' : status}</small> :
        <select aria-label="MIDI port" disabled={busy || playing} value={id} onChange={e=>midi.connect(e.target.value)}>
          <option value="">{busy?'Connecting…':ports.length?'Select MIDI port':'No MIDI ports'}</option>
          {ports.map(p=><option key={p.id} value={p.id}>{p.name || p.id}</option>)}
        </select>}
      {mode === 'OUT' && id && <>
        <input aria-label="Locate timecode" disabled={busy || playing} value={target} onChange={e=>setTarget(e.target.value)} />
        <button disabled={busy || playing || position===null} onClick={()=>position!==null && midi.seek(position)}>Locate</button>
        {playing ? <button onClick={()=>midi.stop()}>Stop MTC</button> :
          <button disabled={busy} onClick={midi.play}>Play MTC</button>}
        <small>{position===null?'HH:MM:SS:FF · FF 00–24':'Locate sets start · Keep this tab in front'}</small>
      </>}
    </div>
  </details>
}
