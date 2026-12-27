import { parseTC, type SharedTC } from './Mtc25'

export type TCCue = {id:string; frame:number}
export function timedCues(marks: {id:string; timecode?:string}[]) {
  return marks.flatMap(mark=>{
    const frame = mark.timecode ? parseTC(mark.timecode) : null
    return frame === null ? [] : [{id:mark.id,frame}]
  }).sort((a,b)=>a.frame-b.frame)
}

export class TimecodeCalls {
  private last?: number
  private seen = new Map<string,number>()
  private armed?: TCCue
  private previousPosition?: number

  skipWindow(tc:SharedTC|undefined,cues:TCCue[],seconds:number) {
    if(!tc?.running)return
    for(const cue of cues)if(cue.frame>=tc.frame && cue.frame-tc.frame<=seconds*25)this.seen.set(cue.id,cue.frame)
  }

  disarm() {
    this.armed = undefined
    this.last = undefined
  }

  tick(tc: SharedTC | undefined, cues:TCCue[], seconds:number, follow:boolean, current:string|null) {
    if (!tc?.running) {
      this.disarm()
      return
    }
    const frame = tc.frame
    const previous = this.previousPosition
    this.previousPosition = frame
    const last = this.last
    this.last = frame
    const continuous = last !== undefined && frame >= last && frame-last <= 3
    if (!continuous) {
      this.armed = undefined
      for (const cue of cues) if (frame < cue.frame - seconds*25 ||
        (previous !== undefined && previous >= cue.frame && frame < cue.frame)) this.seen.delete(cue.id)
    }
    const armed = this.armed
    if (armed && (current !== armed.id || !cues.some(c=>c.id===armed.id && c.frame===armed.frame))) {
      this.armed = undefined
    }
    if (this.armed && frame >= this.armed.frame) {
      const cue = this.armed
      this.armed = undefined
      if (follow && continuous && last < cue.frame) return {action:'go',id:cue.id} as const
    }
    if (current !== null) {
      const manual = current && cues.find(c=>c.id===current)
      if (manual) this.seen.set(manual.id,manual.frame)
      return
    }
    const next = cues.find(c=>c.frame > frame && c.frame-frame <= seconds*25 && this.seen.get(c.id)!==c.frame)
    if (!next) return
    this.armed = next
    this.seen.set(next.id,next.frame)
    return {action:'standby',id:next.id} as const
  }
}
