import { useSyncExternalStore } from 'react'
import { snapshot, subscribe } from '../services/MidiClock'
import { formatTC } from '../services/Mtc25'
import { useTCSettings } from '../services/TimecodeSettings'

export default function MtcDisplay() {
  const {mode,frame,status} = useSyncExternalStore(subscribe,snapshot)
  const {follow} = useTCSettings()
  if (mode === 'Off') return null
  return <div className="mtc-panel">MTC {mode} · 25 fps <strong>{formatTC(frame)}</strong> {status}
    {follow && <b className="tc-auto"> GO follow TC</b>}
  </div>
}
