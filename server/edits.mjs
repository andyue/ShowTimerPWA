// Only a live, authenticated Master may open the gate. Nothing is persisted.
const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
const tags = value => Array.isArray(value) && value.length <= 32 && value.every(id)
const time = value => Number.isInteger(value) && value >= 0 && value < 360000000
function fields(v) {
  return v && typeof v.note === 'string' && v.note.length <= 12000 && time(v.seconds) &&
    tags(v.tags) && typeof v.tc === 'string' && (!v.tc || /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d:([01]\d|2[0-4])$/.test(v.tc))
}
export function validEdit(op) {
  if (!op || typeof op !== 'object' || Array.isArray(op)) return false
  if (op.kind === 'add') return tags(op.tags) && time(op.seconds) && (op.segment === '' || id(op.segment))
  if (!id(op.id)) return false
  if (op.kind === 'move') return id(op.target) && op.target !== op.id
  return fields(op.base) && (op.kind === 'delete' || (op.kind === 'change' && fields(op.next)))
}

export function revoke(room, send) {
  room.editKey = null
  for (const peer of room.viewers) {
    peer.request = null
    send(peer,{type:'edit-access',key:null})
  }
}

export function relay(room, ws, message, send, bytes) {
  if (message.type === 'edit-access') {
    if (room.host !== ws) return
    revoke(room,send)
    if (id(message.key) && !room.handoff) {
      room.editKey = message.key
      for (const peer of room.viewers) send(peer,{type:'edit-access',key:room.editKey})
    }
    send(ws,{type:'edit-access',key:room.editKey})
    return
  }
  if (message.type === 'edit-result') {
    if (room.host !== ws || !room.editKey || message.key !== room.editKey) return
    for (const peer of room.viewers) {
      if (peer.actor !== message.actor || peer.request?.seq !== message.seq) continue
      peer.request = null
      send(peer,{type:'edit-result',seq:message.seq,ok:message.ok===true})
      break
    }
    return
  }
  const seq = message.seq
  if (!room.viewers.has(ws) || !room.editKey || room.editKey !== message.key || room.host?.readyState !== 1 ||
      bytes > 100000 || !Number.isSafeInteger(seq) || seq <= ws.lastSeq ||
      (ws.request && Date.now()-ws.request.at < 12000) || !validEdit(message.op) || room.host.bufferedAmount > 262144) {
    return send(ws,{type:'edit-result',seq:Number.isSafeInteger(seq)?seq:0,ok:false})
  }
  ws.request = {seq,at:Date.now()}
  ws.lastSeq = seq
  send(room.host,{type:'edit',actor:ws.actor,key:room.editKey,seq,op:message.op})
}
