import type { Listening } from '../../server/listening.mjs'
import type { CueTag } from '../services/CueTags'

export default function ListeningControls({ preference, tags = [], onChange, disabled = false }: {
  preference: Listening; tags?: CueTag[]; onChange: (value: Listening) => void; disabled?: boolean
}) {
  const missing = preference.tagIds.filter(id => !tags.some(tag => tag.id === id)).length
  function toggle(id: string) {
    const ids = preference.mode === 'all' ? [] : preference.tagIds
    onChange({ mode: 'groups', tagIds: ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id], untagged: preference.mode === 'groups' && preference.untagged })
  }
  return <fieldset className="listening-controls" disabled={disabled}>
    <legend>Listen to Q groups</legend>
    <div className="listening-strip">
    <button type="button" className="tag-chip" aria-pressed={preference.mode === 'all'} onClick={() => onChange({ mode: 'all', tagIds: [], untagged: false })}>Listen to all</button>
    <div className="listening-options">
      {tags.map(tag => <label key={tag.id}><input type="checkbox" checked={preference.mode === 'groups' && preference.tagIds.includes(tag.id)} onChange={() => toggle(tag.id)} /><i style={{ background: tag.color }} />{tag.name}</label>)}
      <label><input type="checkbox" checked={preference.mode === 'groups' && preference.untagged} onChange={() => onChange({ mode: 'groups', tagIds: preference.mode === 'groups' ? preference.tagIds : [], untagged: preference.mode === 'all' || !preference.untagged })} />Untagged</label>
    </div>
    </div>
    <small>Master clock reminders always reach everyone. Q list filtering is separate.</small>
    {preference.mode === 'groups' && !preference.tagIds.length && !preference.untagged && <small role="status">No Q groups selected. Master clock reminders remain on.</small>}
    {!!missing && <small role="status">{missing} selected group(s) are no longer in this show. Review your selection.</small>}
  </fieldset>
}
