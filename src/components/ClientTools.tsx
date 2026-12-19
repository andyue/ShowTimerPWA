import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CueTag } from '../services/CueTags'
import { TagChoices } from './CueTags'

interface Props {
  tags?: CueTag[]
  filter: string[]
  setFilter: (ids: string[]) => void
  transparency: number
  onTransparency: (value: number) => void
  alarm: boolean
  children: ReactNode
}

export default function ClientTools({ tags = [], filter, setFilter, transparency, onTransparency, alarm, children }: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const visible = open && !alarm
  const hideButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (visible) hideButton.current?.focus({ preventScroll: true })
  }, [visible])
  const selected = filter.filter(id => id === 'untagged' || tags.some(tag => tag.id === id))
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  return <>
    <button ref={trigger} className="client-tools-toggle" type="button" disabled={alarm}
      aria-expanded={visible} aria-controls="client-tools" onClick={() => setOpen(true)}>Tools</button>
    {visible && <button type="button" className="client-tools-shade" tabIndex={-1} aria-label="Close Tools" onClick={close} />}
    <aside id="client-tools" className="client-tools" aria-label="Tools" hidden={!visible}
      onKeyDown={event => { if (event.key === 'Escape') close() }}>
      <header><h1>Tools</h1><button ref={hideButton} type="button" onClick={close}>Hide</button></header>
      <div className="client-tools-body">
        <section>
          <label htmlFor="alarm-transparency">Q Alarm transparency <output>{transparency}%</output></label>
          <input id="alarm-transparency" type="range" min="0" max="100" step="1"
            value={transparency} aria-valuetext={transparency + '%'} onChange={event => onTransparency(event.currentTarget.valueAsNumber)} />
          <div className="client-range-ends"><small>Black</small><small>Clear</small></div>
        </section>
        {children}
        <section aria-label="Q Mark filter">
          <h2>Show in Q List</h2>
          <TagChoices tags={tags} selected={selected} onChange={setFilter} filter />
        </section>
      </div>
    </aside>
  </>
}
