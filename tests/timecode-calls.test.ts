import test from 'node:test'
import assert from 'node:assert/strict'
import { TimecodeCalls, timedCues } from '../src/services/TimecodeCalls'

const cues = timedCues([{id:'none'},{id:'q',timecode:'00:01:00:00'}])
function tc(frame:number) { return {frame,mode:'IN' as const,running:true,status:'Locked'} }
test('45 second window, once only, GO opt-in, 2-frame MTC crossing',()=>{
  for (const follow of [true,false]) {
    const calls = new TimecodeCalls()
    assert.equal(calls.tick(tc(374),cues,45,follow,null),undefined)
    assert.deepEqual(calls.tick(tc(375),cues,45,follow,null),{action:'standby',id:'q'})
    for(let n=377;n<1500;n+=2) assert.equal(calls.tick(tc(n),cues,45,follow,'q'),undefined)
    assert.deepEqual(calls.tick(tc(1501),cues,45,follow,'q'),follow?{action:'go',id:'q'}:undefined)
    assert.equal(calls.tick(tc(1502),cues,45,follow,'q'),undefined)
  }
})
test('jump, disconnect and manual standby cannot trigger GO',()=>{
  for(const kind of ['seek','lost','manual']) {
    const calls = new TimecodeCalls()
    calls.tick(tc(kind==='seek'?1200:1499),cues,45,true,kind==='manual'?'q':null)
    if(kind==='lost') calls.tick(undefined,cues,45,true,'q')
    assert.equal(calls.tick(tc(1500),cues,45,true,'q'),undefined)
  }
})
test('manual GO suppresses duplicate calls and earlier playback rearms',()=>{
  const calls = new TimecodeCalls()
  assert.equal(calls.tick(tc(1475),cues,1,true,null)?.action,'standby')
  assert.equal(calls.tick(tc(1476),cues,1,true,null),undefined)
  calls.tick(tc(1400),cues,1,true,null)
  assert.equal(calls.tick(tc(1475),cues,1,true,null)?.action,'standby')
})
test('replay starting within precall window can call again after passing cue',()=>{
  const calls = new TimecodeCalls()
  calls.tick(tc(1498),cues,45,true,null)
  calls.tick(tc(1500),cues,45,true,'q')
  calls.tick(undefined,cues,45,true,null)
  assert.equal(calls.tick(tc(1450),cues,45,true,null)?.action,'standby')
})

import { createShowProject } from '../src/models/ShowProject'
import { createAct } from '../src/models/ShowSegment'
import { exportProjectToCsv, importProjectFromCsv } from '../src/services/ExcelExporter'
import { validateShowProject } from '../src/services/JsonProjectService'

test('show file and CSV retain precall and follow, legacy files default to 45 and off',()=>{
  const show = createShowProject('Music')
  show.segments.push(createAct('Act 1'))
  show.timecodeSettings = {seconds:17,follow:true}
  const csv = exportProjectToCsv(show)
  assert.deepEqual(importProjectFromCsv(csv).timecodeSettings,show.timecodeSettings)
  assert.deepEqual(validateShowProject(JSON.parse(JSON.stringify(show))).timecodeSettings,show.timecodeSettings)
  assert.throws(()=>importProjectFromCsv(csv.replace('ON','MAYBE')))
  const legacy = csv.split('\r\n').filter(row=>!row.includes('Standby TC')&&!row.includes('GO follow TC')).join('\r\n')
  assert.deepEqual(importProjectFromCsv(legacy).timecodeSettings,{seconds:45,follow:false})
})
