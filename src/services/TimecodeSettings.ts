import { storageKey } from './BuildEnvironment'
import { useSyncExternalStore } from 'react'

const key = storageKey('showtimer-precall')
function initialSeconds() {
  try {
    const n = Number(localStorage.getItem(key))
    if (Number.isInteger(n) && n > 0 && n < 86400) return n
  } catch { /* session only */ }
  return 45
}
let settings = {seconds:initialSeconds(),follow:false}
const listeners = new Set<()=>void>()
function subscribe(fn:()=>void) {
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
export function setTCSettings(change:Partial<typeof settings>) {
  settings = {...settings,...change}
  try { localStorage.setItem(key,String(settings.seconds)) } catch { /* session only */ }
  listeners.forEach(fn=>fn())
}
export function getTCSettings() { return settings }
export function useTCSettings() { return useSyncExternalStore(subscribe,getTCSettings) }
