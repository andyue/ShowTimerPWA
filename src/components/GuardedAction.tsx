import { useEffect, useRef, useState, type PointerEvent } from 'react'

import { useActionMode } from '../services/ActionMode'

interface Props {
  children: string
  className: string
  disabled?: boolean
  onClick: () => void
  type?: 'button'
  segmentType?: import('../models/ShowSegment').SegmentType
  confirmation?: string
}

export default function GuardedAction(props: Props) {
  const mode = useActionMode()
  return <ActionControl key={mode} {...props} slide={mode === 'slide'} />
}

function ActionControl({ children: label, className, disabled, onClick, confirmation, slide, segmentType }: Props & { slide: boolean }) {
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; start: number; distance: number } | null>(null)
  const [offset, setOffset] = useState(0)
  const executed = useRef(false)
  const cancel = () => { drag.current = null; setOffset(0) }
  useEffect(() => {
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', cancel)
    window.addEventListener('resize', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', cancel)
      window.removeEventListener('resize', cancel)
    }
  }, [])
  const execute = () => {
    if (disabled || executed.current) return
    executed.current = true
    onClick()
  }
  const confirm = () => {
    if (!disabled && window.confirm(confirmation ?? `Confirm ${label}?`)) execute()
  }
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (disabled || drag.current || !event.isPrimary || event.button !== 0) return
    const distance = (track.current?.clientWidth ?? 0) - event.currentTarget.offsetWidth - 12
    if (distance <= 0) return
    drag.current = { id: event.pointerId, start: event.clientX, distance }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    setOffset(Math.max(0, Math.min(active.distance, event.clientX - active.start)))
  }
  function finish(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    const complete = event.clientX - active.start >= active.distance * 0.95 &&
      Math.abs(event.clientY - event.currentTarget.getBoundingClientRect().top - event.currentTarget.offsetHeight / 2) < 60
    cancel()
    if (complete) execute()
  }
  if (!slide) return <button type="button" className={className} data-segment-type={segmentType} disabled={disabled} onClick={confirm}>{label}</button>
  return <div ref={track} data-segment-type={segmentType} className={`guarded-slide ${className}`} data-disabled={disabled || undefined}>
    <span className="guarded-slide-label">{label}<small>Slide fully right, then release</small></span>
    <button
      type="button" className="guarded-slide-thumb" aria-label={label}
      aria-description="Slide fully right and release. Keyboard and assistive activation opens a confirmation dialog."
      disabled={disabled} style={{ transform: `translateX(${offset}px)` }}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish}
      onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={event => { if (event.key === 'Escape') cancel() }}
      onClick={event => { if (event.detail === 0) confirm() }}
    >→</button>
  </div>
}
