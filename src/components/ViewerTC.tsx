import { useEffect, useState } from 'react'
import { projectTC, type SharedTC } from '../services/Mtc25'

export default function ViewerTC({tc, captured, offset, online}: {
  tc: SharedTC; captured: number; offset: number; online: boolean
}) {
  const [now,setNow] = useState(Date.now)
  useEffect(()=>{
    if (!online) return
    const timer = window.setInterval(()=>setNow(Date.now()),tc.running ? 40 : 500)
    return ()=>window.clearInterval(timer)
  },[tc.running,online])
  const label = projectTC(tc, Math.max(now,captured-offset) + offset - captured)
  if (!label) return null
  return <div className="viewer-tc">MTC {tc.mode} · {online && label !== 'Sync lost'
    ? <><strong>{label}</strong> · {tc.status}</> : 'Sync lost'}</div>
}
