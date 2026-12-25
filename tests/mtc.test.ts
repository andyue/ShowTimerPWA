import test from 'node:test'
import assert from 'node:assert/strict'
import { Decoder, locate, quarter, parseTC, formatTC } from '../src/services/Mtc25'

test('25 fps full frame locate and forward quarter frames', () => {
  const decoder = new Decoder()
  const f = parseTC('01:02:03:24')!
  assert.deepEqual(locate(f), [240,127,127,1,1,33,2,3,24,247])
  assert.equal(decoder.read(locate(f)),f)
  const bytes = [8,17,35,48,66,80,97,114]
  bytes.forEach((byte,i)=>{
    assert.deepEqual(quarter(f,i),[241,byte])
    assert.equal(decoder.read([241,byte]),i===7?f+2:undefined)
  })
  assert.equal(formatTC(f+2),'01:02:04:01')
})
test('reject wrong rate, missing parts, invalid labels and wrap at midnight',()=>{
  const decoder = new Decoder()
  assert.equal(parseTC('00:00:00:25'),null)
  assert.equal(parseTC('24:00:00:00'),null)
  assert.equal(decoder.read([240,127,127,1,1,96,0,0,0,247]),null)
  for(const i of [0,1,3,4,5,6,7]) assert.equal(decoder.read(quarter(0,i)),undefined)
  for(let i=0;i<8;i++) assert.equal(decoder.read(quarter(2159999,i)),i===7?1:undefined)
})

import { projectTC, optionalTC } from '../src/services/Mtc25'
test('optional stamps, hold, midnight rollover and stale broadcast',()=>{
  assert.equal(optionalTC(''),undefined)
  assert.throws(()=>optionalTC('00:00:00:25'))
  const tc = {mode:'IN' as const,frame:2159999,running:true,status:'Locked'}
  assert.equal(projectTC(tc,40),'00:00:00:00')
  assert.equal(projectTC({...tc,running:false},400),'23:59:59:24')
  assert.equal(projectTC(tc,7000),'Sync lost')
})
