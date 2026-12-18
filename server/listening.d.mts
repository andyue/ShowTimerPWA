export interface Listening { mode: 'all' | 'groups'; tagIds: string[]; untagged: boolean }
export const allListening: Listening
export function readListening(value: unknown): Listening | null
export function hearsAttention(preference: unknown, attention: { target?: string; cueMarkId?: string; tagIds?: string[] } | null | undefined, snapshot?: { cueMarks?: { id: string; tagIds?: string[] }[]; cueTags?: { id: string }[] } | null): boolean
