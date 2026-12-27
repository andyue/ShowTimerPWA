import test from 'node:test'
import assert from 'node:assert/strict'
import {EditHistory} from '../src/services/EditHistory'
import {createShowProject} from '../src/models/ShowProject'
import {createAct} from '../src/models/ShowSegment'
import {applyEdit,fields} from '../src/services/CueEdits'
import type {TimerRunState} from '../src/stores/useShowTimerStore'

test('history groups typing, clears redo, caps entries and preserves unrelated data',()=>{
  const h=new EditHistory()
  const a=createShowProject('a')
  const b={...a,projectName:'ab'},c={...a,projectName:'abc'}
  h.record(a,b,'Master','name')
  h.record(b,c,'Master','name')
  assert.equal(h.undo.length,1)
  const marker=[]
  h.apply('undo',c,false,p=>marker.push(p.projectName))
  assert.deepEqual(marker,['a'])
  h.record(a,{...a,segments:[createAct('One')]})
  assert.equal(h.redo.length,0)
  assert.equal(h.available('undo',true),'')
  for(let i=0;i<120;i++)h.record(a,b)
  assert.equal(h.undo.length,100)
  h.clear()
  assert.equal(h.undo.length,0)
})
test('two editors merge separate fields but stale writes and stale deletes are rejected',()=>{
  const show=createShowProject()
  show.segments.push(createAct('Act'))
  const run={status:'running',currentSegmentIndex:0,startedAtMs:1000,pauses:[]} as unknown as TimerRunState
  const op={kind:'add' as const,segment:show.segments[0].id,tags:[],seconds:3}
  assert.equal(applyEdit(show,run,op,20000),show)
  const one=applyEdit(show,run,op,4500)
  const mark=one.cueMarks[0]
  assert.equal(mark.elapsedSeconds,3)
  const base=fields(mark)
  const init={kind:'change' as const,base,id:mark.id}
  const two=applyEdit(one,run,{...init,next:{...base,note:'Sound'}},5000)
  const three=applyEdit(two,run,{...init,next:{...base,tc:'01:00:00:24'}},5100)
  assert.equal(three.cueMarks[0].note,'Sound')
  assert.equal(three.cueMarks[0].timecode,'01:00:00:24')
  assert.equal(applyEdit(three,run,{...init,next:{...base,note:'Lights'}},5200),three)
  assert.equal(applyEdit(three,run,{kind:'delete',base,id:mark.id},5300),three)
})
