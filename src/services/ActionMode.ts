import { useSyncExternalStore } from 'react'
import { storageKey } from './BuildEnvironment'

export type ActionMode = 'click' | 'slide'
const key = storageKey('showtimer-action-mode')
function readMode(): ActionMode {
  try { return localStorage.getItem(key) === 'slide' ? 'slide' : 'click' }
  catch { return 'click' }
}
let mode = readMode()
const listeners = new Set<() => void>()
function notify() { for (const listener of listeners) listener() }
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
window.addEventListener('storage', event => {
  if (event.key === key || event.key === null) { mode = readMode(); notify() }
})
export function setActionMode(value: ActionMode) {
  mode = value
  try { localStorage.setItem(key, value) } catch { /* Keep the preference for this session. */ }
  notify()
}
export function useActionMode() {
  return useSyncExternalStore(subscribe, () => mode, () => 'click' as ActionMode)
}
