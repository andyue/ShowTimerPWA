// Shared by the browser and the sync server. Missing legacy settings mean all.
export const allListening = { mode: 'all', tagIds: [], untagged: false }
export function readListening(value) {
  if (value === undefined) return { ...allListening, tagIds: [] }
  if (!value || !['all', 'groups'].includes(value.mode) || !Array.isArray(value.tagIds) ||
      value.tagIds.length > 32 || value.tagIds.some(id => typeof id !== 'string' || !id || id.length > 200) ||
      typeof value.untagged !== 'boolean') return null
  return value.mode === 'all' ? { ...allListening, tagIds: [] } :
    { mode: 'groups', tagIds: [...new Set(value.tagIds)], untagged: value.untagged }
}
export function hearsAttention(preference, attention, snapshot) {
  if (!attention) return false
  if (attention.target === 'screen' || !attention.cueMarkId) return true
  const selected = readListening(preference)
  if (!selected) return false
  if (selected.mode === 'all') return true
  // New masters freeze membership when the alarm starts, including its clear.
  const mark = snapshot?.cueMarks?.find(mark => mark.id === attention.cueMarkId)
  const ids = Array.isArray(attention.tagIds) ? attention.tagIds : mark ?
    (mark.tagIds ?? []).filter(id => snapshot?.cueTags?.some(tag => tag.id === id)) : null
  if (!ids) return false
  return ids.length ? ids.some(id => selected.tagIds.includes(id)) : selected.untagged
}
