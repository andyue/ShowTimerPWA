import { Fragment, useEffect, useRef, useState, type PointerEvent } from 'react'
import ToolsPage from '../pages/ToolsPage'
import TimerPage from '../pages/TimerPage'
import QMarkPage from '../pages/QMarkPage'
import { storageKey } from '../services/BuildEnvironment'
import type { ToolLayout } from './ToolStack'

const names = ['Tools', 'Timer', 'Q Marks']
const columns = ['tools', 'timer', 'qmark']
const key = storageKey('showtimer-panes')
const minimum = 280

function readPanes() {
  const defaults = { weights: [21, 39.5, 39.5], closed: [false, false, false] }
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Array.isArray(saved?.weights) && saved.weights.length === 3 &&
        saved.weights.every((w: number) => Number.isFinite(w) && w > 0 && w <= 100) &&
        Array.isArray(saved.closed) && saved.closed.length === 3 &&
        saved.closed.every((v: unknown) => typeof v === 'boolean')) {
      return { weights: saved.weights as number[], closed: saved.closed as boolean[] }
    }
  } catch { /* Use defaults when storage is unavailable. */ }
  return defaults
}

export default function DesktopPanes({ layout }: { layout: ToolLayout }) {
  const [panes, setPanes] = useState(readPanes)
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; widths: number[]; pointer: number } | null>(null)
  const { closed, weights } = panes
  const pages = [<ToolsPage layout={layout} />, <TimerPage />, <QMarkPage />]

  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(panes)) } catch { /* Session only */ }
  }, [panes])

  function widths() {
    return Array.from(root.current!.querySelectorAll<HTMLElement>('.desktop-pane'),
      (pane, index) => closed[index] ? 0 : pane.getBoundingClientRect().width)
  }

  function resize(left: number, right: number, start: number[], dx: number) {
    const delta = Math.max(minimum - start[left], Math.min(start[right] - minimum, dx))
    const pixels = [...start]
    pixels[left] += delta
    pixels[right] -= delta
    const total = pixels.reduce((sum, width) => sum + width, 0)
    const available = weights.reduce((sum, weight, i) => closed[i] ? sum : sum + weight, 0)
    setPanes({ closed, weights: pixels.map((width, i) => closed[i] ? weights[i] : width / total * available) })
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, widths: widths(), pointer: event.pointerId }
  }

  return <div className="desktop-layout" ref={root}>
    {names.map((name, i) => {
      const next = closed.findIndex((hidden, j) => j > i && !hidden)
      const label = (closed[i] ? 'Show ' : 'Hide ') + name + ' panel'
      return <Fragment key={name}>
        <div className="desktop-pane" data-closed={closed[i]} style={{ flexGrow: closed[i] ? 0 : weights[i] }}>
          <button type="button" className="pane-toggle" aria-controls={columns[i] + '-pane'}
            aria-expanded={!closed[i]} aria-label={label} title={label}
            onClick={() => setPanes({ weights, closed: closed.map((v, j) => j === i ? !v : v) })}>
            <span aria-hidden="true">{closed[i] ? '▶' : '◀'}</span>
          </button>
          <section id={columns[i] + '-pane'} className={columns[i] + '-column'} hidden={closed[i]}>
            {pages[i]}
          </section>
        </div>
        {!closed[i] && next >= 0 && <div role="separator" aria-orientation="vertical" tabIndex={0}
          className="pane-divider" aria-label={name + ' / ' + names[next]}
          title="Drag or use ← → to resize"
          onPointerDown={begin}
          onPointerMove={event => {
            const start = drag.current
            if (start?.pointer === event.pointerId && event.currentTarget.hasPointerCapture(event.pointerId))
              resize(i, next, start.widths, event.clientX - start.x)
          }}
          onLostPointerCapture={() => { drag.current = null }}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            resize(i, next, widths(), event.key === 'ArrowLeft' ? -24 : 24)
          }} />}
      </Fragment>
    })}
  </div>
}
