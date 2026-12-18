import { useCallback, useState } from 'react'
import { storageKey } from './BuildEnvironment'
import { allListening, readListening, type Listening } from '../../server/listening.mjs'

export function useListening(scope: string) {
  const key = storageKey(`showtimer-listening:${scope}`)
  const [preference, setPreference] = useState<Listening>(() => {
    try { return readListening(JSON.parse(localStorage.getItem(key) || 'null')) ?? allListening }
    catch { return allListening }
  })
  const save = useCallback((value: Listening) => {
    setPreference(value)
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* Remains active for this page. */ }
  }, [key])
  return [preference, save] as const
}
