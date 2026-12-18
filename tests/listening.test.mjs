import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { allListening, hearsAttention, readListening } from '../server/listening.mjs'
import { broadcastNotifications } from '../server/push.mjs'
import { createSyncServer, validSnapshot } from '../server/sync.mjs'
const groups = (...tagIds) => ({ mode: 'groups', tagIds, untagged: false })
const cue = (id, tagIds) => ({ phase: 'active', target: 'cue', cueMarkId: id, tagIds })
const snapshot = { projectName: 'Routing', segment: null, status: 'idle', elapsedMs: 0, pausedMs: 0, currentPauseMs: 0, capturedAtMs: Date.now(), nextSegmentName: '' }

test('shared routing: OR selection, all, empty, untagged, deleted groups and universal clock', () => {
  assert.equal(hearsAttention(groups('lights', 'sound'), cue('q', ['sound'])), true)
  assert.equal(hearsAttention(groups('lights'), cue('q', ['sound'])), false)
  assert.equal(hearsAttention(allListening, cue('q', [])), true)
  assert.equal(hearsAttention(groups(), cue('q', [])), false)
  assert.equal(hearsAttention({ ...groups(), untagged: true }, cue('q', [])), true)
  assert.equal(hearsAttention(groups('deleted'), cue('q', ['sound'])), false)
  for (const phase of ['active', 'complete']) {
    assert.equal(hearsAttention(groups(), { phase, target: 'screen', cueMarkId: 'q', tagIds: ['sound'] }), true)
  }
  assert.equal(hearsAttention(groups('lights'), cue('q', ['lights']), { cueMarks: [{ id: 'q', tagIds: ['sound'] }] }), true)
  assert.equal(hearsAttention(groups('lights'), { cueMarkId: 'missing' }, snapshot), false)
  assert.equal(readListening({ ...groups(), tagIds: ['x'.repeat(201)] }), null)
  assert.equal(validSnapshot({ ...snapshot, attention: { ...cue('q', []), tagIds: 'bad' } }), false)
})

test('background routing clears the old audience on Q switch, deduplicates, and clock clears everyone', () => {
  const lights = { ...snapshot, attention: cue('q1', ['lights']) }
  const sound = { ...snapshot, attention: cue('q2', ['sound']) }
  assert.deepEqual(broadcastNotifications(snapshot, lights, groups('sound')), [])
  assert.equal(broadcastNotifications(snapshot, lights, groups('lights'))[0].body, 'Q Alarm started.')
  assert.deepEqual(broadcastNotifications(lights, lights, allListening), [])
  assert.equal(broadcastNotifications(lights, sound, groups('lights'))[0].body, 'Q Alarm cleared.')
  assert.equal(broadcastNotifications(lights, sound, groups('sound'))[0].body, 'Q Alarm started.')
  const done = { ...sound, attention: { ...sound.attention, phase: 'complete' } }
  assert.deepEqual(broadcastNotifications(sound, done, groups('lights')), [])
  assert.equal(broadcastNotifications(sound, done, groups('sound'))[0].body, 'Q Alarm cleared.')
  const clockClear = { ...done, attention: { ...done.attention, target: 'screen' } }
  assert.equal(broadcastNotifications(sound, clockClear, groups())[0].body, 'Q Alarm cleared.')
})

function response(ws, type) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { ws.off('message', listener); reject(Error('timeout '+type)) }, 3000)
    const listener = raw => { const m=JSON.parse(raw); if(m.type===type){ clearTimeout(timeout); ws.off('message',listener); resolve(m) } }
    ws.on('message',listener)
  })
}
async function request(ws, value, type) { const pending=response(ws,type); ws.send(JSON.stringify(value)); return pending }

test('offline push subscriptions retain independent groups across restart; updates acknowledge saved settings', async () => {
  const directory=mkdtempSync(join(tmpdir(),'showtimer-listening-'))
  const notices=[]
  const options={port:0,dataFile:join(directory,'rooms.json'),push:{publicKey:'test',send:async(s,n)=>notices.push({endpoint:s.endpoint,body:n.body})}}
  let service=createSyncServer(options)
  const origin='https://andyue.github.io'
  const connect=async()=>{const ws=new WebSocket(`ws://127.0.0.1:${service.http.address().port}`,{origin});await once(ws,'open');return ws}
  try {
    await once(service.http,'listening')
    let host=await connect()
    const room=await request(host,{type:'create'},'created')
    assert.ok(room.capabilities.includes('push-groups-v1'))
    const keys={p256dh:Buffer.concat([Buffer.from([4]),Buffer.alloc(64)]).toString('base64url'),auth:Buffer.alloc(16).toString('base64url')}
    const subscriptions=[]
    for(const [name,listening] of [['lights',groups('lights')],['sound',groups('sound')],['both',groups('lights','sound')],['all',allListening]]) {
      const viewer=await connect();await request(viewer,{type:'join',id:room.id,token:room.viewerToken},'joined')
      const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/'+name,keys};subscriptions.push(subscription)
      const ack=await request(viewer,{type:'push-subscribe',subscription,listening,link:origin+'/#'+new URLSearchParams({watch:room.id,token:room.viewerToken})},'push-status')
      assert.deepEqual(ack.listening,listening)
      viewer.close()
    }
    await service.close();service=createSyncServer(options);await once(service.http,'listening')
    host=await connect();await request(host,{type:'join',id:room.id,token:room.hostToken},'joined')
    const publish=async attention=>request(host,{type:'publish',snapshot:{...snapshot,attention}},'published')
    await publish(cue('q1',['lights']))
    assert.deepEqual(notices.map(n=>n.endpoint.split('/').at(-1)).sort(),['all','both','lights'])
    notices.length=0
    await publish({phase:'active',target:'screen'})
    assert.equal(notices.length,4)
    notices.length=0
    await publish({phase:'complete',target:'screen'})
    assert.equal(notices.length,4)
    const viewer=await connect();await request(viewer,{type:'join',id:room.id,token:room.viewerToken},'joined')
    const subscription=subscriptions[0]
    const ack=await request(viewer,{type:'push-preferences',subscription,listening:groups('sound')},'push-status')
    assert.deepEqual(ack.listening,groups('sound'))
    await request(viewer,{type:'push-preferences',subscription,listening:{mode:'broken'}},'push-error')
    assert.deepEqual((await request(viewer,{type:'push-status',subscription},'push-status')).listening,groups('sound'))
    notices.length=0
    await publish(cue('q2',['lights']))
    assert.deepEqual(notices.map(n=>n.endpoint.split('/').at(-1)).sort(),['all','both'])
  } finally { await service.close();rmSync(directory,{recursive:true,force:true}) }
})
