import { useState } from 'react'
import { sharedTC } from '../services/MidiClock'
import { formatTC, parseTC } from '../services/Mtc25'

export default function CueTC({value, number, save}: {value?:string; number:number; save:(tc?:string)=>void}) {
  const [draft,setDraft] = useState<string>()
  const [warning,setWarning] = useState('')
  const text = draft ?? value ?? ''
  const invalid = text !== '' && parseTC(text) === null
  function commit() {
    if (invalid || draft === undefined) return
    if (text !== (value ?? '')) save(text || undefined)
    setDraft(undefined)
  }
  return <div className="cue-tc">
    <input aria-label={'Q'+number+' timecode'} placeholder="HH:MM:SS:FF" value={text} aria-invalid={invalid}
      onChange={e=>{ setWarning(''); setDraft(e.target.value) }}
      onBlur={commit} onKeyDown={e=>{
        if (e.key==='Enter') e.currentTarget.blur()
        if (e.key==='Escape') { setDraft(undefined); setWarning('') }
      }}/>
    <button type="button" title="Stamp current timecode" aria-label={'Stamp Q'+number} onClick={()=>{
      const tc = sharedTC()
      if (!tc || !(tc.running || ['Located','Paused'].includes(tc.status))) return setWarning('No active MTC')
      setWarning('')
      setDraft(undefined)
      save(formatTC(tc.frame))
    }}>Stamp</button>
    {(invalid || warning) && <small>{invalid?'HH:MM:SS:FF · FF 00–24':warning}</small>}
  </div>
}
