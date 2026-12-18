export interface PersistentAttention {
  phase: 'active' | 'complete'
  target?: 'screen' | 'cue'
  tagIds?: string[]
  cueMarkId?: string
  note?: string
  until?: number
}
export function toggleAttention(current: PersistentAttention | null, target: 'screen' | 'cue', cueMarkId: string | undefined, note: string, now: number, tagIds: string[] = []): PersistentAttention {
  if (current?.phase === 'active' && (target === 'screen' || current.cueMarkId === cueMarkId)) {
    return { ...current, target, phase: 'complete', until: now + 4000 }
  }
  return { phase: 'active', target, ...(target === 'cue' ? { cueMarkId, note, tagIds: [...tagIds] } : {}) }
}
