import { useShowTimerStore } from '../stores/useShowTimerStore'
import { useState, useSyncExternalStore } from 'react'
import { readTCSettings } from '../services/TimecodeSettings'
import * as midi from '../services/MidiClock'
import { formatTC, parseTC } from '../services/Mtc25'

export default function MtcPanel() {
  const { mode, ports, id, frame, status, playing, busy } = useSyncExternalStore(midi.subscribe, midi.snapshot)
  const [target,setTarget] = useState('01:00:00:00')
  const position = parseTC(target)
  const {project,setTCSettings} = useShowTimerStore()
  const {seconds,follow} = readTCSettings(project.timecodeSettings)
  const [draft,setDraft] = useState<string>()
  return <section className="mtc-panel">
    <header>MTC {mode} · 25 fps {mode !== 'Off' && <><strong>{formatTC(frame)}</strong> {status}</>}</header>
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
    <label className="field">
      <span>Standby TC precall (seconds)</span>
      <input type="number" min="1" max="86399" step="1" value={draft ?? seconds}
        onChange={event=>{
          const input = event.currentTarget
          setDraft(input.value)
          if (input.validity.valid && input.value) setTCSettings({follow,seconds:input.valueAsNumber})
        }} onBlur={()=>setDraft(undefined)} />
    </label>
    <label className="tc-follow">
      <input type="checkbox" checked={follow} onChange={e=>setTCSettings({seconds,follow:e.target.checked})} />
      GO follow TC
    </label>
    <p className="section-note">Saved in Show File and CSV. Broadcast required. Stamped Qs call Standby during playback. {follow ? 'Automatic GO is ON for this show.' : 'Press GO manually.'}</p>
  </section>
}
