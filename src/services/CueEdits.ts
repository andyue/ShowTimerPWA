import type {CueMark} from '../models/CueMark'
import type {ShowProject} from '../models/ShowProject'
import type {TimerRunState} from '../stores/useShowTimerStore'
import {moveCueMark,insertCueMark} from './CueMarkOrder'
import {getRunElapsedSeconds} from './TimerEngine'
import {parseTC} from './Mtc25'

export function fields(mark:CueMark){
  return {note:mark.note,tc:mark.timecode??'',seconds:mark.elapsedSeconds,tags:mark.tagIds??[]}
}
type Fields=ReturnType<typeof fields>
export type Edit =
  | {kind:'add';segment:string;seconds:number;tags:string[]}
  | {kind:'delete';id:string;base:Fields}
  | {kind:'move';id:string;target:string}
  | {kind:'change';id:string;base:Fields;next:Fields}

export function applyEdit(p:ShowProject,run:TimerRunState,op:Edit,now:number):ShowProject {
  const marks=p.cueMarks
  const tags=(ids:string[])=>ids.length<=32 && ids.every(id=>p.cueTags?.some(tag=>tag.id===id))
  if(op.kind==='add'){
    const active=run.status==='running'||run.status==='paused'
    const segment=active?p.segments[run.currentSegmentIndex]:undefined
    const elapsed=getRunElapsedSeconds(run,now)
    if(op.segment!==(segment?.id??'') || !tags(op.tags) || !Number.isInteger(op.seconds) ||
        op.seconds<0 || Math.abs(elapsed-op.seconds)>5)return p
    const number=marks.reduce((n,m)=>Math.max(n,Number(/^M(\d+)$/.exec(m.label)?.[1]??0)),0)+1
    return {...p,cueMarks:insertCueMark(marks,{
      id:crypto.randomUUID(),label:'M'+number,segmentId:segment?.id??'',segmentName:segment?.name??'Note',
      segmentOrder:segment?.order??0,segmentType:segment?.type??'act',tagIds:op.tags,note:'',
      elapsedSeconds:active?Math.min(op.seconds,elapsed):0,createdAt:new Date(now).toISOString(),
    })}
  }
  const mark=marks.find(m=>m.id===op.id)
  if(!mark)return p
  if(op.kind==='move'){
    if(!marks.some(m=>m.id===op.target)||op.target===mark.id)return p
    return {...p,cueMarks:moveCueMark(marks,op.id,op.target)}
  }
  const current=fields(mark)
  const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
  if(op.kind==='delete'){
    if(!same(current,op.base))return p
    return {...p,cueMarks:marks.filter(m=>m.id!==mark.id)}
  }
  if(op.kind!=='change')return p
  // Compare only fields actually edited. A simultaneous edit to another field survives.
  const merged={...current}
  for(const key of Object.keys(current) as (keyof Fields)[]){
    if(same(op.base[key],op.next[key]))continue
    if(!same(current[key],op.base[key]))return p
    Object.assign(merged,{[key]:op.next[key]})
  }
  if(!tags(merged.tags)||typeof merged.note!=='string'||merged.note.length>12000||
    !Number.isInteger(merged.seconds)||merged.seconds<0||merged.seconds>=360000000||
    (!mark.segmentId&&merged.seconds!==current.seconds)||
    (merged.tc && parseTC(merged.tc)===null))return p
  return {...p,cueMarks:marks.map(m=>m!==mark?m:{...m,note:merged.note,timecode:merged.tc||undefined,
    elapsedSeconds:merged.seconds,tagIds:[...new Set(merged.tags)]})}
}
