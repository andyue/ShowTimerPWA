import {useEffect, useRef, useState} from 'react'
import type {CueMark} from '../models/CueMark'
import {fields,type Edit} from '../services/CueEdits'
import {type BroadcastSnapshot} from '../services/Broadcast'
import {formatTimerSeconds} from '../services/TimerEngine'
import {parseMarkTime} from '../services/MarkTime'
import {parseTC,projectTC} from '../services/Mtc25'
import {TagChoices} from './CueTags'

export interface Editor {
  enabled:boolean
  submit:(op:Edit)=>Promise<boolean>
  show:BroadcastSnapshot
  offset:number
}

export function ClientEditor({editor,mark,number,close}:{
  editor:Editor;mark:CueMark;number:number;close:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [note,setNote]=useState(mark.note)
  const [time,setTime]=useState(formatTimerSeconds(mark.elapsedSeconds))
  const [tags,setTags]=useState(mark.tagIds??[])
  const [tc,setTC]=useState(mark.timecode??'')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const latest=editor.show.cueMarks?.find(m=>m.id===mark.id)
  const changed=latest && JSON.stringify(fields(latest))!==JSON.stringify(fields(mark))
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  const disabled=busy || !editor.enabled || !latest
  async function send(op:Edit){
    if(disabled)return
    setBusy(true)
    if(await editor.submit(op))close()
    else {setError('Not saved. Check the latest version or connection. Your draft is still here.');setBusy(false)}
  }
  function stamp(){
    const source=editor.show.mtc
    const value=source && (source.running||['Located','Paused'].includes(source.status)) &&
      projectTC(source,Date.now()+editor.offset-editor.show.capturedAtMs)
    if(!value || parseTC(value)===null)return setError('No active timecode')
    setTC(value);setError('')
  }
  return <dialog className="client-editor" ref={dialog} aria-label="Edit Q Mark" onCancel={event=>{event.preventDefault();if(!busy)close()}}>
    <h2>Edit Q{number} · {mark.segmentName}</h2>
    <form onSubmit={e=>{
      e.preventDefault()
      const seconds=parseMarkTime(time)
      if(seconds===null || (tc && parseTC(tc)===null))return setError('Check time or TC (25 fps).')
      void send({kind:'change',id:mark.id,base:fields(mark),next:{note,tc,seconds,tags}})
    }}>
      <label>Note<textarea aria-label="Note" value={note} maxLength={12000} rows={4} onChange={e=>setNote(e.target.value)} /></label>
      {mark.segmentId && <label>Time<input value={time} onChange={e=>setTime(e.target.value)} /></label>}
      <div className="client-tc"><label>TC · 25 fps<input value={tc} placeholder="HH:MM:SS:FF" onChange={e=>setTC(e.target.value)} /></label>
      <button type="button" onClick={stamp} disabled={disabled}>Stamp</button></div>
      <TagChoices tags={editor.show.cueTags??[]} selected={tags} onChange={setTags}/>
      {changed && <p>Updated elsewhere. Current note: {latest.note || '—'} · {latest.timecode||'No TC'}</p>}
      {(!editor.enabled||!latest)&&<p role="status">{!latest?'Mark deleted':'Editing unavailable'} · Copy your draft before closing.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="editor-actions">
        <button type="button" disabled={disabled} className="remove-mark" onClick={()=>{
          if(confirm('Delete this Q Mark for everyone?'))void send({kind:'delete',id:mark.id,base:fields(mark)})
        }}>Delete</button>
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className="save-mark" disabled={disabled}>{busy?'Saving…':'Save'}</button>
      </div>
    </form>
  </dialog>
}
