import {projectSnapshot} from '../services/Broadcast'
import {ClientEditor,type Editor} from './ClientEditor'
import {useState,useEffectEvent} from 'react'
import type { AttentionEvent } from '../services/Attention'
import FitTime from './FitTime'
import { TagChoices } from './CueTags'
import { matchesTags, cueRowBackground, type CueTag } from '../services/CueTags'
import { memo, useEffect, useRef } from 'react'
import type { CueMark } from '../models/CueMark'
import { formatTimerSeconds } from '../services/TimerEngine'

const emptyMarks: CueMark[] = []
const emptyTags: CueTag[] = []

export default memo(function ViewerQMarks({ editor, marks: receivedMarks, tags = emptyTags, filter, setFilter, reminder }: { editor?:Editor; reminder?: AttentionEvent | null; marks?: CueMark[]; tags?: CueTag[]; filter: string[]; setFilter?: (ids: string[]) => void }) {
  const [draft,setDraft]=useState<{mark:CueMark;number:number}|null>(null)
  const [space,setSpace]=useState(false)
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const dragged=useRef('')
  const editable=editor?.enabled
  async function run(command:Promise<boolean>){
    setBusy(true)
    setNotice(await command?'':'Not saved · Check connection and retry')
    setBusy(false)
  }
  function move(id:string,target?:string){
    if(editor?.enabled && target && id && target!==id)void run(editor.submit({kind:'move',id,target}))
  }
  const marks = receivedMarks ?? emptyMarks
  const effectiveFilter = filter.filter(id => id === 'untagged' || tags.some(tag => tag.id === id))
  const visible = marks.map((mark, index) => ({ mark, index })).filter(({ mark }) => (mark.id === reminder?.cueMarkId || matchesTags(mark, effectiveFilter, tags)))
  const handleSpace=useEffectEvent((event:KeyboardEvent)=>{
    if(!editor?.enabled||!space||draft||event.code!=='Space'||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||document.hidden)return
    if(event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('textarea,input,select,dialog,[role=dialog]')))return
    event.preventDefault()
    if(!event.repeat && !busy)void run(addAtPlayhead(editor,effectiveFilter))
  })
  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>handleSpace(event)
    window.addEventListener('keydown',onKey,true)
    return ()=>window.removeEventListener('keydown',onKey,true)
  },[])
  const initialized = useRef(false)
  const scrollArea = useRef<HTMLDivElement>(null)
  const previousIds = useRef(new Set<string>())
  useEffect(() => {
    if (receivedMarks === undefined) return
    const added = marks.filter(mark => !previousIds.current.has(mark.id))
    previousIds.current = new Set(marks.map(mark => mark.id))
    if (!initialized.current) {
      initialized.current = true
      if (scrollArea.current) scrollArea.current.scrollTop = 0
      return
    }
    const latest = added.reduce<CueMark | undefined>((last, mark) => !last || Date.parse(mark.createdAt) >= Date.parse(last.createdAt) ? mark : last, undefined)
    if (latest && scrollArea.current) {
      const row = Array.from(scrollArea.current.querySelectorAll<HTMLElement>('[data-mark-id]')).find(row => row.dataset.markId === latest.id)
      if (row) {
        const area = scrollArea.current
        const headerHeight = area.querySelector('thead')?.getBoundingClientRect().height ?? 48
        area.scrollTop += row.getBoundingClientRect().top - area.getBoundingClientRect().top - headerHeight
      }
    }
  }, [marks, receivedMarks])

  useEffect(() => {
    const area = scrollArea.current
    if (!area || !reminder) return
    const row = Array.from(area.querySelectorAll<HTMLElement>('[data-mark-id]')).find(row => row.dataset.markId === reminder.cueMarkId)
    if (row) area.scrollTop += row.getBoundingClientRect().top - area.getBoundingClientRect().top - (area.querySelector('thead')?.getBoundingClientRect().height ?? 48)
  }, [reminder])

  return <section className="viewer-marks" aria-label={editable?'Shared Q Marks':'Read-only Q Marks'}>
    <header><h2>Q Marks</h2>
      {editor?.enabled && <button className="client-space" aria-pressed={space} onClick={()=>setSpace(!space)}>Space {space?'ON':'OFF'}</button>}
      {editor?.enabled && <button className="client-add" disabled={busy} onClick={()=>run(addAtPlayhead(editor,effectiveFilter))}>Add Mark</button>}<span>{marks.length} marks</span></header>
    {notice && <small role="alert">{notice}</small>}
    {draft && editor && <ClientEditor editor={editor} mark={draft.mark} number={draft.number} close={()=>setDraft(null)}/>}
    {setFilter && <div className="mark-filter" aria-label="Q Mark filter"><TagChoices tags={tags} selected={effectiveFilter} onChange={setFilter} filter /></div>}
    <div className="viewer-marks-scroll" ref={scrollArea}>
      <table className="viewer-marks-table">
        <thead><tr><th scope="col">M</th><th scope="col">Time</th><th scope="col">Act</th><th scope="col">Note</th></tr></thead>
        <tbody>{visible.length === 0 ? <tr><td colSpan={4} className="viewer-marks-empty">No matching Q Marks</td></tr> : visible.map(({ mark, index }) =>
          <tr className={mark.id === reminder?.cueMarkId ? "cue-reminder-row" : undefined} key={mark.id === reminder?.cueMarkId ? `${mark.id}:${reminder.id}` : mark.id} data-mark-id={mark.id}
            onDragOver={e=>{if(editable && dragged.current)e.preventDefault()}}
            onDrop={e=>{e.preventDefault();move(dragged.current,mark.id);dragged.current=''}}
            style={{ backgroundImage: cueRowBackground(mark, tags) }}>
            <td>{index + 1}</td>
            <td className="viewer-mark-time"><FitTime>{!mark.segmentId && mark.segmentName === 'Note' ? '—' : formatTimerSeconds(mark.elapsedSeconds)}</FitTime></td>
            <td>{mark.segmentName}</td>
            <td className="viewer-mark-note">{typeof mark.timecode === 'string' && <strong className="cue-stamp">TC {mark.timecode}</strong>}{mark.note || <span className="viewer-mark-placeholder">Q{index + 1}</span>}
            {editable && <div className="client-row-actions">
              <button type="button" aria-label={'Edit Q'+(index+1)} onClick={()=>setDraft({mark,number:index+1})}>Edit</button>
              <button type="button" aria-label={'Move Q'+(index+1)+' up'} disabled={!index||busy} onClick={()=>move(mark.id,marks[index-1]?.id)}>↑</button>
              <button type="button" aria-label={'Move Q'+(index+1)+' down'} disabled={index===marks.length-1||busy} onClick={()=>move(mark.id,marks[index+1]?.id)}>↓</button>
              <button draggable type="button" aria-label={'Drag Q'+(index+1)} onDragStart={e=>{dragged.current=mark.id;e.dataTransfer.setData('text/plain',mark.id)}} onDragEnd={()=>{dragged.current=''}}>⠿</button>
            </div>}</td>
          </tr>,
        )}</tbody>
      </table>
    </div>
  </section>
})

function addAtPlayhead(editor:Editor,filter:string[]) {
  const s=editor.show
  const active=s.status==='running'||s.status==='paused'
  const seconds=active?Math.floor(projectSnapshot(s,Date.now()+editor.offset).elapsedMs/1000):0
  return editor.submit({kind:'add',segment:active?s.segment?.id??'':'',seconds,tags:filter.filter(id=>id!=='untagged')})
}
