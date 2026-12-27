import type { ShowProject } from '../models/ShowProject'

const keys = ['projectName','segments','cueTags','cueMarks','timecodeSettings'] as const
type Changes = Partial<Pick<ShowProject,typeof keys[number]>>
type Entry = { before:Changes; after:Changes; label:string; group:string; at:number }
export class EditHistory {
  undo: Entry[] = []
  redo: Entry[] = []
  clear() { this.undo=[]; this.redo=[] }
  record(old:ShowProject, next:ShowProject, actor='Master', group='') {
    const changed = keys.filter(key=>old[key]!==next[key])
    if (!changed.length) return
    const select=(p:ShowProject)=>Object.fromEntries(changed.map(key=>[key,p[key]]))
    const count = next.cueMarks.length-old.cueMarks.length
    const action = count>0?'Add Mark':count<0?'Delete Mark':changed.includes('cueTags')?'Tags':
      changed.includes('cueMarks')?'Edit Q':changed.includes('segments')?'Segment':
      changed.includes('timecodeSettings')?'Timecode':'Show name'
    const at=Date.now()
    const last=this.undo.at(-1)
    if (group && last?.group===group && at-last.at < 1200 && !this.redo.length) {
      last.after=select(next)
      last.at=at
    } else {
      this.undo.push({before:select(old),after:select(next),label:actor+' · '+action,group,at})
      if(this.undo.length>100)this.undo.shift()
    }
    this.redo=[]
  }
  available(direction:'undo'|'redo',running:boolean) {
    const entry=this[direction].at(-1)
    return entry && !(entry.before.segments && running) ? entry.label : ''
  }
  apply(direction:'undo'|'redo',project:ShowProject,running:boolean,save:(next:ShowProject)=>void) {
    if(!this.available(direction,running))return
    const entry=this[direction].at(-1)!
    const changes=direction==='undo'?entry.before:entry.after
    save({...project,...changes,updatedAt:new Date().toISOString()})
    this[direction].pop()
    entry.group=''
    this[direction==='undo'?'redo':'undo'].push(entry)
  }
}
